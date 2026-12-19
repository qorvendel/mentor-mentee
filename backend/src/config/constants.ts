export const ROLES = {
  ADMIN: 'ADMIN',
  HOD: 'HOD',
  FACULTY: 'FACULTY',
  STUDENT: 'STUDENT',
  /**
   * College-wide, READ-ONLY leadership role. Multiple independent User rows
   * may carry this role; they all share the same permissions and dashboard.
   * A Principal may view the institution-wide mentoring summaries and
   * drill-downs but never creates, edits, deletes, approves, or manages
   * accounts. It holds no Admin privileges.
   */
  PRINCIPAL: 'PRINCIPAL',
  /**
   * Institutional leadership role with the SAME administrative and operational
   * permissions as ADMIN. Unlike PRINCIPAL it is not read-only: Directors may
   * create, edit and manage institutional records. Multiple independent User
   * rows may carry this role; they all authenticate through the standard login
   * flow and share the college-wide surface. Director accounts are provisioned
   * only through Admin > Director Management.
   */
  DIRECTOR: 'DIRECTOR',
  /**
   * Public demo account. Read-only access to isolated demonstration data only.
   * Never granted access to real student records, management APIs, or writes.
   */
  GUEST: 'GUEST',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/**
 * Institutional leadership roles with college-wide visibility. Admin and
 * Director share the administrative/operational surface; Principal retains its
 * separate READ-ONLY contract. Authorization code must use `isLeadershipRole`
 * (or include all three roles explicitly) for college-wide READ surfaces, and
 * the route-level `authorize(...)` / `authorizeExact(...)` guards for writes, so
 * a new leadership account can never silently fall outside an existing guard.
 */
export const LEADERSHIP_ROLES = [ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.DIRECTOR] as const;

export function isLeadershipRole(role: string | undefined | null): boolean {
  return role === ROLES.ADMIN || role === ROLES.PRINCIPAL || role === ROLES.DIRECTOR;
}

/**
 * Default password assigned to every newly created Director account.
 *
 * Director logins are provisioned centrally by an Admin, so the institution
 * uses one known, documented starting credential instead of a random value.
 * It is ALWAYS bcrypt hashed before storage and is never persisted in plain
 * text; the account is flagged for a mandatory password change on first login.
 */
export const DEFAULT_DIRECTOR_PASSWORD = 'password@123';

export const COUNSELLING_5_CATEGORIES = [
  'Academic Development',
  'Skill Development',
  'Career Development',
  'Personal Development',
  'Extra-Curricular Activities',
] as const;

export const COUNSELLING_CATEGORIES = {
  ACADEMIC_DEV: 'Academic Development',
  SKILL_DEV: 'Skill Development',
  CAREER_DEV: 'Career Development',
  PERSONAL_DEV: 'Personal Development',
  EXTRA_CURRICULAR: 'Extra-Curricular Activities',
} as const;

export type CounsellingCategory = (typeof COUNSELLING_5_CATEGORIES)[number];

export const ATTENDANCE_STATUS = {
  PRESENT: 'PRESENT',
  ABSENT: 'ABSENT',
  ON_DUTY: 'ON_DUTY',
} as const;

export const MEETING_STATUS = {
  COMPLETED: 'COMPLETED',
  PENDING: 'PENDING',
  RESCHEDULED: 'RESCHEDULED',
} as const;

export const MENTOR_ASSIGNMENT_STATUS = {
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
} as const;

export const NOTIFICATION_TYPES = {
  MEETING_REMINDER_FRIDAY: 'MEETING_REMINDER_FRIDAY',
  MEETING_TODAY_SATURDAY: 'MEETING_TODAY_SATURDAY',
  PENDING_MEETING_UPDATE: 'PENDING_MEETING_UPDATE',
  /** Actually stored by the meeting-record producer; kept alongside the legacy
   *  constant above so consumers can filter the exact value without drift. */
  MEETING_PENDING: 'MEETING_PENDING',
  MEETING_REMINDER: 'MEETING_REMINDER',
  PROFILE_COMPLETION: 'PROFILE_COMPLETION',
  REASSIGNMENT: 'REASSIGNMENT',
  GENERAL: 'GENERAL',
  FOLLOW_UP_DUE_SOON: 'FOLLOW_UP_DUE_SOON',
  FOLLOW_UP_OVERDUE: 'FOLLOW_UP_OVERDUE',
  MENTOR_ASSIGNMENT: 'MENTOR_ASSIGNMENT',
  SYSTEM_ANNOUNCEMENT: 'SYSTEM_ANNOUNCEMENT',
  /**
   * A notice a FACULTY member sends about their own department. It is stamped
   * with the sender's department and delivered to that department's HOD (plus
   * the Admin activity feed). It is the only type a client may create.
   */
  FACULTY_NOTIFICATION: 'FACULTY_NOTIFICATION',
  /** Student raised an admin-controlled password reset request. */
  PASSWORD_RESET_REQUEST: 'PASSWORD_RESET_REQUEST',
  /** Admin completed a password reset for a student. */
  PASSWORD_RESET_COMPLETED: 'PASSWORD_RESET_COMPLETED',
  /** Admin rejected a password reset request. */
  PASSWORD_RESET_REJECTED: 'PASSWORD_RESET_REJECTED',
} as const;

export const INSTITUTION_INFO = {
  NAME: 'K.S.R. College of Engineering (Autonomous)',
  ACCREDITATION: 'Approved by AICTE, New Delhi & Affiliated to Anna University, Chennai',
  LOCATION: 'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu',
  WEBSITE: 'https://ksrce.ac.in/',
  SYSTEM_TITLE: 'Digital Mentor–Mentee Management System',
};
