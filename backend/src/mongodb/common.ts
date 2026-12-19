/**
 * Shared constants for the standalone MongoDB/Mongoose schema layer.
 *
 * This directory stays separate from `src/models` (the local JSON fallback).
 * Model constants are prefixed with `Mongo` so both layers can be imported in
 * the same file without name collisions. Collection names remain the
 * conventional MongoDB plural names. The opt-in Phase 5 adapter writes to these
 * models when MongoDB persistence is enabled and falls back to local JSON.
 *
 * Nothing here connects to a database or changes the running application.
 */

/**
 * Mirrors the active app's ROLES list exactly. Mentor is a Faculty profile
 * plus a MentorAssignment, not a separate user role or profile collection.
 */
export const MONGO_ROLES = [
  'ADMIN',
  'HOD',
  'FACULTY',
  'STUDENT',
  'PRINCIPAL',
  'DIRECTOR',
  'GUEST',
] as const;

export type MongoRole = (typeof MONGO_ROLES)[number];

/** Roles allowed to appear as the processedBy / performedBy actor on a reset. */
export const PASSWORD_RESET_ACTOR_ROLES = ['ADMIN'] as const;

export const MONGO_MODEL_NAMES = {
  User: 'MongoUser',
  Student: 'MongoStudent',
  Admin: 'MongoAdmin',
  Faculty: 'MongoFaculty',
  Department: 'MongoDepartment',
  Batch: 'MongoBatch',
  Subject: 'MongoSubject',
  ClassSection: 'MongoClassSection',
  MentorAssignment: 'MongoMentorAssignment',
  CounsellingRecord: 'MongoCounsellingRecord',
  AcademicRecord: 'MongoAcademicRecord',
  AttendanceRecord: 'MongoAttendanceRecord',
  MonthlyAttendanceRecord: 'MongoMonthlyAttendanceRecord',
  Certificate: 'MongoCertificate',
  Achievement: 'MongoAchievement',
  Notification: 'MongoNotification',
  PasswordResetRequest: 'MongoPasswordResetRequest',
  PasswordResetHistory: 'MongoPasswordResetHistory',
  Announcement: 'MongoAnnouncement',
  UploadedFile: 'MongoUploadedFile',
  AuditLog: 'MongoAuditLog',
  AcademicEditRequest: 'MongoAcademicEditRequest',
  AcademicYearPromotion: 'MongoAcademicYearPromotion',
  AiConversation: 'MongoAiConversation',
  EarlyWarningFollowUp: 'MongoEarlyWarningFollowUp',
  InternalMark: 'MongoInternalMark',
  MarkEntryPermission: 'MongoMarkEntryPermission',
  MarkUpdateRequest: 'MongoMarkUpdateRequest',
  Meeting: 'MongoMeeting',
  MentorActionItem: 'MongoMentorActionItem',
  MentoringEvidence: 'MongoMentoringEvidence',
  MonthlyProgress: 'MongoMonthlyProgress',
  Placement: 'MongoPlacement',
  PlacementPreparation: 'MongoPlacementPreparation',
  PlacementReadinessTask: 'MongoPlacementReadinessTask',
  PlacementReadinessCompletion: 'MongoPlacementReadinessCompletion',
  SaturdayMeeting: 'MongoSaturdayMeeting',
  School: 'MongoSchool',
  SnhMentorAssignment: 'MongoSnhMentorAssignment',
  StudentDocument: 'MongoStudentDocument',
  StudentEditRequest: 'MongoStudentEditRequest',
  StudentGoal: 'MongoStudentGoal',
  StudentProgress: 'MongoStudentProgress',
  SystemSetting: 'MongoSystemSetting',
  TokenRevocation: 'MongoTokenRevocation',
} as const;

export const MONGO_COLLECTIONS = {
  users: 'users',
  students: 'students',
  admins: 'admins',
  faculty: 'faculty',
  departments: 'departments',
  batches: 'batches',
  subjects: 'subjects',
  classSections: 'class_sections',
  mentorAssignments: 'mentor_assignments',
  counsellingRecords: 'counselling_records',
  academicRecords: 'academic_records',
  attendanceRecords: 'attendance_records',
  monthlyAttendanceRecords: 'monthly_attendance_records',
  certificates: 'certificates',
  achievements: 'achievements',
  notifications: 'notifications',
  passwordResetRequests: 'password_reset_requests',
  passwordResetHistory: 'password_reset_history',
  announcements: 'announcements',
  uploadedFiles: 'uploaded_files',
  auditLogs: 'audit_logs',
  academicEditRequests: 'academic_edit_requests',
  academicYearPromotions: 'academic_year_promotions',
  aiConversations: 'ai_conversations',
  earlyWarningFollowUps: 'early_warning_follow_ups',
  internalMarks: 'internal_marks',
  markEntryPermissions: 'mark_entry_permissions',
  markUpdateRequests: 'mark_update_requests',
  meetings: 'meetings',
  mentorActionItems: 'mentor_action_items',
  mentoringEvidences: 'mentoring_evidences',
  monthlyProgresses: 'monthly_progresses',
  placements: 'placements',
  placementPreparations: 'placement_preparations',
  placementReadinessTasks: 'placement_readiness_tasks',
  placementReadinessCompletions: 'placement_readiness_completions',
  saturdayMeetings: 'saturday_meetings',
  schools: 'schools',
  snhMentorAssignments: 'snh_mentor_assignments',
  studentDocuments: 'student_documents',
  studentEditRequests: 'student_edit_requests',
  studentGoals: 'student_goals',
  studentProgress: 'student_progress',
  systemSettings: 'system_settings',
  tokenRevocations: 'token_revocations',
} as const;

export const BASE_SCHEMA_OPTIONS = {
  timestamps: true,
  versionKey: '__v',
} as const;

export const MENTORING_EVIDENCE_REF_FIELDS = {
  evidenceId: { type: String, required: true, trim: true },
  addedAt: { type: String, default: '' },
  addedBy: { type: String, default: '' },
} as const;

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const REGISTER_NUMBER_PATTERN = /^[A-Z0-9/-]{4,40}$/;
export const ACADEMIC_YEAR_PATTERN = /^\d{4}-\d{4}$/;
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;
/** bcryptjs hashes generated by the current auth layer ($2a$/$2b$/$2y$). */
export const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * Register a model once, even when a verification script imports this layer
 * repeatedly in the same Node process.
 */
export function registerModel<T>(mongoose: typeof import('mongoose'), name: string, schema: import('mongoose').Schema<T>) {
  const existing = mongoose.models[name];
  return (existing || mongoose.model<T>(name, schema)) as import('mongoose').Model<T>;
}
