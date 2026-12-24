/**
 * Standalone MongoDB schema layer.
 *
 * Importing this module only registers Mongoose models; it does NOT connect to
 * MongoDB. The Express app imports only `./connection.js` for optional
 * connectivity and never imports this model layer. Call `connectMongo()` from
 * integration code when the application is ready to switch persistence layers.
 */
export * from './common.js';
export * from './connection.js';

export * from './models/User.model.js';
export * from './models/Student.model.js';
export * from './models/Admin.model.js';
export * from './models/Faculty.model.js';
export * from './models/Department.model.js';
export * from './models/Batch.model.js';
export * from './models/Subject.model.js';
export * from './models/ClassSection.model.js';
export * from './models/MentorAssignment.model.js';
export * from './models/CounsellingRecord.model.js';
export * from './models/AcademicRecord.model.js';
export * from './models/AttendanceRecord.model.js';
export * from './models/MonthlyAttendanceRecord.model.js';
export * from './models/Certificate.model.js';
export * from './models/Achievement.model.js';
export * from './models/Notification.model.js';
export * from './models/PasswordResetRequest.model.js';
export * from './models/PasswordResetHistory.model.js';
export * from './models/Announcement.model.js';
export * from './models/UploadedFile.model.js';
export * from './models/AuditLog.model.js';
export * from './models/AcademicEditRequest.model.js';
export * from './models/AcademicYearPromotion.model.js';
export * from './models/AiConversation.model.js';
export * from './models/EarlyWarningFollowUp.model.js';
export * from './models/InternalMark.model.js';
export * from './models/MarkEntryPermission.model.js';
export * from './models/MarkUpdateRequest.model.js';
export * from './models/Meeting.model.js';
export * from './models/MentorActionItem.model.js';
export * from './models/MentoringEvidence.model.js';
export * from './models/MonthlyProgress.model.js';
export * from './models/Placement.model.js';
export * from './models/PlacementPreparation.model.js';
export * from './models/PlacementReadinessTask.model.js';
export * from './models/PlacementReadinessCompletion.model.js';
export * from './models/SaturdayMeeting.model.js';
export * from './models/School.model.js';
export * from './models/SnhMentorAssignment.model.js';
export * from './models/StudentDocument.model.js';
export * from './models/StudentEditRequest.model.js';
export * from './models/StudentGoal.model.js';
export * from './models/StudentProgress.model.js';
export * from './models/SystemSetting.model.js';
export * from './models/TokenRevocation.model.js';

import {
  MongoUser,
  MongoStudent,
  MongoAdmin,
  MongoFaculty,
  MongoDepartment,
  MongoBatch,
  MongoSubject,
  MongoClassSection,
  MongoMentorAssignment,
  MongoCounsellingRecord,
  MongoAcademicRecord,
  MongoAttendanceRecord,
  MongoMonthlyAttendanceRecord,
  MongoCertificate,
  MongoAchievement,
  MongoNotification,
  MongoPasswordResetRequest,
  MongoPasswordResetHistory,
  MongoAnnouncement,
  MongoUploadedFile,
  MongoAuditLog,
  MongoAcademicEditRequest,
  MongoAcademicYearPromotion,
  MongoAiConversation,
  MongoEarlyWarningFollowUp,
  MongoInternalMark,
  MongoMarkEntryPermission,
  MongoMarkUpdateRequest,
  MongoMeeting,
  MongoMentorActionItem,
  MongoMentoringEvidence,
  MongoMonthlyProgress,
  MongoPlacement,
  MongoPlacementPreparation,
  MongoPlacementReadinessTask,
  MongoPlacementReadinessCompletion,
  MongoSaturdayMeeting,
  MongoSchool,
  MongoSnhMentorAssignment,
  MongoStudentDocument,
  MongoStudentEditRequest,
  MongoStudentGoal,
  MongoStudentProgress,
  MongoSystemSetting,
  MongoTokenRevocation,
} from './index.js';

/** Single namespace for the canonical Mongoose models (`mongoModels.User`, etc.). */
export const mongoModels = {
  User: MongoUser,
  Student: MongoStudent,
  Admin: MongoAdmin,
  Faculty: MongoFaculty,
  Mentor: MongoFaculty,
  Department: MongoDepartment,
  Batch: MongoBatch,
  Subject: MongoSubject,
  ClassSection: MongoClassSection,
  MentorAssignment: MongoMentorAssignment,
  CounsellingRecord: MongoCounsellingRecord,
  AcademicRecord: MongoAcademicRecord,
  AttendanceRecord: MongoAttendanceRecord,
  MonthlyAttendanceRecord: MongoMonthlyAttendanceRecord,
  Certificate: MongoCertificate,
  Achievement: MongoAchievement,
  Notification: MongoNotification,
  PasswordResetRequest: MongoPasswordResetRequest,
  PasswordResetHistory: MongoPasswordResetHistory,
  Announcement: MongoAnnouncement,
  UploadedFile: MongoUploadedFile,
  AuditLog: MongoAuditLog,
  AcademicEditRequest: MongoAcademicEditRequest,
  AcademicYearPromotion: MongoAcademicYearPromotion,
  AiConversation: MongoAiConversation,
  EarlyWarningFollowUp: MongoEarlyWarningFollowUp,
  InternalMark: MongoInternalMark,
  MarkEntryPermission: MongoMarkEntryPermission,
  MarkUpdateRequest: MongoMarkUpdateRequest,
  Meeting: MongoMeeting,
  MentorActionItem: MongoMentorActionItem,
  MentoringEvidence: MongoMentoringEvidence,
  MonthlyProgress: MongoMonthlyProgress,
  Placement: MongoPlacement,
  PlacementPreparation: MongoPlacementPreparation,
  PlacementReadinessTask: MongoPlacementReadinessTask,
  PlacementReadinessCompletion: MongoPlacementReadinessCompletion,
  SaturdayMeeting: MongoSaturdayMeeting,
  School: MongoSchool,
  SnhMentorAssignment: MongoSnhMentorAssignment,
  StudentDocument: MongoStudentDocument,
  StudentEditRequest: MongoStudentEditRequest,
  StudentGoal: MongoStudentGoal,
  StudentProgress: MongoStudentProgress,
  SystemSetting: MongoSystemSetting,
  TokenRevocation: MongoTokenRevocation,
};

export default mongoModels;
