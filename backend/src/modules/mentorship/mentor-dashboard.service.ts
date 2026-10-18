import {
  ACTIVE_FOLLOW_UP_STATUSES,
  FOLLOW_UP_STATUSES,
  FOLLOW_UP_STATUS_LABEL,
  WARNING_TYPE_LABEL,
  type FollowUpStatus,
  type WarningType,
} from '../../models/EarlyWarningFollowUp.model.js';
import {
  activeArrearAlerts,
  compareAlerts,
  dedupeAlerts,
  marksDeclineAlerts,
  type EarlyWarningAlert,
  type FollowUpLookup,
  type Severity,
  type SeverityRules,
} from '../early-warning/early-warning.service.js';
import {
  computeAcademicPerformance,
  type AcademicPerformance,
  type SubjectPerformance,
} from '../academic-performance/academic-performance.service.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';

/**
 * SMART MENTOR DASHBOARD — pure aggregation
 * ===========================================================================
 * This module computes every number the mentor dashboard shows, from records
 * that were ALREADY authorised by the controller. It is deliberately pure: no
 * database access, no Express, no request object. That keeps it unit-testable
 * and — more importantly — guarantees the dashboard can never disagree with the
 * numbers produced by Step 1 (academic performance) and Step 2 (early warning),
 * because it calls the SAME engines rather than re-deriving anything.
 *
 * It never invents a number:
 *   - a student with no stored marks reports `hasMarks: false` and null
 *     averages (never a zero),
 *   - a warning exists only when Step 2 verified a marks decline or an active
 *     arrear,
 *   - the warning status (OPEN/RESOLVED/…) is kept strictly separate from the
 *     counselling record count and the mentor follow-up note.
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED and are not represented here.
 */

export interface MentorAcademicSummary {
  hasMarks: boolean;
  subjectsRecorded: number;
  semesters: number[];
  /** Mean IA1% over recorded IA1s only. */
  ia1AveragePercentage: number | null;
  /** Mean IA2% over recorded IA2s only. */
  ia2AveragePercentage: number | null;
  /** Mean IA1%+IA2% over recorded internal components only. */
  internalAveragePercentage: number | null;
  /** Mean End Semester% over recorded end-sems only. */
  endSemAveragePercentage: number | null;
  /** Subjects whose IA1→IA2 move was a verified improvement. */
  improvedSubjects: number;
  /** Subjects whose IA1→IA2 move was a verified decline. */
  declinedSubjects: number;
  unchangedSubjects: number;
  /** Subject rows with an IA1 and/or IA2 missing (never counted as a zero). */
  insufficientSubjects: number;
  /** Recorded internal components (IA1/IA2) that are missing across all subjects. */
  missingInternalComponents: number;
}

export interface MentorWarningSummary {
  total: number;
  marksDecline: number;
  activeArrear: number;
  /** Null when the student has no warning. */
  highestSeverity: Severity | null;
  types: WarningType[];
  /** Warnings whose follow-up status is still OPEN/ACKNOWLEDGED/IN_PROGRESS. */
  pendingFollowUps: number;
  byStatus: Record<FollowUpStatus, number>;
}

export interface MentorCounsellingSummary {
  count: number;
  lastDate: string | null;
  lastCategories: string[];
  lastMentorName: string;
  lastRecordKind: string;
}

export interface MentorFollowUpSummary {
  alertKey: string;
  status: FollowUpStatus;
  statusLabel: string;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
  /** The warning this follow-up belongs to, for quick context. */
  warningType: WarningType;
  subjectCode: string;
  subjectName: string;
  periodLabel: string;
}

export interface MentorMenteeRow {
  studentId: string;
  registerNumber: string;
  fullName: string;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  batchId: string;
  batchName: string;
  section: string;
  year: number | null;
  isActive: boolean;

  academic: MentorAcademicSummary;
  warnings: MentorWarningSummary;
  /** The most urgent warning's follow-up state, or null when there are none. */
  followUp: MentorFollowUpSummary | null;
  counselling: MentorCounsellingSummary;

  activeArrears: number;
  totalArrears: number;
}

export interface MentorDashboardAcademicOverview {
  studentsWithMarks: number;
  studentsWithoutMarks: number;
  subjectsAnalyzed: number;
  averageInternalPercentage: number | null;
  averageEndSemPercentage: number | null;
  studentsWithDecline: number;
  studentsWithImprovement: number;
  recordedInternalComponents: number;
  missingInternalComponents: number;
}

export interface MentorDashboardCounsellingOverview {
  totalSessions: number;
  sessionsLast30Days: number;
  studentsWithSessions: number;
  studentsWithoutSessions: number;
  recent: MentorRecentCounselling[];
}

export interface MentorRecentCounselling {
  id: string;
  studentId: string;
  registerNumber: string;
  fullName: string;
  date: string;
  categories: string[];
  mentorName: string;
  recordKind: string;
}

export interface MentorDashboardScope {
  role: 'FACULTY';
  label: string;
  description: string;
  canManageFollowUp: true;
  mentorId: string;
  mentorName: string;
  departmentName: string;
}

export interface MentorDashboard {
  scope: MentorDashboardScope;
  totals: {
    mentees: number;
    activeMentees: number;
    /** Mentees with a verified warning (marks decline and/or active arrear). */
    menteesAtRisk: number;
    menteesWithoutWarnings: number;
  };
  academic: MentorDashboardAcademicOverview;
  warnings: {
    totalWarnings: number;
    studentsAtRisk: number;
    multiConditionStudents: number;
    pendingFollowUps: number;
    byType: Record<WarningType, number>;
    bySeverity: Record<Severity, number>;
    byStatus: Record<FollowUpStatus, number>;
  };
  counselling: MentorDashboardCounsellingOverview;
  mentees: MentorMenteeRow[];
  generatedAt: string;
}

/** Everything the controller loads for ONE mentee, already authorised. */
export interface MentorMenteeInput {
  student: any;
  marks: any[];
  records: any[];
  followUps: Map<string, FollowUpLookup>;
  counselling: any[];
}

export interface BuildMentorDashboardInput {
  mentorId: string;
  mentorName: string;
  departmentName: string;
  mentees: MentorMenteeInput[];
  rules: SeverityRules;
  /** How many recent counselling rows to include (default 8). */
  recentCounsellingLimit?: number;
  /** Injectable clock for deterministic tests. */
  now?: Date;
}

/* -------------------------------------------------------------------------- */

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const text = (value: any): string => (typeof value === 'string' ? value : '');

function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function meanOf(values: (number | null | undefined)[]): number | null {
  const usable = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (usable.length === 0) return null;
  return round1(usable.reduce((sum, v) => sum + v, 0) / usable.length);
}

const EMPTY_STATUS_COUNTS = (): Record<FollowUpStatus, number> => ({
  OPEN: 0,
  ACKNOWLEDGED: 0,
  IN_PROGRESS: 0,
  RESOLVED: 0,
  DISMISSED: 0,
});

/* ==========================================================================
 * Per-mentee computation
 * ========================================================================== */

/** The two independently-verified Step-2 conditions for one mentee. */
export function computeMenteeAlerts(
  studentId: string,
  input: MentorMenteeInput,
  rules: SeverityRules
): EarlyWarningAlert[] {
  const clearedSubjects = input.student?.clearedSubjects || [];
  const arrearHistory = input.student?.arrearHistory || [];
  return dedupeAlerts([
    ...marksDeclineAlerts(studentId, input.marks as any, rules, input.followUps),
    ...activeArrearAlerts(
      studentId,
      { semesters: input.records, clearedSubjects, arrearHistory },
      rules,
      input.followUps
    ),
  ]);
}

/**
 * Summarise a Step-1 `AcademicPerformance` WITHOUT treating a missing mark as a
 * zero: every average is taken over RECORDED components only, and incompleteness
 * is reported separately.
 */
export function summariseAcademic(perf: AcademicPerformance): MentorAcademicSummary {
  const counts = (predicate: (s: SubjectPerformance) => boolean) =>
    perf.subjects.filter(predicate).length;

  const ia1List = perf.subjects.map((s) => s.ia1.percentage);
  const ia2List = perf.subjects.map((s) => s.ia2.percentage);
  const endSemList = perf.subjects.map((s) => s.endSem.percentage);

  return {
    hasMarks: perf.subjects.length > 0,
    subjectsRecorded: perf.summary.totalSubjects,
    semesters: perf.summary.semesters,
    ia1AveragePercentage: meanOf(ia1List),
    ia2AveragePercentage: meanOf(ia2List),
    internalAveragePercentage: perf.summary.internal.averagePercentage,
    endSemAveragePercentage: perf.summary.endSemester.averagePercentage,
    improvedSubjects: counts((s) => s.comparisons[0]?.direction === 'IMPROVED'),
    declinedSubjects: counts((s) => s.comparisons[0]?.direction === 'DECLINED'),
    unchangedSubjects: counts((s) => s.comparisons[0]?.direction === 'UNCHANGED'),
    insufficientSubjects: counts((s) => s.comparisons[0]?.direction === 'INSUFFICIENT_DATA'),
    missingInternalComponents: perf.summary.internal.missing,
  };
}

export function summariseWarnings(alerts: EarlyWarningAlert[]): MentorWarningSummary {
  const byStatus = EMPTY_STATUS_COUNTS();
  let marksDecline = 0;
  let activeArrear = 0;
  let highestSeverity: Severity | null = null;

  const rank: Record<Severity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  const types = new Set<WarningType>();

  for (const alert of alerts) {
    if (alert.type === 'MARKS_DECLINE') marksDecline += 1;
    else activeArrear += 1;
    types.add(alert.type);
    byStatus[alert.status] = (byStatus[alert.status] || 0) + 1;
    if (highestSeverity === null || rank[alert.severity] > rank[highestSeverity]) {
      highestSeverity = alert.severity;
    }
  }

  const pendingFollowUps = alerts.filter((a) =>
    (ACTIVE_FOLLOW_UP_STATUSES as readonly FollowUpStatus[]).includes(a.status)
  ).length;

  return {
    total: alerts.length,
    marksDecline,
    activeArrear,
    highestSeverity,
    types: Array.from(types),
    pendingFollowUps,
    byStatus,
  };
}

function summariseCounselling(rows: any[]): MentorCounsellingSummary {
  if (rows.length === 0) {
    return {
      count: 0,
      lastDate: null,
      lastCategories: [],
      lastMentorName: '',
      lastRecordKind: '',
    };
  }

  // Newest first: sessionDate/date are 'YYYY-MM-DD', so a lexicographic max is
  // chronological; ties fall back to createdAt (ISO) and then the id.
  const sorted = [...rows].sort((a, b) => {
    const da = String(a.sessionDate || a.date || '');
    const db = String(b.sessionDate || b.date || '');
    if (da !== db) return db.localeCompare(da);
    const ca = a.createdAt ? new Date(a.createdAt).toISOString() : '';
    const cb = b.createdAt ? new Date(b.createdAt).toISOString() : '';
    return cb.localeCompare(ca);
  });
  const latest = sorted[0];
  const mentor: any = latest.mentor || latest.mentorId || {};
  const mentorUser: any = mentor.user || {};

  return {
    count: rows.length,
    lastDate: String(latest.sessionDate || latest.date || '') || null,
    lastCategories: Array.isArray(latest.categories)
      ? latest.categories.map((c: any) => String(c))
      : latest.category
        ? [String(latest.category)]
        : [],
    lastMentorName: text(mentorUser.fullName) || text(mentor.fullName),
    lastRecordKind: text(latest.recordKind) || 'INDIVIDUAL',
  };
}

/** Build one directory row for a mentee. */
export function buildMenteeRow(input: MentorMenteeInput, rules: SeverityRules): MentorMenteeRow {
  const { student } = input;
  const studentId = toId(student._id);

  const perf = computeAcademicPerformance(input.marks);
  const alerts = computeMenteeAlerts(studentId, input, rules).sort(compareAlerts);

  const arrearStats = calculateArrearStatistics(
    input.records,
    student.clearedSubjects || [],
    student.arrearHistory || []
  );

  const department = student.department || {};
  const batch = student.batch || {};

  const primary = alerts[0];

  return {
    studentId,
    registerNumber: text(student.registerNumber),
    fullName: text(student.fullName),
    departmentId: toId(department) || toId(student.department),
    departmentName: text(department.name),
    departmentCode: text(department.code),
    batchId: toId(batch) || toId(student.batch),
    batchName: text(batch.name),
    section: text(student.section),
    year: typeof student.year === 'number' ? student.year : null,
    isActive: student.isActive !== false,

    academic: summariseAcademic(perf),
    warnings: summariseWarnings(alerts),
    followUp: primary
      ? {
          alertKey: primary.alertKey,
          status: primary.status,
          statusLabel: primary.statusLabel,
          note: primary.note,
          updatedByName: primary.updatedByName,
          updatedAt: primary.updatedAt,
          warningType: primary.type,
          subjectCode: primary.subjectCode,
          subjectName: primary.subjectName,
          periodLabel: primary.periodLabel,
        }
      : null,
    counselling: summariseCounselling(input.counselling),

    activeArrears: arrearStats.activeArrearsCount,
    totalArrears: arrearStats.activeArrearsCount,
  };
}

/* ==========================================================================
 * Whole-dashboard aggregation
 * ========================================================================== */

export function buildMentorDashboard(input: BuildMentorDashboardInput): MentorDashboard {
  const now = input.now ?? new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const rows = input.mentees.map((mentee) => buildMenteeRow(mentee, input.rules));

  // ---- academic aggregate (means over RECORDED components only) -----------
  let subjectsAnalyzed = 0;
  let recordedInternalComponents = 0;
  let missingInternalComponents = 0;
  const internalPercentages: (number | null)[] = [];
  const endSemPercentages: (number | null)[] = [];

  for (const row of rows) {
    subjectsAnalyzed += row.academic.subjectsRecorded;
    missingInternalComponents += row.academic.missingInternalComponents;
  }

  // Re-walk the raw subjects once to keep the institution-level mean honest
  // (a mean of per-student means would weight a 1-subject student the same as a
  // 6-subject one).
  for (const mentee of input.mentees) {
    const perf = computeAcademicPerformance(mentee.marks);
    for (const subject of perf.subjects) {
      if (subject.ia1.percentage !== null) {
        internalPercentages.push(subject.ia1.percentage);
        recordedInternalComponents += 1;
      }
      if (subject.ia2.percentage !== null) {
        internalPercentages.push(subject.ia2.percentage);
        recordedInternalComponents += 1;
      }
      if (subject.endSem.percentage !== null) endSemPercentages.push(subject.endSem.percentage);
    }
  }

  const studentsWithMarks = rows.filter((r) => r.academic.hasMarks).length;
  const academic: MentorDashboardAcademicOverview = {
    studentsWithMarks,
    studentsWithoutMarks: rows.length - studentsWithMarks,
    subjectsAnalyzed,
    averageInternalPercentage: meanOf(internalPercentages),
    averageEndSemPercentage: meanOf(endSemPercentages),
    studentsWithDecline: rows.filter((r) => r.academic.declinedSubjects > 0).length,
    studentsWithImprovement: rows.filter((r) => r.academic.improvedSubjects > 0).length,
    recordedInternalComponents,
    missingInternalComponents,
  };

  // ---- warning aggregate --------------------------------------------------
  const byType: Record<WarningType, number> = { MARKS_DECLINE: 0, ACTIVE_ARREAR: 0 };
  const bySeverity: Record<Severity, number> = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  const byStatus = EMPTY_STATUS_COUNTS();
  let totalWarnings = 0;
  let pendingFollowUps = 0;
  let multiConditionStudents = 0;

  for (const mentee of input.mentees) {
    const alerts = computeMenteeAlerts(toId(mentee.student._id), mentee, input.rules);
    if (alerts.length === 0) continue;
    const summary = summariseWarnings(alerts);
    totalWarnings += summary.total;
    pendingFollowUps += summary.pendingFollowUps;
    byType.MARKS_DECLINE += summary.marksDecline;
    byType.ACTIVE_ARREAR += summary.activeArrear;
    for (const key of FOLLOW_UP_STATUSES) byStatus[key] += summary.byStatus[key] || 0;
    for (const alert of alerts) bySeverity[alert.severity] += 1;
    if (summary.marksDecline > 0 && summary.activeArrear > 0) multiConditionStudents += 1;
  }

  const studentsAtRisk = rows.filter((r) => r.warnings.total > 0).length;

  // ---- counselling aggregate ---------------------------------------------
  const recentCounsellingLimit = input.recentCounsellingLimit ?? 8;
  const allCounselling: MentorRecentCounselling[] = [];
  let sessionsLast30Days = 0;

  for (const mentee of input.mentees) {
    for (const record of mentee.counselling) {
      const date = String(record.sessionDate || record.date || '');
      const mentor: any = record.mentor || record.mentorId || {};
      const mentorUser: any = mentor.user || {};
      allCounselling.push({
        id: toId(record._id),
        studentId: toId(mentee.student._id),
        registerNumber: text(mentee.student.registerNumber),
        fullName: text(mentee.student.fullName),
        date,
        categories: Array.isArray(record.categories)
          ? record.categories.map((c: any) => String(c))
          : record.category
            ? [String(record.category)]
            : [],
        mentorName: text(mentorUser.fullName) || text(mentor.fullName),
        recordKind: text(record.recordKind) || 'INDIVIDUAL',
      });

      if (date && !Number.isNaN(new Date(date).getTime())) {
        const parsed = new Date(date);
        if (parsed >= thirtyDaysAgo) sessionsLast30Days += 1;
      }
    }
  }

  allCounselling.sort((a, b) => b.date.localeCompare(a.date));

  const counselling: MentorDashboardCounsellingOverview = {
    totalSessions: allCounselling.length,
    sessionsLast30Days,
    studentsWithSessions: rows.filter((r) => r.counselling.count > 0).length,
    studentsWithoutSessions: rows.filter((r) => r.counselling.count === 0).length,
    recent: allCounselling.slice(0, recentCounsellingLimit),
  };

  // ---- ordering: surface the students who need attention first -----------
  const severityRank: Record<Severity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  rows.sort((a, b) => {
    const aSev = a.warnings.highestSeverity ? severityRank[a.warnings.highestSeverity] : 0;
    const bSev = b.warnings.highestSeverity ? severityRank[b.warnings.highestSeverity] : 0;
    if (aSev !== bSev) return bSev - aSev;
    if (a.warnings.total !== b.warnings.total) return b.warnings.total - a.warnings.total;
    if (a.activeArrears !== b.activeArrears) return b.activeArrears - a.activeArrears;
    return a.registerNumber.localeCompare(b.registerNumber);
  });

  const activeMentees = rows.filter((r) => r.isActive).length;

  return {
    scope: {
      role: 'FACULTY',
      label: 'Assigned mentees',
      description: 'Every count below is computed for students with an active mentor assignment to you.',
      canManageFollowUp: true,
      mentorId: input.mentorId,
      mentorName: input.mentorName,
      departmentName: input.departmentName,
    },
    totals: {
      mentees: rows.length,
      activeMentees,
      menteesAtRisk: studentsAtRisk,
      menteesWithoutWarnings: rows.length - studentsAtRisk,
    },
    academic,
    warnings: {
      totalWarnings,
      studentsAtRisk,
      multiConditionStudents,
      pendingFollowUps,
      byType,
      bySeverity,
      byStatus,
    },
    counselling,
    mentees: rows,
    generatedAt: now.toISOString(),
  };
}

/** Human label for a warning type (re-exported for the controller/UI). */
export const WARNING_TYPE_TEXT = WARNING_TYPE_LABEL;
/** Human label for a follow-up status (re-exported for the controller/UI). */
export const FOLLOW_UP_STATUS_TEXT = FOLLOW_UP_STATUS_LABEL;
