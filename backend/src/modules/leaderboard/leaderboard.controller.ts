import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { ROLES } from '../../config/constants.js';
import {
  Achievement,
  ACHIEVEMENT_CATEGORIES,
} from '../../models/Achievement.model.js';
import {
  Student,
  MentorAssignment,
  Department,
  StudentDocument,
} from '../../models/index.js';
import {
  rankLeaderboard,
  findRank,
  type LeaderboardCandidate,
} from '../../utils/leaderboard.util.js';
import { dedupeAchievementRows } from '../../utils/achievement-dedupe.util.js';
import {
  loadAccessibleStudent,
  resolveFacultyIdForUser,
  toIdString,
} from '../../utils/access.util.js';

/**
 * ============================================================================
 * LEADERBOARD
 * ============================================================================
 *
 * Scope (locked, derived server-side from the JWT — never from the client):
 *   ADMIN / STUDENT / PRINCIPAL -> college-wide (every active student is ranked;
 *                                  PRINCIPAL is read-only and cannot open a
 *                                  per-student detail record)
 *   HOD                         -> the HOD's own department
 *   FACULTY                     -> the mentor's ACTIVE assigned mentees
 *
 * Every in-scope active student is ranked, including students with 0 verified
 * points. Only rows with `verified === true && verificationStatus === 'Approved'`
 * contribute. Clients never send a score; totals are recomputed per request.
 *
 * Optional query parameters (Step 6), applied AFTER ranking so a rank is
 * always the scope-wide rank, never a filtered artefact:
 *   ?q=<text>                 -> case-insensitive substring of name/reg. no.
 *   ?department=<id | code>   -> must be inside the caller's scope, otherwise
 *                                403 (a HOD can never pull another department)
 * The response echoes the applied filters and the department options the
 * caller is authorised to choose from.
 *
 * Duplicate safety (Step 6): rows are de-duplicated with the SAME rule the
 * write path enforces (see utils/achievement-dedupe.util.ts) so identical
 * Approved rows can never award their points twice.
 */

const CATEGORY_LABELS: Record<string, string> = {
  Hackathon: 'Hackathon',
  'Symposium / Paper Presentation': 'Symposium / Paper Presentation',
  'Global / Technical Certification': 'Global / Technical Certification',
  Workshop: 'Workshop',
  'Competition / Event': 'Competition / Event',
  'Project / Technical Achievement': 'Project / Technical Achievement',
  Other: 'Other',
};

export interface LeaderboardEntry {
  rank: number;
  studentId: string;
  registerNumber: string;
  fullName: string;
  departmentName: string;
  batchName: string;
  year: number;
  totalPoints: number;
  achievementCount: number;
  categoryCounts: Record<string, number>;
  categoryPoints: Record<string, number>;
  lastAwardAt: string | null;
}

function entryFromCandidate(
  candidate: Record<string, any>,
  rank: number
): LeaderboardEntry {
  return {
    rank,
    studentId: candidate.studentId,
    registerNumber: candidate.registerNumber,
    fullName: candidate.fullName || '',
    departmentName: candidate.departmentName || '',
    batchName: candidate.batchName || '',
    year: Number(candidate.year ?? 0),
    totalPoints: candidate.totalPoints,
    achievementCount: candidate.achievementCount,
    categoryCounts: candidate.categoryCounts,
    categoryPoints: candidate.categoryPoints,
    lastAwardAt: candidate.lastAwardAt || null,
  };
}

function emptyCategoryBreakdown() {
  const categoryCounts: Record<string, number> = {};
  const categoryPoints: Record<string, number> = {};
  for (const c of ACHIEVEMENT_CATEGORIES) {
    categoryCounts[c] = 0;
    categoryPoints[c] = 0;
  }
  return { categoryCounts, categoryPoints };
}

const SCOPE_LABEL: Record<string, string> = {
  COLLEGE: 'College-wide',
  COLLEGE_PRINCIPAL: 'Institution-wide (view only)',
  DEPARTMENT: 'My department',
  MENTEES: 'My mentees',
};

async function loadScopeStudents(req: AuthRequest): Promise<{
  students: any[];
  scope: string;
  scopeLabel: string;
} | null> {
  const user = req.user!;

  if (user.role === ROLES.HOD) {
    if (!user.departmentId) return null;
    const students = await Student.find({ department: String(user.departmentId), isActive: true })
      .populate('department batch')
      .lean();
    return { students: students as any[], scope: 'DEPARTMENT', scopeLabel: SCOPE_LABEL.DEPARTMENT };
  }

  if (user.role === ROLES.FACULTY) {
    const mentorId = await resolveFacultyIdForUser(user);
    if (!mentorId) return null;
    const assignments = await MentorAssignment.find({ mentor: mentorId, status: 'ACTIVE' })
      .select('student')
      .lean();
    const ids = (assignments as any[]).map((a: any) => String(a.student));
    const students =
      ids.length > 0
        ? await Student.find({ _id: { $in: ids }, isActive: true }).populate('department batch').lean()
        : [];
    return { students: students as any[], scope: 'MENTEES', scopeLabel: SCOPE_LABEL.MENTEES };
  }

  // ADMIN / PRINCIPAL / STUDENT: the whole institution (active students only).
  // The Principal gets the same read-only, college-wide ranking; nothing on the
  // leaderboard route mutates state, and the per-student detail route stays
  // closed to PRINCIPAL (mirrors canOpenStudentProfile in the analytics module).
  if (
    user.role === ROLES.ADMIN ||
    user.role === ROLES.PRINCIPAL ||
    user.role === ROLES.DIRECTOR ||
    user.role === ROLES.STUDENT
  ) {
    const students = await Student.find({ isActive: true }).populate('department batch').lean();
    const scopeLabel =
      user.role === ROLES.PRINCIPAL ? SCOPE_LABEL.COLLEGE_PRINCIPAL : SCOPE_LABEL.COLLEGE;
    return { students: students as any[], scope: 'COLLEGE', scopeLabel };
  }

  // Unreachable for the roles allowed on the route; kept as a hard failure so a
  // new role can never silently inherit college-wide data.
  return null;
}

function buildCandidates(
  students: any[],
  verifiedRows: any[]
): LeaderboardCandidate[] {
  const byStudent = new Map<string, any>();
  for (const row of verifiedRows) {
    const sid = toIdString(row.student);
    if (!sid) continue;
    if (!byStudent.has(sid)) {
      const seed = {
        totalPoints: 0,
        achievementCount: 0,
        lastAwardAt: null as string | null,
        ...emptyCategoryBreakdown(),
      };
      byStudent.set(sid, seed);
    }
    const agg = byStudent.get(sid)!;
    const awarded = Number(row.pointsAwarded ?? 0);
    agg.totalPoints += awarded;
    agg.achievementCount += 1;
    const cat: string = row.category || 'Other';
    if (cat in agg.categoryCounts) agg.categoryCounts[cat] += 1;
    if (cat in agg.categoryPoints) agg.categoryPoints[cat] += awarded;
    const at = row.verifiedAt ? new Date(row.verifiedAt).getTime() : 0;
    if (at > (agg.lastAwardAt ?? 0)) agg.lastAwardAt = row.verifiedAt;
  }

  return students.map((s: any) => {
    const agg = byStudent.get(String(s._id)) ?? {
      totalPoints: 0,
      achievementCount: 0,
      lastAwardAt: null as string | null,
      ...emptyCategoryBreakdown(),
    };
    return {
      studentId: String(s._id),
      registerNumber: String(s.registerNumber ?? ''),
      fullName: String(s.fullName ?? ''),
      departmentName: String((s.department as any)?.name || (s.department as any)?.code || ''),
      batchName: String((s.batch as any)?.name || (s.batch as any)?.batch_name || ''),
      year: Number(s.year ?? 0),
      totalPoints: agg.totalPoints,
      achievementCount: agg.achievementCount,
      lastAwardAt: agg.lastAwardAt,
      categoryCounts: agg.categoryCounts,
      categoryPoints: agg.categoryPoints,
    };
  });
}

async function loadAchievementRows(studentIds: string[]): Promise<any[]> {
  if (studentIds.length === 0) return [];
  const rows = await Achievement.find({ student: { $in: studentIds } }).lean();
  return rows as any[];
}

/**
 * The rows whose points actually count: `verified === true && status ===
 * 'Approved'`, ordered deterministically (verifiedAt ASC, then _id ASC) and
 * de-duplicated with the write-path rule, so an identical pair of Approved
 * rows can never award its points twice. The earliest-verified row wins.
 */
function approvedCountedRows(allRows: any[]): any[] {
  const approved = allRows.filter(
    (r: any) => r.verified === true && r.verificationStatus === 'Approved'
  );
  approved.sort((a: any, b: any) => {
    const at = a.verifiedAt ? new Date(a.verifiedAt).getTime() : 0;
    const bt = b.verifiedAt ? new Date(b.verifiedAt).getTime() : 0;
    if (at !== bt) return at - bt;
    return String(a._id) < String(b._id) ? -1 : String(a._id) > String(b._id) ? 1 : 0;
  });
  return dedupeAchievementRows(approved);
}

/* --------------------------------------------------- filters (Step 6) ---- */

interface DepartmentOption {
  id: string;
  name: string;
  code: string;
}

function departmentOptionOf(dep: any): DepartmentOption | null {
  const id = toIdString(dep);
  if (!id) return null;
  return {
    id,
    name: String(dep?.name ?? ''),
    code: String(dep?.code ?? ''),
  };
}

function byDepartmentName(a: DepartmentOption, b: DepartmentOption): number {
  const an = a.name.toUpperCase();
  const bn = b.name.toUpperCase();
  if (an < bn) return -1;
  if (an > bn) return 1;
  const ac = a.code.toUpperCase();
  const bc = b.code.toUpperCase();
  if (ac < bc) return -1;
  if (ac > bc) return 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * The department options this caller is ALLOWED to filter by — never the whole
 * department table unless the caller's scope really is the whole college:
 *   COLLEGE (ADMIN / STUDENT / PRINCIPAL) -> every department
 *   DEPARTMENT (HOD)                      -> the HOD's own department only
 *   MENTEES (FACULTY)                     -> departments of the ACTIVE mentees
 */
async function loadDepartmentOptions(
  req: AuthRequest,
  scopeData: { students: any[]; scope: string }
): Promise<DepartmentOption[]> {
  if (scopeData.scope === 'COLLEGE') {
    const rows = await Department.find({}).lean();
    return (rows as any[])
      .map(departmentOptionOf)
      .filter((d): d is DepartmentOption => Boolean(d))
      .sort(byDepartmentName);
  }

  if (scopeData.scope === 'DEPARTMENT') {
    const own = await Department.findById(req.user!.departmentId).lean();
    const option = own ? departmentOptionOf(own) : null;
    return option ? [option] : [];
  }

  // MENTEES: only the departments that actually appear among the mentees.
  const seen = new Map<string, DepartmentOption>();
  for (const s of scopeData.students) {
    const option = departmentOptionOf((s as any).department);
    if (option && !seen.has(option.id)) seen.set(option.id, option);
  }
  return [...seen.values()].sort(byDepartmentName);
}

function matchDepartmentOption(
  options: DepartmentOption[],
  raw: string
): DepartmentOption | null {
  const needle = raw.toLowerCase();
  return (
    options.find(
      (o) => o.id.toLowerCase() === needle || (o.code || '').toLowerCase() === needle
    ) ?? null
  );
}

/* -------------------------------------- certificate/achievement breakdowns */

const CERT_BUCKET_STATUS_ORDER = ['verified', 'pending', 'rejected'] as const;
type CertBucketStatus = (typeof CERT_BUCKET_STATUS_ORDER)[number];

function certificateBucketStatus(status: unknown): CertBucketStatus {
  const s = String(status ?? 'Pending');
  if (s === 'Approved' || s === 'Verified') return 'verified';
  if (s === 'Rejected') return 'rejected';
  return 'pending';
}

type AchievementBucketStatus = 'verified' | 'pending' | 'rejected';

function achievementBucketStatus(row: any): AchievementBucketStatus {
  if (String(row?.verificationStatus ?? '') === 'Rejected') return 'rejected';
  if (row?.verified === true && row?.verificationStatus === 'Approved') return 'verified';
  return 'pending';
}

/**
 * The six requested certificate views, mapped to the categories that REALLY
 * exist in the store (StudentDocument.category / Achievement.category). No
 * category is invented and no record is re-typed: every stored document
 * category lands in exactly one bucket, and unknown strings fall into 'other'.
 *
 * `achievements: null` means the store has NO dedicated achievement category
 * for that view (NPTEL, Award) — the UI must show that honestly instead of a
 * fabricated 0. Points never come from documents; only Approved achievement
 * rows carry points.
 */
export const LEADERBOARD_CERTIFICATE_BUCKETS: ReadonlyArray<{
  key: string;
  label: string;
  documentCategories: string[];
  achievementCategories: string[];
}> = [
  {
    key: 'event',
    label: 'Event certificates',
    documentCategories: ['Event Certificate', 'Workshop Certificate', 'Technical Event'],
    achievementCategories: ['Competition / Event', 'Workshop'],
  },
  {
    key: 'nptel',
    label: 'NPTEL certificates',
    documentCategories: ['NPTEL Certificate'],
    achievementCategories: [],
  },
  {
    key: 'global',
    label: 'Global certifications',
    documentCategories: ['Global Certification', 'MOOC Certificate'],
    achievementCategories: ['Global / Technical Certification'],
  },
  {
    key: 'hackathon',
    label: 'Hackathon certificates',
    documentCategories: ['Hackathon Certificate', 'SIH Certificate'],
    achievementCategories: ['Hackathon'],
  },
  {
    key: 'symposium',
    label: 'Symposium certificates',
    documentCategories: ['Symposium', 'Symposium Certificate', 'Paper Presentation'],
    achievementCategories: ['Symposium / Paper Presentation'],
  },
  {
    key: 'award',
    label: 'Award certificates',
    documentCategories: ['Award', 'Award Certificate'],
    achievementCategories: [],
  },
  {
    key: 'other',
    label: 'Other certificates',
    documentCategories: [], // catch-all for every document category not listed above
    achievementCategories: ['Project / Technical Achievement', 'Other'],
  },
];

function buildCertificateCategories(
  countedApproved: any[],
  otherRows: any[],
  docs: any[]
) {
  const docBucket = new Map<string, string>();
  const achBucket = new Map<string, string>();
  for (const b of LEADERBOARD_CERTIFICATE_BUCKETS) {
    for (const c of b.documentCategories) docBucket.set(c, b.key);
    for (const c of b.achievementCategories) achBucket.set(c, b.key);
  }

  const per = new Map<string, any>();
  for (const b of LEADERBOARD_CERTIFICATE_BUCKETS) {
    per.set(b.key, {
      certificates: { verified: 0, pending: 0, rejected: 0, total: 0 },
      achievements: { verified: 0, pending: 0, rejected: 0, total: 0, verifiedPoints: 0 },
      hasAchievementCategory: b.achievementCategories.length > 0,
    });
  }

  for (const d of docs) {
    const key = docBucket.get(String((d as any).category ?? '')) ?? 'other';
    const row = per.get(key)!;
    row.certificates[certificateBucketStatus((d as any).verificationStatus)] += 1;
    row.certificates.total += 1;
  }

  // Approved rows enter the buckets already de-duplicated, so a bucket's
  // verifiedPoints can never exceed what the ranking itself awarded. Rows in
  // `otherRows` that classify as 'verified' are exactly the ignored
  // duplicates — they must never re-enter a bucket.
  const achRows: Array<[any, AchievementBucketStatus]> = countedApproved.map(
    (r) => [r, 'verified'] as [any, AchievementBucketStatus]
  );
  for (const r of otherRows) {
    const status = achievementBucketStatus(r);
    if (status === 'verified') continue; // ignored duplicate — never counted twice
    achRows.push([r, status]);
  }
  for (const [r, status] of achRows) {
    const key = achBucket.get(String(r.category ?? ''));
    if (!key) continue; // unmapped categories never leak into a bucket
    const row = per.get(key)!;
    row.achievements[status] += 1;
    row.achievements.total += 1;
    if (status === 'verified') row.achievements.verifiedPoints += Number(r.pointsAwarded ?? 0);
  }

  return LEADERBOARD_CERTIFICATE_BUCKETS.map((b) => {
    const row = per.get(b.key)!;
    return {
      key: b.key,
      label: b.label,
      certificates: row.certificates,
      achievements: row.hasAchievementCategory ? row.achievements : null,
    };
  });
}

function buildVerificationSummary(
  countedApproved: any[],
  otherRows: any[],
  docs: any[],
  rawApprovedCount: number
) {
  let pending = 0;
  let rejected = 0;
  for (const r of otherRows) {
    const status = achievementBucketStatus(r);
    if (status === 'pending') pending += 1;
    else if (status === 'rejected') rejected += 1;
  }
  let approvedPoints = 0;
  for (const r of countedApproved) approvedPoints += Number(r.pointsAwarded ?? 0);

  const certificates = { verified: 0, pending: 0, rejected: 0, total: docs.length };
  for (const d of docs) certificates[certificateBucketStatus((d as any).verificationStatus)] += 1;

  return {
    achievements: {
      approved: countedApproved.length,
      pending,
      rejected,
      approvedPoints,
      duplicatesIgnored: Math.max(0, rawApprovedCount - countedApproved.length),
    },
    certificates,
  };
}

export async function getLeaderboard(req: AuthRequest, res: Response) {
  try {
    const scopeData = await loadScopeStudents(req);
    if (!scopeData) {
      return sendError(
        res,
        'Your account is not linked to the students needed for leaderboard scope.',
        403
      );
    }

    const students = scopeData.students;

    // Optional filters (Step 6). Both are validated against the server-derived
    // scope BEFORE any data is shaped; a department outside the caller's scope
    // is a 403, never a silently-empty success.
    const qRaw = String(req.query.q ?? '').trim().slice(0, 80);
    const deptRaw = String(req.query.department ?? '').trim().slice(0, 64);
    const departmentOptions = await loadDepartmentOptions(req, scopeData);

    let departmentOption: DepartmentOption | null = null;
    if (deptRaw) {
      departmentOption = matchDepartmentOption(departmentOptions, deptRaw);
      if (!departmentOption) {
        return sendError(res, 'That department is outside your leaderboard scope.', 403);
      }
    }

    const studentIds = students.map((s: any) => String(s._id));
    const allRows = await loadAchievementRows(studentIds);
    const countedApproved = approvedCountedRows(allRows);

    const candidates = buildCandidates(students, countedApproved);
    const ranked = rankLeaderboard(candidates);

    // Search and the department filter narrow the LIST only. Ranks are, and
    // stay, scope-wide: searching can never move anybody up or down.
    let visible: typeof ranked = ranked;
    if (departmentOption) {
      const deptByStudent = new Map<string, string | null>(
        students.map((s: any) => [String(s._id), toIdString((s as any).department)])
      );
      visible = visible.filter(
        (c: any) => deptByStudent.get(c.studentId) === departmentOption!.id
      );
    }
    if (qRaw) {
      const q = qRaw.toLowerCase();
      visible = visible.filter(
        (c: any) =>
          String(c.fullName ?? '').toLowerCase().includes(q) ||
          String(c.registerNumber ?? '').toLowerCase().includes(q)
      );
    }

    const entries = visible.map((c: any) => entryFromCandidate(c, c.rank));

    let me: { studentId: string; registerNumber: string; rank: number | null; totalPoints: number; achievementCount: number } | null = null;
    if (req.user!.role === ROLES.STUDENT && req.user!.studentId) {
      const self = students.find(
        (s: any) =>
          String(s._id) === String(req.user!.studentId) ||
          String(s.registerNumber).toUpperCase() === String(req.user!.studentId).toUpperCase()
      );
      if (self) {
        const candidate = candidates.find((c) => c.studentId === String(self._id));
        me = {
          studentId: String(self._id),
          registerNumber: String(self.registerNumber ?? ''),
          rank: findRank(ranked as any, String(self._id)),
          totalPoints: candidate?.totalPoints ?? 0,
          achievementCount: candidate?.achievementCount ?? 0,
        };
      }
    }

    // Opt-in server-side pagination: only activates when `page` or `limit` is
    // supplied so legacy callers receive the exact full-list response unchanged.
    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    let responseEntries = entries;
    let paginationPayload:
      | { page: number; limit: number; total: number; pages: number; hasMore: boolean }
      | undefined;
    let summaryPayload:
      | {
          totalPointsAwarded: number;
          scorersCount: number;
          podium: LeaderboardEntry[];
          leaderPoints: number;
          categoryTotals: Array<{ category: string; points: number; count: number }>;
          meIndex: number;
          meEntry: LeaderboardEntry | null;
        }
      | undefined;

    if (hasPagination) {
      const pageNum = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
      const limitNum = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? '10'), 10) || 10));
      const totalMatched = entries.length;
      const totalPages = Math.max(1, Math.ceil(totalMatched / limitNum));
      const safePage = Math.min(pageNum, totalPages);
      const start = (safePage - 1) * limitNum;

      let totalPointsAwarded = 0;
      let scorersCount = 0;
      const podium: LeaderboardEntry[] = [];
      const catIndex = new Map<string, { category: string; points: number; count: number; order: number }>();
      let orderSeq = 0;

      for (const e of entries) {
        const pts = Number(e.totalPoints) || 0;
        totalPointsAwarded += pts;
        if (pts > 0) scorersCount += 1;
        if (podium.length < 3 && e.achievementCount > 0) podium.push(e);
        for (const [cat, rawPts] of Object.entries(e.categoryPoints ?? {})) {
          let row = catIndex.get(cat);
          if (!row) {
            row = { category: cat, points: 0, count: 0, order: orderSeq++ };
            catIndex.set(cat, row);
          }
          row.points += Number(rawPts) || 0;
          row.count += Number(e.categoryCounts?.[cat]) || 0;
        }
      }

      const categoryTotals = [...catIndex.values()]
        .filter((c) => c.category !== 'Saturday Meeting Attendance' || c.points > 0 || c.count > 0)
        .sort((a, b) => b.points - a.points || b.count - a.count || a.order - b.order)
        .map(({ category, points, count }) => ({ category, points, count }));

      const meIndex = me ? entries.findIndex((e) => e.studentId === me!.studentId) : -1;
      const meEntry = meIndex >= 0 ? entries[meIndex] : null;

      summaryPayload = {
        totalPointsAwarded,
        scorersCount,
        podium,
        leaderPoints: podium[0]?.totalPoints ?? 0,
        categoryTotals,
        meIndex,
        meEntry,
      };
      paginationPayload = {
        page: safePage,
        limit: limitNum,
        total: totalMatched,
        pages: totalPages,
        hasMore: safePage < totalPages,
      };
      responseEntries = entries.slice(start, start + limitNum);
    }

    // Category / verification breakdowns describe the CURRENT VIEW (after the
    // filters), so their numbers always add up to what the table shows.
    const visibleIds = visible.map((c) => c.studentId);
    const visibleSet = new Set(visibleIds);
    const viewRows = allRows.filter((r) => {
      const sid = toIdString(r.student);
      return sid !== null && visibleSet.has(sid);
    });
    const viewDocs = await StudentDocument.find({
      studentId: { $in: visibleIds },
      documentType: 'certificate',
    }).lean();
    const viewCountedApproved = approvedCountedRows(viewRows);
    const countedIds = new Set(viewCountedApproved.map((r) => String(r._id)));
    const viewOtherRows = viewRows.filter((r) => !countedIds.has(String(r._id)));
    const rawApprovedCount = viewRows.filter(
      (r: any) => r.verified === true && r.verificationStatus === 'Approved'
    ).length;

    return sendSuccess(res, {
      scope: scopeData.scope,
      scopeLabel: scopeData.scopeLabel,
      totalStudents: students.length,
      verifiedAchievements: countedApproved.length,
      me,
      entries: responseEntries,
      ...(paginationPayload ? { pagination: paginationPayload } : {}),
      ...(summaryPayload ? { summary: summaryPayload } : {}),
      filters: { q: qRaw, department: deptRaw, matchedStudents: entries.length },
      availableDepartments: departmentOptions,
      verificationSummary: buildVerificationSummary(
        viewCountedApproved,
        viewOtherRows,
        viewDocs as any[],
        rawApprovedCount
      ),
      certificateCategories: buildCertificateCategories(
        viewCountedApproved,
        viewOtherRows,
        viewDocs as any[]
      ),
      definitions: {
        totalPoints: 'Sum of pointsAwarded across verified (Approved) achievements only.',
        achievementCount: 'Number of verified (Approved) achievement rows.',
        ranking: 'Total verified points DESC, then verified count DESC, then register number ASC.',
        rank: 'Ranks are computed across the whole scope BEFORE ?q / ?department narrow the list, so a rank never changes when you search or filter.',
        duplicates: 'Identical achievement rows (same student, category, title, event name and event date, ignoring case and spacing) count exactly once; the earliest-verified row wins.',
        scope: 'An ADMIN/STUDENT/PRINCIPAL sees the whole college, a HOD their department, a mentor their assigned mentees. Everyone in scope is ranked, including students with 0 points. PRINCIPAL access is read-only.',
        certificates: 'Certificate buckets are display-only counts from verified document records; only Approved achievement rows ever award leaderboard points.',
      },
    });
  } catch (err: any) {
    console.error('getLeaderboard error:', err);
    return sendError(res, 'Unable to load the leaderboard.', 500);
  }
}

export async function getStudentLeaderboardDetail(req: AuthRequest, res: Response) {
  try {
    const studentId = String(req.params.studentId ?? '');
    const { student, decision } = await loadAccessibleStudent(req.user, studentId);
    if (!student) {
      return sendError(res, decision.message, decision.status);
    }

    // Same eligibility + duplicate rule as the ranking: a duplicate Approved
    // pair must not double-count here either, or the detail would disagree
    // with the row shown on the leaderboard.
    const rows = await Achievement.find({
      student: String(student._id),
      verified: true,
      verificationStatus: 'Approved',
    }).lean();
    const allApproved = rows as any[];
    const counted = approvedCountedRows(allApproved);

    const items = counted
      .map((r: any) => ({
        id: String(r._id),
        title: r.title || '',
        category: r.category || 'Other',
        eventName: r.eventName || '',
        eventDate: r.eventDate || '',
        hackathonResult: r.hackathonResult || r.result || '',
        verifiedBy: r.verifiedBy ? String(r.verifiedBy) : '',
        verifiedAt: r.verifiedAt ?? null,
        pointsAwarded: Number(r.pointsAwarded ?? 0),
      }))
      .sort((a: any, b: any) => b.pointsAwarded - a.pointsAwarded);

    let totalPoints = 0;
    for (const it of items) totalPoints += Number(it.pointsAwarded ?? 0);

    return sendSuccess(res, {
      student: {
        id: String(student._id),
        registerNumber: student.registerNumber,
        fullName: student.fullName,
        year: student.year,
        departmentId: String(student.department ?? ''),
      },
      totalPoints,
      achievementCount: items.length,
      duplicatesIgnored: Math.max(0, allApproved.length - counted.length),
      achievements: items,
      categories: ACHIEVEMENT_CATEGORIES,
    });
  } catch (err: any) {
    console.error('getStudentLeaderboardDetail error:', err);
    return sendError(res, 'Unable to load the student leaderboard detail.', 500);
  }
}