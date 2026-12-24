import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import {
  sendUniversalExport,
  type UniversalExportTable,
  UNIVERSAL_EXPORT_FORMATS,
} from '../../utils/universal-export.util.js';
import {
  Student,
  AcademicRecord,
  InternalMark,
  MentorAssignment,
  Faculty,
  SystemSetting,
  EarlyWarningFollowUp,
} from '../../models/index.js';
import {
  FOLLOW_UP_STATUSES,
  FOLLOW_UP_STATUS_LABEL,
  WARNING_TYPES,
  WARNING_TYPE_LABEL,
  isFollowUpStatus,
  type FollowUpStatus,
} from '../../models/EarlyWarningFollowUp.model.js';
import { ROLES } from '../../config/constants.js';
import { buildScopedStudentFilter, loadAccessibleStudent } from '../../utils/access.util.js';
import { buildSubjectPerformance } from '../academic-performance/academic-performance.service.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import {
  DEFAULT_SEVERITY_RULES,
  SEVERITY_LABEL,
  SEVERITY_ORDER,
  SEVERITY_SETTING_KEYS,
  activeArrearAlerts,
  buildStudentGroup,
  compareAlerts,
  compareStudentGroups,
  dedupeAlerts,
  marksDeclineAlerts,
  validateSeverityRules,
  type EarlyWarningAlert,
  type Severity,
  type SeverityRules,
  type StudentWarningGroup,
  type FollowUpLookup,
} from './early-warning.service.js';

/**
 * EARLY WARNING SYSTEM — read-only HTTP surface (+ mentor follow-up)
 * ===========================================================================
 * SCOPE (enforced HERE, on the server, never only in the UI)
 * ---------------------------------------------------------------------------
 *   STUDENT   -> their own record only           (buildScopedStudentFilter)
 *   FACULTY   -> only students with an ACTIVE MentorAssignment to them
 *   HOD       -> only students inside their own department
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (writes are refused by the route)
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED — no attendance condition exists
 * in this surface (see PROJECT_PROGRESS.md).
 *
 * Every number is computed from stored `InternalMark` rows, `AcademicRecord`
 * rows and the student's own arrear declarations. Nothing is fabricated, and a
 * missing component is never treated as a zero.
 */

/* ==========================================================================
 * Small helpers
 * ========================================================================== */

function parsePaging(page: string | undefined, limit: string | undefined, defaultLimit: number) {
  const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
  const rawLimit = parseInt(limit || String(defaultLimit), 10);
  const limitNum = Math.min(200, Math.max(1, Number.isNaN(rawLimit) ? defaultLimit : rawLimit));
  return { pageNum, limitNum };
}

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const label = (value: any): string => (typeof value === 'string' ? value : '');

/* ==========================================================================
 * Severity configuration (transparent defaults + Admin override)
 * ========================================================================== */

interface EffectiveSeverity {
  rules: SeverityRules;
  /** 'default' when no override was stored, 'settings' when an Admin override applied. */
  source: 'default' | 'settings';
  /** Set when a stored override was rejected as incoherent and defaults were kept. */
  warning?: string;
}

/** Read the effective severity rules, layering Admin overrides over the defaults. */
export async function loadEffectiveSeverityRules(): Promise<EffectiveSeverity> {
  const keys = Object.values(SEVERITY_SETTING_KEYS);
  const rows = (await SystemSetting.find({ key: { $in: keys } }).lean()) as any[];
  if (rows.length === 0) return { rules: DEFAULT_SEVERITY_RULES, source: 'default' };

  const map = new Map<string, number>();
  for (const row of rows) {
    const n = Number(row.value);
    if (Number.isFinite(n)) map.set(String(row.key), n);
  }

  const pick = (key: string, fallback: number): number =>
    map.has(key) ? (map.get(key) as number) : fallback;

  const candidate: SeverityRules = {
    marksDecline: {
      highPp: pick(SEVERITY_SETTING_KEYS.marksDeclineHighPp, DEFAULT_SEVERITY_RULES.marksDecline.highPp),
      mediumPp: pick(SEVERITY_SETTING_KEYS.marksDeclineMediumPp, DEFAULT_SEVERITY_RULES.marksDecline.mediumPp),
      minPp: pick(SEVERITY_SETTING_KEYS.marksDeclineMinPp, DEFAULT_SEVERITY_RULES.marksDecline.minPp),
    },
    arrear: {
      highCount: pick(SEVERITY_SETTING_KEYS.arrearHighCount, DEFAULT_SEVERITY_RULES.arrear.highCount),
      mediumCount: pick(SEVERITY_SETTING_KEYS.arrearMediumCount, DEFAULT_SEVERITY_RULES.arrear.mediumCount),
    },
  };

  const validation = validateSeverityRules(candidate);
  if (!validation.ok) {
    return { rules: DEFAULT_SEVERITY_RULES, source: 'default', warning: validation.error };
  }
  return { rules: candidate, source: 'settings' };
}

/* ==========================================================================
 * Scoped data loading
 * ========================================================================== */

interface ScopeDescriptor {
  role: string;
  label: string;
  description: string;
  /** true when the caller may record follow-ups. */
  canManageFollowUp: boolean;
  departmentId: string;
}

/**
 * Resolve the Student filter for the caller's role.
 *
 * PRINCIPAL is handled explicitly here rather than inside the shared
 * `buildScopedStudentFilter` (which intentionally grants a Principal nothing):
 * a Principal keeps the INSTITUTION-WIDE READ visibility they already hold on
 * `/api/admin/overview`, and the write routes refuse them by role.
 */
async function resolveStudentScope(user: NonNullable<AuthRequest['user']>): Promise<{
  filter: Record<string, any>;
  scope: ScopeDescriptor;
}> {
  switch (user.role) {
    case ROLES.ADMIN:
      return {
        filter: {},
        scope: {
          role: 'ADMIN',
          label: 'Institution-wide',
          description: 'Every active student across all departments.',
          canManageFollowUp: true,
          departmentId: '',
        },
      };
    case ROLES.DIRECTOR:
      return {
        filter: {},
        scope: {
          role: 'DIRECTOR',
          label: 'Institution-wide',
          description: 'Every active student across all departments.',
          canManageFollowUp: true,
          departmentId: '',
        },
      };
    case ROLES.PRINCIPAL:
      return {
        filter: {},
        scope: {
          role: 'PRINCIPAL',
          label: 'Institution-wide (read-only)',
          description: 'Every active student across all departments. Follow-up editing is not available.',
          canManageFollowUp: false,
          departmentId: '',
        },
      };
    case ROLES.HOD:
      return {
        filter: await buildScopedStudentFilter(user),
        scope: {
          role: 'HOD',
          label: 'Own department',
          description: 'Students in your own department only.',
          canManageFollowUp: true,
          departmentId: toId(user.departmentId),
        },
      };
    case ROLES.FACULTY:
      return {
        filter: await buildScopedStudentFilter(user),
        scope: {
          role: 'FACULTY',
          label: 'Assigned mentees',
          description: 'Only students with an active mentor assignment to you.',
          canManageFollowUp: true,
          departmentId: '',
        },
      };
    default:
      return {
        filter: await buildScopedStudentFilter(user),
        scope: {
          role: 'STUDENT',
          label: 'Your own record',
          description: 'Only your own stored marks and arrears.',
          canManageFollowUp: false,
          departmentId: '',
        },
      };
  }
}

interface LoadedData {
  students: any[];
  marksByStudent: Map<string, any[]>;
  recordsByStudent: Map<string, any[]>;
  followUpsByStudent: Map<string, Map<string, FollowUpLookup>>;
  mentorNameByStudent: Map<string, { id: string; name: string }>;
}

async function loadScopedData(filter: Record<string, any>): Promise<LoadedData> {
  const students = (await Student.find(filter)
    .select(
      '_id registerNumber fullName department batch section year isActive clearedSubjects arrearHistory'
    )
    .populate('department', 'name code')
    .populate('batch', 'name')
    .lean()) as any[];

  const ids = students.map((s) => s._id);
  const marks = ids.length
    ? ((await InternalMark.find({ student: { $in: ids } }).lean()) as any[])
    : [];
  const records = ids.length
    ? ((await AcademicRecord.find({ student: { $in: ids } }).lean()) as any[])
    : [];
  const followUps = ids.length
    ? ((await EarlyWarningFollowUp.find({ student: { $in: ids } }).lean()) as any[])
    : [];
  const assignments = ids.length
    ? ((await MentorAssignment.find({ student: { $in: ids }, status: 'ACTIVE' }).lean()) as any[])
    : [];

  const mentorIds = Array.from(new Set(assignments.map((a) => toId(a.mentor)).filter(Boolean)));
  const faculties = mentorIds.length
    ? ((await Faculty.find({ _id: { $in: mentorIds } })
        .populate('user', 'fullName')
        .lean()) as any[])
    : [];
  const mentorNameById = new Map<string, string>(
    faculties.map((f) => [toId(f._id), label(f.user?.fullName) || label(f.employeeId)])
  );

  const marksByStudent = new Map<string, any[]>();
  for (const row of marks) {
    const key = toId(row.student);
    if (!marksByStudent.has(key)) marksByStudent.set(key, []);
    marksByStudent.get(key)!.push(row);
  }

  const recordsByStudent = new Map<string, any[]>();
  for (const row of records) {
    const key = toId(row.student);
    if (!recordsByStudent.has(key)) recordsByStudent.set(key, []);
    recordsByStudent.get(key)!.push(row);
  }

  const followUpsByStudent = new Map<string, Map<string, FollowUpLookup>>();
  for (const row of followUps) {
    const key = toId(row.student);
    if (!followUpsByStudent.has(key)) followUpsByStudent.set(key, new Map());
    followUpsByStudent.get(key)!.set(String(row.alertKey), {
      status: row.status,
      statusLabel: FOLLOW_UP_STATUS_LABEL[row.status as FollowUpStatus] || FOLLOW_UP_STATUS_LABEL.OPEN,
      note: label(row.note),
      updatedByName: label(row.updatedByName),
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    });
  }

  const mentorNameByStudent = new Map<string, { id: string; name: string }>();
  for (const a of assignments) {
    const studentId = toId(a.student);
    if (mentorNameByStudent.has(studentId)) continue;
    const mentorId = toId(a.mentor);
    mentorNameByStudent.set(studentId, { id: mentorId, name: mentorNameById.get(mentorId) || '' });
  }

  return { students, marksByStudent, recordsByStudent, followUpsByStudent, mentorNameByStudent };
}

/** Compute the full (unfiltered) alert set for one student. */
/**
 * Assemble the full, deduplicated, sorted alert list for ONE student.
 *
 * Exported for reuse by the Step 11 AI Mentor Copilot, which must explain the
 * EXACT same alerts (same rules source, same engine) as the Early Warning
 * screen — one engine, no second implementation drifting apart.
 */
export function computeStudentAlerts(
  student: any,
  marks: any[],
  records: any[],
  followUps: Map<string, FollowUpLookup>,
  rules: SeverityRules
): EarlyWarningAlert[] {
  const studentId = toId(student._id);
  return dedupeAlerts([
    ...marksDeclineAlerts(studentId, marks as any, rules, followUps),
    ...activeArrearAlerts(
      studentId,
      {
        semesters: records,
        clearedSubjects: student.clearedSubjects || [],
        arrearHistory: student.arrearHistory || [],
      },
      rules,
      followUps
    ),
  ]);
}

/* ==========================================================================
 * Data availability — WHY there may be no warnings
 * ========================================================================== */

/**
 * A transparent count of the source records that exist for the in-scope
 * students. It lets a caller — above all a student looking at their OWN record
 * — tell "no warnings because nothing is recorded yet" apart from "no warnings
 * because the recorded data is clean".
 *
 * It only counts PRESENCE; it never converts a missing IA1/IA2 into a zero and
 * never treats a missing arrear as cleared. Comparability reuses the Step-1
 * engine (`buildSubjectPerformance(...).ia1/ia2.recorded`) so this signal can
 * never drift from the rule the alert engine itself uses.
 */
interface DataAvailability {
  studentsInScope: number;
  studentsWithMarks: number;
  studentsWithoutMarks: number;
  /** Subject rows with BOTH IA1 and IA2 recorded (eligible for a decline check). */
  comparableAssessments: number;
  /** Subject rows missing IA1 and/or IA2 (never comparable, never a zero). */
  incompleteAssessments: number;
  academicRecords: number;
  /** AcademicRecord rows that carry at least one arrear subject entry. */
  arrearDeclarations: number;
}

function computeDataAvailability(data: LoadedData): DataAvailability {
  let studentsWithMarks = 0;
  let studentsWithoutMarks = 0;
  let comparableAssessments = 0;
  let incompleteAssessments = 0;
  let academicRecords = 0;
  let arrearDeclarations = 0;

  for (const student of data.students) {
    const id = toId(student._id);
    const marks = data.marksByStudent.get(id) || [];
    const records = data.recordsByStudent.get(id) || [];

    if (marks.length > 0) studentsWithMarks += 1;
    else studentsWithoutMarks += 1;

    for (const row of marks) {
      const perf = buildSubjectPerformance(row);
      if (perf.ia1.recorded && perf.ia2.recorded) comparableAssessments += 1;
      else incompleteAssessments += 1;
    }

    academicRecords += records.length;
    for (const record of records) {
      const details = Array.isArray(record?.arrearSubjectDetails) ? record.arrearSubjectDetails : [];
      if (details.length > 0) arrearDeclarations += 1;
    }
  }

  return {
    studentsInScope: data.students.length,
    studentsWithMarks,
    studentsWithoutMarks,
    comparableAssessments,
    incompleteAssessments,
    academicRecords,
    arrearDeclarations,
  };
}

/* ==========================================================================
 * GET /api/early-warning/alerts
 * ========================================================================== */

export async function getEarlyWarningAlerts(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const q = req.query as Record<string, string>;
    const { pageNum, limitNum } = parsePaging(q.page, q.limit, 25);
    const search = (q.search || '').trim().toLowerCase();
    const departmentFilter = (q.departmentId || '').trim();
    const batchFilter = (q.batchId || '').trim();
    const sectionFilter = (q.section || '').trim().toUpperCase();
    const typeFilter = (q.warningType || '').trim();
    const severityFilter = (q.severity || '').trim();
    const statusFilter = (q.status || '').trim();

    if (typeFilter && !(WARNING_TYPES as readonly string[]).includes(typeFilter)) {
      return sendError(res, `warningType must be one of: ${WARNING_TYPES.join(', ')}.`, 400);
    }
    if (severityFilter && !(SEVERITY_ORDER as readonly string[]).includes(severityFilter)) {
      return sendError(res, `severity must be one of: ${SEVERITY_ORDER.join(', ')}.`, 400);
    }
    if (statusFilter && !isFollowUpStatus(statusFilter)) {
      return sendError(res, `status must be one of: ${FOLLOW_UP_STATUSES.join(', ')}.`, 400);
    }

    const { filter, scope } = await resolveStudentScope(user);
    // Only ACTIVE students are scanned for staff views (matching the existing
    // "Active Arrears" card). A student always sees their own record.
    const scanFilter: Record<string, any> = { ...filter };
    if (scope.role !== 'STUDENT') scanFilter.isActive = true;

    const { rules, source, warning } = await loadEffectiveSeverityRules();
    const data = await loadScopedData(scanFilter);

    // ---- filter options (derived from the in-scope student set) -------------
    const departmentOptions = new Map<string, { id: string; name: string; code: string }>();
    const batchOptions = new Map<string, { id: string; name: string }>();
    const sectionOptions = new Set<string>();
    for (const s of data.students) {
      const dept: any = s.department || {};
      const deptId = toId(dept) || toId(s.department);
      if (deptId) {
        departmentOptions.set(deptId, {
          id: deptId,
          name: label(dept.name),
          code: label(dept.code),
        });
      }
      const batch: any = s.batch || {};
      const batchId = toId(batch) || toId(s.batch);
      if (batchId) batchOptions.set(batchId, { id: batchId, name: label(batch.name) });
      if (s.section) sectionOptions.add(String(s.section));
    }

    // ---- build student groups ----------------------------------------------
    const groups: StudentWarningGroup[] = [];
    let allWarningsForFilteredStudents: EarlyWarningAlert[] = [];

    for (const student of data.students) {
      const studentId = toId(student._id);
      const alerts = computeStudentAlerts(
        student,
        data.marksByStudent.get(studentId) || [],
        data.recordsByStudent.get(studentId) || [],
        data.followUpsByStudent.get(studentId) || new Map(),
        rules
      );
      if (alerts.length === 0) continue;

      const dept: any = student.department || {};
      const batch: any = student.batch || {};
      const departmentId = toId(dept) || toId(student.department);
      const batchId = toId(batch) || toId(student.batch);

      // Display filters (do not change the student's true condition set).
      let display = alerts
        .filter((a) => {
          if (typeFilter && a.type !== typeFilter) return false;
          if (severityFilter && a.severity !== severityFilter) return false;
          if (statusFilter && a.status !== statusFilter) return false;
          return true;
        })
        .sort(compareAlerts);

      if (display.length === 0) continue;

      if (departmentFilter && departmentId !== departmentFilter) continue;
      if (batchFilter && batchId !== batchFilter) continue;
      if (sectionFilter && String(student.section || '').toUpperCase() !== sectionFilter) continue;

      if (search) {
        // A student-identity match shows ALL of that student's warnings; a
        // subject-only match narrows to the matching warnings.
        const identity = `${label(student.fullName)} ${label(student.registerNumber)}`.toLowerCase();
        if (!identity.includes(search)) {
          const subjectMatches = display.filter((a) =>
            `${a.subjectCode} ${a.subjectName}`.toLowerCase().includes(search)
          );
          if (subjectMatches.length === 0) continue;
          display = subjectMatches;
        }
      }

      const mentor = data.mentorNameByStudent.get(studentId);
      const group = buildStudentGroup(
        {
          studentId,
          registerNumber: label(student.registerNumber),
          fullName: label(student.fullName),
          departmentId,
          departmentName: label(dept.name),
          departmentCode: label(dept.code),
          batchId,
          batchName: label(batch.name),
          section: label(student.section),
          year: typeof student.year === 'number' ? student.year : null,
          mentorId: mentor?.id || '',
          mentorName: mentor?.name || '',
        },
        alerts,
        display
      );
      groups.push(group);
      allWarningsForFilteredStudents = allWarningsForFilteredStudents.concat(display);
    }

    groups.sort(compareStudentGroups);

    // ---- summary (over the full filtered set, before pagination) ------------
    const countBy = <T extends string>(values: T[]): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const v of values) out[v] = (out[v] || 0) + 1;
      return out;
    };
    const byTypeRaw = countBy(allWarningsForFilteredStudents.map((a) => a.type));
    const bySeverityRaw = countBy(allWarningsForFilteredStudents.map((a) => a.severity));
    const byStatusRaw = countBy(allWarningsForFilteredStudents.map((a) => a.status));

    const summary = {
      totalStudents: groups.length,
      totalWarnings: allWarningsForFilteredStudents.length,
      multiConditionStudents: groups.filter((g) => g.hasMultipleConditions).length,
      byType: {
        MARKS_DECLINE: byTypeRaw.MARKS_DECLINE || 0,
        ACTIVE_ARREAR: byTypeRaw.ACTIVE_ARREAR || 0,
      },
      bySeverity: {
        HIGH: bySeverityRaw.HIGH || 0,
        MEDIUM: bySeverityRaw.MEDIUM || 0,
        LOW: bySeverityRaw.LOW || 0,
      },
      byStatus: {
        OPEN: byStatusRaw.OPEN || 0,
        ACKNOWLEDGED: byStatusRaw.ACKNOWLEDGED || 0,
        IN_PROGRESS: byStatusRaw.IN_PROGRESS || 0,
        RESOLVED: byStatusRaw.RESOLVED || 0,
        DISMISSED: byStatusRaw.DISMISSED || 0,
      },
    };

    // ---- paginate students --------------------------------------------------
    const total = groups.length;
    const pages = Math.max(1, Math.ceil(total / limitNum));
    const start = (pageNum - 1) * limitNum;
    const pageGroups = groups.slice(start, start + limitNum);

    return sendSuccess(res, {
      scope,
      dataAvailability: computeDataAvailability(data),
      severityRules: {
        effective: rules,
        defaults: DEFAULT_SEVERITY_RULES,
        source,
        warning,
        keys: SEVERITY_SETTING_KEYS,
        note:
          'Severity is a transparent band table, not a risk score. A marks decline is banded by ' +
          'the normalised IA1→IA2 drop in percentage points; an arrear alert is banded by the ' +
          "student's total active-arrear count. Priorities order students by multiple verified " +
          'conditions, then highest severity — never by a hidden numeric score.',
      },
      filters: {
        departments: Array.from(departmentOptions.values()).sort((a, b) =>
          (a.name || a.code).localeCompare(b.name || b.code)
        ),
        batches: Array.from(batchOptions.values()).sort((a, b) => a.name.localeCompare(b.name)),
        sections: Array.from(sectionOptions).sort(),
        warningTypes: WARNING_TYPES.map((t) => ({ value: t, label: WARNING_TYPE_LABEL[t] })),
        severities: SEVERITY_ORDER.map((s) => ({ value: s, label: SEVERITY_LABEL[s] })),
        statuses: FOLLOW_UP_STATUSES.map((s) => ({ value: s, label: FOLLOW_UP_STATUS_LABEL[s] })),
      },
      summary,
      students: pageGroups,
      pagination: { page: pageNum, limit: limitNum, total, pages, hasMore: pageNum < pages },
      appliedFilters: {
        search: q.search || '',
        departmentId: departmentFilter,
        batchId: batchFilter,
        section: q.section || '',
        warningType: typeFilter,
        severity: severityFilter,
        status: statusFilter,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getEarlyWarningAlerts error:', err);
    return sendError(res, 'Failed to compute early-warning alerts.', 500);
  }
}

/* ==========================================================================
 * GET /api/early-warning/export
 * Universal 3-format export (xlsx, csv, pdf) for Slow Learner alerts.
 * Server-scoped to caller's access role and respects active query filters.
 * ========================================================================== */

export async function exportEarlyWarningAlerts(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const q = req.query as Record<string, string>;
    const format = String(q.format || 'xlsx').trim().toLowerCase();
    if (!(UNIVERSAL_EXPORT_FORMATS as readonly string[]).includes(format)) {
      return sendError(res, `format must be one of: ${UNIVERSAL_EXPORT_FORMATS.join(', ')}.`, 400);
    }

    const search = (q.search || '').trim().toLowerCase();
    const departmentFilter = (q.departmentId || '').trim();
    const batchFilter = (q.batchId || '').trim();
    const sectionFilter = (q.section || '').trim().toUpperCase();
    const typeFilter = (q.warningType || '').trim();
    const severityFilter = (q.severity || '').trim();
    const statusFilter = (q.status || '').trim();

    if (typeFilter && !(WARNING_TYPES as readonly string[]).includes(typeFilter)) {
      return sendError(res, `warningType must be one of: ${WARNING_TYPES.join(', ')}.`, 400);
    }
    if (severityFilter && !(SEVERITY_ORDER as readonly string[]).includes(severityFilter)) {
      return sendError(res, `severity must be one of: ${SEVERITY_ORDER.join(', ')}.`, 400);
    }
    if (statusFilter && !isFollowUpStatus(statusFilter)) {
      return sendError(res, `status must be one of: ${FOLLOW_UP_STATUSES.join(', ')}.`, 400);
    }

    const { filter, scope } = await resolveStudentScope(user);
    const scanFilter: Record<string, any> = { ...filter };
    if (scope.role !== 'STUDENT') scanFilter.isActive = true;

    const { rules } = await loadEffectiveSeverityRules();
    const data = await loadScopedData(scanFilter);

    const rows: Array<Array<string | number | boolean | null | undefined>> = [];

    for (const student of data.students) {
      const studentId = toId(student._id);
      const alerts = computeStudentAlerts(
        student,
        data.marksByStudent.get(studentId) || [],
        data.recordsByStudent.get(studentId) || [],
        data.followUpsByStudent.get(studentId) || new Map(),
        rules
      );
      if (alerts.length === 0) continue;

      const dept: any = student.department || {};
      const batch: any = student.batch || {};
      const departmentId = toId(dept) || toId(student.department);
      const batchId = toId(batch) || toId(student.batch);

      let display = alerts
        .filter((a) => {
          if (typeFilter && a.type !== typeFilter) return false;
          if (severityFilter && a.severity !== severityFilter) return false;
          if (statusFilter && a.status !== statusFilter) return false;
          return true;
        })
        .sort(compareAlerts);

      if (display.length === 0) continue;
      if (departmentFilter && departmentId !== departmentFilter) continue;
      if (batchFilter && batchId !== batchFilter) continue;
      if (sectionFilter && String(student.section || '').toUpperCase() !== sectionFilter) continue;

      if (search) {
        const identity = `${label(student.fullName)} ${label(student.registerNumber)}`.toLowerCase();
        if (!identity.includes(search)) {
          const subjectMatches = display.filter((a) =>
            `${a.subjectCode} ${a.subjectName}`.toLowerCase().includes(search)
          );
          if (subjectMatches.length === 0) continue;
          display = subjectMatches;
        }
      }

      const mentor = data.mentorNameByStudent.get(studentId);
      const mentorName = mentor?.name || 'Unassigned';

      for (const a of display) {
        const followUp = data.followUpsByStudent.get(studentId)?.get(a.alertKey);
        rows.push([
          label(student.registerNumber),
          label(student.fullName),
          label(dept.code) || label(dept.name),
          student.year ? `Year ${student.year}` : label(batch.name) || 'N/A',
          label(student.section) || 'N/A',
          mentorName,
          a.typeLabel,
          a.severityLabel,
          a.subjectCode || 'N/A',
          a.subjectName || 'N/A',
          a.semester ? `Semester ${a.semester}` : 'N/A',
          a.evidence || a.severityReason || 'N/A',
          a.statusLabel,
          followUp?.note || '',
        ]);
      }
    }

    const headers = [
      'Register Number',
      'Student Name',
      'Department',
      'Year / Batch',
      'Section',
      'Mentor',
      'Category',
      'Severity',
      'Subject Code',
      'Subject Name',
      'Semester',
      'Metrics & Evidence',
      'Follow-Up Status',
      'Latest Action Note',
    ];

    const table: UniversalExportTable = {
      title: 'Slow Learner & Academic Early Warning Report',
      subtitle: 'Comprehensive audit of identified academic indicators, severity, and mentor follow-up',
      scopeLabel: scope.label || 'Scope',
      scopeDescription: `${rows.length} alert condition(s) across in-scope students`,
      columns: headers,
      rows,
      orientation: 'landscape',
    };

    return await sendUniversalExport(res, table, format as any, 'Slow_Learners_Report');
  } catch (err: any) {
    console.error('exportEarlyWarningAlerts error:', err);
    return sendError(res, 'Failed to export slow learner alerts.', 500);
  }
}

/* ==========================================================================
 * POST /api/early-warning/follow-ups
 * ========================================================================== */

/**
 * Record a follow-up status + note against ONE alert.
 *
 * Authorisation is enforced twice over:
 *   1. route-level `authorize(ADMIN, HOD, FACULTY)`,
 *   2. `loadAccessibleStudent` — the SAME central check every other student-
 *      scoped surface uses, so a mentor may only touch their own mentees and a
 *      HOD only their own department.
 *
 * The alert must ALSO currently exist in the caller's computed alert set, so a
 * follow-up cannot be attached to a fabricated or out-of-scope key.
 */
export async function updateEarlyWarningFollowUp(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const { alertKey, status, note } = (req.body || {}) as {
      alertKey?: string;
      status?: string;
      note?: string;
    };

    if (!alertKey || typeof alertKey !== 'string') {
      return sendError(res, 'alertKey is required.', 400);
    }
    if (!isFollowUpStatus(status)) {
      return sendError(res, `status must be one of: ${FOLLOW_UP_STATUSES.join(', ')}.`, 400);
    }
    const trimmedNote = typeof note === 'string' ? note.trim() : '';
    if (trimmedNote.length > 1000) {
      return sendError(res, 'note must be at most 1000 characters.', 400);
    }

    const parts = alertKey.split('::');
    if (parts.length < 4) {
      return sendError(res, 'alertKey is malformed.', 400);
    }
    const studentId = parts[0];

    const { student, decision } = await loadAccessibleStudent(user, studentId);
    if (!student) return sendError(res, decision.message, decision.status);

    // Confirm the alert genuinely exists for this student right now.
    const marks = (await InternalMark.find({ student: student._id }).lean()) as any[];
    const records = (await AcademicRecord.find({ student: student._id }).lean()) as any[];
    const followUps = (await EarlyWarningFollowUp.find({ student: student._id }).lean()) as any[];
    const lookup = new Map<string, FollowUpLookup>();
    for (const row of followUps) {
      lookup.set(String(row.alertKey), {
        status: row.status,
        statusLabel: FOLLOW_UP_STATUS_LABEL[row.status as FollowUpStatus] || FOLLOW_UP_STATUS_LABEL.OPEN,
        note: label(row.note),
        updatedByName: label(row.updatedByName),
        updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
      });
    }
    const { rules } = await loadEffectiveSeverityRules();
    const alerts = computeStudentAlerts(student, marks, records, lookup, rules);
    const target = alerts.find((a) => a.alertKey === alertKey);
    if (!target) {
      return sendError(
        res,
        'That alert is not currently active for this student in your scope.',
        404
      );
    }

    const saved = (await EarlyWarningFollowUp.findOneAndUpdate(
      { alertKey },
      {
        $set: {
          alertKey,
          student: student._id,
          warningType: target.type,
          subjectCode: target.subjectCode,
          assessmentPeriod: target.assessmentPeriod,
          status,
          note: trimmedNote,
          updatedBy: user.id,
          updatedByName: user.fullName || user.username || '',
          // The local store's upsert path stamps `createdAt` but not
          // `updatedAt` on INSERT, so it is set explicitly here (an update
          // re-stamps it immediately afterwards). This keeps the follow-up's
          // "last updated" detail truthful on the very first save.
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    )) as any;

    logAudit({
      userId: user.id,
      action: 'EARLY_WARNING_FOLLOW_UP',
      entity: 'EarlyWarningFollowUp',
      entityId: toId(saved?._id),
      details: {
        alertKey,
        student: toId(student._id),
        warningType: target.type,
        status,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        followUp: {
          alertKey,
          status: saved?.status ?? status,
          statusLabel: FOLLOW_UP_STATUS_LABEL[(saved?.status ?? status) as FollowUpStatus],
          note: label(saved?.note),
          updatedByName: label(saved?.updatedByName),
          updatedAt: saved?.updatedAt ? new Date(saved.updatedAt).toISOString() : null,
        },
      },
      'Follow-up saved.'
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid follow-up record.', 400);
    }
    console.error('updateEarlyWarningFollowUp error:', err);
    return sendError(res, 'Failed to save the follow-up.', 500);
  }
}

/* ==========================================================================
 * GET/PUT /api/early-warning/settings  (ADMIN)
 * ========================================================================== */

export async function getEarlyWarningSettings(req: AuthRequest, res: Response) {
  try {
    const { rules, source, warning } = await loadEffectiveSeverityRules();
    return sendSuccess(res, {
      effective: rules,
      defaults: DEFAULT_SEVERITY_RULES,
      source,
      warning,
      keys: SEVERITY_SETTING_KEYS,
    });
  } catch (err: any) {
    console.error('getEarlyWarningSettings error:', err);
    return sendError(res, 'Failed to read early-warning settings.', 500);
  }
}

export async function updateEarlyWarningSettings(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const body = (req.body || {}) as Partial<SeverityRules>;
    const candidate: SeverityRules = {
      marksDecline: {
        highPp: Number(body?.marksDecline?.highPp),
        mediumPp: Number(body?.marksDecline?.mediumPp),
        minPp: Number(body?.marksDecline?.minPp),
      },
      arrear: {
        highCount: Number(body?.arrear?.highCount),
        mediumCount: Number(body?.arrear?.mediumCount),
      },
    };

    const validation = validateSeverityRules(candidate);
    if (!validation.ok) return sendError(res, validation.error || 'Invalid severity rules.', 400);

    const entries: Array<[string, number, string]> = [
      [SEVERITY_SETTING_KEYS.marksDeclineHighPp, candidate.marksDecline.highPp, 'Marks decline HIGH threshold (percentage points)'],
      [SEVERITY_SETTING_KEYS.marksDeclineMediumPp, candidate.marksDecline.mediumPp, 'Marks decline MEDIUM threshold (percentage points)'],
      [SEVERITY_SETTING_KEYS.marksDeclineMinPp, candidate.marksDecline.minPp, 'Marks decline minimum alert floor (percentage points)'],
      [SEVERITY_SETTING_KEYS.arrearHighCount, candidate.arrear.highCount, 'Active-arrear HIGH threshold (count)'],
      [SEVERITY_SETTING_KEYS.arrearMediumCount, candidate.arrear.mediumCount, 'Active-arrear MEDIUM threshold (count)'],
    ];

    for (const [key, value, description] of entries) {
      await SystemSetting.findOneAndUpdate(
        { key },
        { $set: { key, value: String(value), description, updatedBy: user.id } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    logAudit({
      userId: user.id,
      action: 'EARLY_WARNING_SETTINGS_UPDATE',
      entity: 'SystemSetting',
      entityId: 'early_warning_severity_rules',
      details: candidate as any,
      req,
    });

    const { rules, source, warning } = await loadEffectiveSeverityRules();
    return sendSuccess(
      res,
      { effective: rules, defaults: DEFAULT_SEVERITY_RULES, source, warning, keys: SEVERITY_SETTING_KEYS },
      'Severity rules updated.'
    );
  } catch (err: any) {
    console.error('updateEarlyWarningSettings error:', err);
    return sendError(res, 'Failed to update early-warning settings.', 500);
  }
}
