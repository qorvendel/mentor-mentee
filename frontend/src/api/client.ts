/**
 * KSRCE Digital Mentor-Mentee System Typed API Client
 */

import type { RecordState, RecordPermissions } from '../lib/recordStatus';

export type { RecordState, RecordPermissions };

/** Every student record returned by the API carries the server-derived capabilities. */
export interface PermissionedRecord {
  _id: string;
  permissions: RecordPermissions;
  [key: string]: any;
}

export interface ApiResponse<T = any> {
  success: boolean;
  statusCode: number;
  message: string;
  data: T;
  errors?: any;
  meta?: { timestamp: string };
}

/**
 * `GET /api/students` â€” a genuinely paginated directory listing.
 *
 * `total` is the real number of students matching the filter (from
 * `countDocuments()`), not the length of the current page. `limit` is `null`
 * when the caller omitted it, in which case the whole filtered set is returned
 * in a single page (`pages === 1`).
 */
export interface StudentsListResponse {
  students: any[];
  total: number;
  page: number;
  limit: number | null;
  pages: number;
  hasMore: boolean;
}

/** Page sizes offered by the Students Master directory selector. */
export const STUDENT_PAGE_SIZES = [25, 50, 100, 250] as const;

/**
 * Additive list filters shared by the department / academic-year list APIs.
 *
 * Every field is optional: omitting one leaves the existing behaviour intact,
 * and the server remains authoritative about which records this user may see.
 */
export interface ScopeListParams {
  departmentId?: string;
  departmentCode?: string;
  academicYear?: string;
  year?: string | number;
  section?: string;
  status?: string;
  studentId?: string;
  page?: string | number;
  limit?: string | number;
}

/** Build a query string from optional scope filters, skipping blank values. */
function scopeQuery(params?: ScopeListParams | Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value) !== '') q.set(key, String(value));
  });
  const query = q.toString();
  return query ? `?${query}` : '';
}

/* ---------------------------------------------------------------- HOD types */

/**
 * ============================================================================
 * College-wide mentoring dashboard (`/api/admin/overview/*`)
 * ============================================================================
 *
 * ADMIN-only. Every number below is computed on the server from stored
 * Department / Faculty / Student / MentorAssignment / CounsellingRecord / Meeting
 * rows using the same shared arithmetic as the HOD dashboard, so the college
 * view and a department's own view can never disagree. The UI renders these
 * values as received and never recomputes coverage.
 */

export interface AdminMetricDefinitions {
  mentored: string;
  pending: string;
  mentors: string;
  coverage: string;
  sessions: string;
}

/** Level 1 — Admin college-wide overall dashboard. */
export interface AdminMentoringDashboardData {
  generatedAt: string;
  month: string;
  summary: {
    totalDepartments: number;
    totalHODs: number;
    totalFaculty: number;
    totalMentors: number;
    totalStudents: number;
    mentoredThisMonth: number;
    pendingStudents: number;
    overallMentoringCoverage: number;
    totalMentoringSessions: number;
    lastMentoringActivity: string | null;
    departmentsWithHod: number;
    departmentsWithoutHod: number;
    studentsWithoutDepartment: number;
  };
  coverage: { total: number; mentored: number; pending: number; percentage: number };
  /** College-wide PIE series: Mentored vs Pending for the current month. */
  pie: { month: string; mentored: number; pending: number; total: number };
  weeklyProgress: AdminWeeklyProgress[];
  definitions: AdminMetricDefinitions;
}

/** One row per HOD login, carrying that HOD's own department figures. */
export interface AdminHodRow {
  hodId: string;
  hodName: string;
  username: string;
  email: string;
  isActive: boolean;
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  students: number;
  faculty: number;
  mentors: number;
  mentoredThisMonth: number;
  mentoringCoverage: number;
  pendingStudents: number;
  totalMentoringSessions: number;
  lastMentoringActivity: string | null;
  hasDepartment: boolean;
}

export interface AdminHodOverviewData {
  month: string;
  totalHODs: number;
  hods: AdminHodRow[];
  definitions: AdminMetricDefinitions;
}

/** HOD Management tab — one row per HOD account (Admin account surface). */
export interface AdminHodManagementRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  department_id: string;
  department_name: string;
  department_code: string;
  is_active: 0 | 1;
  /** 1 only for accounts on the backend's reviewed demo-cleanup allowlist. */
  is_verified_demo: 0 | 1;
  last_login_at: string | null;
  created_at: string | null;
}

export interface AdminHodManagementData {
  hods: AdminHodManagementRow[];
  summary: { total: number; active: number; inactive: number };
}

/** Director Management tab — one row per independent DIRECTOR account. */
/**
 * @deprecated Legacy Principal Management row preserved solely so the archived
 * `AdminPrincipalManagement.tsx` component remains type-compatible. Backend
 * `/api/admin/principals*` endpoints were removed (404) and replaced by
 * Director Management (`/api/admin/directors*`).
 */
export interface AdminPrincipalManagementRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  is_active: 0 | 1;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string | null;
  /** One-time hand-off from create/reset; never stored on the row. */
  temporaryPassword?: string;
}

/** @deprecated See `AdminPrincipalManagementRow`. */
export interface AdminPrincipalManagementData {
  principals: AdminPrincipalManagementRow[];
  summary: { total: number; active: number; inactive: number };
}

export interface AdminDirectorManagementRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  designation: string;
  is_active: 0 | 1;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string | null;
  /** One-time hand-off from create/reset; never stored on the row. */
  temporaryPassword?: string;
}

export interface AdminDirectorManagementData {
  directors: AdminDirectorManagementRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  summary: { total: number; active: number; inactive: number };
}

/** One audit event shown in a Director's activity log. */
export interface AdminDirectorActivityEntry {
  id: string;
  action: string;
  entity: string;
  entity_id: string | null;
  details: Record<string, any> | string | null;
  user_id: string;
  user_name: string;
  user_role: string;
  ip_address: string | null;
  created_at: string | null;
}

export interface AdminDirectorActivityData {
  directorId: string;
  activity: AdminDirectorActivityEntry[];
  total: number;
}

/** One row per department, including departments with no students. */
export interface AdminDepartmentRow {
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  hodNames: string[];
  hodCount: number;
  students: number;
  totalStudents?: number;
  faculty: number;
  mentors: number;
  /** Distinct mentors holding at least one ACTIVE assignment in this department. */
  assignedMentors?: number;
  /** Share of the college's distinct assigned mentors (0-100, one decimal). */
  mentorPercentage?: number;
  /** College-wide distinct assigned mentors — the percentage denominator. */
  collegeAssignedMentors?: number;
  /** Students per assigned mentor, e.g. "20:1"; null when there are none. */
  studentMentorRatio?: string | null;
  mentorStudentRatio?: string | null;
  mentoredThisMonth: number;
  mentoringCoverage: number;
  pendingStudents: number;
  unassignedStudents: number;
  totalMentoringSessions: number;
  lastMentoringActivity: string | null;
}

export interface AdminDepartmentOverviewData {
  month: string;
  totalDepartments: number;
  /** College-wide distinct assigned mentors — shared denominator for every share. */
  totalAssignedMentors?: number;
  departments: AdminDepartmentRow[];
  definitions: AdminMetricDefinitions;
}

/** College-wide department comparison, highest coverage first. */
export interface AdminDepartmentComparisonRow {
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  students: number;
  totalStudents?: number;
  faculty?: number;
  mentors?: number;
  assignedMentors?: number;
  mentorPercentage?: number;
  studentMentorRatio?: string | null;
  mentorStudentRatio?: string | null;
  mentored: number;
  pending: number;
  coveragePercent: number;
  totalMentoringSessions: number;
}

export interface AdminDepartmentComparisonData {
  month: string;
  highestCoveragePercent: number;
  totalAssignedMentors?: number;
  departments: AdminDepartmentComparisonRow[];
  definitions: AdminMetricDefinitions;
}

/** Drill-down levels 2 and 3: Department -> HOD -> Mentor. */
export interface AdminDepartmentDetailData {
  department: { departmentId: string; departmentName: string; departmentCode: string; createdAt: string | null };
  summary: {
    totalStudents: number;
    totalFaculty: number;
    totalMentors: number;
    assignedMentors?: number;
    mentorPercentage?: number;
    collegeAssignedMentors?: number;
    studentMentorRatio?: string | null;
    mentorStudentRatio?: string | null;
    mentoredThisMonth: number;
    pendingStudents: number;
    overallMentoringCoverage: number;
    totalMentoringSessions: number;
    lastMentoringActivity: string | null;
    unassignedStudents: number;
  };
  pie: { month: string; mentored: number; pending: number; total: number };
  weeklyProgress: AdminWeeklyProgress[];
  hods: AdminHodRow[];
  mentors: AdminMentorCoverageRow[];
  definitions: AdminMetricDefinitions;
}

export interface AdminDepartmentMentorsData {
  department: { departmentId: string; departmentName: string; departmentCode: string };
  hod: AdminHodRow | null;
  hods: AdminHodRow[];
  mentors: AdminMentorCoverageRow[];
  definitions: AdminMetricDefinitions;
}

/** College-wide mentor rollup. Same shape as the HOD mentor-wise rows. */
export interface AdminMentorCoverageRow {
  mentorId: string;
  mentorName: string;
  employeeId: string;
  designation: string;
  department: string;
  isActive: boolean;
  totalMentees: number;
  mentoredThisMonth: number;
  pending: number;
  coveragePercent: number;
  sessionCount: number;
  lastMentoringDate: string | null;
}

/** Drill-down level 4: Mentor -> Student. */
export interface AdminMenteeRow {
  id: string;
  registerNumber: string;
  fullName: string;
  departmentId: string;
  departmentName: string;
  batch: string;
  year: number | null;
  section: string;
  isActive: boolean;
  assignmentId: string;
  assignedFrom: string | null;
  mentoredThisMonth: boolean;
  lastMentoringDate: string | null;
  sessionCount: number;
}

export interface AdminMentorDetailData {
  mentor: {
    mentorId: string;
    fullName: string;
    email: string;
    employeeId: string;
    designation: string;
    cabinLocation: string;
    phoneNumber: string;
    isActive: boolean;
    departmentId: string;
    departmentName: string;
  };
  mentees: AdminMenteeRow[];
  summary: {
    totalMentees: number;
    mentoredThisMonth: number;
    pending: number;
    coveragePercent: number;
    sessionCount: number;
    lastMentoringDate: string | null;
    departmentStudents: number;
    departmentCoveragePercent: number;
  };
  definitions: AdminMetricDefinitions;
}

export interface AdminWeeklyProgress {
  weekLabel: string;
  weekStart: string;
  weekEnd: string;
  sessions: number;
  studentsMentored: number;
  menteesEligible: number;
  coveragePercent: number;
}

export interface AdminReport30DayDepartmentRow {
  departmentId: string;
  departmentName: string;
  departmentCode: string;
  totalStudents: number;
  coveredStudents: number;
  pendingStudents: number;
  unassignedStudents: number;
  mentoringSessions: number;
  coveragePercent: number;
  weekly: AdminWeeklyProgress[];
}

export interface AdminReport30DayData {
  from: string;
  to: string;
  weeks: number;
  totals: {
    totalStudents: number;
    coveredStudents: number;
    pendingStudents: number;
    mentoringSessions: number;
    coveragePercent: number;
    departments: number;
  };
  weekly: AdminWeeklyProgress[];
  departments: AdminReport30DayDepartmentRow[];
  definitions: AdminMetricDefinitions;
}

export interface HodDashboardData {
  department: { id?: string; name: string; code: string; hodName: string };
  summary: {
    totalStudents: number;
    totalFaculty: number;
    totalMentors: number;
    /** Distinct faculty holding at least one ACTIVE assignment in this department. */
    assignedMentors?: number;
    /** Share of the college's distinct assigned mentors (0-100, one decimal). */
    mentorPercentage?: number;
    /** College-wide distinct assigned mentors — the percentage denominator. */
    collegeAssignedMentors?: number;
    /** Students per assigned mentor, e.g. "20:1"; null when there are none. */
    studentMentorRatio?: string | null;
    mentorStudentRatio?: string | null;
    /** Distinct students holding at least one active mentor assignment. */
    assignedMentees: number;
    mentoredThisMonth: number;
    studentsNotMentoredThisMonth: number;
    overallMentoringCoverage: number;
    totalMentoringSessions: number;
    lastMentoringActivity: string | null;
  };
  assignedMentors?: number;
  mentorPercentage?: number;
  collegeAssignedMentors?: number;
  studentMentorRatio?: string | null;
  mentorStudentRatio?: string | null;
  coverage: { total: number; mentored: number; pending: number; percentage: number };
  /** Monthly PIE series: Mentored vs Pending for the reporting month. */
  pie: { month: string; mentored: number; pending: number; total: number };
  mentorWise: HodMentorWiseRow[];
  weeklyProgress: HodWeeklyProgress[];
}

export interface HodMentorWiseRow {
  mentorId: string;
  mentorName: string;
  employeeId: string;
  designation: string;
  department: string;
  isActive: boolean;
  totalMentees: number;
  mentoredThisMonth: number;
  pending: number;
  coveragePercent: number;
  sessionCount: number;
  lastMentoringDate: string | null;
}

export interface HodMenteeRow {
  id: string;
  registerNumber: string;
  fullName: string;
  batch: string;
  year: number | null;
  section: string;
  isActive?: boolean;
  mentorId?: string;
  mentorName?: string;
  mentoredThisMonth: boolean;
  lastMentoringDate: string | null;
  sessionCount: number;
  /** Sessions inside the selected reporting month (mentor detail rows). */
  sessionsThisMonth?: number;
}

/** One mentor-assignment transition (current or historical) for a faculty member. */
export interface HodMentorAssignmentRow {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  status: 'ACTIVE' | 'COMPLETED' | 'TRANSFERRED' | string;
  assignedFrom: string | null;
  assignedUntil: string | null;
  changeReason: string;
  /** True for the single ACTIVE assignment on this student. */
  isCurrent: boolean;
}

/** A counselling record the faculty member authored, for one of their mentees. */
export interface HodMentorCounsellingRow {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  date: string | null;
  categories: string[];
  discussionWith: string[];
  recordKind: string;
  status: string;
  followUpDate: string;
  concernReason: string;
  observation: string;
  skillNeedingImprovement: string;
  actionPlan: string;
  expectedImprovement: string;
  studentFeedback: string;
  mentorRemarks: string;
  evidenceCount: number;
}

/** A Saturday / individual meeting conducted by the faculty member. */
export interface HodMentorMeetingRow {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  meetingDate: string;
  meetingTime: string;
  location: string;
  attendanceStatus: string;
  meetingStatus: string;
  challengesDiscussed: string;
  studentFeedback: string;
  counsellingProvided: string;
  correctiveAction: string;
  followUpRequired: boolean;
  followUpDate: string;
  mentorRemarks: string;
  evidenceCount: number;
}

/** Metadata for a certificate/document owned by one of the mentor's mentees. */
export interface HodMentorDocumentRow {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  title: string;
  fileName: string;
  category: string;
  documentType: string;
  isPrimary: boolean;
  fileType: string;
  fileSize: number;
  verificationStatus: string;
  uploadedAt: string | null;
}

export interface HodMentorDetail {
  mentor: {
    id: string;
    fullName: string;
    email: string;
    employeeId: string;
    designation: string;
    cabinLocation: string;
    phoneNumber: string;
    isActive: boolean;
    department: string;
  };
  mentees: HodMenteeRow[];
  summary: {
    totalMentees: number;
    mentoredThisMonth: number;
    pending: number;
    coveragePercent: number;
    /** All-time sessions for this mentor's mentees. */
    sessionCount: number;
    /** Sessions inside the selected reporting month. */
    sessionsThisMonth: number;
    lastMentoringDate: string | null;
  };
  /** Assignment transitions (current + historical) for this faculty member. */
  assignments: HodMentorAssignmentRow[];
  /** Counselling records this faculty member authored. */
  counselling: HodMentorCounsellingRow[];
  /** Meetings this faculty member conducted. */
  meetings: HodMentorMeetingRow[];
  /** Documents owned by this faculty member's current mentees. */
  documents: HodMentorDocumentRow[];
  departmentScope: string;
}

export interface HodWeeklyProgress {
  weekLabel: string;
  weekStart: string;
  weekEnd: string;
  sessions: number;
  studentsMentored: number;
  menteesEligible: number;
  coveragePercent: number;
}

/** Per-mentor rows for the rolling 30-day report window. */
export interface HodReportMentorRow {
  mentorId: string;
  mentorName: string;
  employeeId: string;
  designation: string;
  totalMentees: number;
  coveredStudents: number;
  pendingStudents: number;
  coveragePercent: number;
  totalSessions: number;
  lastMentoringDate: string | null;
  /** My mentees with zero sessions inside the window. */
  notCovered: { id: string; registerNumber: string; fullName: string }[];
}

export interface HodReport30Day {
  from: string;
  to: string;
  totals: {
    sessions: number;
    studentsMentored: number;
    studentsPending: number;
    coveragePercent: number;
    mentorsActive: number;
    mentorsWithMentees: number;
  };
  weekly: HodWeeklyProgress[];
  /** Monthly mentor-wise rows (current month). */
  mentorWise: HodMentorWiseRow[];
  /** Windowed per-mentor rows the 30-day report table renders. */
  reportMentors: HodReportMentorRow[];
  pendingStudents: HodMenteeRow[];
}

export interface HodBatchOption {
  id: string;
  name: string;
  startYear: number | null;
  endYear: number | null;
  inUse: boolean;
}

/** One study year offered by the institution (derived from the batch master). */
export interface HodStudyYearOption {
  year: number;
  label: string;
}

/** `GET /api/hod/class-management/meta` — every list is server-derived. */
export interface HodClassManagementMeta {
  department: { id: string; name: string; code: string };
  /** Course duration in years, derived from the Batch master. */
  courseDuration: number;
  years: HodStudyYearOption[];
  /** Academic sessions such as `2026-2027`, derived from the batches. */
  academicYears: string[];
  currentAcademicYear: string;
  sections: string[];
  batches: Array<{ id: string; name: string; startYear: number | null; endYear: number | null; isActive: boolean }>;
  faculty: Array<{ id: string; fullName: string; designation: string; isActive: boolean }>;
  managedClassCount: number;
  promotion: { academicYear: string; fromAcademicYear: string; confirmedAt: string; confirmedByName: string } | null;
}

/** Payload for creating / editing one class. */
export interface HodClassPayload {
  academicYear: string;
  yearOfStudy: number;
  section: string;
  /** 1–3 faculty ids from the HOD's department (new multi-select contract). */
  classAdvisorIds?: string[] | null;
  /** Legacy single advisor, still accepted by the backend for old callers. */
  classAdvisorId?: string | null;
  batchId?: string | null;
  status?: 'ACTIVE' | 'ARCHIVED';
}

/** A class row returned by the class list / create / update endpoints. */
export interface HodManagedClassRow {
  id: string;
  department: string;
  academicYear: string;
  yearOfStudy: number;
  section: string;
  classAdvisorIds: string[];
  classAdvisorNames: string[];
  classAdvisorId: string | null;
  classAdvisorName: string;
  batchId: string | null;
  batchName: string;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  createdByName: string;
  studentCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** One row of `GET /api/hod/class-management/promotion/preview`. */
export interface HodPromotionRow {
  year: number;
  yearLabel: string;
  section: string;
  studentCount: number;
  classId: string | null;
  classAdvisorIds?: string[];
  classAdvisorNames?: string[];
  classAdvisorName: string;
  sourceAcademicYear: string;
  graduates: boolean;
  target: {
    academicYear: string;
    year: number | null;
    yearLabel: string | null;
    section: string;
    exists: boolean;
    classId: string | null;
    classAdvisorIds?: string[];
    classAdvisorNames?: string[];
    classAdvisorName: string;
    studentCount: number;
    requiresSetup: boolean;
  };
}

export interface HodPromotionPreview {
  sourceAcademicYear: string;
  targetAcademicYear: string;
  currentAcademicYear: string;
  courseDuration: number;
  promotionConfirmed: boolean;
  promotionConfirmedAt: string | null;
  promotionConfirmedByName: string;
  summary: { total: number; graduates: number; ready: number; requiresSetup: number };
  rows: HodPromotionRow[];
}

/** `GET /api/academic-year/promotions` — Admin/HOD promotion status. */
export interface AcademicYearPromotionStatus {
  currentAcademicYear: string;
  sourceAcademicYear: string;
  targetAcademicYear: string;
  courseDuration: number;
  academicYearOptions: string[];
  promotionConfirmed: boolean;
  promotion: {
    id: string;
    academicYear: string;
    fromAcademicYear: string;
    confirmedAt: string;
    confirmedByName: string;
    completedClassCount: number;
    pendingSetupCount: number;
  } | null;
  summary: { total: number; graduates: number; ready: number; requiresSetup: number; unresolvedStudents: number };
  requiresSetup: Array<{
    department: string;
    departmentName: string;
    year: number;
    nextYear: number;
    section: string;
    studentCount: number;
  }>;
  history: Array<{
    id: string;
    academicYear: string;
    fromAcademicYear: string;
    confirmedAt: string;
    confirmedByName: string;
    completedClassCount: number;
    pendingSetupCount: number;
  }>;
}

export interface HodDepartmentOverview {
  department: { id: string; name: string; code: string; hodName: string };
  facultyCount: number;
  studentCount: number;
  mentorCount: number;
  batchCount: number;
  batches: HodBatchOption[];
  unassignedStudents: number;
  /** Students holding at least one active mentor assignment. */
  activeMentees: number;
  activeStudents: number;
  totalMentoringSessions: number;
  lastMentoringActivity: string | null;
  overallMentoringCoverage: number;
}

export interface HodFacultyRow {
  id: string;
  employee_id: string;
  full_name: string;
  email: string;
  username: string;
  designation: string;
  cabin_location: string;
  phone_number: string;
  department: string;
  department_id: string;
  is_active: boolean;
  mentee_count: number;
}

export interface HodStudentRow {
  id: string;
  register_number: string;
  full_name: string;
  department: string;
  department_id: string;
  batch_name: string;
  year: number | null;
  section: string;
  email: string;
  mobile_number: string;
  is_active: boolean;
  current_mentor_name: string;
  mentor_id: string;
  assignment_id: string;
  mentored_this_month: boolean;
  last_mentoring_date: string | null;
  session_count: number;
}

export interface HodFacultyNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string | null;
  faculty_id: string;
  faculty_name: string;
}

/** A notice this faculty member sent to their own department HOD. */
export interface SentFacultyNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  faculty_name: string;
  faculty_id: string;
  department: string | null;
  department_name: string | null;
  created_at: string | null;
}

/** Department-scoped notice as the HOD reads it. */
export interface HodDepartmentNotification extends SentFacultyNotification {}

export interface HodDepartmentNotificationPayload {
  notifications: HodDepartmentNotification[];
  unreadCount: number;
  totalCount: number;
  department: { id: string; name: string; code: string } | null;
}

export interface SendFacultyNotificationResult {
  id: string | null;
  title: string;
  message: string;
  type: string;
  faculty_id: string;
  faculty_name: string;
  department_id: string;
  department_name: string;
  is_read: boolean;
  created_at: string;
  hod_recipients: number;
  admin_recipients: number;
  recipient_count: number;
}

/* --------------------------------------------- Notification Centre (Step 16) */

/**
 * One row of the caller's OWN in-app inbox. The server scopes every row to the
 * authenticated user; `type` is the stored category and `typeLabel` its
 * human-readable label (both come from the server, never guessed here).
 */
export interface NotificationCentreItem {
  id: string;
  _id?: string;
  user_id?: string;
  title: string;
  message: string;
  type: string;
  typeLabel: string;
  /** 1 = read, 0 = unread (the shape the existing bell dropdown already uses). */
  is_read: number;
  related_entity: string | null;
  related_entity_id: string | null;
  /** Server-approved in-app destination; never guessed by the client. */
  action_url?: string | null;
  created_at: string | null;
  faculty_name?: string | null;
  department?: string | null;
  department_name?: string | null;
}

export interface NotificationCentreResponse {
  notifications: NotificationCentreItem[];
  /** Total unread for the caller — NOT just the page being shown. */
  unreadCount: number;
  summary: {
    total: number;
    unread: number;
    read: number;
    byType: Array<{ type: string; label: string; count: number }>;
  };
  filters: {
    types: Array<{ value: string; label: string; count: number }>;
  };
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  generatedAt: string;
}

/**
 * One downloadable report offered by the Export Centre. The description, the
 * scope and the column list are computed SERVER-side for the caller's role, so
 * the UI can only ever offer a report the caller is authorised to generate.
 */
export interface ReportExportItem {
  id: string;
  title: string;
  description: string;
  /** Which system capability the rows come from (wording the dashboards use). */
  source: string;
  /** What one row represents, e.g. "student". */
  rowUnit: string;
  formats: string[];
  columns: string[];
}

export interface ReportExportCatalogue {
  scope: { role: string; label: string; description: string };
  items: ReportExportItem[];
  policy: {
    narrative: string;
    emptyData: string;
    formats: string;
    generatedAt: string;
  };
  generatedAt: string;
}

export interface HodAssignmentResult {
  assignmentId: string;
  message: string;
  studentId: string;
  mentorId: string;
}

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim();
const normalizedApiUrl = rawApiUrl
  ? (rawApiUrl.startsWith('http') ? rawApiUrl : `https://${rawApiUrl}`).replace(/\/$/, '')
  : '';
// Project convention: VITE_API_URL is the server ORIGIN (e.g. http://localhost:5050)
// and every request path already omits the `/api` prefix (e.g. '/auth/login'),
// because this base adds it once, here.
const API_BASE = (normalizedApiUrl || '') + '/api';

import { ApiError, formatApiError, parseRetryAfter, formatRetryAfter } from './errorHandler';
import { getAuthToken, setAuthToken, removeAuthToken } from '../utils/authTokenStorage';
export { ApiError, formatApiError, parseRetryAfter, formatRetryAfter } from './errorHandler';
export type { FormattedError, ApiErrorType } from './errorHandler';
export { getAuthToken, setAuthToken, removeAuthToken };

/**
 * Revoke the current bearer token on the server before local state is cleared.
 *
 * This deliberately uses a raw `fetch` instead of `request()`: a 401 from an
 * already-expired token must not dispatch AUTH_UNAUTHORIZED_EVENT and re-enter
 * AuthContext.logout in a loop. Failure is non-fatal locally — the client still
 * forgets the token — but the server keeps the token valid until it expires if
 * the revocation call cannot be delivered.
 */
export async function revokeAuthTokenOnServer(): Promise<void> {
  const token = getAuthToken();
  if (!token) return;
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      keepalive: true,
    });
  } catch {
    /* Local logout must still complete when the network is unavailable. */
  }
}

/**
 * Broadcast when the server rejects a previously valid session (HTTP 401).
 *
 * Removing the token alone left `AuthContext` still holding a user object, so
 * an expired session kept rendering authenticated screens while every request
 * failed. AuthProvider listens for this event and performs a full logout.
 */
export const AUTH_UNAUTHORIZED_EVENT = 'ksrce:auth-unauthorized';

/**
 * Broadcast when a business API returns HTTP 503 while maintenance is ON.
 *
 * App.tsx listens for this event and routes the user to the Maintenance Page.
 * Auth endpoints and the public maintenance status endpoint are exempt so they
 * never trigger a redirect loop.
 */
export const MAINTENANCE_MODE_EVENT = 'ksrce:maintenance-mode';

function handleUnauthorized() {
  removeAuthToken();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT));
  }
}

/** Dispatch the maintenance event when the caller is not already on an exempt path. */
function signalMaintenanceMode(endpoint: string): void {
  if (typeof window === 'undefined') return;
  // The maintenance status endpoint itself must never trigger this loop.
  if (endpoint === '/maintenance/status') return;
  // Auth routes remain reachable during maintenance (admin login/logout/etc.).
  if (endpoint.startsWith('/auth/')) return;
  window.dispatchEvent(new Event(MAINTENANCE_MODE_EVENT));
}

/** Pull a filename out of a Content-Disposition header. */
function extractFilename(disposition: string | null): string | null {
  if (!disposition || !disposition.includes('filename=')) return null;
  const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8) {
    try {
      return decodeURIComponent(utf8[1]);
    } catch {
      /* fall through to the plain form */
    }
  }
  const plain = disposition.match(/filename="?([^";]+)"?/i);
  return plain && plain[1] ? plain[1] : null;
}

/**
 * One evidence photo, ready to upload.
 *
 * `file` is ALREADY client-side compressed to <= 200 KB by
 * `compressEvidenceImage` (see utils/evidence.ts).
 *
 * `captureTime` is the original EXIF capture time (`YYYY-MM-DDTHH:mm:ss`) when
 * the photo carried one, otherwise null. GPS is sent separately as a single
 * `evidenceLocation` field on the submission (see utils/evidence.ts).
 */
export async function downloadExportFile(url: string, defaultFilename: string): Promise<string> {
  const token = getAuthToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || 'Download failed.');
  }
  const disposition = res.headers.get('content-disposition');
  const filename = extractFilename(disposition) || defaultFilename;
  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(blobUrl);
  document.body.removeChild(a);
  return filename;
}

function localDateStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function downloadExcelExportWithMeta(
  url: string,
  defaultFilename: string
): Promise<{ filename: string; rowCount: number | null }> {
  const token = getAuthToken();
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || 'Excel export failed.');
  }
  const disposition = res.headers.get('content-disposition');
  const filename = extractFilename(disposition) || defaultFilename;
  const rawCount = res.headers.get('x-export-row-count');
  const parsedCount = rawCount !== null && rawCount !== '' ? Number(rawCount) : NaN;
  const rowCount = Number.isFinite(parsedCount) ? parsedCount : null;
  const blob = await res.blob();
  const blobUrl = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(blobUrl);
  document.body.removeChild(a);
  return { filename, rowCount };
}

export interface MonthlyAttendanceRecord {
  id?: string;
  _id?: string;
  studentId?: string;
  registerNumber?: string;
  studentName?: string;
  month?: string;
  year?: number;
  monthYear?: string;
  academicYear?: string;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  attendancePercentage: number;
  isLowAttendance?: boolean;
  status?: string;
  uploadedAt?: string;
  uploadedBy?: string;
}

export interface ClassAttendanceRecordsResponse {
  year: number;
  section: string;
  academicYear?: string;
  month?: string;
  availableMonths?: string[];
  totalStudents: number;
  recordedStudents?: number;
  workingDays: number;
  averagePercentage?: number;
  averageAttendancePercentage: number;
  lowAttendanceCount?: number;
  normalAttendanceCount?: number;
  studentsBelow75Count: number;
  records: MonthlyAttendanceRecord[];
}

export interface AttendanceValidationRow {
  rowNumber: number;
  registerNumber: string;
  studentName?: string;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  attendancePercentage: number;
  isValid: boolean;
  errors: string[];
}

export interface AttendanceValidationResponse {
  valid: boolean;
  isValid?: boolean;
  totalRows: number;
  validRows: number;
  errorRows: number;
  validCount?: number;
  invalidCount?: number;
  month?: string;
  alreadyExists: boolean;
  existingCount?: number;
  rows: AttendanceValidationRow[];
  preview?: any[];
  errors?: Array<{ rowNumber: number; message: string }>;
}

export interface SnhMentorRow {
  id: string;
  mentor_id?: string;
  faculty_id?: string;
  name?: string;
  full_name?: string;
  employee_id?: string;
  department: string;
  department_name?: string;
  department_code?: string;
  designation?: string;
  capacity?: number;
  allocated_count?: number;
  current_mentees?: number;
  remaining_capacity?: number;
  available_capacity?: number;
  assigned_count?: number;
  snh_mentees_count?: number;
  snh_assigned_count?: number;
  is_at_capacity?: boolean;
  email?: string;
  phone?: string;
}

export interface SnhStudentRow {
  id: string;
  student_id?: string;
  register_number: string;
  name?: string;
  full_name?: string;
  department: string;
  department_name?: string;
  department_code?: string;
  year?: number;
  section?: string;
  assigned_mentor_id?: string | null;
  assigned_mentor_name?: string | null;
  assignment_status?: string;
  has_snh_mentor?: boolean;
  snh_mentor_name?: string | null;
  snh_mentor_department?: string | null;
  is_cross_department?: boolean;
  cgpa?: number;
  arrears?: number;
  admission_type?: string;
}

export interface SnhRecordRow {
  id: string;
  student_id: string;
  student_name: string;
  student_register_number: string;
  register_number?: string;
  student_department: string;
  student_department_code?: string;
  mentor_id: string;
  mentor_name: string;
  mentor_employee_id?: string;
  mentor_department: string;
  mentor_department_code?: string;
  assigned_date: string;
  assigned_from?: string;
  assigned_by_name?: string;
  change_reason?: string;
  is_cross_department?: boolean;
  status: any;
  notes?: string;
}

export interface SnhMenteeItem {
  id: string;
  assignment_id: string;
  student_id: string;
  register_number: string;
  name?: string;
  full_name?: string;
  department: string;
  department_code?: string;
  student_department_code?: string;
  year?: number;
  section?: string;
  assigned_date: string;
  assigned_from?: string;
  is_cross_department?: boolean;
  status?: string;
}

export interface SnhDashboardData {
  totalSnhStudents: number;
  allocatedStudents: number;
  unallocatedStudents: number;
  totalSnhMentors: number;
  activeAssignments: number;
  allocationPercentage: number;
  departmentBreakdown?: any[];
  departments?: any[];
  crossDepartmentCount?: number;
  crossDepartmentFlows?: any[];
  recentAllocations?: any[];
  summary?: any;
}

export interface EvidencePhotoInput {
  file: File;
  captureTime?: string | null;
}

/** Device-reported location attached to an evidence submission. */
export interface EvidenceLocationInput {
  status: 'CAPTURED' | 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | 'ERROR' | 'NOT_REQUESTED';
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  capturedAt: string | null;
  /** Human-readable name resolved server-side or typed/edited by the mentor. */
  placeName?: string | null;
  placeNameStatus?: string;
}

/**
 * Append photos (and their per-file capture times) to a multipart form.
 *
 * The capture-time array is aligned by index with the appended files. GPS is
 * not sent here because one location applies to the whole submission; the caller
 * adds it to the request body as `evidenceLocation`.
 */
function appendEvidenceToForm(form: FormData, photos: EvidencePhotoInput[]): void {
  if (photos.length === 0) return;
  const captureTimes = photos.map((photo) =>
    photo.captureTime ? { time: photo.captureTime, source: 'EXIF' } : null
  );
  for (const photo of photos) {
    form.append('evidence', photo.file, photo.file.name);
  }
  form.append('evidenceCaptureTimes', JSON.stringify(captureTimes));
}

// Simple bounded in-memory cache for safe GET requests (per user/session scope)
const MAX_CACHE_ENTRIES = 100;
const getCache = new Map<string, { data: any; expires: number }>();

function setBoundedCache(key: string, data: any, ttlMs: number): void {
  const now = Date.now();
  // Re-insert so Map iteration order tracks recency.
  if (getCache.has(key)) getCache.delete(key);
  if (getCache.size >= MAX_CACHE_ENTRIES) {
    for (const [k, entry] of getCache) {
      if (entry.expires <= now) getCache.delete(k);
    }
    while (getCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = getCache.keys().next().value;
      if (oldestKey === undefined) break;
      getCache.delete(oldestKey);
    }
  }
  getCache.set(key, { data, expires: now + ttlMs });
}
// Identical GETs started in the same tick (StrictMode double effects, a bell and
// an inbox mounting together, sidebar + dashboard status checks) share one
// in-flight promise instead of issuing duplicate network requests.
const inflight = new Map<string, Promise<unknown>>();
let currentUserKey = '';

export function setApiUserKey(key: string) {
  if (key !== currentUserKey) {
    getCache.clear();
    inflight.clear();
    currentUserKey = key || '';
  }
}

export function invalidateApiCache(pattern?: string) {
  if (!pattern) {
    getCache.clear();
    return;
  }
  for (const k of getCache.keys()) {
    if (k.includes(pattern)) getCache.delete(k);
  }
}

/** Coalesce concurrent identical GETs; all other requests keep existing behaviour. */
async function request<T = any>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 30000
): Promise<ApiResponse<T>> {
  const method = (options.method || 'GET').toUpperCase();
  const userKey = currentUserKey ? `|${currentUserKey}` : '';
  const cacheKey = `${method}:${endpoint}${userKey}`;

  // Callers with their own AbortSignal keep a private request: sharing an
  // abortable promise would let one caller cancel another's fetch.
  if (method !== 'GET' || options.signal) {
    return performRequest<T>(endpoint, options, timeoutMs);
  }
  const pending = inflight.get(cacheKey);
  if (pending) return pending as Promise<ApiResponse<T>>;

  const task = performRequest<T>(endpoint, options, timeoutMs);
  inflight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    if (inflight.get(cacheKey) === task) inflight.delete(cacheKey);
  }
}

async function performRequest<T = any>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 30000
): Promise<ApiResponse<T>> {
  const token = getAuthToken();
  const isFormData = options.body instanceof FormData;
  const method = (options.method || 'GET').toUpperCase();
  const userKey = currentUserKey ? `|${currentUserKey}` : '';
  const cacheKey = `${method}:${endpoint}${userKey}`;

  // Cache only safe GET requests with no custom cache-busting in headers
  if (method === 'GET') {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return cached.data as ApiResponse<T>;
    }
  }

  const headers: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const signal = options.signal || controller.signal;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${endpoint}`, {
      ...options,
      headers,
      signal,
    });
  } catch (netErr: any) {
    clearTimeout(timeoutId);
    if (netErr?.name === 'AbortError') {
      throw new ApiError(0, 'Request timed out. Please try again.', endpoint);
    }
    // Only log technical network details in development console
    if (import.meta.env.DEV) {
      console.warn('[KSRCE API Client] Network connection error:', netErr);
    }
    throw new ApiError(0, netErr?.message || 'Failed to connect to backend server', endpoint);
  }
  clearTimeout(timeoutId);

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && token) {
      handleUnauthorized();
      setApiUserKey('');
      getCache.clear();
    }
    // Signal maintenance mode on 503 so App.tsx can route to the Maintenance
    // Page. Exempt endpoints (auth, maintenance status) never trigger this.
    if (response.status === 503) {
      signalMaintenanceMode(endpoint);
    }
    // Invalidate cache on mutations that might affect this resource
    if (method !== 'GET') {
      invalidateApiCache();
    }
    const retryAfterHeader =
      response.headers && typeof response.headers.get === 'function'
        ? response.headers.get('Retry-After')
        : null;
    const retryAfterSeconds =
      response.status === 429 ? parseRetryAfter(retryAfterHeader) : undefined;
    throw new ApiError(
      response.status,
      data?.message,
      endpoint,
      data?.errors,
      data?.data,
      retryAfterSeconds
    );
  }

  // Cache successful GET responses for 30 seconds (short TTL to avoid stale privileged data)
  if (method === 'GET') {
    setBoundedCache(cacheKey, data, 30000);
  } else {
    invalidateApiCache();
  }

  return data as ApiResponse<T>;
}

/* ------------------------------------------------------------ AI Mentor Copilot (Step 11) */

/** Grammar-check payload returned by the GRAMMAR copilot capability. */
export interface CopilotGrammarResult {
  /** The caller's exact input — never trimmed or altered server-side. */
  original: string;
  /** The suggestion; equals `original` when nothing reliable was found. */
  corrected: string;
  hasCorrections: boolean;
  status: string;
  confidence?: number;
  notes?: Array<{ category: string; label: string }>;
}

/**
 * Response of `POST /api/ai/copilot`. The two-part contract:
 * `facts` are derived SERVER-SIDE from stored records (verified); `recommendation`
 * is AI-generated and advisory only, and is `null` whenever the provider did
 * not answer (the `aiError` field then carries the honest reason).
 */
export interface CopilotResult {
  capability: string;
  capabilityLabel: string;
  scopeLabel: string;
  student: { id: string; registerNumber: string; fullName: string } | null;
  /** Verified facts — server-derived from stored records, never invented. */
  facts: string[];
  /** AI-generated advisory text; null when the provider did not answer. */
  recommendation: string | null;
  /** Grammar payload for the GRAMMAR capability; null otherwise. */
  grammar: CopilotGrammarResult | null;
  provider: string | null;
  model: string | null;
  aiError: { kind: string; message: string } | null;
  disclaimer: string;
}

/* ------------------------------------------------------------ Bulk actions types */

/** Per-record outcome of a bulk delete. */
export interface BulkDeleteOutcome {
  deleted: Array<{ id: string; registerNumber?: string; employeeId?: string; fullName?: string }>;
  failed: Array<{ id: string; registerNumber?: string; employeeId?: string; fullName?: string; reason: string }>;
  summary: { requested: number; deleted: number; failed: number };
}

/** Evidence row for a record that produced no downloadable document. */
export interface BulkDownloadMissingRow {
  recordType: string;
  identifier: string;
  name: string;
  documentTitle: string;
  fileName: string;
  status: string;
  note: string;
}

/** Result of a bulk document download. */
export interface BulkDownloadResult {
  /** True when a ZIP was produced and handed to the browser. */
  hasDocuments: boolean;
  /** Number of archive entries produced (0 when there was nothing to download). */
  downloaded: number;
  /** Records that could not contribute a file, with a reason. */
  missing: BulkDownloadMissingRow[];
  /** Name of the downloaded archive, when one was produced. */
  fileName?: string;
  /** Human-readable outcome (used when `hasDocuments` is false). */
  message: string;
}

/**
 * POST a list of ids to a bulk-documents endpoint.
 *
 * The endpoint answers either with a ZIP (streamed, correct content type and
 * filename) or — when nothing is eligible — a JSON result describing why. This
 * helper normalises both shapes so the UI never has to care which it got, and
 * never triggers a download of an empty or misleading archive.
 */
async function bulkDownloadDocuments(
  endpoint: string,
  ids: string[]
): Promise<BulkDownloadResult> {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ids }),
  });

  if (!res.ok) {
    if (res.status === 401 && token) handleUnauthorized();
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.message || 'Bulk download failed.', endpoint);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const body = await res.json().catch(() => null as any);
    return {
      hasDocuments: !!body?.data?.hasDocuments,
      downloaded: body?.data?.downloaded ?? 0,
      missing: body?.data?.missing ?? [],
      message: body?.message || 'Nothing to download.',
    };
  }

  const fileName =
    extractFilename(res.headers.get('content-disposition')) || 'Bulk_Documents.zip';
  const url = window.URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
  return {
    hasDocuments: true,
    downloaded: ids.length,
    missing: [],
    fileName,
    message: `${fileName} downloaded.`,
  };
}

/* ------------------------------------------------------- Internal marks types */

/** Server-computed state of the Admin-controlled mark-entry window. */
export type MarkEntryStatus = 'INACTIVE' | 'ACTIVE' | 'EXPIRED';
export type MarkEntryType = 'IA1' | 'IA2' | 'END_SEM';

export interface MarkEntryPermissionState {
  status: MarkEntryStatus;
  /** Admin's stored switch (true even when the window has since expired). */
  enabled: boolean;
  markTypes: MarkEntryType[];
  /** Mark types editable RIGHT NOW — empty unless status is ACTIVE. */
  editableMarkTypes: MarkEntryType[];
  durationDays: number;
  startsAt: string | null;
  expiresAt: string | null;
  isActive: boolean;
}

/** One subject-wise official mark row. */
export interface InternalMarkRow {
  id: string;
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1: number | null;
  ia2: number | null;
  endSem: number | null;
  updatedByName: string;
  updatedAt: string | null;
}

export interface InternalMarksResponse {
  student: { id: string; registerNumber: string; fullName: string };
  permission: MarkEntryPermissionState;
  marks: InternalMarkRow[];
}

/* -------------------------------------------------- academic performance */

/**
 * Academic Performance Intelligence (`GET /marks/student/:id/performance`).
 *
 * Every value below is computed on the SERVER from genuinely stored
 * `InternalMark` rows by `academic-performance.service.ts`. A component that
 * has not been entered is `null` — NEVER 0 — and is excluded from every
 * average. Percentages are normalised per component (IA1/50, IA2/50, End
 * Semester/100) so raw scores from different scales are never compared.
 *
 * The UI renders these values verbatim: it never recomputes a percentage, an
 * average, a direction or a band, and never invents a blended
 * internal-plus-end-semester grade.
 */
export type TrendDirection = 'IMPROVED' | 'DECLINED' | 'UNCHANGED' | 'INSUFFICIENT_DATA';

export type PerformanceBandStatus =
  | 'DISTINCTION'
  | 'FIRST_CLASS'
  | 'SECOND_CLASS'
  | 'PASS'
  | 'NEEDS_IMPROVEMENT';

export interface AcademicMarkValue {
  mark: number | null;
  max: number;
  percentage: number | null;
  recorded: boolean;
}

export interface AcademicAssessmentComparison {
  from: MarkEntryType;
  to: MarkEntryType;
  fromPercentage: number | null;
  toPercentage: number | null;
  deltaPercentage: number | null;
  direction: TrendDirection;
}

export interface AcademicSubjectPerformance {
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1: AcademicMarkValue;
  ia2: AcademicMarkValue;
  endSem: AcademicMarkValue;
  internalTotal: number | null;
  internalPercentage: number | null;
  /** The record-book PDF's "Total (of recorded marks)". */
  totalOfRecorded: number | null;
  recordedComponents: number;
  comparisons: AcademicAssessmentComparison[];
  status: PerformanceBandStatus | null;
  statusLabel: string | null;
  statusPercentage: number | null;
  lastUpdatedAt: string | null;
  updatedByName: string;
}

export interface AcademicAssessmentAggregate {
  markType: MarkEntryType;
  label: string;
  max: number;
  recorded: number;
  missing: number;
  averagePercentage: number | null;
}

export interface AcademicDirectionTally {
  improved: number;
  declined: number;
  unchanged: number;
  insufficientData: number;
}

export interface AcademicSemesterTrendPoint {
  semesterNumber: number;
  subjectCount: number;
  ia1Percentage: number | null;
  ia2Percentage: number | null;
  internalPercentage: number | null;
  endSemPercentage: number | null;
}

export interface AcademicPerformanceThresholds {
  significantChangePctPoints: number;
  bands: Array<{ status: PerformanceBandStatus; label: string; minPercentage: number }>;
  bandBasis: string;
  note: string;
}

export interface AcademicPerformance {
  summary: {
    totalSubjects: number;
    semesters: number[];
    subjectsRecorded: number;
    assessments: AcademicAssessmentAggregate[];
    internal: { recorded: number; missing: number; averagePercentage: number | null };
    endSemester: { recorded: number; missing: number; averagePercentage: number | null };
    ia1ToIa2: AcademicDirectionTally;
    ia2ToEndSem: AcademicDirectionTally;
  };
  subjects: AcademicSubjectPerformance[];
  trend: AcademicSemesterTrendPoint[];
  thresholds: AcademicPerformanceThresholds;
}

export interface AcademicPerformanceResponse {
  student: { id: string; registerNumber: string; fullName: string };
  permission: MarkEntryPermissionState;
  performance: AcademicPerformance;
}

/** One mentor correction request with its full audit trail fields. */
export interface MarkUpdateRequest {
  id: string;
  studentId: string;
  registerNumber: string;
  studentName: string;
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  markType: MarkEntryType;
  markTypeLabel: string;
  maxMarks: number | null;
  existingMark: number | null;
  requestedMark: number;
  reason: string;
  supportingNote: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedBy: string;
  requestedByName: string;
  requestedByRole: string;
  requestedAt: string | null;
  approvedByName: string;
  approvedAt: string | null;
  resolvedMark: number | null;
  rejectedByName: string;
  rejectedAt: string | null;
  rejectionReason: string;
  createdAt: string | null;
}

/** The three download modes served by `GET /api/pdf/student/:id`. */
export type StudentPdfMode = 'full' | 'internal' | 'mentor-documents';

/* --------------------------------------------------- Early warning (at-risk) */

/** The two independently-verified conditions this phase implements. */
export type EarlyWarningType = 'MARKS_DECLINE' | 'ACTIVE_ARREAR';
export type EarlyWarningSeverity = 'HIGH' | 'MEDIUM' | 'LOW';
export type EarlyWarningFollowUpStatus =
  | 'OPEN'
  | 'ACKNOWLEDGED'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'DISMISSED';

/** One verified warning. Every field is server-computed; the UI never re-derives it. */
export interface EarlyWarningAlert {
  alertKey: string;
  type: EarlyWarningType;
  typeLabel: string;
  severity: EarlyWarningSeverity;
  severityLabel: string;
  severityReason: string;
  subjectCode: string;
  subjectName: string;
  semester: number | null;
  assessmentPeriod: string;
  periodLabel: string;
  evidence: string;
  ia1Percentage: number | null;
  ia2Percentage: number | null;
  declinePercentagePoints: number | null;
  activeArrearCount: number | null;
  sourceUpdatedAt: string | null;
  sourceUpdatedByName: string;
  status: EarlyWarningFollowUpStatus;
  statusLabel: string;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
}

/** One at-risk student with all of their verified warnings. */
export interface EarlyWarningStudentGroup {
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
  warnings: EarlyWarningAlert[];
  warningCount: number;
  activeWarningCount: number;
  conditionCount: number;
  hasMultipleConditions: boolean;
  conditions: { marksDecline: number; activeArrear: number };
  highestSeverity: EarlyWarningSeverity;
  priorityReasons: string[];
}

export interface EarlyWarningScope {
  role: string;
  label: string;
  description: string;
  canManageFollowUp: boolean;
  departmentId: string;
}

/**
 * Presence-only summary of the source records behind the current response.
 * Lets the student view distinguish "nothing recorded yet" from "recorded and
 * clean" without ever treating a missing component as a zero or a cleared
 * arrear.
 */
export interface EarlyWarningDataAvailability {
  studentsInScope: number;
  studentsWithMarks: number;
  studentsWithoutMarks: number;
  /** Subject rows with both IA1 and IA2 recorded (eligible for a decline check). */
  comparableAssessments: number;
  /** Subject rows missing IA1 and/or IA2 (never compared, never a zero). */
  incompleteAssessments: number;
  academicRecords: number;
  /** AcademicRecord rows carrying at least one arrear subject entry. */
  arrearDeclarations: number;
}

export interface EarlyWarningSeverityRules {
  effective: {
    marksDecline: { highPp: number; mediumPp: number; minPp: number };
    arrear: { highCount: number; mediumCount: number };
  };
  defaults: {
    marksDecline: { highPp: number; mediumPp: number; minPp: number };
    arrear: { highCount: number; mediumCount: number };
  };
  source: 'default' | 'settings';
  warning?: string;
  keys?: Record<string, string>;
  note?: string;
}

export interface EarlyWarningFilters {
  departments: Array<{ id: string; name: string; code: string }>;
  batches: Array<{ id: string; name: string }>;
  sections: string[];
  warningTypes: Array<{ value: EarlyWarningType; label: string }>;
  severities: Array<{ value: EarlyWarningSeverity; label: string }>;
  statuses: Array<{ value: EarlyWarningFollowUpStatus; label: string }>;
}

export interface EarlyWarningSummaryCounts {
  totalStudents: number;
  totalWarnings: number;
  multiConditionStudents: number;
  byType: Record<EarlyWarningType, number>;
  bySeverity: Record<EarlyWarningSeverity, number>;
  byStatus: Record<EarlyWarningFollowUpStatus, number>;
}

export interface EarlyWarningAlertsQuery {
  search?: string;
  departmentId?: string;
  batchId?: string;
  section?: string;
  warningType?: string;
  severity?: string;
  status?: string;
  page?: number;
  limit?: number;
}

export interface EarlyWarningAlertsResponse {
  scope: EarlyWarningScope;
  dataAvailability: EarlyWarningDataAvailability;
  severityRules: EarlyWarningSeverityRules;
  filters: EarlyWarningFilters;
  summary: EarlyWarningSummaryCounts;
  students: EarlyWarningStudentGroup[];
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  appliedFilters: Record<string, string>;
  generatedAt: string;
}

/** Writable severity banding accepted by `PUT /api/early-warning/settings` (Admin). */
export interface EarlyWarningSettingsInput {
  marksDecline: { highPp: number; mediumPp: number; minPp: number };
  arrear: { highCount: number; mediumCount: number };
}

/* -------------------------------------- Smart Follow-up & Reminder (Step 9) */

export type FollowUpStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
export type FollowUpDueState = 'OVERDUE' | 'DUE_TODAY' | 'DUE_SOON' | 'SCHEDULED' | 'CLOSED';

/**
 * One smart follow-up item. `status` is stored, but `dueState`, `isOverdue` and
 * `daysUntilDue` are DERIVED BY THE SERVER from the stored due date and the
 * real calendar — the client never computes or sends them.
 */
export interface FollowUpItem {
  _id: string;
  source: string;
  sourceLabel: string;
  title: string;
  description: string;
  /** Stored as YYYY-MM-DD; the only date form the API accepts. */
  dueDate: string;
  status: FollowUpStatus;
  statusLabel: string;
  note: string;
  isOverdue: boolean;
  dueState: FollowUpDueState;
  dueStateLabel: string;
  daysUntilDue: number | null;
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    departmentName: string;
    year: number | null;
    section: string;
  } | null;
  createdByName: string;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface FollowUpScope {
  role: string;
  label: string;
  description: string;
  /** False for STUDENT and PRINCIPAL — the server refuses their writes. */
  canManage: boolean;
}

export interface FollowUpSummary {
  total: number;
  byStatus: Record<FollowUpStatus, number>;
  byDueState: Record<FollowUpDueState, number>;
  overdue: number;
  dueSoon: number;
}

export interface FollowUpListResponse {
  scope: FollowUpScope;
  items: FollowUpItem[];
  summary: FollowUpSummary;
  filters: {
    statuses: Array<{ value: FollowUpStatus; label: string }>;
    dueStates: Array<{ value: FollowUpDueState; label: string }>;
    sources: Array<{ value: string; label: string }>;
  };
  reminderPolicy: {
    dueSoonDays: number;
    note: string;
  };
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  generatedAt: string;
}

export interface FollowUpCreateInput {
  studentId: string;
  title: string;
  description?: string;
  dueDate: string;
  note?: string;
}

export interface FollowUpUpdateInput {
  status?: FollowUpStatus;
  title?: string;
  description?: string;
  dueDate?: string;
  note?: string;
}

/* ---------------------------------------- Counselling Action Tracker (Step 15) */

/**
 * The four statuses the shared action store may hold. The tracker UI only ever
 * OFFERS the forward transitions (see `nextStatuses`), exactly like follow-ups.
 */
export type CounsellingActionStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

/**
 * The ONLY view of the linked counselling record the tracker ever receives: its
 * id, the session date, the 5-domain categories and the record kind. The
 * record's confidential narrative is never sent to the browser by this API.
 */
export interface CounsellingActionRecordRef {
  id: string;
  sessionDate: string;
  categories: string[];
  recordKind: string;
}

/**
 * One counselling action — a `MentorActionItem` with `source: COUNSELLING_ACTION`
 * raised FROM one counselling record. It is edited ONLY through the counselling
 * action API; the follow-up API refuses it (409) and vice versa.
 */
export interface CounsellingActionItem extends Omit<FollowUpItem, 'source' | 'sourceLabel' | 'status'> {
  source: 'COUNSELLING_ACTION';
  sourceLabel: string;
  status: CounsellingActionStatus;
  /** Non-narrative record identity, or null when the link target is gone. */
  counsellingRecord: CounsellingActionRecordRef | null;
  /** True when the link points at a record that no longer exists (honest). */
  linkedRecordMissing: boolean;
}

export interface CounsellingActionListResponse {
  scope: FollowUpScope;
  items: CounsellingActionItem[];
  summary: FollowUpSummary & {
    studentsAffected: number;
    withLinkedRecord: number;
    missingLinkedRecord: number;
  };
  filters: {
    statuses: Array<{ value: CounsellingActionStatus; label: string }>;
    dueStates: Array<{ value: FollowUpDueState; label: string }>;
  };
  privacyPolicy: { note: string };
  reminderPolicy: {
    dueSoonDays: number;
    note: string;
  };
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  generatedAt: string;
}

export interface CounsellingActionCreateInput {
  /**
   * The counselling record the action is raised FROM. The STUDENT is taken from
   * this record on the server — the client never sends a student id.
   */
  counsellingRecordId: string;
  title: string;
  description?: string;
  dueDate: string;
  note?: string;
}

export interface CounsellingActionUpdateInput {
  status?: CounsellingActionStatus;
  title?: string;
  description?: string;
  dueDate?: string;
  note?: string;
}

/* --------------------------------------------- Student Growth Plan (Step 10) */

export type GoalStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type GoalDueState = 'OVERDUE' | 'DUE_TODAY' | 'DUE_SOON' | 'SCHEDULED' | 'CLOSED';

/** One of the institution's 5 mentoring domains (mirrors the server taxonomy). */
export type GoalCategory =
  | 'Academic Development'
  | 'Skill Development'
  | 'Career Development'
  | 'Personal Development'
  | 'Extra-Curricular Activities';

/**
 * One growth-plan goal. `status` and `targetDate` are stored; `dueState`,
 * `isOverdue` and `daysUntilDue` are DERIVED BY THE SERVER from the stored
 * target date via the same calendar engine as follow-ups — the client never
 * computes or sends them, and plan progress is never a field on this record.
 */
export interface GrowthGoalItem {
  _id: string;
  category: GoalCategory;
  categoryLabel: string;
  title: string;
  description: string;
  /** Stored as YYYY-MM-DD; the only date form the API accepts. */
  targetDate: string;
  status: GoalStatus;
  statusLabel: string;
  note: string;
  isOverdue: boolean;
  dueState: GoalDueState;
  dueStateLabel: string;
  daysUntilDue: number | null;
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    departmentName: string;
    year: number | null;
    section: string;
  } | null;
  createdByName: string;
  completedAt: string | null;
  updatedAt: string | null;
}

/** Server-side scope resolution — the UI renders it, never decides it. */
export interface GrowthPlanScope {
  role: string;
  label: string;
  description: string;
  /** False for STUDENT and PRINCIPAL — the server refuses their writes. */
  canManage: boolean;
}

/** Derived per-domain progress slice; `completionPercent` is computed on read. */
export interface GoalProgressSlice {
  total: number;
  /** Goals that are not cancelled: the denominator of the completion percentage. */
  tracked: number;
  active: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  overdue: number;
  dueSoon: number;
  completionPercent: number;
}

export interface PlanProgress extends GoalProgressSlice {
  byCategory: Array<{ category: GoalCategory; label: string } & GoalProgressSlice>;
}

export interface GrowthPlanSummary {
  total: number;
  byStatus: Record<GoalStatus, number>;
  byDueState: Record<GoalDueState, number>;
  overdue: number;
  dueSoon: number;
}

export interface GrowthPlanListResponse {
  scope: GrowthPlanScope;
  items: GrowthGoalItem[];
  summary: GrowthPlanSummary;
  planProgress: PlanProgress;
  filters: {
    statuses: Array<{ value: GoalStatus; label: string }>;
    categories: Array<{ value: GoalCategory; label: string }>;
    dueStates: Array<{ value: GoalDueState; label: string }>;
  };
  progressPolicy: { note: string };
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  generatedAt: string;
}

/** GET /api/growth-plans/student/:id — one student's plan, grouped by domain. */
export interface StudentPlanResponse {
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    departmentName: string;
    year: number | null;
    section: string;
  };
  byCategory: Array<{ category: GoalCategory; label: string; goals: GrowthGoalItem[] }>;
  planProgress: PlanProgress;
  progressPolicy: { note: string };
  generatedAt: string;
}

export interface GrowthGoalCreateInput {
  studentId: string;
  category: GoalCategory;
  title: string;
  description?: string;
  targetDate: string;
  note?: string;
}

export interface GrowthGoalUpdateInput {
  status?: GoalStatus;
  title?: string;
  description?: string;
  category?: GoalCategory;
  targetDate?: string;
  note?: string;
}

/* ------------------------------------------- Placement Readiness Tracker (Step 12) */

export type PreparationStatus = 'NOT_RECORDED' | 'IN_PROGRESS' | 'COMPLETED';

/**
 * The 9 canonical readiness categories. Seven are edited by the student or
 * mentor; CERTIFICATIONS and ACADEMIC_ELIGIBILITY are DERIVED SERVER-SIDE from
 * existing records and are read-only through the API (writes are refused 409).
 */
export type PreparationCategory =
  | 'RESUME'
  | 'TECHNICAL_SKILLS'
  | 'APTITUDE'
  | 'COMMUNICATION'
  | 'PROJECTS'
  | 'MOCK_INTERVIEWS'
  | 'CERTIFICATIONS'
  | 'CAREER_GOALS'
  | 'ACADEMIC_ELIGIBILITY';

/**
 * One checklist category in the readiness payload. `status` for editable
 * categories is stored; the two derived categories carry `detail` counts and an
 * `explanation` computed at read time. There is no percentage or score field —
 * with no approved scoring model, readiness is a checklist/category status.
 */
export interface ReadinessCategoryView {
  category: PreparationCategory;
  label: string;
  hint: string;
  status: PreparationStatus;
  statusLabel: string;
  note: string;
  derived: boolean;
  editable: boolean;
  updatedByName: string | null;
  updatedAt: string | null;
  detail?: {
    verifiedCertificates?: number;
    verifiedAchievements?: number;
    eligible?: boolean;
    year?: number | null;
    ruleYear?: number;
  };
  explanation?: string;
}

export interface ReadinessSummary {
  totalCategories: number;
  completed: number;
  inProgress: number;
  notRecorded: number;
  editableCategories: number;
  derivedCategories: number;
}

/** GET /api/placement-readiness/student/:id — one student's checklist view. */
export interface StudentReadinessResponse {
  scope: { role: string; label: string; canManage: boolean };
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    departmentName: string;
    year: number | null;
    section: string;
  };
  categories: ReadinessCategoryView[];
  summary: ReadinessSummary;
  nextActions: Array<{ category: PreparationCategory; label: string; action: string }>;
  careerGoals: { count: number; active: number };
  policy: { scoring: string; derived: string; eligibility: string };
  generatedAt: string;
}

/** PUT response carries the rebuilt view so the UI never refetches to render. */
export interface ReadinessUpdateResponse {
  categories: ReadinessCategoryView[];
  summary: ReadinessSummary;
  nextActions: Array<{ category: PreparationCategory; label: string; action: string }>;
  careerGoals: { count: number; active: number };
}

/** GET /api/placement-readiness/students — the mentee-wise overview list. */
export interface ReadinessListResponse {
  scope: { role: string; label: string; description: string };
  items: Array<{
    student: {
      id: string;
      fullName: string;
      registerNumber: string;
      departmentName: string;
      year: number | null;
      section: string;
      currentMentorName: string;
    };
    /** Counts across the 7 EDITABLE categories only (derived are not listed). */
    summary: {
      completed: number;
      inProgress: number;
      notRecorded: number;
      totalEditable: number;
    };
    /** Every editable category reported explicitly, including NOT_RECORDED. */
    statuses: Record<string, PreparationStatus>;
  }>;
  categories: Array<{ value: string; label: string; hint: string }>;
  policy: { scoring: string; derived: string; eligibility: string };
  pagination: { page: number; limit: number; total: number; pages: number; hasMore: boolean };
  generatedAt: string;
}

/* -------------------------- Placement Readiness Control Module ------------- */

export type PlacementTaskAcademicYear =
  | 'ALL_YEARS'
  | 'FIRST_YEAR'
  | 'SECOND_YEAR'
  | 'THIRD_YEAR'
  | 'FINAL_YEAR';

export type PlacementCompletionStatus = 'PENDING' | 'COMPLETED';

export type PlacementEvidenceType =
  | 'PDF_UPLOAD'
  | 'EXTERNAL_URL'
  | 'PDF_OR_URL'
  | 'MULTIPLE';

export type PlacementUrlRule = 'ANY_URL' | 'LINKEDIN' | 'GOOGLE_DRIVE' | 'GITHUB';

export type PlacementVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED';

export interface PlacementEvidenceItem {
  itemId: string;
  kind: 'PDF' | 'URL';
  label: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  viewUrl?: string;
  downloadUrl?: string;
  url?: string;
  domain?: string;
  submittedAt: string | null;
}

export interface PlacementSubmissionHistoryEntry {
  historyId: string;
  version: number;
  action: 'SUBMITTED' | 'UPDATED' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  statusBefore: PlacementVerificationStatus;
  statusBeforeLabel: string;
  statusAfter: PlacementVerificationStatus;
  statusAfterLabel: string;
  actorName: string;
  actorRole: string;
  remarks: string;
  evidenceSnapshot: PlacementEvidenceItem[];
  createdAt: string | null;
}

export interface PlacementControlTask {
  id: string;
  title: string;
  description: string;
  academicYear: PlacementTaskAcademicYear;
  academicYearLabel: string;
  targetYears: number[];
  departmentScope: 'ALL' | 'DEPARTMENT';
  departmentId: string | null;
  departmentCode: string;
  departmentName: string;
  category: string;
  evidenceType: PlacementEvidenceType;
  evidenceTypeLabel: string;
  urlValidationRule: PlacementUrlRule;
  urlValidationRuleLabel: string;
  evidenceInstructions: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: number;
  isArchived: boolean;
  archivedAt: string | null;
  isSystemDefault: boolean;
  canManage: boolean;
  completionStats: {
    applicableStudents: number;
    completedCount: number;
    pendingCount: number;
    pendingVerificationCount: number;
    rejectedCount: number;
    notSubmittedCount: number;
  };
  createdByName: string;
  updatedByName: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PlacementControlSummary {
  totalTasks: number;
  activeTasks: number;
  inactiveTasks: number;
  archivedTasks: number;
  requiredTasks: number;
  optionalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  pendingVerificationSubmissions: number;
  verifiedSubmissions: number;
  rejectedSubmissions: number;
  scopedStudents: number;
}

export interface PlacementControlMetaResponse {
  academicYears: Array<{
    value: PlacementTaskAcademicYear;
    label: string;
    targetYears: number[];
  }>;
  departments: Array<{ id: string; code: string; name: string }>;
  categories: string[];
  evidenceTypes: Array<{ value: PlacementEvidenceType; label: string }>;
  urlValidationRules: Array<{ value: PlacementUrlRule; label: string }>;
  verificationStatuses: Array<{ value: PlacementVerificationStatus; label: string }>;
  capabilities: {
    canManageAllDepartments: boolean;
    canManageTasks?: boolean;
    canVerifySubmissions?: boolean;
    isReadOnly?: boolean;
    authorizedDepartmentIds: string[];
    role: string;
  };
}

export interface PlacementControlTasksResponse {
  summary: PlacementControlSummary;
  tasks: PlacementControlTask[];
  categories: string[];
}

export interface PlacementControlTaskInput {
  title: string;
  description: string;
  academicYear: PlacementTaskAcademicYear;
  departmentScope: 'ALL' | 'DEPARTMENT';
  departmentId?: string | null;
  category: string;
  evidenceType: PlacementEvidenceType;
  urlValidationRule?: PlacementUrlRule;
  evidenceInstructions?: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: number;
}

export interface StudentDynamicTaskItem {
  taskId: string;
  title: string;
  description: string;
  category: string;
  academicYear: PlacementTaskAcademicYear;
  academicYearLabel: string;
  targetYears: number[];
  departmentScope: 'ALL' | 'DEPARTMENT';
  departmentName: string;
  evidenceType: PlacementEvidenceType;
  evidenceTypeLabel: string;
  urlValidationRule: PlacementUrlRule;
  urlValidationRuleLabel: string;
  evidenceInstructions: string;
  isRequired: boolean;
  displayOrder: number;
  status: PlacementCompletionStatus;
  verificationStatus: PlacementVerificationStatus;
  verificationStatusLabel: string;
  submissionStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'RESUBMITTED';
  submissionStatusLabel: string;
  submissionCount: number;
  submittedAt: string | null;
  completedAt: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
  verifiedByRole: string | null;
  rejectedAt: string | null;
  rejectedByName: string | null;
  reviewerRemarks: string;
  studentRemarks: string;
  evidenceItems: PlacementEvidenceItem[];
  submissionHistory: PlacementSubmissionHistoryEntry[];
  canSubmitEvidence: boolean;
  lastUpdatedAt: string | null;
  updatedByName: string | null;
}

export interface StudentHistoricalTaskCompletion {
  taskId: string;
  title: string;
  description: string;
  category: string;
  evidenceType?: string;
  status: PlacementCompletionStatus;
  verificationStatus: PlacementVerificationStatus;
  verificationStatusLabel: string;
  isArchived: boolean;
  submittedAt?: string | null;
  completedAt: string | null;
  verifiedAt?: string | null;
  verifiedByName?: string | null;
  reviewerRemarks?: string;
  evidenceItems?: PlacementEvidenceItem[];
  submissionHistory?: PlacementSubmissionHistoryEntry[];
  lastUpdatedAt: string | null;
  academicYearAtUpdate: number | null;
}

export interface StudentDynamicTasksResponse {
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    year: number | null;
    yearLabel: string;
    section: string;
    departmentId: string | null;
    departmentName: string;
    isFinalYear: boolean;
    finalYearRule: number;
  };
  progress: {
    totalTasks: number;
    completedTasks: number;
    verifiedTasks: number;
    pendingTasks: number;
    pendingVerificationTasks: number;
    rejectedTasks: number;
    notSubmittedTasks: number;
    requiredTotal: number;
    requiredCompleted: number;
    progressPercent: number;
  };
  tasks: StudentDynamicTaskItem[];
  historicalCompletions: StudentHistoricalTaskCompletion[];
  finalYearPlacementSummary: {
    overallStatus: string;
    placed: boolean;
    placedCompanyName: string;
    trainingStatus: string;
    interviewStatus: string;
  } | null;
  canUpdateCompletion: boolean;
  canSubmitEvidence: boolean;
  generatedAt: string;
}

export interface PlacementVerificationSubmissionItem {
  submissionKey: string;
  studentId: string;
  taskId: string;
  student: {
    id: string;
    fullName: string;
    registerNumber: string;
    departmentId: string | null;
    departmentCode: string;
    departmentName: string;
    year: number | null;
    yearLabel: string;
    section: string;
  };
  task: {
    id: string;
    title: string;
    category: string;
    evidenceType: PlacementEvidenceType;
    evidenceTypeLabel: string;
    urlValidationRule: PlacementUrlRule;
    isRequired: boolean;
    isArchived: boolean;
  };
  verificationStatus: PlacementVerificationStatus;
  verificationStatusLabel: string;
  submissionStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'RESUBMITTED';
  submissionStatusLabel: string;
  submissionCount: number;
  submittedAt: string | null;
  lastUpdatedAt: string | null;
  studentRemarks: string;
  verifiedAt: string | null;
  verifiedBy: string | null;
  verifiedByName: string;
  verifiedByRole: string;
  rejectedAt: string | null;
  rejectedBy: string | null;
  rejectedByName: string;
  rejectedByRole: string;
  reviewerRemarks: string;
  evidenceItems: PlacementEvidenceItem[];
  submissionHistory: PlacementSubmissionHistoryEntry[];
}

export interface PlacementVerificationListResponse {
  summary: {
    totalSubmissions: number;
    pendingVerification: number;
    verified: number;
    rejected: number;
  };
  submissions: PlacementVerificationSubmissionItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
    hasMore: boolean;
  };
  filters: {
    departments: Array<{ id: string; code: string; name: string }>;
    tasks: Array<{ id: string; title: string }>;
    academicYears: Array<{ value: PlacementTaskAcademicYear; label: string }>;
  };
}

/* -------------------------- Achievement & Certificate Intelligence (Step 13) */

/** Server-derived capability set for the requesting role (never trusted from the client). */
export interface CertificatePermissions {
  state: string;
  label: string;
  explanation: string;
  locked: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canSubmit: boolean;
  canReview: boolean;
  canConfirm: boolean;
  canReject: boolean;
  reason: string;
}

/**
 * ONE row of the de-duplicated certificate archive. The same physical file
 * referenced by BOTH stores (Student Documents and My Progress) appears once.
 * File links go through AUTHENTICATED endpoints; `fileAvailable` is an honest
 * disk check — a missing file is reported unavailable, never faked.
 */
export interface CertificateRecordView {
  id: string;
  source: 'DOCUMENT' | 'PROGRESS';
  sourceLabel: string;
  title: string;
  category: string;
  organization: string;
  eventName: string;
  eventDate: string;
  level: string;
  description: string;
  status: string;
  statusLabel: string;
  stateExplanation: string;
  rejectionReason: string;
  reviewerName: string;
  reviewedAt: string | null;
  uploadedAt: string | null;
  fileName: string;
  certificateUrl: string;
  fileUrlView: string;
  fileUrlDownload: string;
  fileAvailable: boolean;
  historyUrl: string;
  permissions: CertificatePermissions;
}

/** GET /api/certificates/student/:id — the certificate intelligence archive. */
export interface CertificateArchiveResponse {
  scope: { role: string; label: string };
  student: { id: string; fullName: string; registerNumber: string; departmentName: string };
  certificates: CertificateRecordView[];
  summary: {
    total: number;
    verified: number;
    pending: number;
    rejected: number;
    other: number;
    fileAvailable: number;
    fileMissing: number;
  };
  filters: {
    statuses: Array<{ value: string; label: string }>;
    categories: string[];
    active: { status: string; category: string; search: string };
  };
  policy: { dedupe: string; verification: string; files: string };
  generatedAt: string;
}

/** One timeline entry derived from the immutable AuditLog — never stored on the record. */
export interface CertificateHistoryEntry {
  at: string | null;
  action: string;
  actionLabel: string;
  from: string | null;
  to: string | null;
  byName: string;
  byRole: string;
  rejectionReason: string;
}

/** GET /api/certificates/record/:id/history — the audit-derived status timeline. */
export interface CertificateHistoryResponse {
  scope: { role: string; label: string };
  record: {
    id: string;
    source: 'DOCUMENT' | 'PROGRESS';
    sourceLabel: string;
    title: string;
    category: string;
    status: string;
    statusLabel: string;
    fileName: string;
    fileAvailable: boolean;
    uploadedAt: string | null;
    rejectionReason: string;
    reviewerName: string;
  };
  history: CertificateHistoryEntry[];
  policy: string;
  generatedAt: string;
}

/* ------------------------------------------------ Smart Mentor Dashboard (Step 3) */

/** Compact, per-mentee academic summary computed by the Step-1 engine. */
export interface MentorAcademicSummary {
  hasMarks: boolean;
  subjectsRecorded: number;
  semesters: number[];
  ia1AveragePercentage: number | null;
  ia2AveragePercentage: number | null;
  internalAveragePercentage: number | null;
  endSemAveragePercentage: number | null;
  improvedSubjects: number;
  declinedSubjects: number;
  unchangedSubjects: number;
  insufficientSubjects: number;
  missingInternalComponents: number;
}

export interface MentorWarningSummary {
  total: number;
  marksDecline: number;
  activeArrear: number;
  highestSeverity: EarlyWarningSeverity | null;
  types: EarlyWarningType[];
  pendingFollowUps: number;
  byStatus: Record<EarlyWarningFollowUpStatus, number>;
}

export interface MentorCounsellingSummary {
  count: number;
  lastDate: string | null;
  lastCategories: string[];
  lastMentorName: string;
  lastRecordKind: string;
}

/** The most urgent warning's follow-up state (kept separate from the warning itself). */
export interface MentorFollowUpSummary {
  alertKey: string;
  status: EarlyWarningFollowUpStatus;
  statusLabel: string;
  note: string;
  updatedByName: string;
  updatedAt: string | null;
  warningType: EarlyWarningType;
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
  followUp: MentorFollowUpSummary | null;
  counselling: MentorCounsellingSummary;
  activeArrears: number;
  totalArrears: number;
}

export interface MentorRecentCounsellingRow {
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
  canManageFollowUp: boolean;
  mentorId: string;
  mentorName: string;
  departmentName: string;
}

export interface MentorDashboardResponse {
  scope: MentorDashboardScope;
  totals: {
    mentees: number;
    activeMentees: number;
    menteesAtRisk: number;
    menteesWithoutWarnings: number;
  };
  academic: {
    studentsWithMarks: number;
    studentsWithoutMarks: number;
    subjectsAnalyzed: number;
    averageInternalPercentage: number | null;
    averageEndSemPercentage: number | null;
    studentsWithDecline: number;
    studentsWithImprovement: number;
    recordedInternalComponents: number;
    missingInternalComponents: number;
  };
  warnings: {
    totalWarnings: number;
    studentsAtRisk: number;
    multiConditionStudents: number;
    pendingFollowUps: number;
    byType: Record<EarlyWarningType, number>;
    bySeverity: Record<EarlyWarningSeverity, number>;
    byStatus: Record<EarlyWarningFollowUpStatus, number>;
  };
  counselling: {
    totalSessions: number;
    sessionsLast30Days: number;
    studentsWithSessions: number;
    studentsWithoutSessions: number;
    recent: MentorRecentCounsellingRow[];
  };
  mentees: MentorMenteeRow[];
  generatedAt: string;
}

/* --------------------------------------------------- Student Growth Timeline types */

export type GrowthEventType =
  | 'ACADEMIC_MARK'
  | 'ACADEMIC_RESULT'
  | 'ACADEMIC_IMPROVEMENT'
  | 'COUNSELLING'
  | 'ACHIEVEMENT'
  | 'CERTIFICATE'
  | 'SKILL'
  | 'FOLLOW_UP'
  | 'MILESTONE';

export type GrowthFilterGroup =
  | 'academic'
  | 'counselling'
  | 'achievements'
  | 'skills'
  | 'followups';

/** One chronological, record-backed event on a student's growth timeline. */
export interface GrowthTimelineEvent {
  id: string;
  type: GrowthEventType;
  typeLabel: string;
  group: GrowthFilterGroup;
  title: string;
  summary: string;
  /** ISO timestamp, or null when the source record carries no usable date. */
  date: string | null;
  dateOnly: string | null;
  hasDate: boolean;
  dateLabel: string;
  verified: boolean;
  verificationLabel: string;
  details: Array<{ label: string; value: string }>;
  link: { kind: string; recordId: string; tab: string; label: string } | null;
  /** True when sensitive fields were withheld for the caller's role. */
  restricted: boolean;
}

export interface GrowthTimelineResponse {
  scope: {
    role: string;
    label: string;
    description: string;
    studentLabel: string;
    canViewCounsellingNotes: boolean;
    canManageFollowUp: boolean;
    studentId: string;
    registerNumber: string;
    fullName: string;
    departmentName: string;
    batchName: string;
    section: string;
    year: number | null;
    mentorName: string;
  };
  summary: {
    total: number;
    dated: number;
    undated: number;
    verified: number;
    pending: number;
    byType: Record<string, number>;
    byGroup: Record<string, number>;
    firstEventDate: string | null;
    lastEventDate: string | null;
  };
  filters: {
    applied: {
      groups: GrowthFilterGroup[];
      types: GrowthEventType[];
      from: string | null;
      to: string | null;
      query: string;
      verifiedOnly: 'true' | 'false' | null;
    };
    returned: number;
    available: number;
  };
  events: GrowthTimelineEvent[];
  generatedAt: string;
}

export interface GrowthTimelineQuery {
  groups?: GrowthFilterGroup[];
  types?: GrowthEventType[];
  from?: string;
  to?: string;
  q?: string;
  verified?: 'true' | 'false';
}

/* ------------------------------------------------------- Institution analytics (Step 5) types */

/** Which active filter(s) change a metric — mirrors `AnalyticsFilterScope`. */
export type AnalyticsFilterScope = 'department' | 'semester' | 'dateRange';

/** Clickable drill-down keys accepted by `GET /api/analytics/students`. */
export type AnalyticsDrillKey =
  | 'students'
  | 'unassigned'
  | 'active-arrears'
  | 'marks-decline'
  | 'no-marks'
  | 'counselling'
  | 'no-counselling'
  | 'achievements';

/** Severity band — mirrors the Step 2 `Severity` union. */
export type AnalyticsSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

/**
 * Availability contract, single-sourced from the analytics engine:
 *   available=true  + value 0    -> the source records exist; none matched.
 *   available=false + value null -> nothing could be measured (no source rows).
 * A missing block is NEVER presented as a zero.
 */
export interface AnalyticsAvailability {
  available: boolean;
  /** Set only when `available` is false — why nothing could be measured. */
  unavailableReason: string | null;
}

export interface AnalyticsMetricDefinition {
  id: string;
  label: string;
  /** Plain-language definition rendered with every card. */
  definition: string;
  unit: 'count' | 'percent' | 'average' | 'list';
  /** Filters that change this metric. */
  filterScopes: AnalyticsFilterScope[];
  /** Drills the card opens. */
  drills: AnalyticsDrillKey[];
}

export interface AnalyticsScope {
  kind: 'INSTITUTION' | 'DEPARTMENT' | 'MENTEES';
  role: string;
  label: string;
  description: string;
  /** The whole surface is read-only; no mutation route exists. */
  readOnly: true;
  /** False for the Principal — a student profile link must never render. */
  canOpenStudentProfile: boolean;
  departmentId: string | null;
  departmentName: string | null;
}

export interface AnalyticsFiltersApplied {
  departmentId: string | null;
  departmentName: string | null;
  semester: number | null;
  from: string | null;
  to: string | null;
  /** The academic-year preset that produced from/to, when one was used. */
  academicYearApplied: string | null;
}

export interface AnalyticsFiltersAvailable {
  departments: { id: string; code: string; name: string }[];
  /** Semesters that actually exist in the caller's scope. */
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
  distinctMentors: number;
  mentorsWithMentees: number;
  mentorsWithoutMentees: number;
  mentorsOutsideScope: number;
}

export interface MentorCoverageBlock extends AnalyticsAvailability {
  assignedMentees: number;
  unassignedStudents: number;
  coveragePercent: number | null;
}

export interface AnalyticsDirectionTally {
  improved: number;
  declined: number;
  unchanged: number;
  insufficient: number;
}

/**
 * One point of the per-semester internal-marks trend. This mirrors Step 1's
 * `SemesterTrendPoint` exactly (the analytics service passes `perf.trend`
 * through unchanged) — the average per semester is `internalPercentage`, the
 * mean over every RECORDED internal component; a semester with no recorded
 * marks is absent from the trend entirely, never a zero point.
 */
export interface AnalyticsTrendPoint {
  semesterNumber: number;
  subjectCount: number;
  ia1Percentage: number | null;
  ia2Percentage: number | null;
  internalPercentage: number | null;
  endSemPercentage: number | null;
}

export interface AcademicBlock extends AnalyticsAvailability {
  studentsWithMarks: number;
  studentsWithoutMarks: number;
  subjectsAnalyzed: number;
  recordedComponents: number;
  missingComponents: number;
  averageInternalPercentage: number | null;
  averageEndSemPercentage: number | null;
  studentsWithImprovement: number;
  studentsWithDecline: number;
  comparisons: AnalyticsDirectionTally;
  trend: AnalyticsTrendPoint[];
}

export interface ArrearBlock extends AnalyticsAvailability {
  activeArrears: number;
  clearedArrears: number;
  historicalArrears: number;
  studentsWithActiveArrears: number;
  studentsWithClearedArrears: number;
  studentsClearOfArrears: number;
  academicRecords: number;
  /** True when the semester filter narrowed the arrears shown. */
  semesterScoped: boolean;
}

export interface WarningConditionBlock extends AnalyticsAvailability {
  alerts: number;
  studentsAffected: number;
  bySeverity: Record<AnalyticsSeverity, number>;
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
  /** Counselling records + meetings — the shared mentoring-sessions rule. */
  sessions: number;
  studentsWithSessions: number;
  studentsWithoutSessions: number;
  lastActivity: string | null;
  byCategory: { category: string; count: number }[];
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
 * status. CURRENT STATE: the date range never moves these counts, and no
 * completion percentage exists anywhere. Zero rows means `available: false`
 * with an honest reason, never a silent 0.
 */
export interface GrowthPlansBlock extends AnalyticsAvailability {
  total: number;
  /** OPEN + IN_PROGRESS. */
  active: number;
  completed: number;
  cancelled: number;
  studentsWithGoals: number;
  studentsWithoutGoals: number;
  /** Every status in canonical order, zeros included. */
  byStatus: { status: string; count: number }[];
}

/**
 * Early-warning follow-ups (Step 14) — stored EarlyWarningFollowUp rows by
 * status, COUNTS ONLY (the narrative note is never read into the summary).
 * Distinct from `warnings.pendingFollowUps`, which counts pending follow-ups
 * on the current verified alerts only. CURRENT STATE.
 */
export interface FollowUpsBlock extends AnalyticsAvailability {
  total: number;
  /** OPEN + ACKNOWLEDGED + IN_PROGRESS. */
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

export interface AnalyticsAvailabilityFlags {
  marks: boolean;
  marksWithScores: boolean;
  academicRecords: boolean;
  counselling: boolean;
  achievements: boolean;
  certificates: boolean;
  growthPlans: boolean;
  followUps: boolean;
}

/** One per-department row — the blocks are spread at the TOP level. */
export interface DepartmentAnalytics extends AnalyticsOverview {
  departmentId: string;
  code: string;
  name: string;
  hodName: string;
  studentCount: number;
  facultyCount: number;
  /** Share of the caller's in-scope students (0-100, rounded). */
  sharePercent: number;
  dataAvailability: AnalyticsAvailabilityFlags;
}

export interface AnalyticsOverviewResponse {
  scope: AnalyticsScope;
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
  generatedAt: string;
}

export interface AnalyticsOverviewQuery {
  departmentId?: string;
  semester?: number;
  from?: string;
  to?: string;
  /** Derived July-June preset; mutually exclusive with from/to. */
  academicYear?: string;
}

/** One row in the `/api/analytics/students` drill-down list. */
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
  highestSeverity: AnalyticsSeverity | null;
  counsellingSessions: number;
  achievements: number;
  verifiedAchievements: number;
  certificates: number;
  verifiedCertificates: number;
  /** Enriched on the visible page only; null when nothing is recorded. */
  internalPercentage: number | null;
  endSemPercentage: number | null;
}

export interface AnalyticsDrillResponse {
  scope: AnalyticsScope;
  drill: {
    key: AnalyticsDrillKey;
    title: string;
    definition: string;
  };
  filters: AnalyticsOverviewResponse['filters'];
  students: AnalyticsStudentRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  hasMore: boolean;
  privacyNote: string;
  generatedAt: string;
}

export interface AnalyticsDrillQuery {
  metric: AnalyticsDrillKey;
  departmentId?: string;
  semester?: number;
  from?: string;
  to?: string;
  academicYear?: string;
  q?: string;
  page?: number;
  limit?: number;
}

/* ------------------------------------------------------- Subject catalogue types */

/** Subject type — mirrors `SUBJECT_TYPE_LABEL` in Subject.model.ts. */
export type SubjectType = 'THEORY' | 'PRACTICAL' | 'PROJECT' | 'ELECTIVE';
export type SubjectStatus = 'ACTIVE' | 'INACTIVE';

/** One row of the Admin subject catalogue. */
export interface SubjectRow {
  id: string;
  code: string;
  name: string;
  /** Full multi-select scope. */
  departmentIds: string[];
  departments: Array<{ id: string; code: string; name: string }>;
  semesters: number[];
  academicYears: string[];
  regulations: string[];
  /** First-element mirrors (backward-compatible single-value shape). */
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  semester: number | null;
  academicYear: string;
  regulation: string;
  subjectType: SubjectType;
  subjectTypeLabel: string;
  maxMarks: number;
  passMarks: number;
  status: SubjectStatus;
  /** InternalMark rows recorded against this subject+semester in this dept. */
  marksRecordCount: number;
  /** Distinct students with at least one mark for this subject. */
  studentCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface SubjectListResponse {
  subjects: SubjectRow[];
  total: number;
  page: number;
  limit: number;
  pageCount: number;
}

/** Filter vocabulary served by `GET /api/admin/subjects/meta`. */
export interface SubjectMeta {
  departments: Array<{ id: string; code: string; name: string }>;
  regulations: string[];
  academicYears: string[];
  semesters: number[];
  subjectTypes: Array<{ value: SubjectType; label: string }>;
  statuses: SubjectStatus[];
}

/** Writable fields accepted by create/update. All scope fields are multi-select. */
export interface SubjectInput {
  code: string;
  name: string;
  departmentIds: string[];
  semesters: number[];
  academicYears: string[];
  regulations: string[];
  subjectType: SubjectType;
  maxMarks: number;
  passMarks: number;
  status?: SubjectStatus;
}

/**
 * One selectable subject in the HOD marks workflow. Extends the legacy
 * `{ subjectCode, subjectName, semesterNumber }` shape with the catalogue
 * fields so the upload form can show status and enforce max marks.
 */
export interface HodSubjectOption {
  id: string | null;
  subjectCode: string;
  subjectName: string;
  semesterNumber: number;
  maxMarks: number | null;
  passMarks: number | null;
  subjectType: SubjectType | null;
  subjectTypeLabel: string | null;
  regulation: string;
  status: SubjectStatus;
  source: 'MASTER' | 'MARKS';
  isActive: boolean;
}

/* ------------------------------------------------------- Placement monitoring */

export type PlacementStatus =
  | 'NOT_STARTED'
  | 'TRAINING'
  | 'APPLYING'
  | 'INTERVIEW'
  | 'SELECTED'
  | 'NOT_SELECTED'
  | 'PLACED'
  | 'NOT_PLACED';

export interface PlacementRow {
  id: string;
  studentId: string;
  departmentId: string;
  mentorId: string;
  registerNumber: string;
  trainingStatus: string;
  trainingProgress: number;
  trainingCompletionDate: string;
  assessmentStatus: string;
  companyName: string;
  applicationStatus: string;
  interviewStatus: string;
  selectionStatus: string;
  overallStatus: PlacementStatus;
  placed: boolean;
  notPlaced: boolean;
  placementDate: string;
  placedCompanyName: string;
  package: number | null;
  salaryDetails: string;
  mentorRemarks: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PlacementSummary {
  totalFinalYearStudents: number;
  withRecord: number;
  withoutRecord: number;
  inProgress: number;
  notStarted: number;
  training: number;
  applying: number;
  interview: number;
  selected: number;
  notSelected: number;
  placed: number;
  notPlaced: number;
  placementPercentage: number;
}

export interface PlacementStudentRow {
  studentId: string;
  registerNumber: string;
  fullName: string;
  year: number;
  section: string;
  departmentId: string;
  mentorId: string;
  mentorName: string;
  hasRecord: boolean;
  overallStatus: PlacementStatus;
  trainingStatus: string;
  trainingProgress: number;
  assessmentStatus: string;
  applicationStatus: string;
  interviewStatus: string;
  selectionStatus: string;
  companyName: string;
  placedCompanyName: string;
  placed: boolean;
  placementDate: string;
  package: number | null;
  mentorRemarks: string;
}

export interface MentorPlacementResponse {
  scope: string;
  finalYear: number;
  menteeCount: number;
  finalYearStudents: number;
  summary: PlacementSummary;
  students: PlacementStudentRow[];
}

export interface HodPlacementSummary {
  totalFinalYearStudents: number;
  withRecord: number;
  withoutRecord: number;
  inProgress: number;
  notStarted: number;
  training: number;
  applying: number;
  interview: number;
  selected: number;
  notSelected: number;
  placed: number;
  notPlaced: number;
  placementPercentage: number;
}

export interface HodPlacementSummaryResponse {
  scope: string;
  department: { id: string; name: string; code: string };
  finalYear: number;
  summary: HodPlacementSummary;
  statusDistribution: Record<string, number>;
}

export interface HodMentorWiseRow {
  mentorId: string;
  mentorName: string;
  finalYearMentees: number;
  withRecord: number;
  placed: number;
  notPlaced: number;
  inProgress: number;
  training: number;
  applying: number;
  interview: number;
  selected: number;
  notSelected: number;
  notStarted: number;
  placementPercentage: number;
}

export interface HodStudentWiseResponse {
  scope: string;
  department: { id: string; name: string; code: string };
  finalYear: number;
  summary: HodPlacementSummary;
  statusFilter: string;
  total: number;
  students: PlacementStudentRow[];
}

/* ------------------------------------------------------- Achievement points */

export type AchievementCategory =
  | 'Hackathon'
  | 'Symposium / Paper Presentation'
  | 'Global / Technical Certification'
  | 'Workshop'
  | 'Competition / Event'
  | 'Project / Technical Achievement'
  | 'Other';

export interface AchievementRow {
  id: string;
  studentId: string;
  registerNumber: string;
  title: string;
  category: AchievementCategory;
  subCategory: string;
  eventName: string;
  organizer: string;
  eventDate: string;
  result: string;
  hackathonResult: string;
  description: string;
  verified: boolean;
  verificationStatus: 'Pending' | 'Approved' | 'Rejected';
  rejectionReason: string;
  verifiedBy: string;
  verifiedAt: string | null;
  points: number;
  pointsAwarded: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface StudentAchievementsResponse {
  student: { id: string; registerNumber: string; fullName: string; year: number; departmentId: string };
  summary: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
    totalPointsAwarded: number;
  };
  achievements: AchievementRow[];
}

export interface AchievementInput {
  title: string;
  category: AchievementCategory;
  subCategory?: string;
  eventName?: string;
  organizer?: string;
  eventDate?: string;
  hackathonResult?: string;
  result?: string;
  description?: string;
  documentId?: string;
}

/* ------------------------------------------------------- Leaderboard */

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

export interface LeaderboardMe {
  studentId: string;
  registerNumber: string;
  rank: number | null;
  totalPoints: number;
  achievementCount: number;
}

/** A department the caller is AUTHORIZED to filter by (server-derived scope). */
export interface LeaderboardDepartmentOption {
  id: string;
  name: string;
  code: string;
}

export interface LeaderboardFilters {
  q: string;
  department: string;
  matchedStudents: number;
}

export interface LeaderboardStatusCounts {
  verified: number;
  pending: number;
  rejected: number;
  total: number;
}

/**
 * One certificate view (Event / NPTEL / Global / Hackathon / Symposium / Award
 * / Other). `achievements` is null when the store has NO dedicated achievement
 * category for that view — the UI shows that honestly, never a fabricated 0.
 * Only verified (Approved) achievement rows ever carry `verifiedPoints`.
 */
export interface LeaderboardCertificateCategory {
  key: string;
  label: string;
  certificates: LeaderboardStatusCounts;
  achievements: {
    verified: number;
    pending: number;
    rejected: number;
    total: number;
    verifiedPoints: number;
  } | null;
}

export interface LeaderboardVerificationSummary {
  achievements: {
    approved: number;
    pending: number;
    rejected: number;
    approvedPoints: number;
    duplicatesIgnored: number;
  };
  certificates: LeaderboardStatusCounts;
}

export interface LeaderboardSummary {
  totalPointsAwarded: number;
  scorersCount: number;
  podium: LeaderboardEntry[];
  leaderPoints: number;
  categoryTotals: Array<{ category: string; points: number; count: number }>;
  meIndex: number;
  meEntry: LeaderboardEntry | null;
}

export interface LeaderboardPagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
  hasMore: boolean;
}

export interface LeaderboardResponse {
  scope: 'COLLEGE' | 'DEPARTMENT' | 'MENTEES';
  scopeLabel: string;
  totalStudents: number;
  verifiedAchievements: number;
  me: LeaderboardMe | null;
  entries: LeaderboardEntry[];
  /** Stage 3 opt-in server-side pagination metadata (when page/limit sent). */
  pagination?: LeaderboardPagination;
  /** Stage 3 server-computed scope summary so pagination keeps exact totals. */
  summary?: LeaderboardSummary;
  /** Step 6: the filters applied to `entries` (ranks stay scope-wide). */
  filters?: LeaderboardFilters;
  /** Step 6: departments this caller may filter by; the UI offers only these. */
  availableDepartments?: LeaderboardDepartmentOption[];
  /** Step 6: verification split for the current view (honest pending/rejected). */
  verificationSummary?: LeaderboardVerificationSummary;
  /** Step 6: certificate buckets mapped from the real store categories. */
  certificateCategories?: LeaderboardCertificateCategory[];
}

export interface StudentLeaderboardDetail {
  student: { id: string; registerNumber: string; fullName: string; year: number; departmentId: string };
  totalPoints: number;
  achievementCount: number;
  achievements: Array<{
    id: string;
    title: string;
    category: string;
    eventName: string;
    eventDate: string;
    hackathonResult: string;
    verifiedBy: string;
    verifiedAt: string | null;
    pointsAwarded: number;
  }>;
  categories: AchievementCategory[];
}

export type BulkRowStatus = 'VALID' | 'INVALID' | 'DUPLICATE' | 'ALREADY_EXISTS';

/** Mirrors `BulkPreviewRow` in backend/src/modules/admin/bulk-upload.service.ts */
export interface BulkPreviewRow {
  rowNumber: number;
  identifier: string;
  name: string;
  department: string;
  /** Case/whitespace resolution note or an unknown-department warning. */
  departmentNote?: string;
  status: BulkRowStatus;
  reason: string;
  rawData?: Record<string, any>;
  parsedData?: any;
}

export interface BulkSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  existingRecords: number;
  readyForImport: number;
}

/** Mirrors the backend faculty department-resolution preview. */
export interface FacultyDepartmentOption {
  id: string;
  code: string;
  name: string;
}

export interface DetectedDepartment {
  rawName: string;
  key: string;
  rowCount: number;
  rowNumbers: number[];
  status: 'MATCHED' | 'MAPPED' | 'UNMATCHED';
  canonicalName?: string;
  canonicalCode?: string;
  departmentId?: string;
  note?: string;
  suggestions?: FacultyDepartmentOption[];
}

export interface DepartmentDuplicateGroup {
  key: string;
  variants: string[];
  rowNumbers: number[];
}

export interface FacultyDepartmentResolution {
  detected: DetectedDepartment[];
  matched: number;
  mapped: number;
  unmatched: number;
  duplicateGroups: DepartmentDuplicateGroup[];
  availableDepartments: FacultyDepartmentOption[];
}

export type FacultyDepartmentMapping =
  | { source: string; action: 'map'; departmentId: string }
  | { source: string; action: 'create'; code: string; name: string; confirm: true };

export interface BulkValidationResponse {
  summary: BulkSummary;
  rows: BulkPreviewRow[];
  /** Faculty only: distinct uploaded departments and their resolution state. */
  departments?: FacultyDepartmentResolution;
}

/** Mirrors `BulkImportResultRow` in the backend (note the capitalised statuses). */
export interface BulkImportResultRow {
  rowNumber: number;
  identifier: string;
  name: string;
  department?: string;
  status: 'Imported' | 'Skipped' | 'Failed';
  reason: string;
  /** One-time generated password for a successfully imported account. */
  temporaryPassword?: string;
  rawData?: Record<string, any>;
}

export interface BulkImportResponse {
  summary: {
    totalRows: number;
    imported: number;
    skipped: number;
    failed: number;
  };
  results: BulkImportResultRow[];
}

/* -------------------------------------------- Bulk mentee assignment types */

/** Per-row outcome of a bulk assignment validation. */
export type BulkAssignStatus =
  | 'VALID'
  | 'WARNING'
  | 'INVALID'
  | 'DUPLICATE'
  | 'ALREADY_ASSIGNED'
  | 'REASSIGNMENT_REQUIRED';

export interface BulkAssignPreviewRow {
  rowNumber: number;
  registerNumber: string;
  studentId: string | null;
  studentName: string;
  employeeId: string;
  mentorId: string | null;
  mentorName: string;
  currentMentorId: string | null;
  currentMentorName: string | null;
  proposedMentorName: string;
  status: BulkAssignStatus;
  message: string;
}

export interface BulkAssignSummary {
  totalRows: number;
  validAssignments: number;
  warnings: number;
  invalidRows: number;
  duplicates: number;
  alreadyAssigned: number;
  reassignmentRequired: number;
  readyForAssignment: number;
  affectedMentors: number;
}

export interface BulkAssignValidationResponse {
  summary: BulkAssignSummary;
  rows: BulkAssignPreviewRow[];
}

export type BulkAssignResultStatus = 'ASSIGNED' | 'REASSIGNED' | 'SKIPPED' | 'FAILED';

export interface BulkAssignResultRow {
  rowNumber: number;
  registerNumber: string;
  studentName: string;
  employeeId: string;
  mentorName: string;
  status: BulkAssignResultStatus;
  reason: string;
}

export interface BulkAssignExecuteSummary {
  totalRows: number;
  assigned: number;
  reassigned: number;
  successful: number;
  skipped: number;
  failed: number;
}

export interface BulkAssignExecuteResponse {
  summary: BulkAssignExecuteSummary;
  results: BulkAssignResultRow[];
}

/**
 * Admin overview statistics-card detail views. Each row is a real record behind
 * the matching aggregate on the Admin dashboard — never a re-derived or
 * fabricated value. `total` is the server-side count for the active filter, so
 * the modal pager and the card reconcile.
 */
export interface ActiveArrearSubjectDetail {
  semester: number | null;
  subject_code: string;
  subject_name: string;
}
export interface ActiveArrearStudentRow {
  id: string;
  student_id: string;
  register_number: string;
  full_name: string;
  department_code: string;
  department_name: string;
  batch_name: string;
  section: string;
  active_arrears: number;
  arrear_status_label: string;
  subjects: ActiveArrearSubjectDetail[];
}
export interface ActiveArrearsDetailsResponse {
  students: ActiveArrearStudentRow[];
  /** Students with >= 1 active arrear (the length of the full filtered set). */
  total: number;
  /** Sum of active arrear subjects across the full filtered set. */
  totalActiveArrears: number;
  page: number;
  limit: number;
  pages: number;
  hasMore: boolean;
}

export interface MentoringSessionRow {
  id: string;
  student_id: string;
  student_name: string;
  register_number: string;
  mentor_name: string;
  date: string;
  categories: string[];
  record_kind: string;
  discussion_with: string[];
  status: string;
}
export interface MentoringSessionsDetailsResponse {
  records: MentoringSessionRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  hasMore: boolean;
}

export interface UploadedDocumentRow {
  id: string;
  student_id: string;
  student_name: string;
  register_number: string;
  title: string;
  category: string;
  document_type: string;
  file_name: string;
  file_type: string;
  verification_status: string;
  uploaded_at: string | null;
  watermarked: boolean;
}
export interface UploadedDocumentsDetailsResponse {
  documents: UploadedDocumentRow[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  hasMore: boolean;
}

/** Admin-controlled password reset workflow (shared by student and admin surfaces). */
export type PasswordResetStatus = 'PENDING' | 'COMPLETED' | 'REJECTED';

export interface PasswordResetRequestRow {
  id: string;
  studentId: string | null;
  studentName: string;
  registerNumber: string;
  department: string | null;
  departmentName: string | null;
  departmentCode: string | null;
  year: number | null;
  section: string | null;
  email: string | null;
  requestedAt: string | null;
  status: PasswordResetStatus;
  processedBy: string | null;
  processedByName: string | null;
  processedAt: string | null;
  remarks: string | null;
}

export interface PasswordResetListResponse {
  requests: PasswordResetRequestRow[];
  summary?: {
    total: number;
    pending: number;
    completed: number;
    rejected: number;
  };
}

export interface PasswordResetHistoryResponse {
  history: PasswordResetRequestRow[];
  /** Backward-compatible alias; some older callers may expect `requests`. */
  requests?: PasswordResetRequestRow[];
  summary?: {
    total: number;
    pending: number;
    completed: number;
    rejected: number;
  };
  filters?: {
    action?: string;
    status?: string;
    search?: string;
  };
}

export interface PasswordResetStatusResponse {
  /** Present on the public status lookup; omitted on the authenticated student view. */
  registerNumber?: string;
  requests: PasswordResetRequestRow[];
  latest: PasswordResetRequestRow | null;
}

export interface PasswordResetSubmitResponse {
  request: PasswordResetRequestRow;
  duplicate: boolean;
}

export interface PasswordResetCompleteResponse {
  request: PasswordResetRequestRow;
  temporaryPassword: string;
  generated: boolean;
  mustChangePassword: boolean;
}

export const api = {
  // Authentication
  auth: {
    login: (credentials: { username: string; password: string }) =>
      request<{ token: string; user: any }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      }),
    guestLogin: () =>
      request<{ token: string; user: any }>('/auth/guest-login', {
        method: 'POST',
      }),
    me: () => request('/auth/me'),
    logout: () => revokeAuthTokenOnServer(),
    changePassword: (passwords: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) =>
      request<{ token: string; user: any }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(passwords),
      }),
    updateProfile: (profileData: any) =>
      request<any>('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(profileData),
      }),
    updatePreferences: (preferences: any) =>
      request<any>('/auth/preferences', {
        method: 'PUT',
        body: JSON.stringify(preferences),
      }),
  },

  /**
   * Admin-controlled password reset requests.
   *
   * `request` and `publicStatus` are intentionally public but require the
   * student's register number + registered email. Every management endpoint is
   * Admin-exact on the server; the UI hides these actions from every other role.
   */
  passwordReset: {
    request: (identity: { registerNumber: string; email: string }) =>
      request<PasswordResetSubmitResponse>('/password-reset/request', {
        method: 'POST',
        body: JSON.stringify(identity),
      }),
    publicStatus: (identity: { registerNumber: string; email: string }) =>
      request<PasswordResetStatusResponse>('/password-reset/status', {
        method: 'POST',
        body: JSON.stringify(identity),
      }),
    myRequests: () =>
      request<PasswordResetStatusResponse>('/password-reset/my'),
    adminRequests: (params: { status?: string; search?: string } = {}) => {
      const query = new URLSearchParams();
      if (params.status) query.set('status', params.status);
      if (params.search) query.set('search', params.search);
      const suffix = query.toString();
      return request<PasswordResetListResponse>(
        `/password-reset/admin/requests${suffix ? `?${suffix}` : ''}`
      );
    },
    adminHistory: () =>
      request<PasswordResetHistoryResponse>('/password-reset/admin/history'),
    complete: (
      requestId: string,
      payload: { newPassword?: string; forcePasswordChange?: boolean; remarks?: string }
    ) =>
      request<PasswordResetCompleteResponse>(
        `/password-reset/admin/${encodeURIComponent(requestId)}/complete`,
        { method: 'POST', body: JSON.stringify(payload) }
      ),
    reject: (requestId: string, remarks: string) =>
      request<PasswordResetSubmitResponse>(
        `/password-reset/admin/${encodeURIComponent(requestId)}/reject`,
        { method: 'POST', body: JSON.stringify({ remarks }) }
      ),
  },

  /**
   * Non-admin-safe lookup lists (departments / batches).
   *
   * Any authenticated user may call these so identity dropdowns do not have to
   * reach for an ADMIN-only route. The backend limits the payload to
   * id / name / code / academic years — no mentoring or personal data.
   */
  reference: {
    getDepartments: () => request('/reference/departments'),
    getBatches: () => request('/reference/batches'),
    getCounts: () => request('/reference/counts'),
  },

  /**
   * Academic-year promotion: status (Admin + HOD) and the Admin confirmation.
   * Class assignments never roll forward without the explicit `confirmPromotion`
   * call, which the backend validates and records once.
   */
  academicYear: {
    promotions: () => request<AcademicYearPromotionStatus>('/academic-year/promotions'),
    confirmPromotion: (academicYear: string) =>
      request<{ pendingSetupCount: number; completedClassCount: number }>('/academic-year/promotions', {
        method: 'POST',
        body: JSON.stringify({ academicYear }),
      }),
  },

  // Admin
  admin: {
    getStats: () => request('/admin/dashboard-stats'),
    getDepartments: () => request('/admin/departments'),
    createDepartment: (dept: { code: string; name: string }) =>
      request('/admin/departments', { method: 'POST', body: JSON.stringify(dept) }),
    getBatches: () => request('/admin/batches'),
    createBatch: (batch: { name: string; startYear: number; endYear: number }) =>
      request('/admin/batches', { method: 'POST', body: JSON.stringify(batch) }),
    /**
     * Subject catalogue (Admin). ADMIN-only server-side; every route is guarded
     * by `authorize(ROLES.ADMIN)` and each handler re-checks the role.
     */
    subjects: {
      list: (params: Record<string, string | number> = {}) => {
        const q = new URLSearchParams(
          Object.entries(params).reduce((acc, [k, v]) => {
            if (v !== undefined && v !== null && String(v) !== '') acc[k] = String(v);
            return acc;
          }, {} as Record<string, string>)
        ).toString();
        return request<SubjectListResponse>(`/admin/subjects${q ? `?${q}` : ''}`);
      },
      meta: () => request<SubjectMeta>('/admin/subjects/meta'),
      getById: (subjectId: string) => request<SubjectRow>(`/admin/subjects/${subjectId}`),
      create: (data: SubjectInput) =>
        request<SubjectRow>('/admin/subjects', { method: 'POST', body: JSON.stringify(data) }),
      update: (subjectId: string, data: SubjectInput) =>
        request<SubjectRow>(`/admin/subjects/${subjectId}`, { method: 'PUT', body: JSON.stringify(data) }),
      setStatus: (subjectId: string, status: SubjectStatus) =>
        request<SubjectRow>(`/admin/subjects/${subjectId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }),
      remove: (subjectId: string) =>
        request<{ id: string }>(`/admin/subjects/${subjectId}`, { method: 'DELETE' }),
      exportSubjects: async (params: { format?: string; departmentId?: string; regulation?: string; semester?: number; type?: string; academicYear?: string; subjectType?: string; status?: string; search?: string; isHod?: boolean; [key: string]: any }) => {
        const q = new URLSearchParams();
        if (params.format) q.set('format', params.format);
        if (params.departmentId) q.set('departmentId', params.departmentId);
        if (params.regulation) q.set('regulation', params.regulation);
        if (params.semester) q.set('semester', String(params.semester));
        if (params.type || params.subjectType) q.set('type', (params.type || params.subjectType)!);
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.status) q.set('status', params.status);
        if (params.search) q.set('search', params.search);
        const fmt = params.format || 'xlsx';
        return downloadExportFile(`${API_BASE}/admin/subjects/export?${q.toString()}`, `Subjects_Export.${fmt}`);
      },
    },
    /** Optional department / academic-year filters; no args keeps the full roster. */
    getFaculty: (params?: ScopeListParams) => request(`/admin/faculty${scopeQuery(params)}`),
    createFaculty: (fac: any) =>
      request('/admin/faculty', { method: 'POST', body: JSON.stringify(fac) }),
    toggleFacultyStatus: (facultyId: string) =>
      request(`/admin/faculty/${facultyId}/toggle-status`, { method: 'PATCH' }),
    // Reassign a Faculty member to a new academic department. ADMIN-only; the
    // server updates the faculty's department scope without moving any active
    // mentee — those are reassigned manually through `api.mentorship.reassign`.
    reassignFacultyDepartment: (facultyId: string, departmentId: string) =>
      request(`/admin/faculty/${facultyId}/department`, {
        method: 'PATCH',
        body: JSON.stringify({ departmentId }),
      }),
    deleteFaculty: (facultyId: string) =>
      request(`/admin/faculty/${facultyId}`, { method: 'DELETE' }),
    /**
     * Faculty / Mentor bulk actions. Faculty records ARE the mentor records in
     * this data model, so one action covers both, exactly as the screen does.
     */
    facultySelectionIds: (params?: ScopeListParams) =>
      request<{ ids: string[]; total: number }>(`/admin/faculty/selection/ids${scopeQuery(params)}`),
    bulkDeleteFaculty: (ids: string[]) =>
      request<BulkDeleteOutcome>('/admin/faculty/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    bulkDownloadFacultyDocuments: (ids: string[]) =>
      bulkDownloadDocuments('/admin/faculty/bulk-documents', ids),
    getSettings: () => request('/admin/settings'),
    updateSettings: (settings: any) =>
      request('/admin/settings', { method: 'PUT', body: JSON.stringify(settings) }),
    // Mentor Assignment Management
    getMentees: (mentorId: string, params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/admin/mentors/${mentorId}/mentees${q ? `?${q}` : ''}`);
    },
    getStudentsForAssignment: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/admin/students${q ? `?${q}` : ''}`);
    },
    assignMentees: (mentorId: string, studentIds: string[]) =>
      request(`/admin/mentors/${mentorId}/assign-mentees`, {
        method: 'POST',
        body: JSON.stringify({ studentIds }),
      }),
    removeAssignment: (assignmentId: string) =>
      request(`/admin/mentor-assignments/${assignmentId}/remove`, { method: 'PATCH' }),
    // Global purge of the Student Document repository. Admin-only; the backend
    // rejects every other role with 403 independently of the UI.
    deleteAllDocuments: () => request('/admin/documents/all', { method: 'DELETE' }),
    /**
     * Overview statistics-card detail views (ADMIN-only).
     *
     * "Total Students", "Assigned Mentees", "Unassigned Students" and
     * "Total Faculty" reuse the existing paginated directory endpoints
     * (`api.students.list` / `api.admin.getFaculty`); only the three aggregates
     * with no other college-wide list live here.
     */
    getActiveArrearsDetails: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request<ActiveArrearsDetailsResponse>(
        `/admin/dashboard-details/active-arrears${q ? `?${q}` : ''}`
      );
    },
    getMentoringSessionsDetails: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request<MentoringSessionsDetailsResponse>(
        `/admin/dashboard-details/mentoring-sessions${q ? `?${q}` : ''}`
      );
    },
    getUploadedDocumentsDetails: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request<UploadedDocumentsDetailsResponse>(
        `/admin/dashboard-details/documents${q ? `?${q}` : ''}`
      );
    },
    getEditRequests: (status?: string) => {
      const q = status ? `?status=${status}` : '';
      return request(`/admin/identity-edit-requests${q}`);
    },
    reviewEditRequest: (id: string, data: { status: 'APPROVED' | 'REJECTED'; reviewNotes?: string; action?: 'APPROVE' | 'REJECT'; adminComments?: string }) =>
      request(`/admin/identity-edit-requests/${id}/review`, {
        method: 'PUT',
        body: JSON.stringify({
          action: data.action || (data.status === 'APPROVED' ? 'APPROVE' : 'REJECT'),
          adminComments: data.adminComments || data.reviewNotes || '',
          ...data,
}),
      }),
    // HOD Management — Admin account surface. The server enforces exactly one
    // active HOD per department and rejects every non-Admin caller with 403.
    getHods: () => request<AdminHodManagementData>('/admin/hods'),
    createHod: (data: {
      fullName: string;
      email: string;
      departmentId: string;
      username?: string;
      password?: string;
      isActive?: boolean;
    }) => request<AdminHodManagementRow>('/admin/hods', { method: 'POST', body: JSON.stringify(data) }),
    updateHod: (hodId: string, data: { fullName?: string; email?: string; departmentId?: string; isActive?: boolean }) =>
      request<AdminHodManagementRow>(`/admin/hods/${hodId}`, { method: 'PUT', body: JSON.stringify(data) }),
    setHodStatus: (hodId: string, isActive: boolean) =>
      request<AdminHodManagementRow>(`/admin/hods/${hodId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    /**
     * PERMANENT deletion — demo-cleanup safety valve only. The server refuses
     * unless the target is an INACTIVE HOD on the reviewed demo allowlist with
     * zero dependent records, called by an Admin. This is never used as a
     * general account-deletion path: genuine HODs only ever get deactivated.
     */
    deleteHod: (hodId: string) =>
      request<{ id: string; username: string; fullName: string }>(`/admin/hods/${hodId}`, {
        method: 'DELETE',
      }),

    // Director Management — strictly Admin-only account surface. Multiple
    // independent DIRECTOR users share the Admin/Principal operational surface;
    // these endpoints only manage their identities and credentials. The server
    // never returns a password except the one-time temporary value on create/reset.
    /** @deprecated Backend `/api/admin/principals*` endpoints were removed (404); preserved for `AdminPrincipalManagement.tsx`. */
    getPrincipals: () => request<AdminPrincipalManagementData>('/admin/principals'),
    /** @deprecated See `getPrincipals`. */
    createPrincipal: (data: {
      fullName: string;
      email: string;
      username?: string;
      password?: string;
      isActive?: boolean;
    }) => request<AdminPrincipalManagementRow>('/admin/principals', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    /** @deprecated See `getPrincipals`. */
    updatePrincipal: (
      principalId: string,
      data: { fullName?: string; email?: string; isActive?: boolean }
    ) => request<AdminPrincipalManagementRow>(`/admin/principals/${principalId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
    /** @deprecated See `getPrincipals`. */
    setPrincipalStatus: (principalId: string, isActive: boolean) =>
      request<AdminPrincipalManagementRow>(`/admin/principals/${principalId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    /** @deprecated See `getPrincipals`. */
    resetPrincipalPassword: (principalId: string) =>
      request<AdminPrincipalManagementRow>(`/admin/principals/${principalId}/reset-password`, {
        method: 'POST',
      }),
    getDirectors: (params?: {
      page?: number;
      limit?: number;
      search?: string;
      status?: 'all' | 'active' | 'inactive';
    }) => {
      const query = new URLSearchParams();
      if (params?.page) query.set('page', String(params.page));
      if (params?.limit) query.set('limit', String(params.limit));
      if (params?.search?.trim()) query.set('search', params.search.trim());
      if (params?.status && params.status !== 'all') query.set('status', params.status);
      const suffix = query.toString();
      return request<AdminDirectorManagementData>(`/admin/directors${suffix ? `?${suffix}` : ''}`);
    },
    createDirector: (data: {
      fullName: string;
      email: string;
      designation?: string;
      username?: string;
      isActive?: boolean;
    }) => request<AdminDirectorManagementRow>('/admin/directors', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
    updateDirector: (
      directorId: string,
      data: { fullName?: string; email?: string; designation?: string; isActive?: boolean }
    ) => request<AdminDirectorManagementRow>(`/admin/directors/${directorId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
    setDirectorStatus: (directorId: string, isActive: boolean) =>
      request<AdminDirectorManagementRow>(`/admin/directors/${directorId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    resetDirectorPassword: (directorId: string) =>
      request<AdminDirectorManagementRow>(`/admin/directors/${directorId}/reset-password`, {
        method: 'POST',
      }),
    getDirectorActivity: (directorId: string, limit = 50) =>
      request<AdminDirectorActivityData>(
        `/admin/directors/${directorId}/activity?limit=${encodeURIComponent(String(limit))}`
      ),
  },

  /**
   * Maintenance mode status (public).
   *
   * Always reachable, even while maintenance is ON, so the Maintenance Page
   * can render the administrator-configured message without authentication and
   * without triggering a redirect loop. Exempt from backend maintenance
   * enforcement.
   */
  maintenance: {
    getStatus: () =>
      request<{
        enabled: boolean;
        title: string;
        message: string;
        eta: string | null;
        contact: string | null;
        updatedAt: string | null;
      }>('/maintenance/status'),
  },

  /**
   * College-wide mentoring dashboard (`/admin/overview/*`).
   *
   * ADMIN-only on the server: the router applies `authorize(ROLES.ADMIN)` and
   * every handler re-checks the role, so a HOD / FACULTY / STUDENT token gets
   * 403 regardless of what the UI renders.
   *
   * Drill-down chain: departments -> department detail (HODs + mentors)
   * -> mentor detail (mentees). Every metric is computed by the backend from
   * stored records; the UI renders the numbers as sent and never re-derives
   * coverage, so the college view and the department-scoped HOD view can never
   * disagree.
   */
  adminMentoring: {
    dashboard: (params?: { month?: string }) => request('/admin/overview/dashboard' + (params?.month ? '?month=' + params.month : '')),
    hods: (params?: { month?: string }) => request('/admin/overview/hods' + (params?.month ? '?month=' + params.month : '')),
    departments: (params?: { month?: string }) => request('/admin/overview/departments' + (params?.month ? '?month=' + params.month : '')),
    departmentComparison: (params?: { month?: string }) => request('/admin/overview/department-comparison' + (params?.month ? '?month=' + params.month : '')),
    departmentDetail: (departmentId: string) =>
      request(`/admin/overview/departments/${departmentId}`),
    departmentMentors: (departmentId: string) =>
      request(`/admin/overview/departments/${departmentId}/mentors`),
    mentorDetail: (mentorId: string) => request(`/admin/overview/mentors/${mentorId}`),
    report30Day: (weeks?: number) =>
      request(`/admin/overview/report-30-day${weeks ? `?weeks=${weeks}` : ''}`),
  },


  // Students
  students: {
    /**
     * Directory listing. Pass `page` + `limit` for server-side pagination.
     * Omit `limit` entirely to receive every matching student in one response
     * (used by the HOD / Faculty dashboards, which need the whole roster).
     */
    list: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request<StudentsListResponse>(`/students${q ? `?${q}` : ''}`);
    },
    getById: (id: string) => request(`/students/${id}`),
    create: (data: any) =>
      request('/students', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) =>
      request(`/students/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    updateAcademics: (id: string, data: any) =>
      request(`/students/${id}/academics`, { method: 'PUT', body: JSON.stringify(data) }),
    clearArrear: (id: string, data: { subjectCode: string; clearedInSemester: number; originalSemester?: number; clearedDate?: string; remarks?: string; attempt?: number }) =>
      request(`/students/${id}/clear-arrear`, { method: 'POST', body: JSON.stringify(data) }),
    completeProfile: (data: any) =>
      request('/students/complete-profile', { method: 'POST', body: JSON.stringify(data) }),
    resetPassword: (id: string, newPassword?: string) =>
      request(`/students/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }),
    toggleStatus: (id: string) =>
      request(`/students/${id}/toggle-status`, { method: 'PATCH' }),
    delete: (id: string) =>
      request(`/students/${id}`, { method: 'DELETE' }),
    /**
     * Bulk actions (Student Master). `selectionIds` returns every id matching
     * the current filter within the caller's scope, so "Select All" covers the
     * whole eligible set rather than only the visible page. The server enforces
     * ADMIN/HOD-with-department scope and re-validates every id.
     */
    selectionIds: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request<{ ids: string[]; total: number }>(
        `/students/selection/ids${q ? `?${q}` : ''}`
      );
    },
    bulkDelete: (ids: string[]) =>
      request<BulkDeleteOutcome>('/students/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      }),
    bulkDownloadDocuments: (ids: string[]) =>
      bulkDownloadDocuments('/students/bulk-documents', ids),
    requestEdit: (data: { requestedChanges: { fullName?: string; registerNumber?: string; department?: string; batch?: string }; reason: string }) =>
      request('/students/identity-edit-request', { method: 'POST', body: JSON.stringify(data) }),
    getMyEditRequests: () =>
      request('/students/identity-edit-request/my'),
    /** Year and Section are the ONLY academic fields a student edits directly. */
    getMonthlyAttendance: (studentId: string) =>
      request<{ records: MonthlyAttendanceRecord[]; summary: any }>(`/students/${studentId}/monthly-attendance`),
    updateYearSection: (id: string, data: { year?: number; section?: string }) =>
      request(`/students/${id}/year-section`, { method: 'PUT', body: JSON.stringify(data) }),
  },

  /**
   * Academic Edit Requests.
   * A student CANNOT write CGPA/SGPA/arrears directly â€” the only route is a
   * per-semester request reviewed by the assigned mentor, HOD or admin.
   */
  academicRequests: {
    /** Student: raise a correction request for one semester. */
    create: (data: {
      semesterNumber: number;
      requestedCgpa: number;
      requestedSgpa?: number;
      currentCgpa?: number;
      currentSgpa?: number;
      reason: string;
      supportingDocumentId?: string;
    }) =>
      request('/students/academic-edit-request', { method: 'POST', body: JSON.stringify(data) }),
    /** Student: own request history. */
    getMine: () => request<any[]>('/students/academic-edit-request/my'),
    getById: (id: string) => request(`/students/academic-edit-request/${id}`),
    /** Mentor / HOD / Admin: review queue. */
    list: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/students/academic-edit-request${q ? `?${q}` : ''}`);
    },
    approve: (id: string, data: { reviewNotes?: string } = {}) =>
      request(`/students/academic-edit-request/${id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    reject: (id: string, rejectionReason: string) =>
      request(`/students/academic-edit-request/${id}/reject`, {
        method: 'PATCH',
        body: JSON.stringify({ rejectionReason }),
      }),
    /** Student: one-time semester edit (remarks only). */
    oneTimeEdit: (studentId: string, semesterNumber: number, remarks: string) =>
      request(
        `/students/${studentId}/semester/${semesterNumber}/one-time-edit`,
        { method: 'PATCH', body: JSON.stringify({ remarks }) }
      ),
  },

  // Mentorship (Assignment & Reassignment History)
  mentorship: {
    assign: (data: { studentId: string; mentorId: string; assignedFrom?: string; reason?: string }) =>
      request('/mentorship/assign', { method: 'POST', body: JSON.stringify(data) }),
    reassign: (data: { studentId: string; newMentorId: string; effectiveDate?: string; reasonForChange: string }) =>
      request('/mentorship/reassign', { method: 'POST', body: JSON.stringify(data) }),
    getHistory: (studentId: string) => request(`/mentorship/history/${studentId}`),
    /** Paginated, role-scoped assignment list with optional department/year filters. */
    listAssignments: (params?: ScopeListParams) =>
      request(`/mentorship/assignments${scopeQuery(params)}`),
    /**
     * Smart Mentor Dashboard (Step 3): one mentor-scoped aggregate. The server
     * resolves the mentor from the verified token, so no identifier is passed.
     * Faculty-only — other roles are refused by the route.
     */
    getDashboard: () => request<MentorDashboardResponse>('/mentorship/dashboard'),
    downloadOverallMenteesUniversal: async (params?: { mentorId?: string; departmentId?: string; departmentCode?: string; academicYear?: string; format?: 'xlsx' | 'csv' | 'pdf' }) => {
      const q = new URLSearchParams();
      if (params?.mentorId) q.append('mentorId', params.mentorId);
      if (params?.departmentId) q.append('departmentId', params.departmentId);
      if (params?.departmentCode) q.append('departmentCode', params.departmentCode);
      if (params?.academicYear) q.append('academicYear', params.academicYear);
      if (params?.format) q.append('format', params.format);
      const fmt = params?.format || 'xlsx';
      return downloadExportFile(`${API_BASE}/mentor/export/mentees?${q.toString()}`, `Mentees_Export.${fmt}`);
    },
    downloadOverallMenteesExcel: async (params?: { mentorId?: string; departmentId?: string; departmentCode?: string; academicYear?: string }) => {
      const token = getAuthToken();
      const q = new URLSearchParams();
      if (params?.mentorId) q.append('mentorId', params.mentorId);
      if (params?.departmentId) q.append('departmentId', params.departmentId);
      if (params?.departmentCode) q.append('departmentCode', params.departmentCode);
      if (params?.academicYear) q.append('academicYear', params.academicYear);

      const endpoint = `${API_BASE}/mentor/export/mentees${q.toString() ? `?${q.toString()}` : ''}`;
      const res = await fetch(endpoint, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });

      if (!res.ok) {
        const errorJson = await res.json().catch(() => null);
        throw new Error(errorJson?.message || 'Failed to download overall mentee data.');
      }

      let filename = 'KSRCE_Mentor_Mentee_List.xlsx';
      const disposition = res.headers.get('content-disposition');
      if (disposition && disposition.includes('filename=')) {
        const match = disposition.match(/filename="?([^";]+)"?/);
        if (match && match[1]) {
          filename = match[1];
        }
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      return { success: true, filename };
    },
  },

  // Saturday Meetings
  meetings: {
    getSchedule: () => request('/meetings/schedule/current'),
    list: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/meetings${q ? `?${q}` : ''}`);
    },
    create: (data: any) =>
      request('/meetings', { method: 'POST', body: JSON.stringify(data) }),
    createSaturdayCommon: (data: any) =>
      request('/meetings/saturday/common', { method: 'POST', body: JSON.stringify(data) }),
    getSaturdayHistory: (param?: string | { mentorId?: string }) => {
      const mId = typeof param === 'string' ? param : param?.mentorId;
      return request(`/meetings/saturday/history${mId ? `?mentorId=${mId}` : ''}`);
    },
    getSaturdayPending: (param?: string | { mentorId?: string }) => {
      const mId = typeof param === 'string' ? param : param?.mentorId;
      return request(`/meetings/saturday/pending${mId ? `?mentorId=${mId}` : ''}`);
    },
  },

  // Counselling & AI Assistant (internally still "counselling"; user-facing
  // term is Mentoring. See PROJECT_PROGRESS.md.)
  counselling: {
    /** Server-authoritative feature status; defaults to disabled on any error. */
    getStatus: () => request<{ enabled: boolean }>('/counselling/status'),
    /** Scope-filtered mentoring-records list (the per-student getter is unchanged). */
    list: (params?: ScopeListParams) => request(`/counselling/records${scopeQuery(params)}`),
    /** Scope-filtered mentoring-actions list. */
    listActions: (params?: ScopeListParams) => request(`/counselling/actions${scopeQuery(params)}`),
    getByStudent: (studentId: string) => request(`/counselling/${studentId}`),
    create: (data: any) =>
      request('/counselling', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: any) =>
      request(`/counselling/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

    /**
     * Resolve a browser latitude/longitude to a human-readable place name.
     *
     * The provider call happens on the server so no key/User-Agent is exposed in
     * the browser. A failure is returned as an honest status with a null
     * `placeName`; the UI then offers manual entry instead of inventing a name.
     */
    reverseGeocode: (latitude: number, longitude: number) =>
      request<{
        status: string;
        placeName: string | null;
        details?: {
          locality?: string;
          city?: string;
          district?: string;
          state?: string;
          country?: string;
        } | null;
      }>('/counselling/geocode', {
        method: 'POST',
        body: JSON.stringify({ latitude, longitude }),
      }),

    /** Correct or clear the saved place name of one evidence photo. */
    updateEvidencePlaceName: (evidenceId: string, placeName: string | null) =>
      request(`/counselling/evidence/${encodeURIComponent(evidenceId)}/location`, {
        method: 'PATCH',
        body: JSON.stringify({ placeName }),
      }),

/**
 * Save a mentoring record WITH evidence photos.
 *
 * Sent as multipart. `discussionWith`
 * is REQUIRED and must name who the mentor discussed with: 'student',
 * 'parent', or both. The server refuses the save if it is missing, rather
 * than guessing.
 */
    createWithEvidence: (data: Record<string, unknown>, photos: EvidencePhotoInput[]) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue;
        form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
      }
      appendEvidenceToForm(form, photos);
      return request('/counselling', { method: 'POST', body: form });
    },

    /**
     * Edit a record. Existing photos are PRESERVED; new photos are appended.
     * Only ids listed in `removeEvidenceIds` are detached, and a photo still
     * shared with another record is retained on disk rather than deleted.
     */
    updateWithEvidence: (
      id: string,
      data: Record<string, unknown>,
      photos: EvidencePhotoInput[],
      removeEvidenceIds: string[] = []
    ) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue;
        form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
      }
      if (removeEvidenceIds.length > 0) form.append('removeEvidenceIds', JSON.stringify(removeEvidenceIds));
      appendEvidenceToForm(form, photos);
      return request(`/counselling/${id}`, { method: 'PUT', body: form });
    },

    /** Explicit, deliberate removal of specific photos from one record. */
    removeEvidence: (id: string, evidenceIds: string[]) =>
      request(`/counselling/${id}/evidence`, {
        method: 'DELETE',
        body: JSON.stringify({ evidenceIds }),
      }),

/**
 * Saturday COMMON meeting evidence.
 *
 * ONE upload is stored and referenced by every participating student, so N
 * students cost a single physical copy. `studentIds` must all be students
 * the caller is the ACTIVE mentor for; otherwise the whole batch is refused.
 *
 * GPS/geolocation is NOT required or sent.
 */
    saveSaturdayEvidence: (data: Record<string, unknown>, photos: EvidencePhotoInput[]) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(data)) {
        if (value === undefined || value === null) continue;
        form.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
      }
      appendEvidenceToForm(form, photos);
      return request('/counselling/evidence/saturday', { method: 'POST', body: form });
    },

    /**
     * Evidence photos are PRIVATE. `/uploads` is not a public static mount, so
     * a plain `<img src>` cannot work â€” the browser cannot attach an
     * Authorization header. This downloads the bytes with the bearer token and
     * returns a Blob for `URL.createObjectURL`. Revoke the URL when done.
     */
    fetchEvidenceBlob: async (evidenceId: string): Promise<Blob> => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/counselling/evidence/${encodeURIComponent(evidenceId)}/file`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(
          res.status,
          body?.message || 'You are not authorised to view this evidence photo.',
          `/counselling/evidence/${evidenceId}/file`
        );
      }
      return await res.blob();
    },

    /** Separate, explicit download of one evidence photo. */
    downloadEvidence: async (evidenceId: string, fallbackName?: string) => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/counselling/evidence/${encodeURIComponent(evidenceId)}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(
          res.status,
          body?.message || 'Evidence download failed.',
          `/counselling/evidence/${evidenceId}/download`
        );
      }
      const fileName = extractFilename(res.headers.get('content-disposition')) || fallbackName || 'evidence.jpg';
      const url = window.URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },

    askAiBot: (question: string) =>
      request<{
        answer: string;
        topic: string;
        suggestedQuestions?: string[];
        source: string;
      }>('/mentor/ai-bot/ask', {
        method: 'POST',
        body: JSON.stringify({ question }),
      }),
    /**
     * Proofreading is advisory only: it returns a suggestion and never writes to
     * any record. The caller must ask the user before applying it.
     */
    checkGrammar: (text: string) =>
      request<{
        original: string;
        corrected: string;
        hasCorrections: boolean;
        source: string;
        status: string;
      }>('/mentor/grammar-check', {
        method: 'POST',
        body: JSON.stringify({ text }),
      }),
    getAiSuggestion: (studentId: string, category: string, mentorPrompt: string) =>
      request<{
        category: string;
        mentorPrompt: string;
        challengeObserved: string;
        correctiveAction: string;
        expectedImprovement: string;
        source: string;
      }>(`/mentor/students/${studentId}/counselling/ai-suggestion`, {
        method: 'POST',
        body: JSON.stringify({ category, mentorPrompt }),
      }),
  },

  // Student Certificates & Documents
  documents: {
    upload: (formData: FormData) =>
      request('/documents/upload', {
        method: 'POST',
        body: formData,
      }),
    /** Scope-filtered document ledger (paginated). */
    list: (params?: ScopeListParams) => request(`/documents${scopeQuery(params)}`),
    /**
     * Complete per-student document view. The server preserves the historical
     * behaviour here: it auto-refreshes the generated form, merges achievement
     * certificates from StudentProgress and returns every record unpaginated.
     * Optional scope fields only narrow an already-authorised student's rows.
     */
    getByStudent: (studentId: string, params?: ScopeListParams) =>
      request<any[]>(`/documents/student/${studentId}${scopeQuery(params)}`),
    // Save a certificate. Legal only from a student-editable state
    // (Approved / Editing / Rejected); Pending, Submitted and Verified are
    // refused server-side with a reason.
    update: (
      documentId: string,
      data: {
        title?: string;
        category?: string;
        eventName?: string;
        organizer?: string;
        eventDate?: string;
        description?: string;
      }
    ) =>
      request(`/documents/${documentId}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    // Submit an editable record for mentor review (Approved/Editing/Rejected ->
    // Submitted). A save is a draft and deliberately does NOT do this.
    submit: (documentId: string) =>
      request(`/documents/${documentId}/submit`, { method: 'POST' }),
    delete: (documentId: string) =>
      request(`/documents/${documentId}`, { method: 'DELETE' }),
    deleteAll: (studentId: string) =>
      request(`/documents/student/${studentId}/all`, { method: 'DELETE' }),
    verify: (
      documentId: string,
      data: { verificationStatus: RecordState; rejectionReason?: string }
    ) =>
      request(`/documents/${documentId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),

    /**
     * Certificates are PRIVATE. The server no longer exposes a public
     * `/uploads` mount, so a plain `<img src>` / `<iframe src>` cannot work â€”
     * the browser cannot attach an Authorization header to those requests.
     *
     * `fetchViewBlob` therefore downloads the file with the bearer token and
     * hands back a Blob whose `URL.createObjectURL` is safe to place in an
     * `<img>`/`<iframe>`. Revoke the URL when the preview closes.
     */
    fetchViewBlob: async (documentId: string): Promise<{ blob: Blob; mimeType: string; fileName: string }> => {
      const token = getAuthToken();
      const safeDocId = encodeURIComponent(documentId);
      const res = await fetch(`${API_BASE}/documents/${safeDocId}/file`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message || 'You are not authorised to view this document.', `/documents/${safeDocId}/file`);
      }
      return {
        blob: await res.blob(),
        mimeType: res.headers.get('content-type') || 'application/octet-stream',
        fileName: extractFilename(res.headers.get('content-disposition')) || 'document',
      };
    },

    /** Separate, explicit download action (never used for inline preview). */
    download: async (documentId: string, fallbackName?: string) => {
      const token = getAuthToken();
      const safeDocId = encodeURIComponent(documentId);
      const res = await fetch(`${API_BASE}/documents/${safeDocId}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message || 'Download failed.', `/documents/${safeDocId}/download`);
      }
      const fileName = extractFilename(res.headers.get('content-disposition')) || fallbackName || 'document';
      const url = window.URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
return { success: true, filename: fileName };
      },
    },

  // Monthly Progress
  progress: {
    /** Scope-filtered monthly-progress list; the per-student getter is unchanged. */
    list: (params?: ScopeListParams) => request(`/progress${scopeQuery(params)}`),
    getByStudent: (studentId: string) => request(`/progress/${studentId}`),
    create: (data: any) =>
      request('/progress', { method: 'POST', body: JSON.stringify(data) }),
  },

  // Notifications
  notifications: {
    /** The bell uses the first two fields; the full centre envelope is returned. */
    list: () => request<NotificationCentreResponse>('/notifications'),
    markRead: (id: string) => request(`/notifications/${id}/read`, { method: 'PATCH' }),
    /** FACULTY only: notify the caller's own department HOD (server decides the department). */
    sendFaculty: (data: { title: string; message: string }) =>
      request<SendFacultyNotificationResult>('/notifications/faculty', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    /** FACULTY only: the notices this caller authored. */
    sent: () =>
      request<{
        notifications: SentFacultyNotification[];
        unreadCount: number;
        /** Server total; the list itself is capped, so the badge must use this. */
        totalCount: number;
      }>('/notifications/sent'),
    triggerReminders: (triggerType: string) =>
      request('/notifications/trigger-saturday-reminders', {
        method: 'POST',
        body: JSON.stringify({ triggerType }),
      }),
  },

  /**
   * Notification Centre (Step 16). A typed, filterable, paginated read of the
   * caller's OWN in-app inbox. The server scopes every row to the authenticated
   * user (a caller can never read or mark another person's notification) and
   * computes the summary + type list, so the client never recomputes counts.
   */
  notificationCentre: {
    list: (params?: { unread?: boolean; type?: string; page?: number; limit?: number }) => {
      const qs = new URLSearchParams();
      if (params?.unread) qs.set('unread', '1');
      if (params?.type) qs.set('type', params.type);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<NotificationCentreResponse>(`/notifications${suffix}`);
    },
    markRead: (id: string) =>
      request(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
    /** Mark every notification of the caller read (the server's `all` scope). */
    markAllRead: () => request('/notifications/all/read', { method: 'PATCH' }),
  },

  // Internal Marks + Admin-controlled mark entry
  marks: {
    getInstitutionalOverview: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/marks/overview${q ? `?${q}` : ''}`);
    },
    getPermission: () => request<{ permission: MarkEntryPermissionState }>('/marks/permission'),
    setPermission: (data: { enabled: boolean; markTypes?: string[]; durationDays?: number }) =>
      request<{ permission: MarkEntryPermissionState }>('/marks/permission', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    getStudentMarks: (studentId: string, semester?: number) =>
      request<InternalMarksResponse>(
        `/marks/student/${studentId}${semester ? `?semester=${semester}` : ''}`
      ),
    /**
     * Academic Performance Intelligence for one student. Read-only and
     * server-scoped exactly like `getStudentMarks`: STUDENT own record,
     * FACULTY assigned mentees, HOD own department, ADMIN institution-wide.
     */
    getStudentPerformance: (studentId: string, semester?: number) =>
      request<AcademicPerformanceResponse>(
        `/marks/student/${studentId}/performance${semester ? `?semester=${semester}` : ''}`
      ),
    updateStudentMarks: (
      studentId: string,
      data: {
        semesterNumber: number;
        subjectCode: string;
        subjectName: string;
        ia1?: number | null;
        ia2?: number | null;
        endSem?: number | null;
      }
    ) =>
      request<{ mark: InternalMarkRow; permission: MarkEntryPermissionState }>(
        `/marks/student/${studentId}`,
        { method: 'PUT', body: JSON.stringify(data) }
      ),
    listUpdateRequests: (params?: { status?: string; studentId?: string }) => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.studentId) qs.set('studentId', params.studentId);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<{ requests: MarkUpdateRequest[] }>(`/marks/update-requests${suffix}`);
    },
    createUpdateRequest: (data: {
      studentId: string;
      semesterNumber: number;
      subjectCode: string;
      markType: 'IA1' | 'IA2' | 'END_SEM';
      requestedMark: number;
      reason: string;
      supportingNote?: string;
    }) =>
      request<{ request: { id: string; status: string; existingMark: number | null; requestedMark: number } }>(
        '/marks/update-requests',
        { method: 'POST', body: JSON.stringify(data) }
      ),
    approveUpdateRequest: (requestId: string) =>
      request<{ request: { id: string; status: string; resolvedMark: number } }>(
        `/marks/update-requests/${requestId}/approve`,
        { method: 'PATCH', body: JSON.stringify({}) }
      ),
    rejectUpdateRequest: (requestId: string, rejectionReason: string) =>
      request<{ request: { id: string; status: string; rejectionReason: string } }>(
        `/marks/update-requests/${requestId}/reject`,
        { method: 'PATCH', body: JSON.stringify({ rejectionReason }) }
      ),
  },

  // Early Warning System — consolidated at-risk dashboard + mentor follow-up.
  // Read scope is resolved by the server per role; the client passes filters only.
  earlyWarning: {
    getAlerts: (params?: EarlyWarningAlertsQuery) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.departmentId) qs.set('departmentId', params.departmentId);
      if (params?.batchId) qs.set('batchId', params.batchId);
      if (params?.section) qs.set('section', params.section);
      if (params?.warningType) qs.set('warningType', params.warningType);
      if (params?.severity) qs.set('severity', params.severity);
      if (params?.status) qs.set('status', params.status);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<EarlyWarningAlertsResponse>(`/early-warning/alerts${suffix}`);
    },
    saveFollowUp: (data: {
      alertKey: string;
      status: EarlyWarningFollowUpStatus;
      note?: string;
    }) =>
      request<{
        followUp: {
          alertKey: string;
          status: EarlyWarningFollowUpStatus;
          statusLabel: string;
          note: string;
          updatedByName: string;
          updatedAt: string | null;
        };
      }>('/early-warning/follow-ups', { method: 'POST', body: JSON.stringify(data) }),
    getSettings: () => request<EarlyWarningSeverityRules>('/early-warning/settings'),
    exportAlerts: async (params: { format?: string; search?: string; departmentId?: string; batchId?: string; section?: string; warningType?: string; severity?: string; status?: string }) => {
      const q = new URLSearchParams();
      if (params.format) q.set('format', params.format);
      if (params.search) q.set('search', params.search);
      if (params.departmentId) q.set('departmentId', params.departmentId);
      if (params.batchId) q.set('batchId', params.batchId);
      if (params.section) q.set('section', params.section);
      if (params.warningType) q.set('warningType', params.warningType);
      const fmt = params.format || 'xlsx';
      return downloadExportFile(`${API_BASE}/early-warning/export?${q.toString()}`, `Slow_Learners_Export.${fmt}`);
    },
    updateSettings: (rules: EarlyWarningSettingsInput) =>
      request<EarlyWarningSeverityRules>('/early-warning/settings', {
        method: 'PUT',
        body: JSON.stringify(rules),
      }),
  },

  /**
   * Smart Follow-up & Reminder (Step 9). The server resolves the read scope per
   * role and derives every urgency field; the client sends filters and the
   * five writable fields only (never status-on-create, source, overdue flags
   * or creator identity — those are refused or ignored server-side).
   */
  followUps: {
    list: (params?: {
      search?: string;
      status?: string;
      source?: string;
      dueState?: string;
      studentId?: string;
      page?: number;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status) qs.set('status', params.status);
      if (params?.source) qs.set('source', params.source);
      if (params?.dueState) qs.set('dueState', params.dueState);
      if (params?.studentId) qs.set('studentId', params.studentId);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<FollowUpListResponse>(`/follow-ups${suffix}`);
    },
    create: (data: FollowUpCreateInput) =>
      request<{ item: FollowUpItem }>('/follow-ups', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: string, data: FollowUpUpdateInput) =>
      request<{ item: FollowUpItem }>(`/follow-ups/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      request<{ deleted: boolean; removedReminders: number }>(
        `/follow-ups/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      ),
  },

  /**
   * Counselling Action Tracker (Step 15). A counselling action is a tracked,
   * mentee-linked task raised FROM one confidential counselling record. The
   * student is derived server-side from the record on create, every write is
   * authorised against that student, and only the record's NON-NARRATIVE
   * identity is ever returned. Writes are refused for STUDENT and PRINCIPAL.
   */
  counsellingActions: {
    list: (params?: {
      search?: string;
      status?: string;
      dueState?: string;
      studentId?: string;
      page?: number;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status) qs.set('status', params.status);
      if (params?.dueState) qs.set('dueState', params.dueState);
      if (params?.studentId) qs.set('studentId', params.studentId);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<CounsellingActionListResponse>(`/counselling/actions${suffix}`);
    },
    create: (data: CounsellingActionCreateInput) =>
      request<{ item: CounsellingActionItem }>('/counselling/actions', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: CounsellingActionUpdateInput) =>
      request<{ item: CounsellingActionItem }>(`/counselling/actions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      request<{ deleted: boolean; removedReminders: number }>(
        `/counselling/actions/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      ),
  },

  /**
   * Student Growth Plan (Step 10). The server resolves the read scope per role,
   * derives every urgency field and computes plan progress from stored
   * statuses; the client sends filters and the five writable fields only
   * (never status-on-create, completion identity, creator or any progress
   * value — those are refused or stamped server-side).
   */
  growthPlans: {
    getStatus: () => request<{ enabled: boolean }>('/growth-plans/status'),
    list: (params?: {
      search?: string;
      status?: string;
      category?: string;
      dueState?: string;
      studentId?: string;
      page?: number;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.status) qs.set('status', params.status);
      if (params?.category) qs.set('category', params.category);
      if (params?.dueState) qs.set('dueState', params.dueState);
      if (params?.studentId) qs.set('studentId', params.studentId);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<GrowthPlanListResponse>(`/growth-plans${suffix}`);
    },
    /** One student's plan grouped by mentoring domain, with derived progress. */
    forStudent: (studentId: string) =>
      request<StudentPlanResponse>(
        `/growth-plans/student/${encodeURIComponent(studentId)}`
      ),
    create: (data: GrowthGoalCreateInput) =>
      request<{ goal: GrowthGoalItem }>('/growth-plans', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: GrowthGoalUpdateInput) =>
      request<{ goal: GrowthGoalItem }>(`/growth-plans/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      request<{ deleted: boolean }>(`/growth-plans/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },

  /**
   * Placement Readiness Tracker (Step 12). The server resolves the read scope
   * per role and derives the CERTIFICATIONS / ACADEMIC_ELIGIBILITY categories
   * from existing records; the client sends a status and an optional note for
   * ONE editable category only (never identity fields, percentages or scores —
   * those are refused server-side) and never a readiness percentage, because
   * no approved scoring model exists.
   */
  placementReadiness: {
    /** Mentee-wise / department overview (ADMIN, PRINCIPAL, HOD, FACULTY). */
    list: (params?: { search?: string; page?: number; limit?: number }) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.set('search', params.search);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<ReadinessListResponse>(`/placement-readiness/students${suffix}`);
    },
    /** One student's readiness view (self / mentee / own-dept / admin / principal-read-only). */
    forStudent: (studentId: string) =>
      request<StudentReadinessResponse>(
        `/placement-readiness/student/${encodeURIComponent(studentId)}`
      ),
    /** Update ONE editable category (status + optional note) for a student. */
    updateItem: (studentId: string, category: PreparationCategory, data: { status: PreparationStatus; note?: string }) =>
      request<ReadinessUpdateResponse>(
        `/placement-readiness/student/${encodeURIComponent(studentId)}/items/${encodeURIComponent(category)}`,
        { method: 'PUT', body: JSON.stringify(data) }
      ),
    /** Control metadata (academic years, scoped departments, default categories). */
    controlMeta: () =>
      request<PlacementControlMetaResponse>('/placement-readiness/control/meta'),
    /** Control task catalogue and summary counts (ADMIN, PRINCIPAL, HOD). */
    listControlTasks: (params?: {
      academicYear?: string;
      departmentId?: string;
      category?: string;
      status?: string;
      search?: string;
      includeArchived?: boolean;
    }) => {
      const qs = new URLSearchParams();
      if (params?.academicYear && params.academicYear !== 'ALL') qs.set('academicYear', params.academicYear);
      if (params?.departmentId) qs.set('departmentId', params.departmentId);
      if (params?.category && params.category !== 'ALL') qs.set('category', params.category);
      if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
      if (params?.search) qs.set('search', params.search);
      if (params?.includeArchived) qs.set('includeArchived', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<PlacementControlTasksResponse>(`/placement-readiness/control/tasks${suffix}`);
    },
    /** Create a dynamic placement readiness task. */
    createControlTask: (data: PlacementControlTaskInput) =>
      request<{ task: PlacementControlTask }>('/placement-readiness/control/tasks', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    /** Edit an existing placement readiness task. */
    updateControlTask: (taskId: string, data: Partial<PlacementControlTaskInput>) =>
      request<{ task: PlacementControlTask }>(
        `/placement-readiness/control/tasks/${encodeURIComponent(taskId)}`,
        { method: 'PUT', body: JSON.stringify(data) }
      ),
    /** Activate or deactivate a task. */
    toggleControlTaskStatus: (taskId: string, isActive: boolean) =>
      request<{ task: PlacementControlTask }>(
        `/placement-readiness/control/tasks/${encodeURIComponent(taskId)}/status`,
        { method: 'PATCH', body: JSON.stringify({ isActive }) }
      ),
    /** Persist updated display order across manageable tasks. */
    reorderControlTasks: (items: Array<{ taskId: string; displayOrder: number }>) =>
      request<{ updatedCount: number }>('/placement-readiness/control/tasks/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ items }),
      }),
    /** Delete or soft-archive a placement readiness task. */
    deleteControlTask: (taskId: string) =>
      request<{ archived: boolean; preservedCompletionRecords: number; task: PlacementControlTask | null }>(
        `/placement-readiness/control/tasks/${encodeURIComponent(taskId)}`,
        { method: 'DELETE' }
      ),
    /** Dynamic tasks assigned to a specific student (1st–4th Year + Dept scoped). */
    studentTasks: (studentId: string) =>
      request<StudentDynamicTasksResponse>(
        `/placement-readiness/student/${encodeURIComponent(studentId)}/tasks`
      ),
    /** Submit or resubmit PDF/URL evidence for a student's task. */
    submitTaskEvidence: async (
      studentId: string,
      taskId: string,
      payload:
        | FormData
        | {
            externalUrl?: string;
            externalUrlLabel?: string;
            urls?: Array<{ url: string; label?: string }>;
            keepItemIds?: string[];
            studentRemarks?: string;
          }
    ) => {
      const isForm = payload instanceof FormData;
      const res = await request<StudentDynamicTasksResponse>(
        `/placement-readiness/student/${encodeURIComponent(studentId)}/tasks/${encodeURIComponent(taskId)}/evidence`,
        {
          method: 'POST',
          body: isForm ? payload : JSON.stringify(payload),
        }
      );
      invalidateApiCache('/placement-readiness');
      return res;
    },
    /** Authenticated inline PDF preview fetch (evidence files are private). */
    fetchEvidenceFileBlob: async (
      studentId: string,
      taskId: string,
      itemId: string
    ): Promise<{ blob: Blob; mimeType: string; fileName: string }> => {
      const token = getAuthToken();
      const endpoint = `/placement-readiness/evidence/${encodeURIComponent(studentId)}/${encodeURIComponent(taskId)}/file/${encodeURIComponent(itemId)}`;
      const res = await fetch(`${API_BASE}${endpoint}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message || 'Unable to load evidence PDF.', endpoint);
      }
      return {
        blob: await res.blob(),
        mimeType: res.headers.get('content-type') || 'application/pdf',
        fileName: extractFilename(res.headers.get('content-disposition')) || 'evidence.pdf',
      };
    },
    /** Explicit PDF evidence download (attachment disposition). */
    downloadEvidenceFile: async (
      studentId: string,
      taskId: string,
      itemId: string,
      fallbackName?: string
    ) => {
      const token = getAuthToken();
      const endpoint = `/placement-readiness/evidence/${encodeURIComponent(studentId)}/${encodeURIComponent(taskId)}/file/${encodeURIComponent(itemId)}?download=1`;
      const res = await fetch(`${API_BASE}${endpoint}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        if (res.status === 401 && token) handleUnauthorized();
        const body = await res.json().catch(() => null);
        throw new ApiError(res.status, body?.message || 'Evidence download failed.', endpoint);
      }
      const fileName =
        extractFilename(res.headers.get('content-disposition')) || fallbackName || 'evidence.pdf';
      const url = window.URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
    /** Verification queue for ADMIN, PRINCIPAL, and department-scoped HOD. */
    listVerificationSubmissions: (params?: {
      status?: string;
      academicYear?: string;
      departmentId?: string;
      taskId?: string;
      search?: string;
      page?: number;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
      if (params?.academicYear && params.academicYear !== 'ALL') qs.set('academicYear', params.academicYear);
      if (params?.departmentId && params.departmentId !== 'ALL') qs.set('departmentId', params.departmentId);
      if (params?.taskId && params.taskId !== 'ALL') qs.set('taskId', params.taskId);
      if (params?.search) qs.set('search', params.search);
      if (params?.page) qs.set('page', String(params.page));
      if (params?.limit) qs.set('limit', String(params.limit));
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<PlacementVerificationListResponse>(
        `/placement-readiness/verification/submissions${suffix}`
      );
    },
    /** Approve (VERIFY) or Reject a submitted placement readiness task evidence. */
    verifySubmission: async (
      studentId: string,
      taskId: string,
      data: { decision: 'APPROVE' | 'REJECT'; remarks?: string }
    ) => {
      const res = await request<{
        submissionKey: string;
        studentId: string;
        taskId: string;
        verificationStatus: PlacementVerificationStatus;
        verificationStatusLabel: string;
        remarks: string;
        reviewedByName: string;
        reviewedByRole: string;
        reviewedAt: string;
      }>(
        `/placement-readiness/verification/submissions/${encodeURIComponent(studentId)}/${encodeURIComponent(taskId)}`,
        { method: 'PATCH', body: JSON.stringify(data) }
      );
      invalidateApiCache('/placement-readiness');
      return res;
    },
  },

  /**
   * Achievement & Certificate Intelligence (Step 13). READ-ONLY by design:
   * verification decisions keep flowing through the existing document /
   * student-progress state machines and points through the leaderboard engine.
   * This namespace only reports — the archive is the same de-duplicated merge
   * the mentor review screen uses, and the timeline is derived from the audit
   * trail on demand (never stored on a record).
   */
  certificates: {
    /** One student's de-duplicated certificate archive (server-scoped per role). */
    forStudent: (studentId: string, params?: { status?: string; category?: string; search?: string }) => {
      const qs = new URLSearchParams();
      if (params?.status) qs.set('status', params.status);
      if (params?.category) qs.set('category', params.category);
      if (params?.search) qs.set('search', params.search);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<CertificateArchiveResponse>(
        `/certificates/student/${encodeURIComponent(studentId)}${suffix}`
      );
    },
    /** The audit-derived status timeline for ONE record (either store). */
    history: (recordId: string) =>
      request<CertificateHistoryResponse>(
        `/certificates/record/${encodeURIComponent(recordId)}/history`
      ),
  },

  /**
   * Student Growth Timeline (Step 4): one chronological, record-backed view of a
   * single student. The server enforces role scope + counselling privacy; the
   * student id here is a *request*, never proof of authority.
   */
  growthTimeline: {
    getStudent: (studentId: string, params?: GrowthTimelineQuery) => {
      const qs = new URLSearchParams();
      if (params?.groups?.length) qs.set('groups', params.groups.join(','));
      if (params?.types?.length) qs.set('types', params.types.join(','));
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.q) qs.set('q', params.q);
      if (params?.verified) qs.set('verified', params.verified);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<GrowthTimelineResponse>(
        `/growth-timeline/student/${encodeURIComponent(studentId)}${suffix}`
      );
    },
  },

  /**
   * Institution Analytics (Step 5): one server-computed, READ-ONLY surface for
   * the Principal (institution-wide), Admin (institution-wide) and HOD (own
   * department only). The server scopes every number to the caller's permission
   * and enforces the role boundary — the HOD's foreign-department filter is a
   * 403, never an empty success. Every block reports whether its source data
   * EXISTS, so a missing block is never rendered as a zero.
   */
  analytics: {
    getOverview: (params?: AnalyticsOverviewQuery) => {
      const qs = new URLSearchParams();
      if (params?.departmentId) qs.set('departmentId', params.departmentId);
      if (params?.semester !== undefined && params?.semester !== null)
        qs.set('semester', String(params.semester));
      if (params?.from) qs.set('from', params.from);
      if (params?.to) qs.set('to', params.to);
      if (params?.academicYear) qs.set('academicYear', params.academicYear);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<AnalyticsOverviewResponse>(`/analytics/overview${suffix}`);
    },
    getStudents: (params: AnalyticsDrillQuery) => {
      const qs = new URLSearchParams();
      qs.set('metric', params.metric);
      if (params.departmentId) qs.set('departmentId', params.departmentId);
      if (params.semester !== undefined && params.semester !== null)
        qs.set('semester', String(params.semester));
      if (params.from) qs.set('from', params.from);
      if (params.to) qs.set('to', params.to);
      if (params.academicYear) qs.set('academicYear', params.academicYear);
      if (params.q) qs.set('q', params.q);
      if (params.page) qs.set('page', String(params.page));
      if (params.limit) qs.set('limit', String(params.limit));
      return request<AnalyticsDrillResponse>(`/analytics/students?${qs.toString()}`);
    },
  },

  // PDF
  pdf: {
    /**
     * Download one of the three record-book modes. The default stays the full
     * dossier so every existing caller is unchanged; `internal` prints only the
     * internal-assessment report and `mentor-documents` only the mentoring
     * records + document archive.
     */
    downloadStudentPdf: async (
      studentId: string,
      filename?: string,
      mode: StudentPdfMode = 'full'
    ) => {
      const token = getAuthToken();
      const modeQuery = mode === 'full' ? '' : `?mode=${encodeURIComponent(mode)}`;
      const res = await fetch(`${API_BASE}/pdf/student/${encodeURIComponent(studentId)}${modeQuery}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error('Could not download student PDF.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        filename ||
        (mode === 'internal'
          ? `KSRCE_Internal_Assessment_${studentId}.pdf`
          : mode === 'mentor-documents'
            ? `KSRCE_Mentor_Documents_${studentId}.pdf`
            : `KSRCE_Mentee_${studentId}_Dossier.pdf`);
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
  },

  subjects: {
    list: (params: Record<string, string | number> = {}) => {
      const q = new URLSearchParams(
        Object.entries(params).reduce((acc, [k, v]) => {
          if (v !== undefined && v !== null && String(v) !== '') acc[k] = String(v);
          return acc;
        }, {} as Record<string, string>)
      ).toString();
      return request<SubjectListResponse>(`/admin/subjects${q ? `?${q}` : ''}`);
    },
    meta: () => request<SubjectMeta>('/admin/subjects/meta'),
    create: (data: any) =>
      request<{ subject: SubjectRow }>('/admin/subjects', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: any) =>
      request<{ subject: SubjectRow }>(`/admin/subjects/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    remove: (id: string) =>
      request<{ deleted: boolean }>(`/admin/subjects/${id}`, {
        method: 'DELETE',
      }),
    setStatus: (subjectId: string, status: SubjectStatus) =>
      request<SubjectRow>(`/admin/subjects/${subjectId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    exportSubjects: async (params: { format?: string; departmentId?: string; regulation?: string; semester?: number; type?: string; academicYear?: string; subjectType?: string; status?: string; search?: string; isHod?: boolean; [key: string]: any }) => {
      const q = new URLSearchParams();
      if (params.format) q.set('format', params.format);
      if (params.departmentId) q.set('departmentId', params.departmentId);
      if (params.regulation) q.set('regulation', params.regulation);
      if (params.semester) q.set('semester', String(params.semester));
      if (params.type || params.subjectType) q.set('type', (params.type || params.subjectType)!);
      if (params.academicYear) q.set('academicYear', params.academicYear);
      if (params.status) q.set('status', params.status);
      if (params.search) q.set('search', params.search);
      const fmt = params.format || 'xlsx';
      return downloadExportFile(`${API_BASE}/admin/subjects/export?${q.toString()}`, `Subjects_Export.${fmt}`);
    },
  },

  snh: {
    getDashboard: (params?: any) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<SnhDashboardData>(`/snh/dashboard${q ? `?${q}` : ''}`);
    },
    getMentors: (params?: any) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<any>(`/snh/mentors${q ? `?${q}` : ''}`);
    },
    getStudents: (params?: any) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<{ students: SnhStudentRow[]; total: number }>(`/snh/students${q ? `?${q}` : ''}`);
    },
    getRecords: (params?: any) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<{ records: SnhRecordRow[]; total: number }>(`/snh/records${q ? `?${q}` : ''}`);
    },
    createRecord: (data: any) =>
      request<{ record: SnhRecordRow }>('/snh/records', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    updateRecord: (id: string, data: any) =>
      request<{ record: SnhRecordRow }>(`/snh/records/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    deleteRecord: (id: string) =>
      request<any>(`/snh/records/${id}`, {
        method: 'DELETE',
      }),
    allocate: (data: any) =>
      request<any>('/snh/allocate', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    getMentorMentees: (mentorId: string, params?: any) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<{ mentees: SnhMenteeItem[]; total: number }>(`/snh/mentors/${mentorId}/mentees${q ? `?${q}` : ''}`);
    },
    exportData: async (format: string = 'xlsx', params?: any) => {
      const q = new URLSearchParams({ format, ...(params || {}) }).toString();
      return downloadExportFile(`${API_BASE}/snh/export?${q}`, `SNH_Allocation_Report.${format}`);
    },
  },
  // Reports
  reports: {
    getDepartmentReport: () => request('/reports/departments'),
    exportStudents: async (params?: { format?: string; departmentId?: string; departmentCode?: string; academicYear?: string; year?: number; section?: string }) => {
      const q = new URLSearchParams();
      if (params?.format) q.set('format', params.format);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      if (params?.departmentCode) q.set('departmentCode', params.departmentCode);
      if (params?.academicYear) q.set('academicYear', params.academicYear);
      if (params?.year) q.set('year', String(params.year));
      if (params?.section) q.set('section', params.section);
      const fmt = params?.format || 'xlsx';
      return downloadExportFile(`${API_BASE}/reports/export/students?${q.toString()}`, `Students_Roster.${fmt}`);
    },
    exportFaculty: async (params?: { format?: string; departmentId?: string; departmentCode?: string; academicYear?: string }) => {
      const q = new URLSearchParams();
      if (params?.format) q.set('format', params.format);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      if (params?.departmentCode) q.set('departmentCode', params.departmentCode);
      if (params?.academicYear) q.set('academicYear', params.academicYear);
      const fmt = params?.format || 'xlsx';
      return downloadExportFile(`${API_BASE}/reports/export/faculty?${q.toString()}`, `Faculty_Roster.${fmt}`);
    },
    downloadCsv: async () => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/reports/export/csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to export CSV');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'KSRCE_Mentee_Roster.csv';
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
  },

  // Smart Reports & Export Centre (Step 17). The catalogue is role-aware and the
  // file is generated server-side; the browser only saves the returned bytes.
  exportCentre: {
    catalogue: () => request<ReportExportCatalogue>('/reports/exports'),
    download: async (reportId: string, format: string, params?: ScopeListParams) => {
      const token = getAuthToken();
      const scope = scopeQuery(params);
      const res = await fetch(
        `${API_BASE}/reports/exports/${encodeURIComponent(reportId)}?format=${encodeURIComponent(format)}${scope.replace('?', '&')}`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!res.ok) {
        let message = 'The export could not be generated.';
        try {
          const body = await res.json();
          message = body?.message || message;
        } catch {
          /* the error body was not JSON */
        }
        throw new ApiError(res.status, message);
      }
      // Trust the server's own filename rather than inventing one.
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
      const filename = match ? decodeURIComponent(match[1]) : `${reportId}.${format}`;
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      return filename;
    },
  },

  // Audit Logs
  audit: {
    list: (params: Record<string, string> = {}) => {
      const q = new URLSearchParams(params).toString();
      return request(`/audit-logs${q ? `?${q}` : ''}`);
    },
  },

  // Schools Management & Search
  schools: {
    list: (params?: {
      search?: string;
      city?: string;
      district?: string;
      schoolType?: string;
      isActive?: string | boolean;
      page?: number;
      limit?: number;
    }) => {
      const qs = new URLSearchParams();
      if (params?.search) qs.append('search', params.search);
      if (params?.city) qs.append('city', params.city);
      if (params?.district) qs.append('district', params.district);
      if (params?.schoolType) qs.append('schoolType', params.schoolType);
      if (params?.isActive !== undefined) qs.append('isActive', String(params.isActive));
      if (params?.page) qs.append('page', String(params.page));
      if (params?.limit) qs.append('limit', String(params.limit));
      return request<{
        schools: any[];
        pagination: { total: number; page: number; limit: number; pages: number };
      }>(`/schools?${qs.toString()}`);
    },
    districts: () => request<string[]>('/schools/districts'),
    stats: () =>
      request<{ total: number; active: number; inactive: number; districtCount: number }>(
        '/schools/stats'
      ),
    getById: (id: string) => request<any>(`/schools/${id}`),
    create: (data: any) =>
      request<any>('/schools', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: any) =>
      request<any>(`/schools/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    toggle: (id: string) =>
      request<any>(`/schools/${id}/toggle`, {
        method: 'PATCH',
      }),
    delete: (id: string) =>
      request<any>(`/schools/${id}`, {
        method: 'DELETE',
      }),
  },

  // Student Progress & Achievements (My Progress -> Mentor -> Excel Sync)
  studentProgress: {
    getMyProgress: () =>
      request<{ records: any[]; categoryCounts: Record<string, number>; totalCount: number }>('/student/progress'),
    create: (formData: FormData) =>
      request<any>('/student/progress', {
        method: 'POST',
        body: formData,
      }),
    update: (id: string, formData: FormData) =>
      request<any>(`/student/progress/${id}`, {
        method: 'PUT',
        body: formData,
      }),
    delete: (id: string) =>
      request<any>(`/student/progress/${id}`, {
        method: 'DELETE',
      }),
    // Submit an editable achievement for mentor review.
    submit: (id: string) =>
      request<any>(`/student/progress/${id}/submit`, {
        method: 'POST',
      }),
    getMenteeProgress: (studentId: string) =>
      request<{ records: any[]; summary: any }>(`/mentor/mentees/${studentId}/progress`),
    verifyMenteeProgress: (studentId: string, id: string, status: RecordState, rejectionReason?: string, source?: 'DOCUMENT' | 'PROGRESS') =>
      request<any>(`/mentor/mentees/${studentId}/progress/${id}/verify`, {
        method: 'PUT',
        body: JSON.stringify({ status, rejectionReason, source }),
      }),
  },

  // HOD — department-scoped dashboards, mentor coverage and reports.
  hod: {
    dashboard: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodDashboardData>(`/hod/dashboard${q ? `?${q}` : ''}`);
    },
    mentorWise: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodMentorWiseRow[]>(`/hod/mentor-wise${q ? `?${q}` : ''}`);
    },
    mentorDetail: (mentorId: string, params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodMentorDetail>(`/hod/mentor/${mentorId}${q ? `?${q}` : ''}`);
    },
    weeklyProgress: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodWeeklyProgress[]>(`/hod/weekly-progress${q ? `?${q}` : ''}`);
    },
    report30Day: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodReport30Day>(`/hod/report-30-day${q ? `?${q}` : ''}`);
    },
    departmentOverview: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodDepartmentOverview>(`/hod/department-overview${q ? `?${q}` : ''}`);
    },
    faculty: {
      list: (params?: Record<string, any>) => {
        const q = new URLSearchParams(params as Record<string, string>).toString();
        return request<HodFacultyRow[]>(`/hod/faculty${q ? `?${q}` : ''}`);
      },
      create: (data: any) =>
        request<HodFacultyRow>('/hod/faculty', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      update: (facultyId: string, data: any) =>
        request<HodFacultyRow>(`/hod/faculty/${facultyId}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),
    },
    students: {
      list: (params?: Record<string, any>) => {
        const q = new URLSearchParams(params as Record<string, string>).toString();
        return request<HodStudentRow[]>(`/hod/students${q ? `?${q}` : ''}`);
      },
      create: (data: any) =>
        request<HodStudentRow>('/hod/students', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      update: (studentId: string, data: any) =>
        request<HodStudentRow>(`/hod/students/${studentId}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),
    },
    assignMentor: (data: any) =>
      request<HodAssignmentResult>('/hod/mentor-assignments', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    removeMentor: (assignmentId: string) =>
      request<HodAssignmentResult>(`/hod/mentor-assignments/${assignmentId}/remove`, {
        method: 'PATCH',
      }),
    facultyNotifications: (params?: Record<string, any>) => {
      const q = new URLSearchParams(params as Record<string, string>).toString();
      return request<HodFacultyNotification[]>(`/hod/faculty-notifications${q ? `?${q}` : ''}`);
    },
    /** HOD only: the notices this HOD's department faculty have sent. */
    departmentNotifications: () =>
      request<HodDepartmentNotificationPayload>('/hod/notifications'),
        attendance: {
      getMonths: (params: { year: number; section: string }) => {
        const q = new URLSearchParams({ year: String(params.year), section: params.section }).toString();
        return request<string[]>(`/hod/class-management/attendance/months?${q}`);
      },
      getRecords: (params: { year: number; section: string; academicYear?: string; month?: string }) => {
        const q = new URLSearchParams({ year: String(params.year), section: params.section });
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.month) q.set('month', params.month);
        return request<ClassAttendanceRecordsResponse>(`/hod/class-management/attendance/records?${q.toString()}`);
      },
      downloadTemplate: async (params: { year: number; section: string; academicYear?: string; month?: string }) => {
        const q = new URLSearchParams({ year: String(params.year), section: params.section });
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.month) q.set('month', params.month);
        return downloadExportFile(`${API_BASE}/hod/class-management/attendance/template?${q.toString()}`, `Attendance_Template_Y${params.year}_${params.section}.xlsx`);
      },
      validateUpload: async (file: File, params: { year: number; section: string; academicYear?: string; month: string }) => {
        const token = getAuthToken();
        const form = new FormData();
        form.append('file', file);
        form.append('year', String(params.year));
        form.append('section', params.section);
        if (params.academicYear) form.append('academicYear', params.academicYear);
        form.append('month', params.month);
        const res = await fetch(`${API_BASE}/hod/class-management/attendance/validate`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Validation failed' }));
          throw new Error(err.message || 'Validation failed');
        }
        return res.json();
      },
      importUpload: async (file: File, params: { year: number; section: string; academicYear?: string; month: string; allowUpdate?: boolean }) => {
        const token = getAuthToken();
        const form = new FormData();
        form.append('file', file);
        form.append('year', String(params.year));
        form.append('section', params.section);
        if (params.academicYear) form.append('academicYear', params.academicYear);
        form.append('month', params.month);
        if (params.allowUpdate) form.append('allowUpdate', 'true');
        const res = await fetch(`${API_BASE}/hod/class-management/attendance/import`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Import failed' }));
          throw new Error(err.message || 'Import failed');
        }
        return res.json();
      },
      exportClassAttendance: async (params: { year: number; section: string; academicYear?: string; month?: string; format?: string }) => {
        const q = new URLSearchParams({ year: String(params.year), section: params.section });
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.month) q.set('month', params.month);
        if (params.format) q.set('format', params.format);
        const fmt = params.format || 'xlsx';
        return downloadExportFile(`${API_BASE}/hod/class-management/attendance/export?${q.toString()}`, `Attendance_Y${params.year}_${params.section}_${params.month || 'overall'}.${fmt}`);
      },
    },
    subjects: {
      list: (params: Record<string, string | number> = {}) => {
        const q = new URLSearchParams(
          Object.entries(params).reduce((acc, [k, v]) => {
            if (v !== undefined && v !== null && String(v) !== '') acc[k] = String(v);
            return acc;
          }, {} as Record<string, string>)
        ).toString();
        return request<SubjectListResponse>(`/hod/subjects${q ? `?${q}` : ''}`);
      },
      meta: () => request<SubjectMeta>('/hod/subjects/meta'),
      create: (data: any) =>
        request<{ subject: SubjectRow }>('/hod/subjects', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      update: (id: string, data: any) =>
        request<{ subject: SubjectRow }>(`/hod/subjects/${id}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),
      remove: (id: string) =>
        request<{ deleted: boolean }>(`/hod/subjects/${id}`, {
          method: 'DELETE',
        }),
      setStatus: (subjectId: string, status: SubjectStatus) =>
        request<SubjectRow>(`/hod/subjects/${subjectId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status }),
        }),
      exportSubjects: async (params: { format?: string; departmentId?: string; regulation?: string; semester?: number; type?: string; academicYear?: string; subjectType?: string; status?: string; search?: string; isHod?: boolean; [key: string]: any }) => {
        const q = new URLSearchParams();
        if (params.format) q.set('format', params.format);
        if (params.departmentId) q.set('departmentId', params.departmentId);
        if (params.regulation) q.set('regulation', params.regulation);
        if (params.semester) q.set('semester', String(params.semester));
        if (params.type || params.subjectType) q.set('type', (params.type || params.subjectType)!);
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.status) q.set('status', params.status);
        if (params.search) q.set('search', params.search);
        const fmt = params.format || 'xlsx';
        return downloadExportFile(`${API_BASE}/hod/subjects/export?${q.toString()}`, `Subjects_Export.${fmt}`);
      },
    },
    // Year-wise Class Management: derived options, create/edit and the
    // next-academic-year promotion readiness preview (HOD department only).
    classManagement: {
      meta: () => request<HodClassManagementMeta>('/hod/class-management/meta'),
      create: (data: HodClassPayload) =>
        request<HodManagedClassRow>('/hod/class-management/classes', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      update: (classId: string, data: Partial<HodClassPayload>) =>
        request<HodManagedClassRow>(`/hod/class-management/classes/${classId}`, {
          method: 'PUT',
          body: JSON.stringify(data),
        }),
      promotionPreview: (params: { academicYear?: string } = {}) => {
        const q = new URLSearchParams();
        if (params.academicYear) q.set('academicYear', params.academicYear);
        const qs = q.toString();
        return request<HodPromotionPreview>(`/hod/class-management/promotion/preview${qs ? `?${qs}` : ''}`);
      },
    },
    // Marks Management
    marks: {
      getSubjects: (params: { academicYear: string; year: number; section: string }) => {
        const q = new URLSearchParams({ academicYear: params.academicYear, year: String(params.year), section: params.section }).toString();
        return request<HodSubjectOption[]>(`/hod/marks/subjects${q ? `?${q}` : ''}`);
      },
      getClasses: (params: { academicYear?: string; year?: number } = {}) => {
        const q = new URLSearchParams();
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.year !== undefined && params.year !== null) q.set('year', String(params.year));
        const qs = q.toString();
        return request<Array<{ year: number; section: string; studentCount: number; academicYear: string; sessionAcademicYear?: string; isManaged?: boolean; classId?: string | null; classAdvisorIds?: string[]; classAdvisorNames?: string[]; classAdvisorId?: string | null; classAdvisorName?: string; batchId?: string | null; batchName?: string; status?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED'; subjects: Array<{ subjectCode: string; subjectName: string; semesterNumber: number }> }>>(`/hod/class-management/classes${qs ? `?${qs}` : ''}`);
      },
      getClassStudents: (params: { academicYear?: string; year: number; section: string }) => {
        const q = new URLSearchParams({ year: String(params.year), section: params.section });
        if (params.academicYear) q.set('academicYear', params.academicYear);
        return request<Array<{ id: string; registerNumber: string; fullName: string; batch: string; year: number; section: string }>>(`/hod/class-management/students?${q.toString()}`);
      },
      getStudents: (params: { academicYear: string; year: number; section: string; subjectCode: string; semesterNumber: number }) => {
        const q = new URLSearchParams({ academicYear: params.academicYear, year: String(params.year), section: params.section, subjectCode: params.subjectCode, semesterNumber: String(params.semesterNumber) }).toString();
        return request<Array<{ id: string; registerNumber: string; fullName: string; batch: string; year: number; section: string; ia1: number | null; ia2: number | null; endSem: number | null; markId: string | null }>>(`/hod/marks/students${q ? `?${q}` : ''}`);
      },
      getClassSubjectMarks: (params: { academicYear: string; year: number; section: string; subjectCode: string; semesterNumber: number }) => {
        const q = new URLSearchParams({ academicYear: params.academicYear, year: String(params.year), section: params.section, subjectCode: params.subjectCode, semesterNumber: String(params.semesterNumber) }).toString();
        return request<{ students: Array<{ id: string; registerNumber: string; fullName: string; batch: string; year: number; section: string; ia1: number | null; ia2: number | null; endSem: number | null; markId: string | null }>; subject: { subjectCode: string; subjectName: string; semesterNumber: number }; maxMarks: { ia1: number; ia2: number; endSem: number } }>(`/hod/marks/class-subject${q ? `?${q}` : ''}`);
      },
      saveMarks: (data: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number; marks: Array<{ studentId: string; registerNumber: string; ia1?: number | null; ia2?: number | null; endSem?: number | null }> }) =>
        request<{ saved: number; failed: number; results: Array<{ registerNumber: string; studentId: string; saved: boolean; error?: string }>; errors?: string[] }>('/hod/marks/class-subject/save', {
          method: 'POST',
          body: JSON.stringify(data),
        }),
      downloadTemplate: async (params: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number }) => {
        const token = getAuthToken();
        const q = new URLSearchParams({ academicYear: params.academicYear, year: String(params.year), section: params.section, subjectCode: params.subjectCode, subjectName: params.subjectName, semesterNumber: String(params.semesterNumber) }).toString();
        const res = await fetch(`${API_BASE}/hod/marks/template${q ? `?${q}` : ''}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error('Failed to download template.');
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Marks_Template_${params.academicYear}_Y${params.year}_${params.section}_${params.subjectCode}.xlsx`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      },
      downloadTemplateEnhanced: async (params: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number; assessmentType?: 'IA1' | 'IA2' | 'END_SEM' }) => {
        const token = getAuthToken();
        const q = new URLSearchParams({ 
          academicYear: params.academicYear, 
          year: String(params.year), 
          section: params.section, 
          subjectCode: params.subjectCode, 
          subjectName: params.subjectName, 
          semesterNumber: String(params.semesterNumber),
          assessmentType: params.assessmentType || 'IA1'
        }).toString();
        const res = await fetch(`${API_BASE}/hod/marks/template${q ? `?${q}` : ''}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) throw new Error('Failed to download template.');
        const blob = await res.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Marks_Template_${params.academicYear}_Y${params.year}_${params.section}_${params.subjectCode}_${params.assessmentType || 'IA1'}.xlsx`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      },
      validateUpload: async (file: File, params: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number }) => {
        const token = getAuthToken();
        const form = new FormData();
        form.append('file', file);
        form.append('academicYear', params.academicYear);
        form.append('year', String(params.year));
        form.append('section', params.section);
        form.append('subjectCode', params.subjectCode);
        form.append('subjectName', params.subjectName);
        form.append('semesterNumber', String(params.semesterNumber));
        const res = await fetch(`${API_BASE}/hod/marks/upload/validate`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Validation failed' }));
          throw new Error(err.message || 'Validation failed');
        }
        return res.json();
      },
      importUpload: async (file: File, params: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number }) => {
        const token = getAuthToken();
        const form = new FormData();
        form.append('file', file);
        form.append('academicYear', params.academicYear);
        form.append('year', String(params.year));
        form.append('section', params.section);
        form.append('subjectCode', params.subjectCode);
        form.append('subjectName', params.subjectName);
        form.append('semesterNumber', String(params.semesterNumber));
        const res = await fetch(`${API_BASE}/hod/marks/upload/import`, {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: form,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Import failed' }));
          throw new Error(err.message || 'Import failed');
        }
        return res.json();
      },
      importRows: async (rows: any[], params: { academicYear: string; year: number; section: string; subjectCode: string; subjectName: string; semesterNumber: number }) => {
        const token = getAuthToken();
        const res = await fetch(`${API_BASE}/hod/marks/upload/import`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ rows, ...params }),
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Import failed' }));
          throw new Error(err.message || 'Import failed');
        }
        return res.json();
      },
      exportReportUniversal: async (params: { academicYear: string; year?: number; section?: string; subjectCode?: string; semesterNumber?: number; format?: string }) => {
        const q = new URLSearchParams();
        if (params.academicYear) q.set('academicYear', params.academicYear);
        if (params.year !== undefined) q.set('year', String(params.year));
        if (params.section) q.set('section', params.section);
        if (params.subjectCode) q.set('subjectCode', params.subjectCode);
        if (params.semesterNumber !== undefined) q.set('semesterNumber', String(params.semesterNumber));
        if (params.format) q.set('format', params.format);
        const fmt = params.format || 'xlsx';
        return downloadExportFile(`${API_BASE}/hod/marks/export?${q.toString()}`, `Marks_Export_${params.academicYear}.${fmt}`);
      },
      exportReport: async (params: { academicYear: string; year?: number; section?: string; subjectCode?: string; semesterNumber?: number }) => {
        const token = getAuthToken();
        const q = new URLSearchParams({
          academicYear: params.academicYear,
          ...(params.year !== undefined && { year: String(params.year) }),
          ...(params.section && { section: params.section }),
          ...(params.subjectCode && { subjectCode: params.subjectCode }),
          ...(params.semesterNumber !== undefined && { semesterNumber: String(params.semesterNumber) }),
        }).toString();
        const res = await fetch(`${API_BASE}/hod/marks/export${q ? `?${q}` : ''}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({ message: 'Export failed' }));
          throw new Error(err.message || 'Export failed');
        }
        const blob = await res.blob();
        const filenameParts = ['Marks_Export', params.academicYear];
        if (params.year) filenameParts.push(`Y${params.year}`);
        if (params.section) filenameParts.push(params.section);
        if (params.subjectCode) filenameParts.push(params.subjectCode);
        filenameParts.push(new Date().toISOString().slice(0,10));
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${filenameParts.join('_')}.xlsx`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
      },
      getReport: (params: { academicYear: string; year?: number; section?: string; subjectCode?: string; studentId?: string; semesterNumber?: number }) => {
        const q = new URLSearchParams({
          academicYear: params.academicYear,
          ...(params.year !== undefined && { year: String(params.year) }),
          ...(params.section && { section: params.section }),
          ...(params.subjectCode && { subjectCode: params.subjectCode }),
          ...(params.studentId && { studentId: params.studentId }),
          ...(params.semesterNumber !== undefined && { semesterNumber: String(params.semesterNumber) }),
        }).toString();
        return request<{ marks: Array<{ id: string; registerNumber: string; studentName: string; batch: string; year: number; section: string; semesterNumber: number; subjectCode: string; subjectName: string; ia1: number | null; ia2: number | null; endSem: number | null; updatedByName: string; updatedAt: string }>; total: number }>(`/hod/marks/report${q ? `?${q}` : ''}`);
      },
    },
  },

  // Placement Monitoring (final-year students; mentor/HOD/admin scope).
  placements: {
    get: (studentId: string) =>
      request<{ student: any; finalYear: boolean; finalYearYear?: number; placement: PlacementRow | null; allowedTransitions: PlacementStatus[]; mentorName: string }>(
        `/placements/student/${studentId}`
      ),
    create: (studentId: string, data: any) =>
      request<{ placement: PlacementRow; allowedTransitions: PlacementStatus[] }>(
        `/placements/student/${studentId}`,
        { method: 'POST', body: JSON.stringify(data) }
      ),
    update: (studentId: string, data: any) =>
      request<{ placement: PlacementRow; allowedTransitions: PlacementStatus[] }>(
        `/placements/student/${studentId}`,
        { method: 'PUT', body: JSON.stringify(data) }
      ),
    mentor: () => request<MentorPlacementResponse>('/placements/mentor'),
    hodSummary: () => request<HodPlacementSummaryResponse>('/placements/hod/summary'),
    hodMentorWise: () =>
      request<{ mentors: HodMentorWiseRow[]; unassignedFinalYear: Array<{ studentId: string; registerNumber: string; fullName: string }> }>(
        '/placements/hod/mentor-wise'
      ),
    hodStudentWise: (status?: string) =>
      request<HodStudentWiseResponse>(
        `/placements/hod/student-wise${status ? `?status=${status}` : ''}`
      ),
  },

  // Achievements + point verification.
  achievements: {
    forStudent: (studentId: string) =>
      request<StudentAchievementsResponse>(`/achievements/student/${studentId}`),
    create: (studentId: string, data: AchievementInput) =>
      request<{ achievement: AchievementRow }>(`/achievements/student/${studentId}`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<AchievementInput>) =>
      request<{ achievement: AchievementRow }>(`/achievements/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    verify: (id: string) =>
      request<{ achievement: AchievementRow; awardedPoints: number; label: string }>(
        `/achievements/${id}/verify`,
        { method: 'POST' }
      ),
    reject: (id: string, rejectionReason: string) =>
      request<{ achievement: AchievementRow }>(`/achievements/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ rejectionReason }),
      }),
  },

  // Deterministic achievement leaderboard. Step 6 adds optional server-side
  // search (?q=) and department filter (?department=) — both validated against
  // the caller's scope by the backend; ranks always stay scope-wide.
  leaderboard: {
    get: (params?: { q?: string; department?: string; page?: number; limit?: number }) => {
      const search = new URLSearchParams();
      if (params?.q) search.set('q', params.q);
      if (params?.department) search.set('department', params.department);
      if (params?.page !== undefined) search.set('page', String(params.page));
      if (params?.limit !== undefined) search.set('limit', String(params.limit));
      const qs = search.toString();
      return request<LeaderboardResponse>(qs ? `/leaderboard?${qs}` : '/leaderboard');
    },
    studentDetail: (studentId: string) =>
      request<StudentLeaderboardDetail>(`/leaderboard/student/${studentId}`),
  },

  // Bulk Upload (Admin only - Students & Faculty .xlsx / .csv)
  bulkUpload: {
    downloadStudentTemplate: async (format: 'xlsx' | 'csv' = 'xlsx') => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/admin/bulk-upload/students/template?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download student template.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Student_Bulk_Upload_Template.${format}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
    downloadFacultyTemplate: async (format: 'xlsx' | 'csv' = 'xlsx') => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/admin/bulk-upload/faculty/template?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download faculty template.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Faculty_Bulk_Upload_Template.${format}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
    validateStudents: async (file: File): Promise<ApiResponse<BulkValidationResponse>> => {
      const form = new FormData();
      form.append('file', file);
      return request<BulkValidationResponse>('/admin/bulk-upload/students/validate', {
        method: 'POST',
        body: form,
      });
    },
    validateFaculty: async (
      file: File,
      mappings: FacultyDepartmentMapping[] = []
    ): Promise<ApiResponse<BulkValidationResponse>> => {
      const form = new FormData();
      form.append('file', file);
      if (mappings.length > 0) {
        form.append('mappings', JSON.stringify(mappings));
      }
      return request<BulkValidationResponse>('/admin/bulk-upload/faculty/validate', {
        method: 'POST',
        body: form,
      });
    },
    importStudents: (rows: BulkPreviewRow[]): Promise<ApiResponse<BulkImportResponse>> => {
      return request<BulkImportResponse>('/admin/bulk-upload/students/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
    },
    importFaculty: (rows: BulkPreviewRow[]): Promise<ApiResponse<BulkImportResponse>> => {
      return request<BulkImportResponse>('/admin/bulk-upload/faculty/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
    },
    downloadErrorReport: async (
      records: (BulkImportResultRow | BulkPreviewRow)[],
      type: 'STUDENTS' | 'FACULTY'
    ) => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/admin/bulk-upload/error-report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ results: records, rows: records, type }),
      });
      if (!res.ok) {
        let msg = 'Failed to download invalid records report.';
        try {
          const errData = await res.json();
          if (errData?.message) msg = errData.message;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KSRCE_Bulk_Upload_${type}_Invalid_Records_Report.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
  },

  // Bulk mentee assignment (ADMIN college-wide / HOD own department only).
  bulkAssignment: {
    downloadTemplate: async (format: 'xlsx' | 'csv') => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/mentorship/bulk/template?format=${format}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Failed to download the assignment template.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        format === 'csv'
          ? 'KSRCE_Bulk_Mentee_Assignment_Template.csv'
          : 'KSRCE_Bulk_Mentee_Assignment_Template.xlsx';
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
    validate: (file: File): Promise<ApiResponse<BulkAssignValidationResponse>> => {
      const form = new FormData();
      form.append('file', file);
      return request<BulkAssignValidationResponse>('/mentorship/bulk/validate', {
        method: 'POST',
        body: form,
      });
    },
    assign: (payload: {
      rows: Array<{ rowNumber: number; registerNumber: string; employeeId: string }>;
      authorizeReassignments: boolean;
      reason?: string;
    }): Promise<ApiResponse<BulkAssignExecuteResponse>> =>
      request<BulkAssignExecuteResponse>('/mentorship/bulk/assign', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    downloadReport: async (payload: {
      type: 'VALIDATION' | 'RESULT';
      format: 'CSV' | 'XLSX';
      rows: any[];
    }) => {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/mentorship/bulk/report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to download the report.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().split('T')[0];
      const ext = payload.format === 'XLSX' ? 'xlsx' : 'csv';
      a.href = url;
      a.download =
        payload.type === 'VALIDATION'
          ? `Bulk_Assignment_Validation_Report_${stamp}.${ext}`
          : `Bulk_Assignment_Results_${stamp}.${ext}`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    },
  },

  // Ollama-backed AI Assistant (role-scoped, advisory only).
  // NOTE: request paths omit the `/api` prefix — API_BASE already supplies it
  // (backend mounts these at `/api/ai/*`). Including it here produced
  // `/api/api/ai/*` and a 404.
  ai: {
    status: (): Promise<ApiResponse<{ available: boolean; model: string; provider?: string; configured?: boolean }>> =>
      request('/ai/status'),
    listConversations: (): Promise<ApiResponse<{ conversations: Array<{
      id: string;
      title: string;
      role: string;
      createdAt: string;
      updatedAt: string;
      messageCount: number;
      lastMessage?: string;
    }> }>> =>
      request('/ai/conversations'),
    getConversation: (id: string): Promise<ApiResponse<{ conversation: any }>> =>
      request(`/ai/conversations/${id}`),
    createConversation: (): Promise<ApiResponse<{ conversation: any }>> =>
      request('/ai/conversations', { method: 'POST' }),
    deleteConversation: (id: string): Promise<ApiResponse<{ deleted: boolean }>> =>
      request(`/ai/conversations/${id}`, { method: 'DELETE' }),
    chat: (payload: { conversationId?: string; message: string }): Promise<ApiResponse<{
      conversationId: string;
      answer: string;
      conversation?: any;
    }>> =>
      request('/ai/chat', { method: 'POST', body: JSON.stringify(payload) }),
    // AI Mentor Copilot (Step 11): one structured, task-scoped, advisory call.
    // Never persists anything; on provider failure the server still returns
    // the verified facts with a non-2xx status — ApiError.data carries them.
    copilot: (payload: {
      capability: string;
      studentId?: string;
      text?: string;
    }): Promise<ApiResponse<CopilotResult>> =>
      request('/ai/copilot', { method: 'POST', body: JSON.stringify(payload) }),
  },

  // Guest exploration portal (GUEST role only, strictly non-confidential public info)
  guest: {
    dashboard: () => request<any>('/guest/dashboard'),
    about: () => request<any>('/guest/about'),
    mentoringProcess: () => request<any>('/guest/mentoring-process'),
    features: () => request<any>('/guest/features'),
    documents: () => request<any>('/guest/documents'),
    downloadDocument: (docId: string) =>
      downloadExportFile(`${API_BASE}/guest/documents/${encodeURIComponent(docId)}/download`, `${docId}.md`),
    contact: () => request<any>('/guest/contact'),
  },

  // Qorvendel Platform Developer APIs (PLATFORM_DEVELOPER role only).
  // All endpoints enforce PLATFORM_DEVELOPER authorization server-side.
  platformDeveloper: {
    status: () => request<any>('/platform-developer/status'),
    provision: () =>
      request<any>('/platform-developer/provision', { method: 'POST' }),
    me: () => request<any>('/platform-developer/me'),
    changePassword: (passwords: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) =>
      request<{ token: string; user: any }>('/platform-developer/change-password', {
        method: 'POST',
        body: JSON.stringify(passwords),
      }),
  },

  // Public college branding configuration (KSRCE active college).
  college: {
    config: () => request<any>('/platform-developer/college-config'),
    themePresets: () => request<any>('/platform-developer/theme-presets'),
    updateConfig: (payload: {
      collegeName?: string;
      collegeShortName?: string;
      collegeAddress?: string | null;
      collegeWebsite?: string | null;
      universityAffiliation?: string | null;
      contactEmail?: string | null;
      contactPhone?: string | null;
      browserTitle?: string | null;
      faviconUrl?: string | null;
      logoUrl?: string | null;
      theme?: {
        primaryColor: string;
        secondaryColor: string;
        accentColor: string;
        backgroundColor: string;
        surfaceColor: string;
        textColor: string;
      };
      isActive?: boolean;
    }) =>
      request<any>('/platform-developer/college-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    validateColors: (colors: {
      primaryColor?: string;
      secondaryColor?: string;
      accentColor?: string;
      backgroundColor?: string;
      surfaceColor?: string;
      textColor?: string;
    }) =>
      request<{ valid: boolean; errors: Record<string, string> }>(
        '/platform-developer/college-config/validate-colors',
        {
          method: 'POST',
          body: JSON.stringify(colors),
        }
      ),
  },

  // Admin Master Excel Exports (template-aligned .xlsx workbooks, Admin/Director only).
  adminExcelExport: {
    students: (params?: { search?: string; departmentId?: string; batchId?: string; isActive?: boolean }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      if (params?.batchId) q.set('batchId', params.batchId);
      if (typeof params?.isActive === 'boolean') q.set('isActive', String(params.isActive));
      const qs = q.toString();
      return downloadExcelExportWithMeta(
        `${API_BASE}/admin/export/students${qs ? `?${qs}` : ''}`,
        `KSRCE_Students_${localDateStamp()}.xlsx`
      );
    },
    faculty: (params?: { search?: string; departmentId?: string }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      const qs = q.toString();
      return downloadExcelExportWithMeta(
        `${API_BASE}/admin/export/faculty${qs ? `?${qs}` : ''}`,
        `KSRCE_Faculty_${localDateStamp()}.xlsx`
      );
    },
    mentors: (params?: { search?: string; departmentId?: string }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      const qs = q.toString();
      return downloadExcelExportWithMeta(
        `${API_BASE}/admin/export/mentors${qs ? `?${qs}` : ''}`,
        `KSRCE_Mentors_${localDateStamp()}.xlsx`
      );
    },
    facultyAndMentors: (params?: { search?: string; departmentId?: string }) => {
      const q = new URLSearchParams();
      if (params?.search) q.set('search', params.search);
      if (params?.departmentId) q.set('departmentId', params.departmentId);
      const qs = q.toString();
      return downloadExcelExportWithMeta(
        `${API_BASE}/admin/export/faculty-and-mentors${qs ? `?${qs}` : ''}`,
        `KSRCE_Faculty_And_Mentors_${localDateStamp()}.xlsx`
      );
    },
  },
};


