/**
 * ============================================================================
 * INSTITUTION ANALYTICS — HTTP SURFACE (STEP 5)
 * ============================================================================
 *
 *   GET /api/analytics/overview   institution + department analytics
 *   GET /api/analytics/students   drill-down detail list (search + pagination)
 *
 * SCOPE (enforced HERE, on the server, before a single row is read)
 * ---------------------------------------------------------------------------
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (same reach as /api/admin/overview,
 *                which is the surface Steps 2 and 4 also extended)
 *   HOD       -> own department only; the department filter cannot be widened
 *   FACULTY   -> assigned mentees only (the Step 3 scope)
 *   STUDENT   -> refused by `authorize()` on the router; never reaches here
 *
 * The browser can only NARROW within that scope. A department id outside the
 * caller's authorised set is a 403, not an empty result, so parameter tampering
 * is visible rather than silent. There is no mutation route at all: the entire
 * surface is read-only, which is also what makes the PRINCIPAL view-only
 * guarantee structural rather than a UI convention.
 *
 * Nothing is read from counselling narratives — the counselling query selects
 * only the mentoring-category columns, so private notes cannot leak into an
 * institution-wide summary even by accident.
 */

import { Response } from 'express';

import { ROLES } from '../../config/constants.js';
import {
  Achievement,
  AcademicRecord,
  Batch,
  CounsellingRecord,
  Department,
  EarlyWarningFollowUp,
  Faculty,
  InternalMark,
  Meeting,
  MentorAssignment,
  Student,
  StudentDocument,
  StudentGoal,
} from '../../models/index.js';
import {
  FOLLOW_UP_STATUS_LABEL,
  type FollowUpStatus,
} from '../../models/EarlyWarningFollowUp.model.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import {
  buildScopedStudentFilter,
  resolveFacultyIdForUser,
  toIdString,
} from '../../utils/access.util.js';
import { isValidId, toLocalId } from '../../services/localId.js';
import { parseSemesterNumber } from '../../utils/validation.util.js';
import { loadEffectiveSeverityRules } from '../early-warning/early-warning.controller.js';
import type { FollowUpLookup } from '../early-warning/early-warning.service.js';
import { computeAcademicPerformance } from '../academic-performance/academic-performance.service.js';
import {
  ANALYTICS_DRILL_KEYS,
  academicYearWindow,
  buildAnalytics,
  drillSelection,
  isAnalyticsDrillKey,
  matchesSearch,
  sortDrillRows,
  type AnalyticsFilters,
  type AnalyticsInput,
  type AnalyticsScope,
  type AnalyticsStudentRow,
} from './analytics.service.js';

/* ==========================================================================
 * Scope resolution
 * ========================================================================== */

interface AnalyticsAccess {
  /** Mongo filter for the Student collection (role-scoped). */
  studentFilter: Record<string, any>;
  /** Mongo filter for the Department collection. */
  departmentFilter: Record<string, any>;
  /** Mongo filter for the Faculty collection. */
  facultyFilter: Record<string, any>;
  scope: AnalyticsScope;
  /**
   * `null` = every department may be selected (ADMIN/PRINCIPAL). Otherwise the
   * exact set the caller may filter by; anything else is tampering.
   */
  allowedDepartmentIds: Set<string> | null;
}

/** PRINCIPAL is handled explicitly (the shared helper intentionally grants it
 *  nothing) so it keeps the institution-wide READ reach it already holds on
 *  `/api/admin/overview`, Steps 2 and 4, and nowhere else. */
async function resolveAccess(req: AuthRequest): Promise<AnalyticsAccess> {
  const user = req.user!;

  if (user.role === ROLES.ADMIN || user.role === ROLES.PRINCIPAL || user.role === ROLES.DIRECTOR) {
    const principal = user.role === ROLES.PRINCIPAL;
    return {
      studentFilter: {},
      departmentFilter: {},
      facultyFilter: {},
      scope: {
        kind: 'INSTITUTION',
        role: user.role,
        label: principal ? 'Institution-wide (read-only)' : 'Institution-wide',
        description: principal
          ? 'Every department, built from stored records. This surface is view-only: it has no edit, delete or management action.'
          : 'Every department, built from stored records, with your existing admin capabilities unchanged elsewhere.',
        readOnly: true,
        canOpenStudentProfile: !principal,
        departmentId: null,
        departmentName: null,
      },
      allowedDepartmentIds: null,
    };
  }

  if (user.role === ROLES.HOD) {
    const departmentId = toIdString(user.departmentId);
    return {
      studentFilter: await buildScopedStudentFilter(user),
      departmentFilter: departmentId ? { _id: toLocalId(departmentId) } : { _id: null },
      facultyFilter: departmentId ? { department: toLocalId(departmentId) } : { _id: null },
      scope: {
        kind: 'DEPARTMENT',
        role: ROLES.HOD,
        label: 'Own department',
        description: 'Your authorized department only. No other department is readable.',
        readOnly: true,
        canOpenStudentProfile: true,
        departmentId,
        departmentName: null,
      },
      allowedDepartmentIds: new Set(departmentId ? [departmentId] : []),
    };
  }

  // FACULTY (mentor) — the Step 3 scope: assigned mentees only.
  const studentFilter = await buildScopedStudentFilter(user);
  return {
    studentFilter,
    departmentFilter: {},
    facultyFilter: {},
    scope: {
      kind: 'MENTEES',
      role: ROLES.FACULTY,
      label: 'Assigned mentees',
      description:
        'Only the students with an active mentor assignment to you, and the departments they belong to.',
      readOnly: true,
      canOpenStudentProfile: true,
      departmentId: null,
      departmentName: null,
    },
    allowedDepartmentIds: new Set<string>(),
  };
}

/* ==========================================================================
 * Filter validation — a bad parameter is a 4xx, never a silently ignored value
 * ========================================================================== */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACADEMIC_YEAR_RE = /^\d{4}-\d{4}$/;

type Validated =
  | { ok: true; filters: AnalyticsFilters }
  | { ok: false; message: string };

function validateFilters(req: AuthRequest): Validated {
  const query = req.query as Record<string, unknown>;

  const rawDepartment = query.departmentId;
  let departmentId: string | null = null;
  if (rawDepartment !== undefined && rawDepartment !== '') {
    const value = String(rawDepartment);
    if (!isValidId(value)) {
      return { ok: false, message: 'departmentId must be a valid department identifier.' };
    }
    departmentId = value;
  }

  let semester: number | null = null;
  if (query.semester !== undefined && query.semester !== '') {
    const parsed = parseSemesterNumber(query.semester);
    if (!parsed.ok || parsed.value === undefined) {
      return { ok: false, message: parsed.error || 'Semester must be a number from 1 to 8.' };
    }
    semester = parsed.value;
  }

  const rawFrom = query.from === undefined || query.from === '' ? null : String(query.from);
  const rawTo = query.to === undefined || query.to === '' ? null : String(query.to);
  if (rawFrom && !DAY_RE.test(rawFrom)) {
    return { ok: false, message: 'from must be a YYYY-MM-DD date.' };
  }
  if (rawTo && !DAY_RE.test(rawTo)) {
    return { ok: false, message: 'to must be a YYYY-MM-DD date.' };
  }
  if (rawFrom && rawTo && rawFrom > rawTo) {
    return { ok: false, message: 'The from date must not be after the to date.' };
  }

  let academicYear: string | null = null;
  if (query.academicYear !== undefined && query.academicYear !== '') {
    const value = String(query.academicYear).trim();
    if (!ACADEMIC_YEAR_RE.test(value)) {
      return { ok: false, message: 'academicYear must look like 2026-2027.' };
    }
    // `2026-2028` matches the shape but is not a July-June window; silently
    // ignoring it would make the filter lie about what was applied.
    if (!academicYearWindow(value)) {
      return { ok: false, message: 'academicYear must be a consecutive pair like 2026-2027.' };
    }
    if (rawFrom || rawTo) {
      return {
        ok: false,
        message:
          'Supply either an academicYear or an explicit from/to range, not both — an academic year is a July-June date window.',
      };
    }
    academicYear = value;
  }

  return {
    ok: true,
    filters: { departmentId, semester, from: rawFrom, to: rawTo, academicYear },
  };
}

/* ==========================================================================
 * Scoped data loading
 * ========================================================================== */

interface AnalyticsLoad {
  input: AnalyticsInput;
  scope: AnalyticsScope;
}

export type LoadOutcome = { ok: true; value: AnalyticsLoad } | { ok: false; status: number; message: string };

export async function loadAnalytics(req: AuthRequest): Promise<LoadOutcome> {
  const user = req.user;
  if (!user) return { ok: false, status: 401, message: 'Authentication required.' };

  const validated = validateFilters(req);
  if (!validated.ok) return { ok: false, status: 400, message: validated.message };

  const access = await resolveAccess(req);

  /* ---- role-scoped read pass: students first, then everything else ------- */
  const students = (await Student.find(access.studentFilter)
    .select(
      '_id registerNumber fullName department batch section year isActive clearedSubjects arrearHistory'
    )
    .lean()) as any[];

  const studentIds = students.map((student) => student._id).filter(Boolean);
  const hasStudents = studentIds.length > 0;

  // FACULTY is scoped to assigned mentees: the departments those mentees belong
  // to are the ONLY departments this caller may see or filter by. The
  // server-derived mentee set is the authority — never the client's parameter.
  const deptKey = (value: any): string => toIdString(value) || '';
  const menteeDeptIds = new Set<string>(
    access.scope.kind === 'MENTEES'
      ? students.map((student) => deptKey(student.department)).filter(Boolean)
      : [],
  );

  const allDepartments = (await Department.find(access.departmentFilter)
    .select('name code hod')
    .lean()) as any[];
  const departments =
    access.scope.kind === 'MENTEES'
      ? allDepartments.filter((department) => menteeDeptIds.has(deptKey(department._id)))
      : allDepartments;
  const allowedDepartmentIds =
    access.allowedDepartmentIds === null
      ? null
      : new Set(departments.map((department) => deptKey(department._id)).filter(Boolean));

  // The department filter may only narrow inside the authorised set.
  if (validated.filters.departmentId) {
    if (allowedDepartmentIds && !allowedDepartmentIds.has(validated.filters.departmentId!)) {
      return {
        ok: false,
        status: 403,
        message:
          user.role === ROLES.HOD
            ? 'Analytics are restricted to your own department.'
            : 'You may only analyse a department that contains your assigned mentees.',
      };
    }
    // Institution-wide callers get a 400 (not an empty result) for an id that
    // is not a stored department, so a stale or forged id is visible.
    if (
      allowedDepartmentIds === null &&
      !departments.some((department) => toIdString(department._id) === validated.filters.departmentId)
    ) {
      return { ok: false, status: 400, message: 'Unknown department.' };
    }
  }

  const facultyFilter: Record<string, any> = { ...access.facultyFilter };
  if (validated.filters.departmentId) {
    facultyFilter.department = toLocalId(validated.filters.departmentId);
  }

  const [
    faculty,
    marks,
    records,
    followUpRows,
    growthGoalRows,
    assignments,
    counselling,
    meetings,
    achievements,
    documents,
    batches,
  ] = await Promise.all([
    Faculty.find(facultyFilter)
      .select('_id user employeeId department designation isActive')
      .lean(),
    hasStudents
      ? InternalMark.find({ student: { $in: studentIds } }).lean()
      : Promise.resolve([]),
    hasStudents
      ? AcademicRecord.find({ student: { $in: studentIds } }).lean()
      : Promise.resolve([]),
    hasStudents
      ? EarlyWarningFollowUp.find({ student: { $in: studentIds } }).lean()
      : Promise.resolve([]),
    // Step 14: growth goals feed COUNTS ONLY. The narrative goal note and the
    // latest mentor remark are deliberately NOT selected — an institution-wide
    // summary must never be able to carry them (same rule as counselling).
    hasStudents
      ? StudentGoal.find({ student: { $in: studentIds } })
          .select('student status category createdAt')
          .lean()
      : Promise.resolve([]),
    hasStudents
      ? MentorAssignment.find({ student: { $in: studentIds }, status: 'ACTIVE' }).lean()
      : Promise.resolve([]),
    // Narrative columns are deliberately NOT selected: an institution-wide
    // summary must never be able to carry a private counselling note.
    hasStudents
      ? CounsellingRecord.find({ student: { $in: studentIds } })
          .select('student mentor sessionDate date categories category recordKind createdAt')
          .lean()
      : Promise.resolve([]),
    hasStudents
      ? Meeting.find({ student: { $in: studentIds } })
          .select('student mentor meetingDate meetingStatus createdAt')
          .lean()
      : Promise.resolve([]),
    hasStudents
      ? Achievement.find({ student: { $in: studentIds } })
          .select(
            'student department registerNumber title category eventName eventDate verified verifiedAt verificationStatus documentId createdAt'
          )
          .lean()
      : Promise.resolve([]),
    hasStudents
      ? StudentDocument.find({ studentId: { $in: studentIds } })
          .select('studentId documentType category title verificationStatus eventDate uploadedAt createdAt')
          .lean()
      : Promise.resolve([]),
    loadBatchNames(students),
  ]);

  /* ---- mentor display names --------------------------------------------- */
  const mentorIds = Array.from(
    new Set((assignments as any[]).map((row) => toIdString(row.mentor)).filter(Boolean))
  );
  const mentorRows = mentorIds.length
    ? ((await Faculty.find({ _id: { $in: mentorIds } })
        .select('_id user')
        .populate('user', 'fullName')
        .lean()) as any[])
    : [];
  const mentorNames = new Map<string, string>();
  for (const row of mentorRows) {
    const name = toIdString(row.user) ? String((row.user as any).fullName || '') : '';
    mentorNames.set(toIdString(row._id) || '', name);
  }

  /* ---- follow-up lookup (alertKey -> state), same as Step 2/3 ------------- */
  const followUpLookup = new Map<string, FollowUpLookup>();
  for (const row of followUpRows as any[]) {
    const key = String(row.alertKey || '');
    if (!key) continue;
    followUpLookup.set(key, {
      status: row.status,
      statusLabel:
        FOLLOW_UP_STATUS_LABEL[row.status as FollowUpStatus] || FOLLOW_UP_STATUS_LABEL.OPEN,
      note: typeof row.note === 'string' ? row.note : '',
      updatedByName: typeof row.updatedByName === 'string' ? row.updatedByName : '',
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    });
  }

  const rules = await loadEffectiveSeverityRules();

  // The faculty block follows the same scope as the student block: for a
  // mentee-scoped mentor only faculty in the mentee departments are counted,
  // so students and faculty can never be scoped differently.
  const facultyInScope = (faculty as any[]).filter(
    (row) => access.scope.kind !== 'MENTEES' || menteeDeptIds.has(deptKey(row.department)),
  );

  const input: AnalyticsInput = {
    now: new Date(),
    departments,
    students,
    faculty: facultyInScope,
    assignments: assignments as any[],
    counselling: counselling as any[],
    meetings: meetings as any[],
    marks: marks as any[],
    records: records as any[],
    followUps: followUpRows as any[],
    growthGoals: growthGoalRows as any[],
    achievements: achievements as any[],
    documents: documents as any[],
    rules: rules.rules,
    followUpLookup,
    filters: validated.filters,
    mentorNames,
    batchNames: batches,
  };

  const scope: AnalyticsScope = {
    ...access.scope,
    departmentName: access.scope.departmentId
      ? departments.find((d) => toIdString(d._id) === access.scope.departmentId)?.name || null
      : null,
  };

  return { ok: true, value: { input, scope } };
}

async function loadBatchNames(students: any[]): Promise<Map<string, string>> {
  const ids = Array.from(
    new Set(students.map((student) => toIdString(student.batch)).filter(Boolean))
  );
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const rows = (await Batch.find({ _id: { $in: ids } }).select('name').lean()) as any[];
  for (const row of rows) names.set(toIdString(row._id) || '', String(row.name || ''));
  return names;
}

/* ==========================================================================
 * GET /api/analytics/overview
 * ========================================================================== */

export async function getAnalyticsOverview(req: AuthRequest, res: Response): Promise<any> {
  const loaded = await loadAnalytics(req);
  if (!loaded.ok) return sendError(res, loaded.message, loaded.status);

  try {
    const result = buildAnalytics(loaded.value.input);
    // `studentRows` exists only to serve the drill-down endpoint; the
    // institution-wide summary never ships a student list.
    const { studentRows: _studentRows, ...summary } = result;
    return sendSuccess(res, { ...summary, scope: loaded.value.scope }, 'Analytics loaded.');
  } catch (error) {
    console.error('getAnalyticsOverview error:', error);
    return sendError(res, 'Failed to build analytics.', 500);
  }
}

/* ==========================================================================
 * GET /api/analytics/students — clickable drill-down
 * ========================================================================== */

function parsePaging(query: Record<string, unknown>): { ok: true; page: number; limit: number } | { ok: false; message: string } {
  const rawPage = query.page === undefined || query.page === '' ? '1' : String(query.page);
  const rawLimit = query.limit === undefined || query.limit === '' ? '20' : String(query.limit);
  if (!/^\d+$/.test(rawPage) || Number(rawPage) < 1) {
    return { ok: false, message: 'page must be a positive whole number.' };
  }
  if (!/^\d+$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 100) {
    return { ok: false, message: 'limit must be a whole number between 1 and 100.' };
  }
  return { ok: true, page: Number(rawPage), limit: Number(rawLimit) };
}

export async function getAnalyticsStudents(req: AuthRequest, res: Response): Promise<any> {
  const rawMetric = req.query.metric === undefined || req.query.metric === '' ? 'students' : String(req.query.metric);
  if (!isAnalyticsDrillKey(rawMetric)) {
    return sendError(
      res,
      `Unknown drill-down "${rawMetric}". Expected one of: ${ANALYTICS_DRILL_KEYS.join(', ')}.`,
      400
    );
  }

  const paging = parsePaging(req.query as Record<string, unknown>);
  if (!paging.ok) return sendError(res, paging.message, 400);

  const search =
    req.query.q === undefined || req.query.q === null ? '' : String(req.query.q).slice(0, 100);

  const loaded = await loadAnalytics(req);
  if (!loaded.ok) return sendError(res, loaded.message, loaded.status);

  try {
    const result = buildAnalytics(loaded.value.input);
    const selection = drillSelection(rawMetric);

    const matched = sortDrillRows(
      result.studentRows.filter(
        (row) => selection.matches(row) && matchesSearch(row, search)
      ),
      selection
    );

    const total = matched.length;
    const pages = Math.max(1, Math.ceil(total / paging.limit));
    const page = Math.min(paging.page, pages);
    const slice = matched.slice((page - 1) * paging.limit, page * paging.limit);

    // Enrich only the visible page — the percentages need each student's own
    // mark rows and must never be averaged across students.
    const marksByStudent = new Map<string, any[]>();
    for (const row of loaded.value.input.marks as any[]) {
      const key = toIdString(row.student);
      if (!key) continue;
      const list = marksByStudent.get(key);
      if (list) list.push(row);
      else marksByStudent.set(key, [row]);
    }

    const students = slice.map((row: AnalyticsStudentRow) => {
      const perf = computeAcademicPerformance(marksByStudent.get(row.id) || []);
      const recorded = perf.summary.internal.recorded > 0 || perf.summary.endSemester.recorded > 0;
      return {
        ...row,
        internalPercentage: recorded ? perf.summary.internal.averagePercentage : null,
        endSemPercentage: recorded ? perf.summary.endSemester.averagePercentage : null,
      };
    });

    return sendSuccess(
      res,
      {
        scope: loaded.value.scope,
        drill: {
          key: selection.key,
          title: selection.title,
          definition: selection.definition,
        },
        filters: result.filters,
        students,
        total,
        page,
        limit: paging.limit,
        pages,
        hasMore: page < pages,
        privacyNote: result.privacyNote,
        generatedAt: result.generatedAt,
      },
      'Analytics detail loaded.'
    );
  } catch (error) {
    console.error('getAnalyticsStudents error:', error);
    return sendError(res, 'Failed to build the analytics detail list.', 500);
  }
}
