/**
 * ============================================================================
 * INSTITUTION ANALYTICS — PURE CALCULATION ENGINE (STEP 5)
 * ============================================================================
 *
 * One implementation of every institution-wide number the Principal, Admin and
 * HOD analytics dashboards show. Deliberately PURE: no model I/O, no
 * request/response objects. The controller loads already-authorised rows and
 * hands them in — the exact pattern used by `utils/mentoring-analytics.util.ts`
 * (coverage maths) and `modules/growth-timeline/growth-timeline.service.ts`
 * (timeline maths) — so the same definitions cannot drift between dashboards.
 *
 * Nothing here invents a record or a statistic. Every figure is computed from
 * stored rows the controller has already scoped to the caller's permissions,
 * and every metric reports whether its source data EXISTS at all:
 *
 *   available = true  + value 0    -> "the source records exist; none matched"
 *   available = false + value null -> "nothing could be measured (no source rows)"
 *
 * That distinction is what keeps "no marks are stored" from masquerading as
 * "everybody scored zero".
 *
 * Reused engines (no second copy of any rule):
 *  - Step 1  `computeAcademicPerformance` / `buildSubjectPerformance`
 *  - Step 2  `marksDeclineAlerts` / `activeArrearAlerts` / `dedupeAlerts`
 *  - Step 3  `summariseAcademic` / `summariseWarnings`
 *  - Step 4  `isCertificateDocument` / `isVerifiedAchievement` / ...
 *  - existing `calculateArrearStatistics` (the authoritative arrear rule)
 *  - existing `toDay` / `idOf` / `pct` helpers
 */

import { COUNSELLING_5_CATEGORIES } from '../../models/index.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';
import { idOf, pct, toDay } from '../../utils/mentoring-analytics.util.js';
import {
  buildSubjectPerformance,
  computeAcademicPerformance,
  type DirectionTally,
  type SemesterTrendPoint,
} from '../academic-performance/academic-performance.service.js';
import {
  activeArrearAlerts,
  dedupeAlerts,
  marksDeclineAlerts,
  type EarlyWarningAlert,
  type FollowUpLookup,
  type Severity,
  type SeverityRules,
} from '../early-warning/early-warning.service.js';
import { summariseAcademic, summariseWarnings } from '../mentorship/mentor-dashboard.service.js';
import {
  isCertificateDocument,
  isRejectedVerification,
  isVerifiedAchievement,
  isVerifiedDocument,
} from '../growth-timeline/growth-timeline.service.js';

/* ==========================================================================
 * Shared vocabulary
 * ========================================================================== */

/** Which active filter(s) change a metric. Rendered as a chip on every card. */
export type AnalyticsFilterScope = 'department' | 'semester' | 'dateRange';

/** Clickable drill-down keys accepted by `GET /api/analytics/students`. */
export const ANALYTICS_DRILL_KEYS = [
  'students',
  'unassigned',
  'active-arrears',
  'marks-decline',
  'no-marks',
  'counselling',
  'no-counselling',
  'achievements',
] as const;
export type AnalyticsDrillKey = (typeof ANALYTICS_DRILL_KEYS)[number];

export function isAnalyticsDrillKey(value: unknown): value is AnalyticsDrillKey {
  return typeof value === 'string' && (ANALYTICS_DRILL_KEYS as readonly string[]).includes(value);
}

export interface AnalyticsMetricDefinition {
  id: string;
  label: string;
  /** Plain-language definition. Every number on the dashboard ships with one. */
  definition: string;
  unit: 'count' | 'percent' | 'average' | 'list';
  /** Filters that change this metric. */
  filterScopes: AnalyticsFilterScope[];
  /** Drills the card opens. */
  drills: AnalyticsDrillKey[];
}

export interface AnalyticsAvailability {
  available: boolean;
  /** Set only when `available` is false — why nothing could be measured. */
  unavailableReason: string | null;
}

export interface AnalyticsFilters {
  departmentId: string | null;
  semester: number | null;
  /** Inclusive YYYY-MM-DD lower bound (null = unbounded). */
  from: string | null;
  /** Inclusive YYYY-MM-DD upper bound (null = unbounded). */
  to: string | null;
  /** Academic-year preset (DERIVED from the date window — see below). */
  academicYear: string | null;
}

export const EMPTY_FILTERS: AnalyticsFilters = Object.freeze({
  departmentId: null,
  semester: null,
  from: null,
  to: null,
  academicYear: null,
});

/* ==========================================================================
 * Academic-year convention (DERIVED — no record stores an academic year)
 * ==========================================================================
 *
 * No mark, arrear, counselling or achievement row carries an academic-year
 * field, so an academic-year filter can only be a convenience over the date
 * range. The window below is a declared presentation convention, not a stored
 * fact: it is applied identically to every metric that supports a date range,
 * and the payload tells the client exactly that.
 *
 * July-June matches the application's own convention (MonthlyProgress seeds
 * `academicYear: '2026-2027'` for records created in October 2026).
 */
export const ACADEMIC_YEAR_START_MONTH = 7;

export function academicYearWindow(academicYear: string): { from: string; to: string } | null {
  const match = /^(\d{4})-(\d{4})$/.exec(String(academicYear || '').trim());
  if (!match) return null;
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (endYear !== startYear + 1) return null;
  return { from: `${startYear}-07-01`, to: `${endYear}-06-30` };
}

/** Academic year a `YYYY-MM-DD` day falls in, under the July-June convention. */
export function academicYearOf(day: string): string | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(day || ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const startYear = month >= ACADEMIC_YEAR_START_MONTH ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/* ==========================================================================
 * Date bases — one per record family, each reusing an existing convention
 * ==========================================================================
 *
 * Counselling/meeting bases mirror `NormalisedSession` in
 * `utils/mentoring-analytics.util.ts`; the achievement/certificate bases mirror
 * `growth-timeline.service` (`firstIso(eventDate, uploadedAt, createdAt)`).
 */
export const ANALYTICS_DATE_BASIS = Object.freeze({
  counselling: (row: any): string => toDay(row?.sessionDate || row?.date || row?.createdAt),
  meeting: (row: any): string => toDay(row?.meetingDate || row?.createdAt),
  achievement: (row: any): string => toDay(row?.eventDate || row?.verifiedAt || row?.createdAt),
  certificate: (row: any): string => toDay(row?.eventDate || row?.uploadedAt || row?.createdAt),
  mark: (row: any): string => toDay(row?.updatedAt || row?.createdAt),
});

/* ==========================================================================
 * Input / output shapes
 * ========================================================================== */

export interface AnalyticsScope {
  kind: 'INSTITUTION' | 'DEPARTMENT' | 'MENTEES';
  role: string;
  label: string;
  description: string;
  /** The whole surface is read-only; no mutation route exists. */
  readOnly: true;
  /**
   * Whether `/api/students/:id` would authorise this caller (the shared
   * `checkStudentAccess` grants a PRINCIPAL nothing, so a profile link must
   * never be rendered for that role).
   */
  canOpenStudentProfile: boolean;
  departmentId: string | null;
  departmentName: string | null;
}

/** Everything the controller loads for the caller's authorised scope. */
export interface AnalyticsInput {
  now: Date;
  /** Department rows the caller is allowed to see. */
  departments: any[];
  /** Student rows (active AND inactive — the split happens here). */
  students: any[];
  /** Faculty rows in the allowed departments. */
  faculty: any[];
  /** ACTIVE MentorAssignment rows for the in-scope students. */
  assignments: any[];
  counselling: any[];
  meetings: any[];
  marks: any[];
  records: any[];
  followUps: any[];
  /** StudentGoal rows in scope (loaded without any narrative note field). */
  growthGoals: any[];
  achievements: any[];
  documents: any[];
  rules: SeverityRules;
  /** alertKey -> follow-up state (Step 2 lookup). */
  followUpLookup?: Map<string, FollowUpLookup>;
  filters?: AnalyticsFilters;
  /** Optional id -> display-name maps resolved by the controller. */
  mentorNames?: Map<string, string>;
  batchNames?: Map<string, string>;
}

export interface AnalyticsFiltersApplied {
  departmentId: string | null;
  departmentName: string | null;
  semester: number | null;
  from: string | null;
  to: string | null;
  /** The academic-year preset that produced `from`/`to`, when one was used. */
  academicYearApplied: string | null;
}

export interface AnalyticsFiltersAvailable {
  departments: { id: string; code: string; name: string }[];
  /** Semesters that actually exist in the caller's scope (marks + results). */
  semesters: number[];
  /** Earliest / latest dated record in scope, or null when nothing is dated. */
  minDate: string | null;
  maxDate: string | null;
  /** Academic-year options derived from the dated records in scope. */
  academicYears: string[];
  academicYear: {
    supported: 'derived' | 'none';
    convention: string;
    note: string;
  };
}

export interface StudentsBlock extends AnalyticsAvailability {
  totalStudents: number;
  inactiveStudents: number;
  studentsWithoutDepartment: number;
  departmentsCovered: number;
}

export interface FacultyBlock extends AnalyticsAvailability {
  totalFaculty: number;
  activeFaculty: number;
  /** Faculty in scope holding at least one ACTIVE mentor assignment. */
  distinctMentors: number;
  mentorsWithMentees: number;
  mentorsWithoutMentees: number;
  /** Assignments held by a mentor who is not part of the displayed scope. */
  mentorsOutsideScope: number;
}

export interface MentorCoverageBlock extends AnalyticsAvailability {
  assignedMentees: number;
  unassignedStudents: number;
  coveragePercent: number | null;
}

export interface AcademicBlock extends AnalyticsAvailability {
  studentsWithMarks: number;
  studentsWithoutMarks: number;
  /** Distinct subject rows analysed (Step 1 `summary.subjectsRecorded`). */
  subjectsAnalyzed: number;
  recordedComponents: number;
  missingComponents: number;
  averageInternalPercentage: number | null;
  averageEndSemPercentage: number | null;
  studentsWithImprovement: number;
  studentsWithDecline: number;
  comparisons: DirectionTally;
  trend: SemesterTrendPoint[];
}

export interface ArrearBlock extends AnalyticsAvailability {
  activeArrears: number;
  clearedArrears: number;
  historicalArrears: number;
  studentsWithActiveArrears: number;
  studentsWithClearedArrears: number;
  /** Students in scope with no active arrear (only meaningful when available). */
  studentsClearOfArrears: number;
  academicRecords: number;
  /** True when the semester filter narrowed the arrears shown. */
  semesterScoped: boolean;
}

export interface WarningConditionBlock extends AnalyticsAvailability {
  alerts: number;
  studentsAffected: number;
  bySeverity: Record<Severity, number>;
  pendingFollowUps: number;
}

export interface WarningsBlock extends AnalyticsAvailability {
  marksDecline: WarningConditionBlock;
  activeArrear: WarningConditionBlock;
  totalWarnings: number;
  studentsAtRisk: number;
  pendingFollowUps: number;
}

export interface CounsellingBlock extends AnalyticsAvailability {
  counsellingSessions: number;
  meetings: number;
  /** Counselling records + meetings — the shared "mentoring sessions" rule. */
  sessions: number;
  studentsWithSessions: number;
  studentsWithoutSessions: number;
  lastActivity: string | null;
  byCategory: { category: string; count: number }[];
  /** Records in scope before the date filter (0-vs-unavailable honesty). */
  inScopeRecords: number;
  outOfRangeRecords: number;
  undatedRecords: number;
}

export interface RecordCountBlock extends AnalyticsAvailability {
  total: number;
  verified: number;
  pending: number;
  rejected: number;
  studentsWith: number;
  inScopeRecords: number;
  outOfRangeRecords: number;
  undatedRecords: number;
}

/**
 * Growth goals (Step 14) — stored StudentGoal rows counted by their RECORDED
 * status (the Step 9 action vocabulary). CURRENT STATE: the date range and
 * the semester filter never move these counts, and NO completion percentage
 * is ever computed or stored — the four statuses are reported exactly as the
 * Growth Plan surface recorded them. Zero rows renders as "unavailable" with
 * an honest reason (the established Step 5 rule), never as a silent 0.
 */
export interface GrowthPlansBlock extends AnalyticsAvailability {
  /** StudentGoal rows on file for the students in this bucket. */
  total: number;
  /** OPEN + IN_PROGRESS — the two statuses that still demand mentoring action. */
  active: number;
  completed: number;
  cancelled: number;
  studentsWithGoals: number;
  studentsWithoutGoals: number;
  /** Every status in canonical order, zeros included — client and server never disagree. */
  byStatus: { status: string; count: number }[];
}

/**
 * Early-warning follow-ups (Step 14) — stored EarlyWarningFollowUp rows for
 * the in-scope students, grouped by status. COUNTS ONLY: a follow-up's
 * narrative note is never read into this summary (the privacy note governs,
 * and the controller never needs it for the counts). This block answers
 * "how many follow-up records exist and in what state"; it is deliberately
 * distinct from `warnings.pendingFollowUps`, which counts pending follow-ups
 * on the CURRENT verified warning alerts only. CURRENT STATE — the date range
 * does not move it.
 */
export interface FollowUpsBlock extends AnalyticsAvailability {
  total: number;
  /** OPEN + ACKNOWLEDGED + IN_PROGRESS — the unresolved statuses. */
  active: number;
  resolved: number;
  dismissed: number;
  studentsAffected: number;
  /** Every status in canonical order, zeros included. */
  byStatus: { status: string; count: number }[];
}

export interface AnalyticsOverview {
  students: StudentsBlock;
  faculty: FacultyBlock;
  mentorCoverage: MentorCoverageBlock;
  academic: AcademicBlock;
  arrears: ArrearBlock;
  warnings: WarningsBlock;
  counselling: CounsellingBlock;
  achievements: RecordCountBlock;
  certificates: RecordCountBlock;
  growthPlans: GrowthPlansBlock;
  followUps: FollowUpsBlock;
}

export interface DataAvailabilityFlags {
  marks: boolean;
  marksWithScores: boolean;
  academicRecords: boolean;
  counselling: boolean;
  achievements: boolean;
  certificates: boolean;
  growthPlans: boolean;
  followUps: boolean;
}

export interface DepartmentAnalytics extends AnalyticsOverview {
  departmentId: string;
  code: string;
  name: string;
  hodName: string;
  studentCount: number;
  facultyCount: number;
  /** Share of the caller's in-scope students (0-100, rounded). */
  sharePercent: number;
  dataAvailability: DataAvailabilityFlags;
}

export interface AnalyticsStudentRow {
  id: string;
  registerNumber: string;
  fullName: string;
  departmentId: string;
  departmentName: string;
  batchName: string;
  year: number | null;
  section: string;
  mentorId: string;
  mentorName: string;
  isActive: boolean;
  hasMarks: boolean;
  activeArrears: number;
  clearedArrears: number;
  marksDecline: number;
  activeArrearWarnings: number;
  warnings: number;
  highestSeverity: Severity | null;
  counsellingSessions: number;
  achievements: number;
  verifiedAchievements: number;
  certificates: number;
  verifiedCertificates: number;
}

export interface AnalyticsResult {
  generatedAt: string;
  filters: {
    applied: AnalyticsFiltersApplied;
    available: AnalyticsFiltersAvailable;
  };
  definitions: AnalyticsMetricDefinition[];
  rankingNote: string;
  privacyNote: string;
  /** What the date range does — and deliberately does not — touch. */
  dateNote: string;
  overview: AnalyticsOverview;
  departments: DepartmentAnalytics[];
  /** Per-student facts for the drill-down endpoint (never shipped on /overview). */
  studentRows: AnalyticsStudentRow[];
}

/* ==========================================================================
 * Definitions — single-sourced wording shipped to the client
 * ========================================================================== */

/** Bucket for active students whose department row is missing/unknown. */
const UNASSIGNED_DEPARTMENT = '__none__';

export const ANALYTICS_RANKING_NOTE =
  'No composite department ranking is computed. A rank would silently compare ' +
  'departments whose source data differs (for example one department with no ' +
  'stored marks), so every department row carries its own data-availability ' +
  'flags instead.';

export const ANALYTICS_PRIVACY_NOTE =
  'Institution-wide analytics show counts and recorded mentoring categories only. ' +
  'Counselling notes, narratives and private student contact details are never ' +
  'included in these summaries.';

export const ANALYTICS_DATE_NOTE =
  'The date range (and the academic-year preset derived from it) filters dated ' +
  'records: counselling sessions, meetings, achievements, certificates and the ' +
  'assessment marks themselves (by their stored record timestamp). Active ' +
  'arrears, follow-up status, growth-goal status and mentor assignments are ' +
  'CURRENT STATE and are not changed by the date range — use the semester ' +
  'filter for those.';

export const ANALYTICS_METRIC_DEFINITIONS: readonly AnalyticsMetricDefinition[] = Object.freeze([
  {
    id: 'students',
    label: 'Students in scope',
    definition:
      'Count of active student records (isActive is true or unset — the schema defaults it to ' +
      'true) inside the authorised scope after the department filter. Inactive records are ' +
      'reported separately and are excluded from every other metric.',
    unit: 'count',
    filterScopes: ['department'],
    drills: ['students'],
  },
  {
    id: 'faculty',
    label: 'Faculty in scope',
    definition:
      'Count of faculty records in the authorised departments. Active mentors counts faculty ' +
      'holding at least one ACTIVE mentor assignment; mentors without mentees is the remainder.',
    unit: 'count',
    filterScopes: ['department'],
    drills: [],
  },
  {
    id: 'mentor-coverage',
    label: 'Mentor assignment coverage',
    definition:
      'assigned mentees = distinct active students holding at least one ACTIVE MentorAssignment; ' +
      'coverage = assigned mentees / active students. This measures ASSIGNMENT, not activity — ' +
      'it does not assert that a counselling session or meeting happened.',
    unit: 'percent',
    filterScopes: ['department'],
    drills: ['unassigned', 'students'],
  },
  {
    id: 'academic',
    label: 'Academic performance',
    definition:
      'Computed by the Step 1 academic engine from stored InternalMark rows. Averages are taken ' +
      'over RECORDED components only — a missing mark is never counted as zero. IA1 to IA2 ' +
      'directions use the significant-change rule of at least 2 percentage points. The trend ' +
      'groups the same rows by semester.',
    unit: 'average',
    filterScopes: ['department', 'semester', 'dateRange'],
    drills: ['students', 'no-marks'],
  },
  {
    id: 'arrears',
    label: 'Active arrears',
    definition:
      'Computed by the existing arrear business rule (calculateArrearStatistics) over ' +
      'AcademicRecord rows plus each student\u2019s stored clearance declarations. Cleared ' +
      'subjects never count as active. This is CURRENT STATE — it is not affected by the date ' +
      'range; the semester filter narrows it to arrears incurred in that semester.',
    unit: 'count',
    filterScopes: ['department', 'semester'],
    drills: ['active-arrears'],
  },
  {
    id: 'warnings',
    label: 'Verified early warnings',
    definition:
      'Only the two independently verified Step 2 conditions are counted: MARKS_DECLINE (an ' +
      'IA1 to IA2 fall of at least the configured threshold in normalised percentage points, ' +
      'with both marks present) and ACTIVE_ARREAR (one alert per active arrear subject). ' +
      'Severity bands come from the Admin-configured rules. Follow-up status is current state.',
    unit: 'count',
    filterScopes: ['department', 'semester', 'dateRange'],
    drills: ['marks-decline', 'active-arrears'],
  },
  {
    id: 'counselling',
    label: 'Counselling activity',
    definition:
      'Stored mentoring sessions: counselling records plus Saturday meetings in scope. A student ' +
      'counts once in "students with sessions". Categories are the five recorded mentoring ' +
      'domains — no narrative note is ever read into these summaries.',
    unit: 'count',
    filterScopes: ['department', 'dateRange'],
    drills: ['counselling', 'no-counselling'],
  },
  {
    id: 'achievements',
    label: 'Achievements',
    definition:
      'Achievement rows in scope. Verified means the row\u2019s verified flag is set or its ' +
      'verification status is Approved; Rejected rows are counted separately.',
    unit: 'count',
    filterScopes: ['department', 'dateRange'],
    drills: ['achievements'],
  },
  {
    id: 'certificates',
    label: 'Certificates',
    definition:
      'StudentDocument rows that are real certificates (typed "certificate" or carrying a ' +
      'recognised certificate/award category; student-details forms are never certificates). ' +
      'Verified means a Verified or Approved verification status.',
    unit: 'count',
    filterScopes: ['department', 'dateRange'],
    drills: ['achievements'],
  },
  {
    id: 'growth-plans',
    label: 'Growth goals',
    definition:
      'Stored StudentGoal rows for the students in scope, grouped by their RECORDED status ' +
      '(Open, In progress, Completed, Cancelled — the counts are reported exactly as recorded). ' +
      'Active = Open + In progress. NO completion percentage is computed or stored anywhere in ' +
      'this system, and a status of Cancelled is never silently folded into either side. This is ' +
      'CURRENT STATE: the date range and the semester filter do not move it. Zero goals renders ' +
      'as "unavailable" with the reason shown, never as a silent 0.',
    unit: 'count',
    filterScopes: ['department'],
    drills: [],
  },
  {
    id: 'follow-ups',
    label: 'Early-warning follow-ups',
    definition:
      'Stored EarlyWarningFollowUp rows for the students in scope, grouped by status (Open, ' +
      'Acknowledged, In progress, Resolved, Dismissed). Active = the three unresolved statuses. ' +
      'COUNTS ONLY: a follow-up\u2019s narrative note is never read into this summary. This block ' +
      'counts follow-up RECORDS on file; it is deliberately different from "pending follow-ups" ' +
      'in the warnings block, which counts pending follow-ups on the current verified warning ' +
      'alerts only. CURRENT STATE — the date range does not move it.',
    unit: 'count',
    filterScopes: ['department'],
    drills: [],
  },
]);

export const DRILL_DEFINITIONS: Record<AnalyticsDrillKey, { title: string; definition: string }> =
  Object.freeze({
    students: {
      title: 'Students in scope',
      definition: 'Every active student inside the authorised scope matching the current filters.',
    },
    unassigned: {
      title: 'Students without a mentor',
      definition: 'Active students in scope with no ACTIVE mentor assignment.',
    },
    'active-arrears': {
      title: 'Students with active arrears',
      definition:
        'Students carrying at least one active arrear under the existing business rule. ' +
        'This is current state; the semester filter narrows it to that semester\u2019s arrears.',
    },
    'marks-decline': {
      title: 'Students with a verified marks decline',
      definition:
        'Students with at least one MARKS_DECLINE warning: IA1 to IA2 fell by at least the ' +
        'configured threshold with both marks recorded.',
    },
    'no-marks': {
      title: 'Students without stored marks',
      definition:
        'Active students in scope with no stored assessment mark matching the current filters. ' +
        'This is missing data — it is not a zero score.',
    },
    counselling: {
      title: 'Students with a mentoring session',
      definition: 'Students with at least one counselling record or meeting matching the filters.',
    },
    'no-counselling': {
      title: 'Students without a mentoring session',
      definition:
        'Active students in scope with no counselling record or meeting matching the filters.',
    },
    achievements: {
      title: 'Students with a verified achievement or certificate',
      definition:
        'Students holding at least one verified/approved achievement or approved certificate.',
    },
  });

/* ==========================================================================
 * Internal shapes
 * ========================================================================== */

interface RowBucket {
  students: any[];
  faculty: any[];
  assignments: any[];
  marks: any[];
  records: any[];
  counselling: any[];
  meetings: any[];
  achievements: any[];
  documents: any[];
  growthGoals: any[];
  followUps: any[];
}

interface FilteredRows {
  students: any[];
  faculty: any[];
  assignments: any[];
  marks: any[];
  records: any[];
  counselling: any[];
  meetings: any[];
  achievements: any[];
  documents: any[];
  /** Current state (Step 14): never date-narrowed, like records/assignments. */
  growthGoals: any[];
  followUps: any[];
  undated: { counselling: number; meetings: number; achievements: number; certificates: number };
}

interface PresenceCounts {
  markRows: number;
  markRowsComparable: number;
  markRowsWithScores: number;
  academicRecords: number;
  studentsWithArrearDeclarations: number;
  counsellingRows: number;
  meetingRows: number;
  achievementRows: number;
  certificateRows: number;
  growthGoalRows: number;
  followUpRows: number;
}

interface AggContext {
  now: Date;
  filters: AnalyticsFilters;
  rules: SeverityRules;
  followUpLookup: Map<string, FollowUpLookup>;
  mentorNames: Map<string, string>;
  batchNames: Map<string, string>;
  departmentNameOf: (id: string) => string;
  inactiveStudents: number;
  studentsWithoutDepartment: number;
}

interface StudentFacts {
  id: string;
  hasMarks: boolean;
  improvedSubjects: number;
  declinedSubjects: number;
  activeArrears: number;
  clearedArrears: number;
  declineAlerts: EarlyWarningAlert[];
  arrearAlerts: EarlyWarningAlert[];
  counsellingSessions: number;
  achievements: number;
  verifiedAchievements: number;
  certificates: number;
  verifiedCertificates: number;
}

/* ==========================================================================
 * Small helpers
 * ========================================================================== */

const ok = (): AnalyticsAvailability => ({ available: true, unavailableReason: null });

const unavailable = (message: string): AnalyticsAvailability => ({
  available: false,
  unavailableReason: message,
});

export const isActiveStudent = (row: any): boolean => row?.isActive !== false;

function emptySeverityCounts(): Record<Severity, number> {
  return { HIGH: 0, MEDIUM: 0, LOW: 0 };
}

function countBySeverity(alerts: EarlyWarningAlert[]): Record<Severity, number> {
  const counts = emptySeverityCounts();
  for (const alert of alerts) counts[alert.severity] += 1;
  return counts;
}

/** Distinct students behind a set of alerts (the key opens with the student id). */
function countStudentsForAlerts(alerts: EarlyWarningAlert[]): number {
  const students = new Set<string>();
  for (const alert of alerts) students.add(String(alert.alertKey).split('::')[0]);
  return students.size;
}

function highestSeverityOf(alerts: EarlyWarningAlert[]): Severity | null {
  const rank: Record<Severity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  let highest: Severity | null = null;
  for (const alert of alerts) {
    if (highest === null || rank[alert.severity] > rank[highest]) highest = alert.severity;
  }
  return highest;
}

/* ==========================================================================
 * Filtering — applied in exactly one place so every metric sees one state
 * ========================================================================== */

function inRange(day: string, filters: AnalyticsFilters): boolean {
  if (filters.from && day < filters.from) return false;
  if (filters.to && day > filters.to) return false;
  return true;
}

function filterRows(raw: RowBucket, filters: AnalyticsFilters): FilteredRows {
  const marks: any[] = [];
  const counselling: any[] = [];
  const meetings: any[] = [];
  const achievements: any[] = [];
  const documents: any[] = [];
  const undated = { counselling: 0, meetings: 0, achievements: 0, certificates: 0 };

  const anyRange = filters.from !== null || filters.to !== null;

  for (const row of raw.marks) {
    if (filters.semester !== null && Number(row?.semesterNumber) !== filters.semester) continue;
    const day = ANALYTICS_DATE_BASIS.mark(row);
    // Marks always carry record timestamps, so there is nothing undated to hide;
    // a range simply narrows them.
    if (day && !inRange(day, filters)) continue;
    if (!day && anyRange) continue;
    marks.push(row);
  }

  // Step 4 rule: while a range is active an undated event is excluded rather
  // than given a synthetic date. With no range it is still a stored record.
  const keep = (day: string, family: keyof typeof undated): boolean => {
    if (!day) {
      undated[family] += 1;
      return !anyRange;
    }
    return inRange(day, filters);
  };

  for (const row of raw.counselling) {
    if (keep(ANALYTICS_DATE_BASIS.counselling(row), 'counselling')) counselling.push(row);
  }
  for (const row of raw.meetings) {
    if (keep(ANALYTICS_DATE_BASIS.meeting(row), 'meetings')) meetings.push(row);
  }
  for (const row of raw.achievements) {
    if (keep(ANALYTICS_DATE_BASIS.achievement(row), 'achievements')) achievements.push(row);
  }
  for (const row of raw.documents) {
    // Only real certificates are counted; a student-details form is never one
    // (Step 4 rule, via the shared predicate).
    if (!isCertificateDocument(row)) continue;
    if (keep(ANALYTICS_DATE_BASIS.certificate(row), 'certificates')) documents.push(row);
  }

  return {
    students: raw.students,
    faculty: raw.faculty,
    assignments: raw.assignments,
    // Academic records are CURRENT STATE: clearance declarations can live in a
    // later semester row, so the arrear rule always receives every row.
    records: raw.records,
    // Growth goals and follow-ups are CURRENT STATE too (Step 14): their
    // statuses are "as of now", so neither the date range nor the semester
    // filter narrows them — same contract as assignments and arrears.
    growthGoals: raw.growthGoals,
    followUps: raw.followUps,
    marks,
    counselling,
    meetings,
    achievements,
    documents,
    undated,
  };
}

function mergeBuckets(buckets: RowBucket[]): RowBucket {
  const merged = emptyBucket();
  for (const bucket of buckets) {
    merged.students.push(...bucket.students);
    merged.faculty.push(...bucket.faculty);
    merged.assignments.push(...bucket.assignments);
    merged.marks.push(...bucket.marks);
    merged.records.push(...bucket.records);
    merged.counselling.push(...bucket.counselling);
    merged.meetings.push(...bucket.meetings);
    merged.achievements.push(...bucket.achievements);
    merged.documents.push(...bucket.documents);
    merged.growthGoals.push(...bucket.growthGoals);
    merged.followUps.push(...bucket.followUps);
  }
  return merged;
}

function emptyBucket(): RowBucket {
  return {
    students: [],
    faculty: [],
    assignments: [],
    marks: [],
    records: [],
    counselling: [],
    meetings: [],
    achievements: [],
    documents: [],
    growthGoals: [],
    followUps: [],
  };
}

function buildPresence(raw: RowBucket): PresenceCounts {
  let markRowsComparable = 0;
  let markRowsWithScores = 0;
  for (const row of raw.marks) {
    const subject = buildSubjectPerformance(row);
    if (subject.recordedComponents > 0) markRowsWithScores += 1;
    const comparison = subject.comparisons[0];
    if (comparison && comparison.direction !== 'INSUFFICIENT_DATA') markRowsComparable += 1;
  }

  return {
    markRows: raw.marks.length,
    markRowsComparable,
    markRowsWithScores,
    academicRecords: raw.records.length,
    studentsWithArrearDeclarations: raw.students.filter((student) => {
      const cleared = Array.isArray(student?.clearedSubjects) ? student.clearedSubjects.length : 0;
      const history = Array.isArray(student?.arrearHistory) ? student.arrearHistory.length : 0;
      return cleared + history > 0;
    }).length,
    counsellingRows: raw.counselling.length,
    meetingRows: raw.meetings.length,
    achievementRows: raw.achievements.length,
    certificateRows: raw.documents.filter((doc) => isCertificateDocument(doc)).length,
    growthGoalRows: raw.growthGoals.length,
    followUpRows: raw.followUps.length,
  };
}

/* ==========================================================================
 * Per-student facts — computed ONCE for the caller's whole scope and shared by
 * the overview and every department row, so the two can never disagree
 * ========================================================================== */

function groupByStudent(rows: any[], field: 'student' | 'studentId'): Map<string, any[]> {
  const map = new Map<string, any[]>();
  for (const row of rows) {
    const key = idOf(row?.[field]);
    if (!key) continue;
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

function buildStudentFacts(filtered: FilteredRows, ctx: AggContext): Map<string, StudentFacts> {
  const facts = new Map<string, StudentFacts>();
  const semester = ctx.filters.semester;

  const marksByStudent = groupByStudent(filtered.marks, 'student');
  const recordsByStudent = groupByStudent(filtered.records, 'student');

  const sessionsByStudent = new Map<string, number>();
  for (const row of filtered.counselling) {
    const key = idOf(row?.student);
    if (key) sessionsByStudent.set(key, (sessionsByStudent.get(key) || 0) + 1);
  }
  for (const row of filtered.meetings) {
    const key = idOf(row?.student);
    if (key) sessionsByStudent.set(key, (sessionsByStudent.get(key) || 0) + 1);
  }

  const achievementCounts = new Map<string, { total: number; verified: number }>();
  for (const row of filtered.achievements) {
    const key = idOf(row?.student);
    if (!key) continue;
    const entry = achievementCounts.get(key) || { total: 0, verified: 0 };
    entry.total += 1;
    if (isVerifiedAchievement(row)) entry.verified += 1;
    achievementCounts.set(key, entry);
  }

  const certificateCounts = new Map<string, { total: number; verified: number }>();
  for (const row of filtered.documents) {
    const key = idOf(row?.studentId ?? row?.student);
    if (!key) continue;
    const entry = certificateCounts.get(key) || { total: 0, verified: 0 };
    entry.total += 1;
    if (isVerifiedDocument(row)) entry.verified += 1;
    certificateCounts.set(key, entry);
  }

  for (const student of filtered.students) {
    const id = idOf(student?._id);
    if (!id) continue;

    const marks = marksByStudent.get(id) || [];
    const records = recordsByStudent.get(id) || [];
    const stats = calculateArrearStatistics(
      records,
      student?.clearedSubjects || [],
      student?.arrearHistory || []
    );

    // Step 1 direction tallies for THIS student, via the Step 3 summariser.
    const academic = summariseAcademic(computeAcademicPerformance(marks));

    // Step 2 conditions, computed by the Step 2 engine, then narrowed by the
    // semester filter on the semester each condition was incurred in.
    const declineAlerts = marksDeclineAlerts(id, marks as any, ctx.rules, ctx.followUpLookup);
    const arrearAlertsAll = activeArrearAlerts(
      id,
      {
        semesters: records,
        clearedSubjects: student?.clearedSubjects || [],
        arrearHistory: student?.arrearHistory || [],
      } as any,
      ctx.rules,
      ctx.followUpLookup
    );
    const arrearAlerts =
      semester === null ? arrearAlertsAll : arrearAlertsAll.filter((a) => a.semester === semester);

    const activeDetails =
      semester === null
        ? stats.activeArrearDetails
        : stats.activeArrearDetails.filter((detail) => detail.semester === semester);
    const clearedCount =
      semester === null
        ? stats.clearedCount
        : stats.arrearHistory.filter(
            (entry) => entry.status === 'CLEARED' && entry.originalSemester === semester
          ).length;

    const achievements = achievementCounts.get(id) || { total: 0, verified: 0 };
    const certificates = certificateCounts.get(id) || { total: 0, verified: 0 };

    facts.set(id, {
      id,
      hasMarks: academic.hasMarks,
      improvedSubjects: academic.improvedSubjects,
      declinedSubjects: academic.declinedSubjects,
      activeArrears: activeDetails.length,
      clearedArrears: clearedCount,
      declineAlerts,
      arrearAlerts,
      counsellingSessions: sessionsByStudent.get(id) || 0,
      achievements: achievements.total,
      verifiedAchievements: achievements.verified,
      certificates: certificates.total,
      verifiedCertificates: certificates.verified,
    });
  }

  return facts;
}

/* ==========================================================================
 * Aggregation — one function, used for the whole scope AND for every department
 * ========================================================================== */

function aggregate(
  raw: RowBucket,
  presence: PresenceCounts,
  facts: Map<string, StudentFacts>,
  ctx: AggContext
): AnalyticsOverview {
  const filtered = filterRows(raw, ctx.filters);
  const students = filtered.students;
  const totalStudents = students.length;
  const factFor = (student: any): StudentFacts | undefined => facts.get(idOf(student?._id));

  /* ---- students ---------------------------------------------------------- */
  const studentsBlock: StudentsBlock = {
    ...ok(),
    totalStudents,
    inactiveStudents: ctx.inactiveStudents,
    studentsWithoutDepartment: ctx.studentsWithoutDepartment,
    departmentsCovered: new Set(students.map((s) => idOf(s?.department)).filter(Boolean)).size,
  };

  /* ---- faculty / mentors ------------------------------------------------- */
  const mentorIds = new Set<string>();
  for (const assignment of filtered.assignments) mentorIds.add(idOf(assignment?.mentor));
  const scopeFacultyIds = new Set(filtered.faculty.map((f) => idOf(f?._id)));
  const distinctMentors = filtered.faculty.filter((f) => mentorIds.has(idOf(f?._id))).length;

  const facultyBlock: FacultyBlock = {
    ...ok(),
    totalFaculty: filtered.faculty.length,
    activeFaculty: filtered.faculty.filter((f) => f?.isActive !== false).length,
    distinctMentors,
    mentorsWithMentees: distinctMentors,
    mentorsWithoutMentees: Math.max(0, filtered.faculty.length - distinctMentors),
    mentorsOutsideScope: Array.from(mentorIds).filter((id) => !scopeFacultyIds.has(id)).length,
  };

  /* ---- mentor assignment coverage ---------------------------------------- */
  const assignedStudentIds = new Set<string>();
  for (const assignment of filtered.assignments) {
    const studentId = idOf(assignment?.student);
    if (facts.has(studentId)) assignedStudentIds.add(studentId);
  }
  const assignedMentees = assignedStudentIds.size;

  const mentorCoverage: MentorCoverageBlock = {
    available: totalStudents > 0,
    unavailableReason:
      totalStudents > 0
        ? null
        : 'No active students are in scope, so a coverage percentage cannot be computed.',
    assignedMentees,
    unassignedStudents: Math.max(0, totalStudents - assignedMentees),
    coveragePercent: totalStudents > 0 ? pct(assignedMentees, totalStudents) : null,
  };

  /* ---- academic performance (Step 1 engine over the filtered rows) -------- */
  const perf = computeAcademicPerformance(filtered.marks);
  let studentsWithMarks = 0;
  let studentsWithImprovement = 0;
  let studentsWithDecline = 0;
  for (const student of students) {
    const fact = factFor(student);
    if (!fact) continue;
    if (fact.hasMarks) studentsWithMarks += 1;
    if (fact.improvedSubjects > 0) studentsWithImprovement += 1;
    if (fact.declinedSubjects > 0) studentsWithDecline += 1;
  }

  let academicBlock: AcademicBlock;
  if (presence.markRows === 0) {
    academicBlock = {
      ...unavailable('No internal assessment marks are stored for any student in this scope.'),
      studentsWithMarks: 0,
      studentsWithoutMarks: totalStudents,
      subjectsAnalyzed: 0,
      recordedComponents: 0,
      missingComponents: 0,
      averageInternalPercentage: null,
      averageEndSemPercentage: null,
      studentsWithImprovement: 0,
      studentsWithDecline: 0,
      comparisons: emptyDirectionTally(),
      trend: [],
    };
  } else if (presence.markRowsWithScores === 0) {
    academicBlock = {
      ...unavailable(
        'Mark rows exist, but no IA1, IA2 or End-Semester score has been entered, so no average can be computed.'
      ),
      studentsWithMarks,
      studentsWithoutMarks: Math.max(0, totalStudents - studentsWithMarks),
      subjectsAnalyzed: perf.summary.subjectsRecorded,
      recordedComponents: 0,
      missingComponents: perf.summary.internal.missing + perf.summary.endSemester.missing,
      averageInternalPercentage: null,
      averageEndSemPercentage: null,
      studentsWithImprovement: 0,
      studentsWithDecline: 0,
      comparisons: perf.summary.ia1ToIa2,
      trend: perf.trend,
    };
  } else {
    academicBlock = {
      ...ok(),
      studentsWithMarks,
      studentsWithoutMarks: Math.max(0, totalStudents - studentsWithMarks),
      subjectsAnalyzed: perf.summary.subjectsRecorded,
      recordedComponents: perf.summary.internal.recorded + perf.summary.endSemester.recorded,
      missingComponents: perf.summary.internal.missing + perf.summary.endSemester.missing,
      averageInternalPercentage: perf.summary.internal.averagePercentage,
      averageEndSemPercentage: perf.summary.endSemester.averagePercentage,
      studentsWithImprovement,
      studentsWithDecline,
      comparisons: perf.summary.ia1ToIa2,
      trend: perf.trend,
    };
  }

  /* ---- active arrears (existing business rule, current state) ------------ */
  let activeArrears = 0;
  let clearedArrears = 0;
  let studentsWithActiveArrears = 0;
  let studentsWithClearedArrears = 0;
  for (const student of students) {
    const fact = factFor(student);
    if (!fact) continue;
    activeArrears += fact.activeArrears;
    clearedArrears += fact.clearedArrears;
    if (fact.activeArrears > 0) studentsWithActiveArrears += 1;
    if (fact.clearedArrears > 0) studentsWithClearedArrears += 1;
  }

  const arrearSources = presence.academicRecords + presence.studentsWithArrearDeclarations;
  const arrearsBlock: ArrearBlock =
    arrearSources === 0
      ? {
          ...unavailable(
            'No semester result or arrear history is stored for any student in this scope, so "no arrears" cannot be verified.'
          ),
          activeArrears: 0,
          clearedArrears: 0,
          historicalArrears: 0,
          studentsWithActiveArrears: 0,
          studentsWithClearedArrears: 0,
          studentsClearOfArrears: totalStudents,
          academicRecords: 0,
          semesterScoped: ctx.filters.semester !== null,
        }
      : {
          ...ok(),
          activeArrears,
          clearedArrears,
          historicalArrears: activeArrears + clearedArrears,
          studentsWithActiveArrears,
          studentsWithClearedArrears,
          studentsClearOfArrears: Math.max(0, totalStudents - studentsWithActiveArrears),
          academicRecords: presence.academicRecords,
          semesterScoped: ctx.filters.semester !== null,
        };

  /* ---- verified early warnings (Step 2 conditions only) ------------------ */
  const allAlerts: EarlyWarningAlert[] = [];
  for (const student of students) {
    const fact = factFor(student);
    if (!fact) continue;
    allAlerts.push(...fact.declineAlerts, ...fact.arrearAlerts);
  }
  const deduped = dedupeAlerts(allAlerts);
  const declineAlerts = deduped.filter((alert) => alert.type === 'MARKS_DECLINE');
  const arrearAlerts = deduped.filter((alert) => alert.type === 'ACTIVE_ARREAR');
  const warningSummary = summariseWarnings(deduped);

  const marksDeclineBlock: WarningConditionBlock =
    presence.markRows === 0
      ? {
          ...unavailable('No internal assessment marks are stored for any student in this scope.'),
          alerts: 0,
          studentsAffected: 0,
          bySeverity: emptySeverityCounts(),
          pendingFollowUps: 0,
        }
      : presence.markRowsComparable === 0
        ? {
            ...unavailable(
              'No subject has both IA1 and IA2 recorded, so a decline cannot be verified from the stored marks.'
            ),
            alerts: 0,
            studentsAffected: 0,
            bySeverity: emptySeverityCounts(),
            pendingFollowUps: 0,
          }
        : {
            ...ok(),
            alerts: declineAlerts.length,
            studentsAffected: countStudentsForAlerts(declineAlerts),
            bySeverity: countBySeverity(declineAlerts),
            pendingFollowUps: summariseWarnings(declineAlerts).pendingFollowUps,
          };

  const activeArrearBlock: WarningConditionBlock =
    arrearSources === 0
      ? {
          ...unavailable(
            'No semester result or arrear history is stored for any student in this scope, so an active arrear cannot be verified.'
          ),
          alerts: 0,
          studentsAffected: 0,
          bySeverity: emptySeverityCounts(),
          pendingFollowUps: 0,
        }
      : {
          ...ok(),
          alerts: arrearAlerts.length,
          studentsAffected: countStudentsForAlerts(arrearAlerts),
          bySeverity: countBySeverity(arrearAlerts),
          pendingFollowUps: summariseWarnings(arrearAlerts).pendingFollowUps,
        };

  const warningsAvailable = marksDeclineBlock.available || activeArrearBlock.available;
  const warningsBlock: WarningsBlock = {
    available: warningsAvailable,
    unavailableReason: warningsAvailable
      ? null
      : 'Neither warning condition can be verified: there is no comparable IA1/IA2 assessment and no arrear record in this scope.',
    marksDecline: marksDeclineBlock,
    activeArrear: activeArrearBlock,
    totalWarnings: warningSummary.total,
    studentsAtRisk: countStudentsForAlerts(deduped),
    pendingFollowUps: warningSummary.pendingFollowUps,
  };

  /* ---- counselling activity --------------------------------------------- */
  const studentsWithSessions = new Set<string>();
  for (const row of filtered.counselling) studentsWithSessions.add(idOf(row?.student));
  for (const row of filtered.meetings) studentsWithSessions.add(idOf(row?.student));

  const countedSessions = filtered.counselling.length + filtered.meetings.length;
  const inScopeSessions = presence.counsellingRows + presence.meetingRows;
  const undatedSessions = filtered.undated.counselling + filtered.undated.meetings;

  let lastActivity: string | null = null;
  const consider = (day: string): void => {
    if (day && (lastActivity === null || day > lastActivity)) lastActivity = day;
  };
  for (const row of filtered.counselling) consider(ANALYTICS_DATE_BASIS.counselling(row));
  for (const row of filtered.meetings) consider(ANALYTICS_DATE_BASIS.meeting(row));

  const byCategory = COUNSELLING_5_CATEGORIES.map((category) => ({ category, count: 0 }));
  for (const row of filtered.counselling) {
    const categories: any[] = Array.isArray(row?.categories)
      ? row.categories
      : row?.category
        ? [row.category]
        : [];
    for (const category of categories) {
      const entry = byCategory.find((item) => item.category === category);
      if (entry) entry.count += 1;
    }
  }

  const counsellingBlock: CounsellingBlock = {
    available: inScopeSessions > 0,
    unavailableReason:
      inScopeSessions > 0
        ? null
        : 'No counselling or meeting record exists for any student in this scope.',
    counsellingSessions: filtered.counselling.length,
    meetings: filtered.meetings.length,
    sessions: countedSessions,
    studentsWithSessions: studentsWithSessions.size,
    studentsWithoutSessions: Math.max(0, totalStudents - studentsWithSessions.size),
    lastActivity,
    byCategory,
    inScopeRecords: inScopeSessions,
    outOfRangeRecords: Math.max(0, inScopeSessions - countedSessions - undatedSessions),
    undatedRecords: undatedSessions,
  };

  /* ---- achievements ------------------------------------------------------ */
  let verifiedAchievements = 0;
  let rejectedAchievements = 0;
  const achievementStudents = new Set<string>();
  for (const row of filtered.achievements) {
    achievementStudents.add(idOf(row?.student));
    if (isVerifiedAchievement(row)) verifiedAchievements += 1;
    if (isRejectedVerification(row?.verificationStatus)) rejectedAchievements += 1;
  }
  const achievementsBlock: RecordCountBlock = {
    available: presence.achievementRows > 0,
    unavailableReason:
      presence.achievementRows > 0
        ? null
        : 'No achievement record exists for any student in this scope.',
    total: filtered.achievements.length,
    verified: verifiedAchievements,
    pending: Math.max(
      0,
      filtered.achievements.length - verifiedAchievements - rejectedAchievements
    ),
    rejected: rejectedAchievements,
    studentsWith: achievementStudents.size,
    inScopeRecords: presence.achievementRows,
    outOfRangeRecords: Math.max(
      0,
      presence.achievementRows - filtered.achievements.length - filtered.undated.achievements
    ),
    undatedRecords: filtered.undated.achievements,
  };

  /* ---- certificates ------------------------------------------------------ */
  let verifiedCertificates = 0;
  let rejectedCertificates = 0;
  const certificateStudents = new Set<string>();
  for (const row of filtered.documents) {
    certificateStudents.add(idOf(row?.studentId ?? row?.student));
    if (isVerifiedDocument(row)) verifiedCertificates += 1;
    if (isRejectedVerification(row?.verificationStatus)) rejectedCertificates += 1;
  }
  const certificatesBlock: RecordCountBlock = {
    available: presence.certificateRows > 0,
    unavailableReason:
      presence.certificateRows > 0
        ? null
        : 'No certificate document exists for any student in this scope.',
    total: filtered.documents.length,
    verified: verifiedCertificates,
    pending: Math.max(
      0,
      filtered.documents.length - verifiedCertificates - rejectedCertificates
    ),
    rejected: rejectedCertificates,
    studentsWith: certificateStudents.size,
    inScopeRecords: presence.certificateRows,
    outOfRangeRecords: Math.max(
      0,
      presence.certificateRows - filtered.documents.length - filtered.undated.certificates
    ),
    undatedRecords: filtered.undated.certificates,
  };

  /* ---- growth goals (Step 14 — recorded statuses, no invented percentage) -- */
  const growthGoalStatuses = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
  const growthByStatus = new Map<string, number>(growthGoalStatuses.map((s) => [s, 0]));
  let growthActive = 0;
  let growthCompleted = 0;
  let growthCancelled = 0;
  const growthStudents = new Set<string>();
  for (const row of filtered.growthGoals) {
    growthStudents.add(idOf(row?.student));
    const status = growthGoalStatuses.includes(row?.status as any) ? String(row.status) : 'OPEN';
    growthByStatus.set(status, (growthByStatus.get(status) || 0) + 1);
    if (status === 'OPEN' || status === 'IN_PROGRESS') growthActive += 1;
    else if (status === 'COMPLETED') growthCompleted += 1;
    else growthCancelled += 1;
  }
  const growthPlansBlock: GrowthPlansBlock = {
    available: presence.growthGoalRows > 0,
    unavailableReason:
      presence.growthGoalRows > 0
        ? null
        : 'No growth goal is stored for any student in this scope — the Growth Plan surface has not been used here yet.',
    total: filtered.growthGoals.length,
    active: growthActive,
    completed: growthCompleted,
    cancelled: growthCancelled,
    studentsWithGoals: growthStudents.size,
    studentsWithoutGoals: Math.max(0, totalStudents - growthStudents.size),
    byStatus: growthGoalStatuses.map((status) => ({ status, count: growthByStatus.get(status) || 0 })),
  };

  /* ---- early-warning follow-ups (Step 14 — counts only, never the note) --- */
  const followUpStatuses = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED'] as const;
  const followByStatus = new Map<string, number>(followUpStatuses.map((s) => [s, 0]));
  let followActive = 0;
  let followResolved = 0;
  let followDismissed = 0;
  const followStudents = new Set<string>();
  for (const row of filtered.followUps) {
    followStudents.add(idOf(row?.student));
    const status = followUpStatuses.includes(row?.status as any) ? String(row.status) : 'OPEN';
    followByStatus.set(status, (followByStatus.get(status) || 0) + 1);
    if (status === 'RESOLVED') followResolved += 1;
    else if (status === 'DISMISSED') followDismissed += 1;
    else followActive += 1;
  }
  const followUpsBlock: FollowUpsBlock = {
    available: presence.followUpRows > 0,
    unavailableReason:
      presence.followUpRows > 0
        ? null
        : 'No early-warning follow-up record exists for any student in this scope.',
    total: filtered.followUps.length,
    active: followActive,
    resolved: followResolved,
    dismissed: followDismissed,
    studentsAffected: followStudents.size,
    byStatus: followUpStatuses.map((status) => ({ status, count: followByStatus.get(status) || 0 })),
  };

  return {
    students: studentsBlock,
    faculty: facultyBlock,
    mentorCoverage,
    academic: academicBlock,
    arrears: arrearsBlock,
    warnings: warningsBlock,
    counselling: counsellingBlock,
    achievements: achievementsBlock,
    certificates: certificatesBlock,
    growthPlans: growthPlansBlock,
    followUps: followUpsBlock,
  };
}

function emptyDirectionTally(): DirectionTally {
  return { improved: 0, declined: 0, unchanged: 0, insufficientData: 0 };
}

/* ==========================================================================
 * Public entry point
 * ========================================================================== */

export function buildAnalytics(input: AnalyticsInput): AnalyticsResult {
  const rawFilters = input.filters || EMPTY_FILTERS;

  // The academic-year preset is a convenience over the date window; an explicit
  // from/to always wins and the two are never combined (the controller refuses
  // that combination too).
  const window =
    rawFilters.academicYear && rawFilters.from === null && rawFilters.to === null
      ? academicYearWindow(rawFilters.academicYear)
      : null;

  const filters: AnalyticsFilters = {
    departmentId: rawFilters.departmentId ?? null,
    semester: rawFilters.semester ?? null,
    from: rawFilters.from ?? window?.from ?? null,
    to: rawFilters.to ?? window?.to ?? null,
    academicYear: rawFilters.academicYear ?? null,
  };

  const departmentRows = (input.departments || [])
    .map((row) => ({
      id: idOf(row?._id),
      code: String(row?.code || ''),
      name: String(row?.name || 'Unnamed department'),
      hodName: String(row?.hod || ''),
    }))
    .filter((row) => row.id);
  const departmentById = new Map(departmentRows.map((row) => [row.id, row]));

  const batchNames = input.batchNames || new Map<string, string>();
  const mentorNames = input.mentorNames || new Map<string, string>();
  const followUpLookup = input.followUpLookup || new Map<string, FollowUpLookup>();

  const allStudents = Array.isArray(input.students) ? input.students : [];
  const activeStudents = allStudents.filter(isActiveStudent);

  const studentById = new Map<string, any>();
  for (const student of activeStudents) {
    const id = idOf(student?._id);
    if (id) studentById.set(id, student);
  }

  const isKnownDepartment = (value: string): boolean => departmentById.has(value);

  /* ---- bucket every row by the owning student's department ---------------- */
  const buckets = new Map<string, RowBucket>();
  const bucketFor = (key: string): RowBucket => {
    const existing = buckets.get(key);
    if (existing) return existing;
    const created = emptyBucket();
    buckets.set(key, created);
    return created;
  };
  const keyFor = (departmentId: string): string =>
    isKnownDepartment(departmentId) ? departmentId : UNASSIGNED_DEPARTMENT;

  for (const student of activeStudents) {
    bucketFor(keyFor(idOf(student?.department))).students.push(student);
  }

  // Inactive records are bucketed too so their count follows the department
  // filter instead of being reported institution-wide regardless of scope.
  let inactiveInScope = 0;
  for (const student of allStudents) {
    if (isActiveStudent(student)) continue;
    if (filters.departmentId !== null && idOf(student?.department) !== filters.departmentId) continue;
    inactiveInScope += 1;
  }

  const bucketOfRow = (row: any, field: 'student' | 'studentId'): RowBucket | null => {
    const studentId = idOf(row?.[field]);
    if (!studentId) return null;
    const student = studentById.get(studentId);
    if (!student) return null; // inactive or out-of-scope student
    return bucketFor(keyFor(idOf(student?.department)));
  };

  for (const row of input.marks || []) bucketOfRow(row, 'student')?.marks.push(row);
  for (const row of input.records || []) bucketOfRow(row, 'student')?.records.push(row);
  for (const row of input.counselling || []) bucketOfRow(row, 'student')?.counselling.push(row);
  for (const row of input.meetings || []) bucketOfRow(row, 'student')?.meetings.push(row);
  for (const row of input.achievements || []) bucketOfRow(row, 'student')?.achievements.push(row);
  for (const row of input.documents || []) bucketOfRow(row, 'studentId')?.documents.push(row);
  for (const row of input.assignments || []) bucketOfRow(row, 'student')?.assignments.push(row);
  for (const row of input.growthGoals || []) bucketOfRow(row, 'student')?.growthGoals.push(row);
  for (const row of input.followUps || []) bucketOfRow(row, 'student')?.followUps.push(row);

  for (const faculty of input.faculty || []) {
    bucketFor(keyFor(idOf(faculty?.department))).faculty.push(faculty);
  }

  const unassignedBucket = buckets.get(UNASSIGNED_DEPARTMENT) || emptyBucket();

  /* ---- department selection (a filter can only NARROW, never widen) ------- */
  const selectedDepartmentIds = departmentRows
    .map((row) => row.id)
    .filter((id) => filters.departmentId === null || id === filters.departmentId);

  const scopeBuckets = selectedDepartmentIds.map((id) => buckets.get(id) || emptyBucket());
  const scopeRaw =
    filters.departmentId === null
      ? mergeBuckets([...scopeBuckets, unassignedBucket])
      : mergeBuckets(scopeBuckets);

  const ctx: AggContext = {
    now: input.now,
    filters,
    rules: input.rules,
    followUpLookup,
    mentorNames,
    batchNames,
    departmentNameOf: (id) => departmentById.get(id)?.name || 'No department',
    inactiveStudents: inactiveInScope,
    studentsWithoutDepartment: filters.departmentId === null ? unassignedBucket.students.length : 0,
  };

  /* ---- one facts pass for the whole scope, reused by every department row -- */
  const facts = buildStudentFacts(filterRows(scopeRaw, filters), ctx);

  const overviewPresence = buildPresence(scopeRaw);
  const overview = aggregate(scopeRaw, overviewPresence, facts, ctx);
  const totalScopeStudents = overview.students.totalStudents;

  const departmentAnalytics: DepartmentAnalytics[] = selectedDepartmentIds.map((departmentId) => {
    const raw = buckets.get(departmentId) || emptyBucket();
    const presence = buildPresence(raw);
    const summary = aggregate(raw, presence, facts, ctx);
    const department = departmentById.get(departmentId)!;
    return {
      ...summary,
      departmentId,
      code: department.code,
      name: department.name,
      hodName: department.hodName,
      studentCount: summary.students.totalStudents,
      facultyCount: summary.faculty.totalFaculty,
      sharePercent:
        totalScopeStudents > 0 ? pct(summary.students.totalStudents, totalScopeStudents) : 0,
      dataAvailability: {
        marks: presence.markRows > 0,
        marksWithScores: presence.markRowsWithScores > 0,
        academicRecords: presence.academicRecords > 0,
        counselling: presence.counsellingRows + presence.meetingRows > 0,
        achievements: presence.achievementRows > 0,
        certificates: presence.certificateRows > 0,
        growthPlans: presence.growthGoalRows > 0,
        followUps: presence.followUpRows > 0,
      },
    };
  });

  /* ---- what the filters can actually offer ------------------------------- */
  const scopeDays: string[] = [];
  const pushDay = (day: string): void => {
    if (day) scopeDays.push(day);
  };
  for (const row of scopeRaw.counselling) pushDay(ANALYTICS_DATE_BASIS.counselling(row));
  for (const row of scopeRaw.meetings) pushDay(ANALYTICS_DATE_BASIS.meeting(row));
  for (const row of scopeRaw.achievements) pushDay(ANALYTICS_DATE_BASIS.achievement(row));
  for (const row of scopeRaw.documents) pushDay(ANALYTICS_DATE_BASIS.certificate(row));
  for (const row of scopeRaw.marks) pushDay(ANALYTICS_DATE_BASIS.mark(row));
  scopeDays.sort();

  const semesterSet = new Set<number>();
  for (const row of scopeRaw.marks) semesterSet.add(Number(row?.semesterNumber));
  for (const row of scopeRaw.records) semesterSet.add(Number(row?.semesterNumber));
  const semesters = Array.from(semesterSet)
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 8)
    .sort((a, b) => a - b);

  const yearSet = new Set<string>();
  for (const row of scopeRaw.counselling) pushDayToYears(ANALYTICS_DATE_BASIS.counselling(row), yearSet);
  for (const row of scopeRaw.meetings) pushDayToYears(ANALYTICS_DATE_BASIS.meeting(row), yearSet);
  for (const row of scopeRaw.achievements) pushDayToYears(ANALYTICS_DATE_BASIS.achievement(row), yearSet);
  for (const row of scopeRaw.documents) pushDayToYears(ANALYTICS_DATE_BASIS.certificate(row), yearSet);
  for (const row of scopeRaw.marks) pushDayToYears(ANALYTICS_DATE_BASIS.mark(row), yearSet);
  const academicYears = Array.from(yearSet).sort();

  return {
    generatedAt: input.now.toISOString(),
    filters: {
      applied: {
        departmentId: filters.departmentId,
        departmentName: filters.departmentId
          ? departmentById.get(filters.departmentId)?.name || null
          : null,
        semester: filters.semester,
        from: filters.from,
        to: filters.to,
        academicYearApplied: window ? filters.academicYear : null,
      },
      available: {
        departments: departmentRows.map(({ id, code, name }) => ({ id, code, name })),
        semesters,
        minDate: scopeDays[0] || null,
        maxDate: scopeDays[scopeDays.length - 1] || null,
        academicYears,
        academicYear: {
          supported: 'derived',
          convention: 'July-June',
          note:
            'No stored record carries an academic-year field. Choosing an academic year applies ' +
            'the equivalent July-June date range to the metrics that are date-filtered; academic ' +
            'marks are additionally filtered by the semester filter.',
        },
      },
    },
    definitions: [...ANALYTICS_METRIC_DEFINITIONS],
    rankingNote: ANALYTICS_RANKING_NOTE,
    privacyNote: ANALYTICS_PRIVACY_NOTE,
    dateNote: ANALYTICS_DATE_NOTE,
    overview,
    departments: departmentAnalytics,
    studentRows: buildStudentRows(scopeRaw, filters, facts, ctx),
  };
}

function pushDayToYears(day: string, into: Set<string>): void {
  const year = academicYearOf(day);
  if (year) into.add(year);
}

/* ==========================================================================
 * Drill-down rows
 * ========================================================================== */

function buildStudentRows(
  raw: RowBucket,
  filters: AnalyticsFilters,
  facts: Map<string, StudentFacts>,
  ctx: AggContext
): AnalyticsStudentRow[] {
  const filtered = filterRows(raw, filters);

  const mentorByStudent = new Map<string, string>();
  for (const assignment of filtered.assignments) {
    const studentId = idOf(assignment?.student);
    if (studentId && !mentorByStudent.has(studentId)) {
      mentorByStudent.set(studentId, idOf(assignment?.mentor));
    }
  }

  const rows: AnalyticsStudentRow[] = [];
  for (const student of filtered.students) {
    const id = idOf(student?._id);
    if (!id) continue;
    const fact = facts.get(id);
    if (!fact) continue;
    const departmentId = idOf(student?.department);
    const mentorId = mentorByStudent.get(id) || '';
    const alerts = [...fact.declineAlerts, ...fact.arrearAlerts];

    rows.push({
      id,
      registerNumber: String(student?.registerNumber || ''),
      fullName: String(student?.fullName || ''),
      departmentId,
      departmentName: ctx.departmentNameOf(departmentId),
      batchName: ctx.batchNames.get(idOf(student?.batch)) || '',
      year: typeof student?.year === 'number' ? student.year : null,
      section: String(student?.section || ''),
      mentorId,
      mentorName: mentorId ? ctx.mentorNames.get(mentorId) || '' : '',
      isActive: isActiveStudent(student),
      hasMarks: fact.hasMarks,
      activeArrears: fact.activeArrears,
      clearedArrears: fact.clearedArrears,
      marksDecline: fact.declineAlerts.length,
      activeArrearWarnings: fact.arrearAlerts.length,
      warnings: fact.declineAlerts.length + fact.arrearAlerts.length,
      highestSeverity: highestSeverityOf(alerts),
      counsellingSessions: fact.counsellingSessions,
      achievements: fact.achievements,
      verifiedAchievements: fact.verifiedAchievements,
      certificates: fact.certificates,
      verifiedCertificates: fact.verifiedCertificates,
    });
  }

  return rows;
}

/* ==========================================================================
 * Drill-down selection
 * ========================================================================== */

export interface DrillSelection {
  key: AnalyticsDrillKey;
  title: string;
  definition: string;
  /** Sort key used for the detail list (descending), or null for register order. */
  sort: 'activeArrears' | 'marksDecline' | 'counsellingSessions' | 'achievements' | null;
  matches: (row: AnalyticsStudentRow) => boolean;
}

export function drillSelection(key: AnalyticsDrillKey): DrillSelection {
  const base = DRILL_DEFINITIONS[key];
  switch (key) {
    case 'unassigned':
      return { key, ...base, sort: null, matches: (row) => !row.mentorId };
    case 'active-arrears':
      return { key, ...base, sort: 'activeArrears', matches: (row) => row.activeArrears > 0 };
    case 'marks-decline':
      return { key, ...base, sort: 'marksDecline', matches: (row) => row.marksDecline > 0 };
    case 'no-marks':
      return { key, ...base, sort: null, matches: (row) => !row.hasMarks };
    case 'counselling':
      return {
        key,
        ...base,
        sort: 'counsellingSessions',
        matches: (row) => row.counsellingSessions > 0,
      };
    case 'no-counselling':
      return { key, ...base, sort: null, matches: (row) => row.counsellingSessions === 0 };
    case 'achievements':
      return {
        key,
        ...base,
        sort: 'achievements',
        matches: (row) => row.verifiedAchievements > 0 || row.verifiedCertificates > 0,
      };
    case 'students':
    default:
      return {
        key: 'students',
        ...DRILL_DEFINITIONS.students,
        sort: null,
        matches: () => true,
      };
  }
}

/** Metric figure first, then register number — deterministic on every run. */
export function sortDrillRows(
  rows: AnalyticsStudentRow[],
  selection: DrillSelection
): AnalyticsStudentRow[] {
  return [...rows].sort((a, b) => {
    if (selection.sort) {
      const delta = (b[selection.sort] as number) - (a[selection.sort] as number);
      if (delta !== 0) return delta;
    }
    const left = a.registerNumber || a.fullName;
    const right = b.registerNumber || b.fullName;
    return left.localeCompare(right);
  });
}

/** Case-insensitive search over register number + name (the directory's fields). */
export function matchesSearch(row: AnalyticsStudentRow, query: string): boolean {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return (
    row.registerNumber.toLowerCase().includes(needle) ||
    row.fullName.toLowerCase().includes(needle)
  );
}
