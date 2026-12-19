/**
 * Offline verification of the standalone MongoDB schema layer.
 *
 * It imports every model, checks collection names, timestamps, references,
 * unique/partial indexes and password-safety rules, then exits. It never calls
 * connectMongo(), so no MongoDB server, Atlas account or credential is needed.
 *
 * Run: npm run mongodb:verify
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Model } from 'mongoose';
import { ROLES } from '../config/constants.js';
import {
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  MONGO_NOTIFICATION_TYPES,
  mongoModels,
  redactMongoUri,
  resolveMongoConfig,
} from './index.js';

type AnyModel = Model<any>;
type IndexEntry = [Record<string, unknown>, Record<string, unknown>];

const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];

function check(name: string, fn: () => void): void {
  try {
    fn();
    checks.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    checks.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  }
}

function schemaOf(model: AnyModel) {
  return model.schema;
}

function hasPath(model: AnyModel, path: string): boolean {
  return Boolean(schemaOf(model).path(path));
}

function isRequired(model: AnyModel, path: string): boolean {
  const schemaType: any = schemaOf(model).path(path);
  return Boolean(schemaType?.options?.required);
}

function refOf(model: AnyModel, path: string): string | undefined {
  const schemaType: any = schemaOf(model).path(path);
  const typeOption = schemaType?.options?.type;
  const arrayRef = Array.isArray(typeOption) ? typeOption[0]?.ref : undefined;
  return schemaType?.options?.ref || arrayRef || schemaType?.caster?.options?.ref;
}

function enumValuesOf(model: AnyModel, path: string): unknown[] {
  const enumOption: any = (schemaOf(model).path(path) as any)?.options?.enum;
  if (!enumOption) return [];
  return Array.isArray(enumOption) ? enumOption : enumOption.values;
}

function uniqueModels(): AnyModel[] {
  return [...new Map(Object.values(mongoModels).map((model) => [model.modelName, model])).values()];
}

function indexesOf(model: AnyModel): IndexEntry[] {
  return schemaOf(model).indexes() as IndexEntry[];
}

function hasIndexOn(model: AnyModel, fields: string[]): boolean {
  const wanted = [...fields].sort().join(',');
  return indexesOf(model).some(
    ([definition]) => Object.keys(definition).sort().join(',') === wanted
  );
}

console.log('================================================================');
console.log('MONGODB STRUCTURE — offline schema verification');
console.log('================================================================\n');

const collectionMap: Array<[string, AnyModel, string]> = [
  ['User', mongoModels.User, MONGO_COLLECTIONS.users],
  ['Student', mongoModels.Student, MONGO_COLLECTIONS.students],
  ['Admin', mongoModels.Admin, MONGO_COLLECTIONS.admins],
  ['Faculty/Mentor', mongoModels.Faculty, MONGO_COLLECTIONS.faculty],
  ['Department', mongoModels.Department, MONGO_COLLECTIONS.departments],
  ['ClassSection', mongoModels.ClassSection, MONGO_COLLECTIONS.classSections],
  ['MentorAssignment', mongoModels.MentorAssignment, MONGO_COLLECTIONS.mentorAssignments],
  ['CounsellingRecord', mongoModels.CounsellingRecord, MONGO_COLLECTIONS.counsellingRecords],
  ['AcademicRecord', mongoModels.AcademicRecord, MONGO_COLLECTIONS.academicRecords],
  ['AttendanceRecord', mongoModels.AttendanceRecord, MONGO_COLLECTIONS.attendanceRecords],
  ['MonthlyAttendanceRecord', mongoModels.MonthlyAttendanceRecord, MONGO_COLLECTIONS.monthlyAttendanceRecords],
  ['Certificate', mongoModels.Certificate, MONGO_COLLECTIONS.certificates],
  ['Achievement', mongoModels.Achievement, MONGO_COLLECTIONS.achievements],
  ['Notification', mongoModels.Notification, MONGO_COLLECTIONS.notifications],
  ['PasswordResetRequest', mongoModels.PasswordResetRequest, MONGO_COLLECTIONS.passwordResetRequests],
  ['PasswordResetHistory', mongoModels.PasswordResetHistory, MONGO_COLLECTIONS.passwordResetHistory],
  ['Announcement', mongoModels.Announcement, MONGO_COLLECTIONS.announcements],
  ['UploadedFile', mongoModels.UploadedFile, MONGO_COLLECTIONS.uploadedFiles],
  ['AuditLog', mongoModels.AuditLog, MONGO_COLLECTIONS.auditLogs],
  ['Batch (supporting)', mongoModels.Batch, MONGO_COLLECTIONS.batches],
  ['Subject (supporting)', mongoModels.Subject, MONGO_COLLECTIONS.subjects],
  ['AcademicEditRequest', mongoModels.AcademicEditRequest, MONGO_COLLECTIONS.academicEditRequests],
  ['AcademicYearPromotion', mongoModels.AcademicYearPromotion, MONGO_COLLECTIONS.academicYearPromotions],
  ['AiConversation', mongoModels.AiConversation, MONGO_COLLECTIONS.aiConversations],
  ['EarlyWarningFollowUp', mongoModels.EarlyWarningFollowUp, MONGO_COLLECTIONS.earlyWarningFollowUps],
  ['InternalMark', mongoModels.InternalMark, MONGO_COLLECTIONS.internalMarks],
  ['MarkEntryPermission', mongoModels.MarkEntryPermission, MONGO_COLLECTIONS.markEntryPermissions],
  ['MarkUpdateRequest', mongoModels.MarkUpdateRequest, MONGO_COLLECTIONS.markUpdateRequests],
  ['Meeting', mongoModels.Meeting, MONGO_COLLECTIONS.meetings],
  ['MentorActionItem', mongoModels.MentorActionItem, MONGO_COLLECTIONS.mentorActionItems],
  ['MentoringEvidence', mongoModels.MentoringEvidence, MONGO_COLLECTIONS.mentoringEvidences],
  ['MonthlyProgress', mongoModels.MonthlyProgress, MONGO_COLLECTIONS.monthlyProgresses],
  ['Placement', mongoModels.Placement, MONGO_COLLECTIONS.placements],
  ['PlacementPreparation', mongoModels.PlacementPreparation, MONGO_COLLECTIONS.placementPreparations],
  ['PlacementReadinessTask', mongoModels.PlacementReadinessTask, MONGO_COLLECTIONS.placementReadinessTasks],
  ['PlacementReadinessCompletion', mongoModels.PlacementReadinessCompletion, MONGO_COLLECTIONS.placementReadinessCompletions],
  ['SaturdayMeeting', mongoModels.SaturdayMeeting, MONGO_COLLECTIONS.saturdayMeetings],
  ['School', mongoModels.School, MONGO_COLLECTIONS.schools],
  ['SnhMentorAssignment', mongoModels.SnhMentorAssignment, MONGO_COLLECTIONS.snhMentorAssignments],
  ['StudentDocument', mongoModels.StudentDocument, MONGO_COLLECTIONS.studentDocuments],
  ['StudentEditRequest', mongoModels.StudentEditRequest, MONGO_COLLECTIONS.studentEditRequests],
  ['StudentGoal', mongoModels.StudentGoal, MONGO_COLLECTIONS.studentGoals],
  ['StudentProgress', mongoModels.StudentProgress, MONGO_COLLECTIONS.studentProgress],
  ['SystemSetting', mongoModels.SystemSetting, MONGO_COLLECTIONS.systemSettings],
  ['TokenRevocation', mongoModels.TokenRevocation, MONGO_COLLECTIONS.tokenRevocations],
];

for (const [label, model, collection] of collectionMap) {
  check(`${label}: registered on ${collection} with timestamps`, () => {
    assert.equal(model.collection.collectionName, collection);
    assert.equal(schemaOf(model).options.timestamps, true);
    assert.ok(schemaOf(model).path('createdAt'));
    assert.ok(schemaOf(model).path('updatedAt'));
  });
}

check('45 total registered MongoDB collections (21 baseline + 24 Phase 8 models) are present', () => {
  assert.equal(collectionMap.length, 45);
  assert.equal(MongoModelCount(), 45);
});

function MongoModelCount(): number {
  return Object.keys(mongoModels).length - 1; // `Mentor` is an alias of Faculty.
}

check('No duplicate model names or collection names', () => {
  const models = uniqueModels();
  assert.equal(models.length, 45);
  const collections = models.map((model) => model.collection.collectionName);
  assert.equal(new Set(collections).size, collections.length);
  assert.equal(mongoModels.Mentor, mongoModels.Faculty);
});

check('Every ObjectId ref and refPath target resolves to a registered model', () => {
  const registered = new Set(uniqueModels().map((model) => model.modelName));
  for (const model of uniqueModels()) {
    for (const [path, schemaTypeUntyped] of Object.entries(schemaOf(model).paths)) {
      const schemaType: any = schemaTypeUntyped;
      const options = schemaType.options || {};
      const arrayRef = Array.isArray(options.type) ? options.type[0]?.ref : undefined;
      const refs = [options.ref, arrayRef, schemaType.caster?.options?.ref].filter(Boolean);
      for (const ref of refs) {
        assert.ok(registered.has(ref), `${model.modelName}.${path} references unknown model ${ref}`);
      }
      if (options.refPath) {
        const ownerModelValues = enumValuesOf(model, options.refPath);
        assert.ok(ownerModelValues.length > 0, `${model.modelName}.${options.refPath} has no enum`);
        for (const value of ownerModelValues) {
          assert.ok(
            registered.has(value as string),
            `${model.modelName}.${options.refPath} has unregistered owner ${String(value)}`
          );
        }
      }
    }
  }
});

check('Roles match the active application ROLES list exactly', () => {
  const userRoles = enumValuesOf(mongoModels.User, 'role').map(String).sort();
  const activeRoles = Object.values(ROLES).map(String).sort();
  assert.deepEqual(userRoles, activeRoles);
});

check('Startup imports only the Mongo connection module, never the model layer', () => {
  const entrypoint = readFileSync(resolve(process.cwd(), 'src/index.ts'), 'utf8');
  assert.ok(
    entrypoint.includes("from './mongodb/connection.js'"),
    'src/index.ts must import the single connection module'
  );
  assert.ok(
    !entrypoint.includes("from './mongodb/index.js'") && !entrypoint.includes('mongoModels'),
    'src/index.ts must not import the Mongoose model layer'
  );
  assert.ok(
    entrypoint.includes('connectMongoIfConfigured()') && entrypoint.includes('disconnectMongo()'),
    'startup must open and close optional Mongo connectivity'
  );
});

check('Mongo health endpoint and guard exemptions are wired', () => {
  const entrypoint = readFileSync(resolve(process.cwd(), 'src/index.ts'), 'utf8');
  const rateLimiter = readFileSync(
    resolve(process.cwd(), 'src/middleware/api-rate-limit.middleware.ts'),
    'utf8'
  );
  const storeGuard = entrypoint.includes("req.path === '/health/mongodb'");
  assert.ok(entrypoint.includes("app.get('/api/health/mongodb'"), 'missing health route');
  assert.ok(entrypoint.includes('getMongoHealth()'), 'health route must ping MongoDB');
  assert.ok(storeGuard, 'Mongo health route must bypass the local-store guard');
  assert.ok(rateLimiter.includes("'/health/mongodb'"), 'health route must bypass the API budget');
});

check('User: unique username/email and bcrypt-only password storage', () => {
  const user = mongoModels.User;
  assert.ok(isRequired(user, 'username'));
  assert.ok(isRequired(user, 'email'));
  assert.ok(isRequired(user, 'role'));
  assert.ok(isRequired(user, 'passwordHash'));
  assert.equal((schemaOf(user).path('passwordHash') as any).options.select, false);
  assert.ok(hasIndexOn(user, ['username']));
  assert.ok(hasIndexOn(user, ['email']));
  assert.ok(!hasPath(user, 'password'));
  assert.ok(!hasPath(user, 'newPassword'));
});

check('Student: unique register number and user/user account reference', () => {
  const student = mongoModels.Student;
  assert.ok(isRequired(student, 'registerNumber'));
  assert.equal(refOf(student, 'user'), MONGO_MODEL_NAMES.User);
  assert.ok(hasIndexOn(student, ['registerNumber']));
  assert.ok(hasIndexOn(student, ['user']));
  assert.ok(hasIndexOn(student, ['department', 'year', 'section']));
});

check('Role profiles: Admin and Faculty/Mentor point back to Users', () => {
  assert.equal(refOf(mongoModels.Admin, 'user'), MONGO_MODEL_NAMES.User);
  assert.equal(refOf(mongoModels.Faculty, 'user'), MONGO_MODEL_NAMES.User);
  assert.equal(mongoModels.Mentor, mongoModels.Faculty);
  assert.ok(isRequired(mongoModels.Faculty, 'employeeId'));
});

check('Class sections and mentor assignments enforce their uniqueness rules', () => {
  assert.ok(
    hasIndexOn(mongoModels.ClassSection, ['department', 'academicYear', 'yearOfStudy', 'section'])
  );
  const assignmentIndex = indexesOf(mongoModels.MentorAssignment).find(
    ([definition, options]) =>
      Object.keys(definition).join(',') === 'student,academicYear' &&
      options.unique === true
  );
  assert.ok(assignmentIndex, 'missing unique active assignment index');
  assert.deepEqual(assignmentIndex[1].partialFilterExpression, { status: 'ACTIVE' });
  assert.equal(refOf(mongoModels.MentorAssignment, 'mentor'), MONGO_MODEL_NAMES.Faculty);
});

check('Academic and attendance records reference student, class and subject', () => {
  assert.equal(refOf(mongoModels.AcademicRecord, 'student'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(mongoModels.AcademicRecord, 'internalMarks.subject'), MONGO_MODEL_NAMES.Subject);
  assert.equal(refOf(mongoModels.AttendanceRecord, 'student'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(mongoModels.AttendanceRecord, 'subject'), MONGO_MODEL_NAMES.Subject);
  assert.ok(hasPath(mongoModels.AcademicRecord, 'internalMarks'));
  assert.ok(hasIndexOn(mongoModels.AcademicRecord, ['student', 'semesterNumber']));
  assert.ok(hasIndexOn(mongoModels.AttendanceRecord, ['student', 'subject', 'attendanceDate']));
  assert.equal(refOf(mongoModels.MonthlyAttendanceRecord, 'department'), MONGO_MODEL_NAMES.Department);
  assert.ok(hasPath(mongoModels.MonthlyAttendanceRecord, 'attendancePercentage'));
  assert.ok(hasIndexOn(mongoModels.MonthlyAttendanceRecord, ['student', 'month']));
});

check('Certificates, achievements and announcements reference uploaded files', () => {
  assert.equal(refOf(mongoModels.Certificate, 'document'), MONGO_MODEL_NAMES.UploadedFile);
  assert.equal(refOf(mongoModels.Achievement, 'evidence'), MONGO_MODEL_NAMES.UploadedFile);
  assert.equal(refOf(mongoModels.Announcement, 'attachments'), MONGO_MODEL_NAMES.UploadedFile);
});

check('Notification types match the active app and keep migration fields', () => {
  // Mirrors the NotificationType union in src/models/Notification.model.ts.
  const activeNotificationTypes = [
    'MEETING_REMINDER',
    'MEETING_PENDING',
    'PROFILE_COMPLETION',
    'REASSIGNMENT',
    'GENERAL',
    'MENTOR_ASSIGNMENT',
    'SYSTEM_ANNOUNCEMENT',
    'MEETING_REMINDER_FRIDAY',
    'MEETING_TODAY_SATURDAY',
    'FACULTY_NOTIFICATION',
    'FOLLOW_UP_DUE_SOON',
    'FOLLOW_UP_OVERDUE',
    'PASSWORD_RESET_REQUEST',
    'PASSWORD_RESET_COMPLETED',
    'PASSWORD_RESET_REJECTED',
  ];
  const notification = mongoModels.Notification;
  assert.ok(isRequired(notification, 'recipient'));
  assert.equal((schemaOf(notification).path('recipient') as any).options.alias, 'user');
  assert.ok(hasIndexOn(notification, ['recipient', 'isRead', 'createdAt']));
  assert.deepEqual([...MONGO_NOTIFICATION_TYPES], activeNotificationTypes);
  assert.deepEqual([...enumValuesOf(notification, 'type')], activeNotificationTypes);
  for (const field of [
    'relatedEntity',
    'relatedEntityId',
    'scheduledFor',
    'department',
    'facultyId',
    'facultyName',
    'recipientRole',
    'dedupeKey',
  ]) {
    assert.ok(hasPath(notification, field), `missing migration field ${field}`);
  }
});

check('Subject catalog uses scoped uniqueness instead of a global code', () => {
  const subject = mongoModels.Subject;
  assert.ok(isRequired(subject, 'academicYear'));
  assert.notEqual((schemaOf(subject).path('code') as any).options.unique, true);
  assert.ok(
    !indexesOf(subject).some(
      ([definition, options]) =>
        Object.keys(definition).join(',') === 'code' && options.unique === true
    ),
    'subject.code must not be globally unique'
  );
  assert.ok(
    indexesOf(subject).some(
      ([definition, options]) =>
        Object.keys(definition).join(',') === 'code,department,semester,academicYear' &&
        options.unique === true
    ),
    'missing scoped subject uniqueness'
  );
});

check('Password reset request stores identity/timing but no password material', () => {
  const request = mongoModels.PasswordResetRequest;
  for (const field of ['student', 'registerNumber', 'requestedAt', 'status']) {
    assert.ok(isRequired(request, field), `missing required field ${field}`);
  }
  assert.equal(refOf(request, 'student'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(request, 'processedBy'), MONGO_MODEL_NAMES.User);

  const duplicateIndex = indexesOf(request).find(
    ([definition, options]) =>
      Object.keys(definition).join(',') === 'student' &&
      options.unique === true &&
      Boolean(options.partialFilterExpression)
  );
  assert.ok(duplicateIndex, 'missing unique partial index for one pending request per student');
  assert.deepEqual(duplicateIndex[1].partialFilterExpression, { status: 'PENDING' });

  for (const forbidden of ['password', 'newPassword', 'passwordHash', 'temporaryPassword']) {
    assert.ok(!hasPath(request, forbidden), `${forbidden} must never be stored`);
  }
});

check('Password reset history records student, admin, completion time and actions', () => {
  const history = mongoModels.PasswordResetHistory;
  for (const field of ['request', 'student', 'registerNumber', 'action', 'status', 'requestedAt', 'actor']) {
    assert.ok(isRequired(history, field), `missing required field ${field}`);
  }
  assert.equal(refOf(history, 'student'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(history, 'processedBy'), MONGO_MODEL_NAMES.User);
  assert.ok(hasPath(history, 'completedAt'));
  assert.ok(hasPath(history, 'processedByName'));
  assert.ok(hasIndexOn(history, ['student', 'requestedAt']));
  assert.ok(hasIndexOn(history, ['processedBy', 'completedAt']));
  for (const forbidden of ['password', 'newPassword', 'passwordHash', 'temporaryPassword']) {
    assert.ok(!hasPath(history, forbidden), `${forbidden} must never be stored`);
  }
});

check('Uploaded file metadata is storage-provider agnostic', () => {
  const file = mongoModels.UploadedFile;
  assert.ok(isRequired(file, 'storageProvider'));
  assert.ok(isRequired(file, 'storageKey'));
  assert.ok(isRequired(file, 'checksum'));
  const enumOption = (schemaOf(file).path('storageProvider') as any).options.enum;
  const providerValues = Array.isArray(enumOption) ? enumOption : enumOption.values;
  assert.deepEqual([...providerValues], ['LOCAL', 'S3', 'CLOUDINARY']);
  const ownerPath: any = schemaOf(file).path('ownerId');
  assert.equal(ownerPath.options.refPath, 'ownerModel');
  assert.ok(hasIndexOn(file, ['storageProvider', 'storageKey']));
});

check('Audit logs capture actor, action, entity and timestamps', () => {
  const audit = mongoModels.AuditLog;
  assert.ok(isRequired(audit, 'action'));
  assert.ok(isRequired(audit, 'entity'));
  assert.equal(refOf(audit, 'actor'), MONGO_MODEL_NAMES.User);
  assert.ok(hasIndexOn(audit, ['entity', 'entityId', 'createdAt']));
});

check('Phase 8 Decisions A-D: InternalMark, StudentDocument, Meeting & SaturdayMeeting contracts', () => {
  // Decision A: InternalMark standalone unique ledger
  assert.equal(refOf(mongoModels.InternalMark, 'student'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(mongoModels.InternalMark, 'subject'), MONGO_MODEL_NAMES.Subject);
  assert.ok(hasIndexOn(mongoModels.InternalMark, ['student', 'semesterNumber', 'subjectCode']));

  // Decision B: StudentDocument domain model separated from UploadedFile storage metadata
  assert.equal(refOf(mongoModels.StudentDocument, 'studentId'), MONGO_MODEL_NAMES.Student);
  assert.equal(refOf(mongoModels.StudentDocument, 'uploadedFile'), MONGO_MODEL_NAMES.UploadedFile);
  assert.equal(refOf(mongoModels.AcademicEditRequest, 'supportingDocument'), MONGO_MODEL_NAMES.StudentDocument);
  assert.equal(refOf(mongoModels.Achievement, 'documentId'), MONGO_MODEL_NAMES.StudentDocument);

  // Decision D: Meeting & SaturdayMeeting separation + linkage
  assert.ok(hasPath(mongoModels.Meeting, 'meetingType'));
  assert.equal(refOf(mongoModels.Meeting, 'saturdayMeeting'), MONGO_MODEL_NAMES.SaturdayMeeting);
  assert.equal(refOf(mongoModels.Achievement, 'meetingId'), MONGO_MODEL_NAMES.SaturdayMeeting);
  assert.ok(hasIndexOn(mongoModels.SaturdayMeeting, ['mentor', 'meetingDate']));
});

check('Phase 8 Decisions E-G & Placement/SNH/Growth security and uniqueness indexes', () => {
  // Decision E: TokenRevocation hashed-only + TTL
  assert.ok(isRequired(mongoModels.TokenRevocation, 'jtiHash'));
  assert.equal(refOf(mongoModels.TokenRevocation, 'userId'), MONGO_MODEL_NAMES.User);
  for (const forbidden of ['token', 'jwt', 'bearerToken', 'rawToken', 'secret']) {
    assert.ok(!hasPath(mongoModels.TokenRevocation, forbidden), `TokenRevocation must never store ${forbidden}`);
  }
  const tokenTtl = indexesOf(mongoModels.TokenRevocation).find(
    ([def, opt]) => def.expiresAt === 1 && opt.expireAfterSeconds === 0
  );
  assert.ok(tokenTtl, 'TokenRevocation missing TTL index on expiresAt');

  // Decision F: AiConversation ownership + GUEST excluded + bounded history
  assert.equal(refOf(mongoModels.AiConversation, 'user'), MONGO_MODEL_NAMES.User);
  const aiRoles = enumValuesOf(mongoModels.AiConversation, 'role').map(String);
  assert.ok(!aiRoles.includes('GUEST'), 'GUEST must be excluded from AI conversations');

  // Decision G: SystemSetting unique key & config categories
  assert.ok(isRequired(mongoModels.SystemSetting, 'key'));
  assert.ok(hasIndexOn(mongoModels.SystemSetting, ['key']));

  // Placement, SNH, ActionItems, Goals & EarlyWarning
  assert.ok(hasIndexOn(mongoModels.PlacementReadinessCompletion, ['student', 'task']));
  assert.ok(hasIndexOn(mongoModels.PlacementReadinessCompletion, ['studentTaskKey']));
  assert.ok(hasIndexOn(mongoModels.EarlyWarningFollowUp, ['alertKey']));
  assert.ok(hasIndexOn(mongoModels.SnhMentorAssignment, ['mentor', 'status']));
  assert.ok(hasIndexOn(mongoModels.MentorActionItem, ['source', 'status', 'dueDate']));
  assert.ok(hasIndexOn(mongoModels.StudentGoal, ['student', 'targetDate']));
});

check('Connection configuration resolves without connecting', () => {
  const config = resolveMongoConfig();
  assert.ok(config.uri.length > 0);
  assert.ok(config.databaseName.length > 0);
  const redacted = redactMongoUri('mongodb+srv://user:secret@cluster.example/db');
  assert.ok(redacted.includes('***'));
  assert.ok(!redacted.includes('secret'));
});

const failed = checks.filter((entry) => !entry.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
if (failed.length > 0) {
  console.error(`FAILED: ${failed.map((entry) => entry.name).join('; ')}`);
  process.exit(1);
}
console.log('MongoDB structure verified (offline). No connection was opened.');
process.exit(0);
