import {
  SIGNIFICANT_CHANGE_PCT_POINTS,
  buildSubjectPerformance,
} from '../academic-performance/academic-performance.service.js';
import {
  WARNING_TYPE_LABEL,
  FOLLOW_UP_STATUS_LABEL,
  ACTIVE_FOLLOW_UP_STATUSES,
  type WarningType,
  type FollowUpStatus,
} from '../../models/EarlyWarningFollowUp.model.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';

/**
 * EARLY WARNING SYSTEM — pure calculation engine
 * ===========================================================================
 * Everything in this file is a PURE function over already-authorised, stored
 * records (`InternalMark` rows, `AcademicRecord` rows and `Student` arrear
 * declarations). It performs no I/O, so it is directly unit-testable and can
 * never fabricate a warning.
 *
 * TWO INDEPENDENTLY VERIFIED CONDITIONS ONLY
 * -------------------------------------------------------------------
 *   A. MARKS DECLINE — an IA1 -> IA2 drop in NORMALISED percentage points.
 *      Reuses the Step-1 engine (`buildSubjectPerformance`) so a decline can
 *      only ever be raised when BOTH assessments are recorded and comparable.
 *      A missing IA1 or IA2 yields `INSUFFICIENT_DATA` upstream and therefore
 *      NEVER raises an alert. `MARK_TYPE_MAX` normalises IA1/50 and IA2/50, so
 *      a different maximum can never be compared as a raw score.
 *
 *   B. ACTIVE ARREAR — a subject the student has NOT cleared, derived from the
 *      institution's single arrear source of truth (`calculateArrearStatistics`).
 *      Cleared arrears sit in history and are never emitted here. Arrears are
 *      NEVER inferred from unrelated missing marks.
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED
 * -------------------------------------------------------------------
 * No attendance threshold, attendance-risk score or attendance alert exists in
 * this module by design (see PROJECT_PROGRESS.md). Only the two conditions
 * above are produced.
 *
 * SEVERITY — TRANSPARENT AND CONFIGURABLE
 * -------------------------------------------------------------------
 * Severity is a small, annotated band table (not a hidden "risk score").
 * `DEFAULT_SEVERITY_RULES` is the documented default; an Admin may override the
 * numbers through the existing `SystemSetting` store (see
 * `early-warning.controller.ts :: updateSettings`). Whatever is in force is
 * returned to the client in `severityRules`, so the UI renders the server's
 * banding and never re-derives it.
 */

/* ==========================================================================
 * Severity
 * ========================================================================== */

export type Severity = 'HIGH' | 'MEDIUM' | 'LOW';

export const SEVERITY_ORDER: readonly Severity[] = Object.freeze(['HIGH', 'MEDIUM', 'LOW']);

export const SEVERITY_LABEL: Record<Severity, string> = {
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
};

const SEVERITY_RANK: Record<Severity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };

export interface MarksDeclineSeverityRule {
  /** Decline >= this many percentage points is HIGH. */
  highPp: number;
  /** Decline >= this many (and < highPp) is MEDIUM. */
  mediumPp: number;
  /**
   * Decline must reach at least this many percentage points to raise ANY alert.
   * Never below Step-1's significant-change floor, so the early-warning system
   * can never contradict the academic-performance direction classification.
   */
  minPp: number;
}

export interface ArrearSeverityRule {
  /** A student with >= this many active arrears has HIGH-severity arrear alerts. */
  highCount: number;
  /** A student with >= this many (and < highCount) has MEDIUM-severity alerts. */
  mediumCount: number;
}

export interface SeverityRules {
  marksDecline: MarksDeclineSeverityRule;
  arrear: ArrearSeverityRule;
}

export const DEFAULT_SEVERITY_RULES: SeverityRules = Object.freeze({
  marksDecline: Object.freeze({
    highPp: 20,
    mediumPp: 10,
    minPp: SIGNIFICANT_CHANGE_PCT_POINTS, // 2 — the Step-1 significant-change floor
  }),
  arrear: Object.freeze({
    highCount: 3,
    mediumCount: 2,
  }),
});

/** SystemSetting keys an Admin may use to override the defaults. */
export const SEVERITY_SETTING_KEYS = Object.freeze({
  marksDeclineHighPp: 'early_warning_marks_decline_high_pp',
  marksDeclineMediumPp: 'early_warning_marks_decline_medium_pp',
  marksDeclineMinPp: 'early_warning_marks_decline_min_pp',
  arrearHighCount: 'early_warning_arrear_high_count',
  arrearMediumCount: 'early_warning_arrear_medium_count',
});

export interface SeverityRulesValidation {
  ok: boolean;
  error?: string;
}

/**
 * Validate a candidate rule set. Kept deliberately strict so an incoherent
 * banding (e.g. MEDIUM above HIGH) can never reach the store and silently
 * mislabel every alert.
 */
export function validateSeverityRules(rules: SeverityRules): SeverityRulesValidation {
  const md = rules?.marksDecline;
  const ar = rules?.arrear;

  const nums: Array<[string, unknown]> = [
    ['marksDecline.highPp', md?.highPp],
    ['marksDecline.mediumPp', md?.mediumPp],
    ['marksDecline.minPp', md?.minPp],
    ['arrear.highCount', ar?.highCount],
    ['arrear.mediumCount', ar?.mediumCount],
  ];
  for (const [label, value] of nums) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { ok: false, error: `${label} must be a finite number.` };
    }
  }

  if (md!.minPp < SIGNIFICANT_CHANGE_PCT_POINTS) {
    return {
      ok: false,
      error: `marksDecline.minPp must be at least ${SIGNIFICANT_CHANGE_PCT_POINTS} (the significant-change floor).`,
    };
  }
  if (!(md!.highPp > md!.mediumPp && md!.mediumPp >= md!.minPp)) {
    return { ok: false, error: 'marksDecline requires highPp > mediumPp >= minPp.' };
  }
  if (!(Number.isInteger(ar!.highCount) && Number.isInteger(ar!.mediumCount))) {
    return { ok: false, error: 'arrear thresholds must be whole numbers.' };
  }
  if (!(ar!.highCount > ar!.mediumCount && ar!.mediumCount >= 1)) {
    return { ok: false, error: 'arrear requires highCount > mediumCount >= 1.' };
  }
  return { ok: true };
}

/** Severity of an IA1 -> IA2 decline of `declinePp` percentage points. */
export function marksDeclineSeverity(declinePp: number, rules: SeverityRules): Severity {
  if (declinePp >= rules.marksDecline.highPp) return 'HIGH';
  if (declinePp >= rules.marksDecline.mediumPp) return 'MEDIUM';
  return 'LOW';
}

/** Severity of an active-arrear condition given the student's total active count. */
export function arrearSeverity(activeCount: number, rules: SeverityRules): Severity {
  if (activeCount >= rules.arrear.highCount) return 'HIGH';
  if (activeCount >= rules.arrear.mediumCount) return 'MEDIUM';
  return 'LOW';
}

/* ==========================================================================
 * Alert shape
 * ========================================================================== */

export interface EarlyWarningAlert {
  /** Stable identity: student + type + subject + assessment period. */
  alertKey: string;
  type: WarningType;
  typeLabel: string;
  severity: Severity;
  severityLabel: string;
  /** Transparent explanation of why this severity was assigned. */
  severityReason: string;

  subjectCode: string;
  subjectName: string;
  /** Semester the subject belongs to (marks) or the arrear was incurred in. */
  semester: number | null;
  assessmentPeriod: string;
  periodLabel: string;
  /** Human-readable supporting evidence. */
  evidence: string;

  // Marks-decline specifics (null for an arrear).
  ia1Percentage: number | null;
  ia2Percentage: number | null;
  declinePercentagePoints: number | null;

  // Arrear specifics (null for a marks decline).
  activeArrearCount: number | null;

  /** ISO timestamp of the underlying record, when available. */
  sourceUpdatedAt: string | null;
  sourceUpdatedByName: string;

  // Follow-up state.
  status: FollowUpStatus;
  statusLabel: string;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
}

/** Stable key that unifies student + condition + subject + assessment period. */
export function buildAlertKey(
  studentId: string,
  type: WarningType,
  subjectCode: string,
  assessmentPeriod: string
): string {
  return `${studentId}::${type}::${String(subjectCode).toUpperCase()}::${assessmentPeriod}`;
}

const OPEN_FOLLOW_UP: Pick<
  EarlyWarningAlert,
  'status' | 'statusLabel' | 'note' | 'updatedByName' | 'updatedAt'
> = Object.freeze({
  status: 'OPEN' as FollowUpStatus,
  statusLabel: FOLLOW_UP_STATUS_LABEL.OPEN,
  note: '',
  updatedByName: '',
  updatedAt: null,
});

export interface FollowUpLookup {
  status: FollowUpStatus;
  statusLabel: string;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
}

/* ==========================================================================
 * A. Marks-decline alerts
 * ========================================================================== */

interface MarkRow {
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1?: number | null;
  ia2?: number | null;
  endSem?: number | null;
  updatedByName?: string;
  updatedAt?: unknown;
}

/**
 * IA1 -> IA2 declines for every stored mark row.
 *
 * An alert is raised ONLY when:
 *   - both IA1 and IA2 percentages exist (Step-1 `INSUFFICIENT_DATA` excludes
 *     missing / incomplete rows), AND
 *   - Step-1 classifies the move as `DECLINED` (>= 2 pp after normalisation),
 *     AND
 *   - the drop reaches the configured `minPp` floor.
 */
export function marksDeclineAlerts(
  studentId: string,
  rows: MarkRow[],
  rules: SeverityRules,
  followUps: Map<string, FollowUpLookup>
): EarlyWarningAlert[] {
  const alerts: EarlyWarningAlert[] = [];

  for (const row of rows) {
    const perf = buildSubjectPerformance(row);
    const comparison = perf.comparisons[0]; // IA1 -> IA2 (canonical order)

    if (comparison.direction !== 'DECLINED') continue;
    if (comparison.deltaPercentage === null) continue;

    const decline = -comparison.deltaPercentage; // positive = fell
    if (decline < rules.marksDecline.minPp) continue;

    const severity = marksDeclineSeverity(decline, rules);
    const assessmentPeriod = 'IA1-IA2';
    const alertKey = buildAlertKey(studentId, 'MARKS_DECLINE', row.subjectCode, assessmentPeriod);
    const followUp = followUps.get(alertKey);

    alerts.push({
      alertKey,
      type: 'MARKS_DECLINE',
      typeLabel: WARNING_TYPE_LABEL.MARKS_DECLINE,
      severity,
      severityLabel: SEVERITY_LABEL[severity],
      severityReason:
        `IA1 → IA2 fell ${decline} percentage points ` +
        `(High ≥ ${rules.marksDecline.highPp}, Medium ≥ ${rules.marksDecline.mediumPp} pp).`,
      subjectCode: row.subjectCode,
      subjectName: row.subjectName,
      semester: perf.semesterNumber,
      assessmentPeriod,
      periodLabel: 'IA1 → IA2',
      evidence:
        `IA1 ${perf.ia1.mark}/${perf.ia1.max} (${perf.ia1.percentage}%) → ` +
        `IA2 ${perf.ia2.mark}/${perf.ia2.max} (${perf.ia2.percentage}%): ` +
        `${decline} percentage points lower.`,
      ia1Percentage: perf.ia1.percentage,
      ia2Percentage: perf.ia2.percentage,
      declinePercentagePoints: decline,
      activeArrearCount: null,
      sourceUpdatedAt: perf.lastUpdatedAt,
      sourceUpdatedByName: perf.updatedByName,
      ...(followUp ?? OPEN_FOLLOW_UP),
    });
  }

  return alerts;
}

/* ==========================================================================
 * B. Active-arrear alerts
 * ========================================================================== */

interface StudentArrearInput {
  /** Authoritative AcademicRecord rows for the student. */
  semesters: any[];
  clearedSubjects?: any[];
  arrearHistory?: any[];
}

/**
 * One alert per ACTIVE arrear subject, using the institution's single arrear
 * source of truth. Cleared subjects never appear here.
 */
export function activeArrearAlerts(
  studentId: string,
  input: StudentArrearInput,
  rules: SeverityRules,
  followUps: Map<string, FollowUpLookup>
): EarlyWarningAlert[] {
  const stats = calculateArrearStatistics(
    input.semesters || [],
    input.clearedSubjects || [],
    input.arrearHistory || []
  );

  if (stats.activeArrearsCount <= 0) return [];

  const severity = arrearSeverity(stats.activeArrearsCount, rules);
  const severityReason =
    `Student carries ${stats.activeArrearsCount} active arrear${stats.activeArrearsCount === 1 ? '' : 's'} ` +
    `(High ≥ ${rules.arrear.highCount}, Medium ≥ ${rules.arrear.mediumCount}).`;

  return stats.activeArrearDetails.map((detail) => {
    const assessmentPeriod = `SEM-${detail.semester}`;
    const alertKey = buildAlertKey(studentId, 'ACTIVE_ARREAR', detail.subjectCode, assessmentPeriod);
    const followUp = followUps.get(alertKey);
    return {
      alertKey,
      type: 'ACTIVE_ARREAR' as WarningType,
      typeLabel: WARNING_TYPE_LABEL.ACTIVE_ARREAR,
      severity,
      severityLabel: SEVERITY_LABEL[severity],
      severityReason,
      subjectCode: detail.subjectCode,
      subjectName: detail.subjectName || 'Not Provided',
      semester: detail.semester,
      assessmentPeriod,
      periodLabel: `Semester ${detail.semester}`,
      evidence:
        `Active arrear: ${detail.subjectCode} (${detail.subjectName || 'Not Provided'}) from ` +
        `semester ${detail.semester} has not been cleared.`,
      ia1Percentage: null,
      ia2Percentage: null,
      declinePercentagePoints: null,
      activeArrearCount: stats.activeArrearsCount,
      sourceUpdatedAt: null,
      sourceUpdatedByName: '',
      ...(followUp ?? OPEN_FOLLOW_UP),
    };
  });
}

/* ==========================================================================
 * Student grouping + transparent prioritisation
 * ========================================================================== */

export interface StudentWarningGroup {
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
  mentorId: string;
  mentorName: string;

  /** The warnings a caller should display (already filter-applied upstream). */
  warnings: EarlyWarningAlert[];

  /** Total warnings regardless of the active filter (the true condition set). */
  warningCount: number;
  activeWarningCount: number;
  /** How many of the two independent conditions are present. */
  conditionCount: number;
  hasMultipleConditions: boolean;
  conditions: { marksDecline: number; activeArrear: number };
  highestSeverity: Severity;
  /** Transparent, human-readable reasons behind the ordering. Never a score. */
  priorityReasons: string[];
}

export interface StudentIdentity {
  studentId: string;
  registerNumber: string;
  fullName: string;
  departmentId?: string;
  departmentName?: string;
  departmentCode?: string;
  batchId?: string;
  batchName?: string;
  section?: string;
  year?: number | null;
  mentorId?: string;
  mentorName?: string;
}

export function highestSeverityOf(alerts: EarlyWarningAlert[]): Severity {
  let best: Severity = 'LOW';
  for (const a of alerts) if (SEVERITY_RANK[a.severity] > SEVERITY_RANK[best]) best = a.severity;
  return best;
}

export function isActiveAlert(alert: EarlyWarningAlert): boolean {
  return (ACTIVE_FOLLOW_UP_STATUSES as readonly FollowUpStatus[]).includes(alert.status);
}

/**
 * Group a student's alerts into one row, computing the transparent priority
 * reasons used to order the consolidated dashboard. Ordering NEVER relies on a
 * hidden numeric "risk score": it is a documented lexicographic comparison over
 * (multiple conditions, highest severity, active warning count, register
 * number).
 */
export function buildStudentGroup(
  identity: StudentIdentity,
  allAlerts: EarlyWarningAlert[],
  displayAlerts: EarlyWarningAlert[]
): StudentWarningGroup {
  const conditions = {
    marksDecline: allAlerts.filter((a) => a.type === 'MARKS_DECLINE').length,
    activeArrear: allAlerts.filter((a) => a.type === 'ACTIVE_ARREAR').length,
  };
  const conditionCount = (conditions.marksDecline > 0 ? 1 : 0) + (conditions.activeArrear > 0 ? 1 : 0);
  const activeWarningCount = allAlerts.filter(isActiveAlert).length;
  const highestSeverity = highestSeverityOf(allAlerts);

  const priorityReasons: string[] = [];
  if (conditionCount >= 2) priorityReasons.push('Verified by both warning conditions');
  if (conditions.marksDecline > 0) {
    priorityReasons.push(`${conditions.marksDecline} marks-decline warning${conditions.marksDecline === 1 ? '' : 's'}`);
  }
  if (conditions.activeArrear > 0) {
    priorityReasons.push(`${conditions.activeArrear} active arrear${conditions.activeArrear === 1 ? '' : 's'}`);
  }
  if (highestSeverity === 'HIGH') priorityReasons.push('Includes a high-severity warning');

  return {
    studentId: identity.studentId,
    registerNumber: identity.registerNumber,
    fullName: identity.fullName,
    departmentId: identity.departmentId || '',
    departmentName: identity.departmentName || '',
    departmentCode: identity.departmentCode || '',
    batchId: identity.batchId || '',
    batchName: identity.batchName || '',
    section: identity.section || '',
    year: identity.year ?? null,
    mentorId: identity.mentorId || '',
    mentorName: identity.mentorName || '',
    warnings: displayAlerts,
    warningCount: allAlerts.length,
    activeWarningCount,
    conditionCount,
    hasMultipleConditions: conditionCount >= 2,
    conditions,
    highestSeverity,
    priorityReasons,
  };
}

/** Documented lexicographic ordering — no hidden score. */
export function compareStudentGroups(a: StudentWarningGroup, b: StudentWarningGroup): number {
  if (a.hasMultipleConditions !== b.hasMultipleConditions) return a.hasMultipleConditions ? -1 : 1;
  const sev = SEVERITY_RANK[b.highestSeverity] - SEVERITY_RANK[a.highestSeverity];
  if (sev !== 0) return sev;
  if (a.activeWarningCount !== b.activeWarningCount) return b.activeWarningCount - a.activeWarningCount;
  if (a.warningCount !== b.warningCount) return b.warningCount - a.warningCount;
  return String(a.registerNumber).localeCompare(String(b.registerNumber));
}

/** Order one student's warnings: severity first, then the two conditions. */
export function compareAlerts(a: EarlyWarningAlert, b: EarlyWarningAlert): number {
  const sev = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
  if (sev !== 0) return sev;
  if (a.type !== b.type) return a.type.localeCompare(b.type);
  if ((a.semester ?? 0) !== (b.semester ?? 0)) return (b.semester ?? 0) - (a.semester ?? 0);
  return String(a.subjectCode).localeCompare(String(b.subjectCode));
}

/**
 * Remove duplicate alerts sharing the same key. The engine cannot emit a
 * duplicate by construction, but the guard makes the "one alert per
 * student + condition + subject + assessment period" rule explicit and cheap.
 */
export function dedupeAlerts(alerts: EarlyWarningAlert[]): EarlyWarningAlert[] {
  const seen = new Set<string>();
  const out: EarlyWarningAlert[] = [];
  for (const alert of alerts) {
    if (seen.has(alert.alertKey)) continue;
    seen.add(alert.alertKey);
    out.push(alert);
  }
  return out;
}
