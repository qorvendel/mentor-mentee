/**
 * ============================================================================
 * PHASE 9 — DEPENDENCY-AWARE JSON -> MONGODB MIGRATION ENGINE (OFFLINE SAFE)
 * ============================================================================
 *
 * Reusable, resumable, dry-run-by-default migration pipeline covering all 45
 * registered Mongoose models and 43 local JSON collections.
 *
 * Guarantees:
 *   1. Read-only against source `DATA_DIR` JSON files; never mutates or deletes
 *      existing JSON records or uploaded files.
 *   2. Dry-run by default (`dryRun: true`). Never connects to MongoDB directly.
 *   3. Dependency-ordered execution (Tiers 0..4) with deterministic string ->
 *      ObjectId resolution, populated-ref unwrapping, and `mongoModelMap` parity.
 *   4. Duplicate & orphan detection, per-batch Mongoose schema validation,
 *      atomic JSON checkpoints for interrupted resume, and reverse-order
 *      rollback support via an abstract `MigrationTargetAdapter`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import mongoose, { Types, type Model } from 'mongoose';
import { mongoModels } from './index.js';
import { getMongoMapping, mapDocument } from '../services/mongoModelMap.js';

export type OrphanPolicy = 'skip' | 'quarantine';

export interface RefRule {
  path: string;
  targetCollection: string;
  isArray?: boolean;
}

export interface MigrationSpec {
  order: number;
  tier: 0 | 1 | 2 | 3 | 4;
  localFile: string | null;
  localModelName: string;
  mongoModelKey: keyof typeof mongoModels;
  collectionName: string;
  mongoOnly?: boolean;
  requiredRefs?: RefRule[];
  optionalRefs?: RefRule[];
  uniqueKeys?: Array<{ name: string; fields: string[]; partialStatus?: { field: string; value: unknown } }>;
  enrich?: (raw: Record<string, any>, ctx: TransformContext) => Record<string, any>;
}

export interface MigrationTargetAdapter {
  readonly name: string;
  insertBatch(collectionName: string, docs: Array<Record<string, any>>): Promise<{ insertedIds: string[] }>;
  deleteByIds(collectionName: string, ids: string[]): Promise<{ deletedCount: number }>;
  hasUnique?(collectionName: string, filter: Record<string, any>): Promise<boolean>;
}

export interface TransformContext {
  idMap: Record<string, string>;
  knownIds: Record<string, Set<string>>;
  recordsByCollection: Record<string, Map<string, Record<string, any>>>;
  toObjectIdHex: (rawId: unknown) => string | undefined;
}

export interface AnomalyRecord {
  collection: string;
  recordId: string;
  kind: 'INVALID_JSON' | 'DUPLICATE_ID' | 'DUPLICATE_KEY' | 'ORPHAN_REQUIRED_REF' | 'ORPHAN_OPTIONAL_REF' | 'VALIDATION_ERROR';
  detail: string;
  quarantined?: Record<string, any>;
}

export interface CollectionMigrationStats {
  collection: string;
  localFile: string | null;
  tier: number;
  sourceCount: number;
  validCount: number;
  migratedCount: number;
  skippedDuplicates: number;
  skippedOrphans: number;
  optionalRefNullifications: number;
  validationErrors: number;
  batchesProcessed: number;
}

export interface RollbackJournalEntry {
  collection: string;
  insertedIds: string[];
}

export interface MigrationCheckpoint {
  version: 1;
  runId: string;
  sourceDir: string;
  dryRun: boolean;
  status: 'RUNNING' | 'INTERRUPTED' | 'COMPLETED' | 'ROLLED_BACK';
  startedAt: string;
  updatedAt: string;
  batchSize: number;
  orphanPolicy: OrphanPolicy;
  completedCollections: string[];
  currentCollection: string | null;
  nextOffset: number;
  idMap: Record<string, string>;
  knownIds: Record<string, string[]>;
  uniqueSeen: Record<string, string[]>;
  stats: Record<string, CollectionMigrationStats>;
  rollbackJournal: RollbackJournalEntry[];
  anomalies: AnomalyRecord[];
}

export interface MigrationReport {
  runId: string;
  dryRun: boolean;
  resumedFromCheckpoint: boolean;
  status: 'COMPLETED' | 'INTERRUPTED';
  sourceDir: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  batchSize: number;
  orphanPolicy: OrphanPolicy;
  totalCollectionsDefined: number;
  totalSourceRecords: number;
  totalValidRecords: number;
  totalMigratedRecords: number;
  totalDuplicates: number;
  totalOrphansSkipped: number;
  totalOptionalRefNullified: number;
  totalValidationErrors: number;
  executionOrder: string[];
  collections: CollectionMigrationStats[];
  anomalies: AnomalyRecord[];
  checkpointPath?: string;
}

export interface RunMigrationOptions {
  dataDir: string;
  dryRun?: boolean;
  batchSize?: number;
  orphanPolicy?: OrphanPolicy;
  checkpointPath?: string;
  resume?: boolean;
  targetAdapter?: MigrationTargetAdapter;
  onAfterBatch?: (info: { collection: string; batchIndex: number; offset: number }) => void;
  maxAnomalySamples?: number;
}

export interface RollbackResult {
  runId: string;
  deletedByCollection: Record<string, number>;
  totalDeleted: number;
}

const HEX24_RE = /^[0-9a-f]{24}$/i;
const DEFAULT_ACADEMIC_YEAR = '2026-2027';

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date) && !(value instanceof Types.ObjectId);
}

export function unwrapRefId(value: unknown): string | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'object') {
    const obj = value as Record<string, any>;
    if (obj instanceof Types.ObjectId) return obj.toString().toLowerCase();
    if (obj._id !== undefined) return unwrapRefId(obj._id);
    if (obj.id !== undefined) return unwrapRefId(obj.id);
    return undefined;
  }
  const str = String(value).trim();
  return str.length > 0 ? str : undefined;
}

export function deterministicObjectIdHex(rawId: string): string {
  if (HEX24_RE.test(rawId)) return rawId.toLowerCase();
  return crypto.createHash('sha1').update(`ksrce:${rawId}`).digest('hex').slice(0, 24);
}

function getPathValue(doc: Record<string, any>, dotted: string): unknown {
  const parts = dotted.split('.');
  let cur: any = doc;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[part];
  }
  return cur;
}

function setPathValue(doc: Record<string, any>, dotted: string, val: unknown): void {
  const parts = dotted.split('.');
  let cur: any = doc;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
    cur = cur[key];
  }
  cur[parts[parts.length - 1]] = val;
}

function deletePathValue(doc: Record<string, any>, dotted: string): void {
  const parts = dotted.split('.');
  let cur: any = doc;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur || typeof cur !== 'object') return;
    cur = cur[parts[i]];
  }
  if (cur && typeof cur === 'object') {
    delete cur[parts[parts.length - 1]];
  }
}

function lookupDepartmentForStudent(studentIdRaw: unknown, ctx: TransformContext): string | undefined {
  const sid = ctx.toObjectIdHex(unwrapRefId(studentIdRaw));
  if (!sid) return undefined;
  const student = ctx.recordsByCollection.students?.get(sid);
  return unwrapRefId(student?.department ?? student?.departmentId);
}

function lookupAcademicYearForStudent(studentIdRaw: unknown, ctx: TransformContext): string | undefined {
  const sid = ctx.toObjectIdHex(unwrapRefId(studentIdRaw));
  if (!sid) return undefined;
  const student = ctx.recordsByCollection.students?.get(sid);
  if (typeof student?.academicYear === 'string' && /^\d{4}-\d{4}$/.test(student.academicYear)) {
    return student.academicYear;
  }
  const batchId = ctx.toObjectIdHex(unwrapRefId(student?.batch));
  const batch = batchId ? ctx.recordsByCollection.batches?.get(batchId) : undefined;
  if (batch?.startYear && batch?.endYear) {
    return `${batch.startYear}-${batch.endYear}`;
  }
  return undefined;
}

/**
 * Complete dependency-ordered catalog of all 45 MongoDB models (43 local + 2 Mongo-only).
 * Order guarantees every parent ObjectId target is parsed/indexed before child refs.
 */
export const MIGRATION_PIPELINE: readonly MigrationSpec[] = [
  // ── TIER 0: Root reference catalogs & configuration ───────────────────────
  {
    order: 1, tier: 0, localFile: 'schools.json', localModelName: 'School',
    mongoModelKey: 'School', collectionName: 'schools',
  },
  {
    order: 2, tier: 0, localFile: 'system_settings.json', localModelName: 'SystemSetting',
    mongoModelKey: 'SystemSetting', collectionName: 'system_settings',
    uniqueKeys: [{ name: 'uq_key', fields: ['key'] }],
  },
  {
    order: 3, tier: 0, localFile: 'departments.json', localModelName: 'Department',
    mongoModelKey: 'Department', collectionName: 'departments',
    optionalRefs: [{ path: 'head', targetCollection: 'faculty' }],
    uniqueKeys: [{ name: 'uq_code', fields: ['code'] }],
  },
  {
    order: 4, tier: 0, localFile: 'batches.json', localModelName: 'Batch',
    mongoModelKey: 'Batch', collectionName: 'batches',
    optionalRefs: [{ path: 'department', targetCollection: 'departments' }],
    uniqueKeys: [{ name: 'uq_code', fields: ['code'] }],
  },

  // ── TIER 1: Auth users & user-owned ledgers ───────────────────────────────
  {
    order: 5, tier: 1, localFile: 'users.json', localModelName: 'User',
    mongoModelKey: 'User', collectionName: 'users',
    optionalRefs: [
      { path: 'department', targetCollection: 'departments' },
      { path: 'departmentIds', targetCollection: 'departments', isArray: true },
    ],
    uniqueKeys: [
      { name: 'uq_username', fields: ['username'] },
      { name: 'uq_email', fields: ['email'] },
    ],
  },
  {
    order: 6, tier: 1, localFile: 'token_revocations.json', localModelName: 'TokenRevocation',
    mongoModelKey: 'TokenRevocation', collectionName: 'token_revocations',
    requiredRefs: [{ path: 'userId', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_jtiHash', fields: ['jtiHash'] }],
  },
  {
    order: 7, tier: 1, localFile: 'ai_conversations.json', localModelName: 'AiConversation',
    mongoModelKey: 'AiConversation', collectionName: 'ai_conversations',
    requiredRefs: [{ path: 'user', targetCollection: 'users' }],
  },
  {
    order: 8, tier: 1, localFile: 'mark_entry_permissions.json', localModelName: 'MarkEntryPermission',
    mongoModelKey: 'MarkEntryPermission', collectionName: 'mark_entry_permissions',
    optionalRefs: [{ path: 'updatedBy', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_key', fields: ['key'] }],
  },
  {
    order: 9, tier: 1, localFile: 'academic_year_promotions.json', localModelName: 'AcademicYearPromotion',
    mongoModelKey: 'AcademicYearPromotion', collectionName: 'academic_year_promotions',
    requiredRefs: [{ path: 'confirmedBy', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_academicYear', fields: ['academicYear'] }],
  },

  // ── TIER 2: Institutional role profiles, subjects, classes, placement tasks
  {
    order: 10, tier: 2, localFile: null, localModelName: 'Admin',
    mongoModelKey: 'Admin', collectionName: 'admins', mongoOnly: true,
    requiredRefs: [{ path: 'user', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_user', fields: ['user'] }],
  },
  {
    order: 11, tier: 2, localFile: 'faculties.json', localModelName: 'Faculty',
    mongoModelKey: 'Faculty', collectionName: 'faculty',
    requiredRefs: [
      { path: 'user', targetCollection: 'users' },
      { path: 'department', targetCollection: 'departments' },
    ],
    optionalRefs: [{ path: 'departmentId', targetCollection: 'departments' }],
    uniqueKeys: [
      { name: 'uq_user', fields: ['user'] },
      { name: 'uq_employeeId', fields: ['employeeId'] },
    ],
    enrich: (raw) => ({
      ...raw,
      department: unwrapRefId(raw.department) ?? unwrapRefId(raw.departmentId),
    }),
  },
  {
    order: 12, tier: 2, localFile: 'subjects.json', localModelName: 'Subject',
    mongoModelKey: 'Subject', collectionName: 'subjects',
    requiredRefs: [{ path: 'department', targetCollection: 'departments' }],
    optionalRefs: [
      { path: 'departments', targetCollection: 'departments', isArray: true },
      { path: 'assignedFaculty', targetCollection: 'faculty', isArray: true },
      { path: 'createdBy', targetCollection: 'users' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_subject_scope', fields: ['code', 'department', 'semester', 'academicYear'] }],
  },
  {
    order: 13, tier: 2, localFile: 'class_records.json', localModelName: 'ClassRecord',
    mongoModelKey: 'ClassSection', collectionName: 'class_sections',
    requiredRefs: [{ path: 'department', targetCollection: 'departments' }],
    optionalRefs: [
      { path: 'batch', targetCollection: 'batches' },
      { path: 'classAdvisor', targetCollection: 'faculty' },
      { path: 'classAdvisors', targetCollection: 'faculty', isArray: true },
      { path: 'createdBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_class_section', fields: ['department', 'academicYear', 'yearOfStudy', 'section'] }],
  },
  {
    order: 14, tier: 2, localFile: 'students.json', localModelName: 'Student',
    mongoModelKey: 'Student', collectionName: 'students',
    requiredRefs: [
      { path: 'user', targetCollection: 'users' },
      { path: 'department', targetCollection: 'departments' },
    ],
    optionalRefs: [
      { path: 'departmentId', targetCollection: 'departments' },
      { path: 'batch', targetCollection: 'batches' },
      { path: 'classSection', targetCollection: 'class_sections' },
      { path: 'school.tenthSchoolId', targetCollection: 'schools' },
      { path: 'school.twelfthSchoolId', targetCollection: 'schools' },
    ],
    uniqueKeys: [
      { name: 'uq_registerNumber', fields: ['registerNumber'] },
      { name: 'uq_user', fields: ['user'] },
    ],
    enrich: (raw) => ({
      ...raw,
      department: unwrapRefId(raw.department) ?? unwrapRefId(raw.departmentId),
    }),
  },
  {
    order: 15, tier: 2, localFile: 'placement_readiness_tasks.json', localModelName: 'PlacementReadinessTask',
    mongoModelKey: 'PlacementReadinessTask', collectionName: 'placement_readiness_tasks',
    optionalRefs: [
      { path: 'department', targetCollection: 'departments' },
      { path: 'archivedBy', targetCollection: 'users' },
      { path: 'createdBy', targetCollection: 'users' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      {
        name: 'uq_active_task',
        fields: ['normalizedTitle', 'academicYear', 'departmentScope', 'departmentCode'],
        partialStatus: { field: 'isArchived', value: false },
      },
    ],
  },

  // ── TIER 3: Primary student, mentor, academic, storage & workflow ledgers ─
  {
    order: 16, tier: 3, localFile: 'uploaded_files.json', localModelName: 'UploadedFileMetadata',
    mongoModelKey: 'UploadedFile', collectionName: 'uploaded_files',
    optionalRefs: [{ path: 'uploadedBy', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_storage_provider_key', fields: ['storageProvider', 'storageKey'] }],
  },
  {
    order: 17, tier: 3, localFile: 'mentor_assignments.json', localModelName: 'MentorAssignment',
    mongoModelKey: 'MentorAssignment', collectionName: 'mentor_assignments',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'mentor', targetCollection: 'faculty' },
      { path: 'department', targetCollection: 'departments' },
    ],
    optionalRefs: [
      { path: 'departmentId', targetCollection: 'departments' },
      { path: 'classSection', targetCollection: 'class_sections' },
      { path: 'batch', targetCollection: 'batches' },
      { path: 'assignedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      {
        name: 'uq_active_assignment',
        fields: ['student', 'academicYear'],
        partialStatus: { field: 'status', value: 'ACTIVE' },
      },
    ],
    enrich: (raw, ctx) => ({
      ...raw,
      department:
        unwrapRefId(raw.department) ??
        unwrapRefId(raw.departmentId) ??
        lookupDepartmentForStudent(raw.student, ctx),
    }),
  },
  {
    order: 18, tier: 3, localFile: 'snh_mentor_assignments.json', localModelName: 'SnhMentorAssignment',
    mongoModelKey: 'SnhMentorAssignment', collectionName: 'snh_mentor_assignments',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'mentor', targetCollection: 'faculty' },
      { path: 'studentDepartment', targetCollection: 'departments' },
      { path: 'mentorDepartment', targetCollection: 'departments' },
      { path: 'assignedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      {
        name: 'uq_active_snh_student',
        fields: ['student'],
        partialStatus: { field: 'status', value: 'ACTIVE' },
      },
    ],
  },
  {
    order: 19, tier: 3, localFile: 'counselling_records.json', localModelName: 'CounsellingRecord',
    mongoModelKey: 'CounsellingRecord', collectionName: 'counselling_records',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'mentor', targetCollection: 'faculty' },
      { path: 'department', targetCollection: 'departments' },
    ],
    optionalRefs: [
      { path: 'assignment', targetCollection: 'mentor_assignments' },
      { path: 'createdBy', targetCollection: 'users' },
    ],
    enrich: (raw, ctx) => ({
      ...raw,
      department:
        unwrapRefId(raw.department) ??
        unwrapRefId(raw.departmentId) ??
        lookupDepartmentForStudent(raw.student ?? raw.studentId, ctx),
    }),
  },
  {
    order: 20, tier: 3, localFile: 'academic_records.json', localModelName: 'AcademicRecord',
    mongoModelKey: 'AcademicRecord', collectionName: 'academic_records',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'department', targetCollection: 'departments' },
      { path: 'classSection', targetCollection: 'class_sections' },
      { path: 'recordedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_student_semester', fields: ['student', 'semesterNumber'] }],
    enrich: (raw, ctx) => ({
      ...raw,
      academicYear:
        (typeof raw.academicYear === 'string' && /^\d{4}-\d{4}$/.test(raw.academicYear)
          ? raw.academicYear
          : undefined) ??
        lookupAcademicYearForStudent(raw.student, ctx) ??
        DEFAULT_ACADEMIC_YEAR,
    }),
  },
  {
    order: 21, tier: 3, localFile: 'monthly_attendances.json', localModelName: 'MonthlyAttendance',
    mongoModelKey: 'MonthlyAttendanceRecord', collectionName: 'monthly_attendance_records',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'department', targetCollection: 'departments' },
      { path: 'uploadedBy', targetCollection: 'users' },
    ],
    optionalRefs: [{ path: 'batch', targetCollection: 'batches' }],
    uniqueKeys: [{ name: 'uq_student_month', fields: ['student', 'month'] }],
  },
  {
    order: 22, tier: 3, localFile: null, localModelName: 'AttendanceRecord',
    mongoModelKey: 'AttendanceRecord', collectionName: 'attendance_records', mongoOnly: true,
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'classSection', targetCollection: 'class_sections' },
      { path: 'subject', targetCollection: 'subjects' },
    ],
    optionalRefs: [{ path: 'markedBy', targetCollection: 'users' }],
    uniqueKeys: [{ name: 'uq_student_subject_date', fields: ['student', 'subject', 'attendanceDate'] }],
  },
  {
    order: 23, tier: 3, localFile: 'internal_marks.json', localModelName: 'InternalMark',
    mongoModelKey: 'InternalMark', collectionName: 'internal_marks',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'subject', targetCollection: 'subjects' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_student_sem_subject', fields: ['student', 'semesterNumber', 'subjectCode'] }],
  },
  {
    order: 24, tier: 3, localFile: 'mark_update_requests.json', localModelName: 'MarkUpdateRequest',
    mongoModelKey: 'MarkUpdateRequest', collectionName: 'mark_update_requests',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'requestedBy', targetCollection: 'users' },
    ],
    optionalRefs: [
      { path: 'approvedBy', targetCollection: 'users' },
      { path: 'rejectedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 25, tier: 3, localFile: 'early_warning_follow_ups.json', localModelName: 'EarlyWarningFollowUp',
    mongoModelKey: 'EarlyWarningFollowUp', collectionName: 'early_warning_follow_ups',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      { name: 'uq_alertKey', fields: ['alertKey'] },
      { name: 'uq_student_warning', fields: ['student', 'warningType', 'subjectCode', 'assessmentPeriod'] },
    ],
  },
  {
    order: 26, tier: 3, localFile: 'student_documents.json', localModelName: 'StudentDocument',
    mongoModelKey: 'StudentDocument', collectionName: 'student_documents',
    requiredRefs: [{ path: 'studentId', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'uploadedFile', targetCollection: 'uploaded_files' },
      { path: 'departmentId', targetCollection: 'departments' },
      { path: 'uploadedBy', targetCollection: 'users' },
      { path: 'rejectedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 27, tier: 3, localFile: 'student_progress.json', localModelName: 'StudentProgress',
    mongoModelKey: 'StudentProgress', collectionName: 'student_progress',
    requiredRefs: [{ path: 'studentId', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'uploadedFile', targetCollection: 'uploaded_files' },
      { path: 'reviewedBy', targetCollection: 'faculty' },
    ],
  },
  {
    order: 28, tier: 3, localFile: 'monthly_progresses.json', localModelName: 'MonthlyProgress',
    mongoModelKey: 'MonthlyProgress', collectionName: 'monthly_progresses',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'mentor', targetCollection: 'faculty' },
    ],
    optionalRefs: [{ path: 'departmentId', targetCollection: 'departments' }],
  },
  {
    order: 29, tier: 3, localFile: 'saturday_meetings.json', localModelName: 'SaturdayMeeting',
    mongoModelKey: 'SaturdayMeeting', collectionName: 'saturday_meetings',
    requiredRefs: [{ path: 'mentor', targetCollection: 'faculty' }],
    optionalRefs: [
      { path: 'presentStudentIds', targetCollection: 'students', isArray: true },
      { path: 'absentStudentIds', targetCollection: 'students', isArray: true },
    ],
    uniqueKeys: [{ name: 'uq_mentor_date', fields: ['mentor', 'meetingDate'] }],
  },
  {
    order: 30, tier: 3, localFile: 'meetings.json', localModelName: 'Meeting',
    mongoModelKey: 'Meeting', collectionName: 'meetings',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'mentor', targetCollection: 'faculty' },
    ],
    optionalRefs: [
      { path: 'departmentId', targetCollection: 'departments' },
      { path: 'saturdayMeeting', targetCollection: 'saturday_meetings' },
    ],
  },
  {
    order: 31, tier: 3, localFile: 'placements.json', localModelName: 'Placement',
    mongoModelKey: 'Placement', collectionName: 'placements',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'department', targetCollection: 'departments' },
    ],
    optionalRefs: [
      { path: 'mentor', targetCollection: 'faculty' },
      { path: 'createdBy', targetCollection: 'users' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_student', fields: ['student'] }],
  },
  {
    order: 32, tier: 3, localFile: 'placement_preparations.json', localModelName: 'PlacementPreparation',
    mongoModelKey: 'PlacementPreparation', collectionName: 'placement_preparations',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'department', targetCollection: 'departments' },
      { path: 'createdBy', targetCollection: 'users' },
    ],
    uniqueKeys: [{ name: 'uq_student', fields: ['student'] }],
  },
  {
    order: 33, tier: 3, localFile: 'placement_readiness_completions.json', localModelName: 'PlacementReadinessCompletion',
    mongoModelKey: 'PlacementReadinessCompletion', collectionName: 'placement_readiness_completions',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'task', targetCollection: 'placement_readiness_tasks' },
    ],
    optionalRefs: [
      { path: 'verifiedBy', targetCollection: 'users' },
      { path: 'rejectedBy', targetCollection: 'users' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      { name: 'uq_studentTaskKey', fields: ['studentTaskKey'] },
      { name: 'uq_student_task', fields: ['student', 'task'] },
    ],
  },
  {
    order: 34, tier: 3, localFile: 'mentor_action_items.json', localModelName: 'MentorActionItem',
    mongoModelKey: 'MentorActionItem', collectionName: 'mentor_action_items',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'createdBy', targetCollection: 'users' },
    ],
    optionalRefs: [
      { path: 'counsellingRecord', targetCollection: 'counselling_records' },
      { path: 'completedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 35, tier: 3, localFile: 'student_goals.json', localModelName: 'StudentGoal',
    mongoModelKey: 'StudentGoal', collectionName: 'student_goals',
    requiredRefs: [
      { path: 'student', targetCollection: 'students' },
      { path: 'createdBy', targetCollection: 'users' },
    ],
    optionalRefs: [{ path: 'completedBy', targetCollection: 'users' }],
  },
  {
    order: 36, tier: 3, localFile: 'student_edit_requests.json', localModelName: 'StudentEditRequest',
    mongoModelKey: 'StudentEditRequest', collectionName: 'student_edit_requests',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'requestedFields.department', targetCollection: 'departments' },
      { path: 'requestedFields.batch', targetCollection: 'batches' },
      { path: 'currentValues.department', targetCollection: 'departments' },
      { path: 'currentValues.batch', targetCollection: 'batches' },
      { path: 'reviewedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 37, tier: 3, localFile: 'announcements.json', localModelName: 'Announcement',
    mongoModelKey: 'Announcement', collectionName: 'announcements',
    requiredRefs: [{ path: 'publishedBy', targetCollection: 'users' }],
    optionalRefs: [
      { path: 'departments', targetCollection: 'departments', isArray: true },
      { path: 'attachments', targetCollection: 'uploaded_files', isArray: true },
    ],
  },
  {
    order: 38, tier: 3, localFile: 'notifications.json', localModelName: 'Notification',
    mongoModelKey: 'Notification', collectionName: 'notifications',
    requiredRefs: [{ path: 'recipient', targetCollection: 'users' }],
    optionalRefs: [{ path: 'department', targetCollection: 'departments' }],
  },
  {
    order: 39, tier: 3, localFile: 'password_reset_requests.json', localModelName: 'PasswordResetRequest',
    mongoModelKey: 'PasswordResetRequest', collectionName: 'password_reset_requests',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'studentUser', targetCollection: 'users' },
      { path: 'processedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      {
        name: 'uq_pending_reset_per_student',
        fields: ['student'],
        partialStatus: { field: 'status', value: 'PENDING' },
      },
    ],
  },
  {
    order: 40, tier: 3, localFile: 'audit_logs.json', localModelName: 'AuditLog',
    mongoModelKey: 'AuditLog', collectionName: 'audit_logs',
    optionalRefs: [
      { path: 'actor', targetCollection: 'users' },
      { path: 'targetUser', targetCollection: 'users' },
    ],
  },

  // ── TIER 4: Downstream cross-referenced ledgers ───────────────────────────
  {
    order: 41, tier: 4, localFile: 'academic_edit_requests.json', localModelName: 'AcademicEditRequest',
    mongoModelKey: 'AcademicEditRequest', collectionName: 'academic_edit_requests',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'supportingDocument', targetCollection: 'student_documents' },
      { path: 'approvedBy', targetCollection: 'users' },
      { path: 'rejectedBy', targetCollection: 'users' },
    ],
    uniqueKeys: [
      {
        name: 'uq_pending_academic_edit',
        fields: ['student', 'semesterNumber'],
        partialStatus: { field: 'status', value: 'PENDING' },
      },
    ],
  },
  {
    order: 42, tier: 4, localFile: 'mentoring_evidences.json', localModelName: 'MentoringEvidence',
    mongoModelKey: 'MentoringEvidence', collectionName: 'mentoring_evidences',
    optionalRefs: [
      { path: 'uploadedBy', targetCollection: 'faculty' },
      { path: 'meetingId', targetCollection: 'meetings' },
      { path: 'saturdayMeetingId', targetCollection: 'saturday_meetings' },
      { path: 'uploadedFile', targetCollection: 'uploaded_files' },
    ],
    uniqueKeys: [{ name: 'uq_evidenceId', fields: ['evidenceId'] }],
  },
  {
    order: 43, tier: 4, localFile: 'certificates.json', localModelName: 'Certificate',
    mongoModelKey: 'Certificate', collectionName: 'certificates',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'document', targetCollection: 'uploaded_files' },
      { path: 'verifiedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 44, tier: 4, localFile: 'achievements.json', localModelName: 'Achievement',
    mongoModelKey: 'Achievement', collectionName: 'achievements',
    requiredRefs: [{ path: 'student', targetCollection: 'students' }],
    optionalRefs: [
      { path: 'department', targetCollection: 'departments' },
      { path: 'documentId', targetCollection: 'student_documents' },
      { path: 'meetingId', targetCollection: 'saturday_meetings' },
      { path: 'evidence', targetCollection: 'uploaded_files', isArray: true },
      { path: 'verifiedBy', targetCollection: 'users' },
      { path: 'createdBy', targetCollection: 'users' },
      { path: 'updatedBy', targetCollection: 'users' },
    ],
  },
  {
    order: 45, tier: 4, localFile: 'password_reset_history.json', localModelName: 'PasswordResetHistory',
    mongoModelKey: 'PasswordResetHistory', collectionName: 'password_reset_history',
    requiredRefs: [
      { path: 'request', targetCollection: 'password_reset_requests' },
      { path: 'student', targetCollection: 'students' },
      { path: 'actor', targetCollection: 'users' },
    ],
    optionalRefs: [{ path: 'processedBy', targetCollection: 'users' }],
  },
] as const;

export function verifyDependencyOrder(specs: readonly MigrationSpec[] = MIGRATION_PIPELINE): string[] {
  const seenPosition = new Map<string, number>();
  specs.forEach((s, idx) => seenPosition.set(s.collectionName, idx));

  const violations: string[] = [];
  for (const spec of specs) {
    const selfPos = seenPosition.get(spec.collectionName)!;
    for (const ref of spec.requiredRefs ?? []) {
      const targetPos = seenPosition.get(ref.targetCollection);
      if (targetPos === undefined) {
        violations.push(`${spec.collectionName}.${ref.path} references unknown collection ${ref.targetCollection}`);
      } else if (targetPos >= selfPos) {
        violations.push(`${spec.collectionName} (order ${spec.order}) depends on ${ref.targetCollection} (later order ${specs[targetPos].order})`);
      }
    }
  }
  return violations;
}

function readJsonCollectionSafe(filePath: string): { rows: any[]; error?: string } {
  if (!fs.existsSync(filePath)) return { rows: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed)) {
      return { rows: [], error: `Expected top-level JSON array in ${path.basename(filePath)}` };
    }
    return { rows: parsed };
  } catch (err: any) {
    return { rows: [], error: err?.message || String(err) };
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function normalizeObjectIds(doc: Record<string, any>, schema: mongoose.Schema<any>, ctx: TransformContext): void {
  for (const [key, schemaTypeUntyped] of Object.entries(schema.paths)) {
    if (key === '__v') continue;
    const st: any = schemaTypeUntyped;
    const instance = st.instance;
    const val = getPathValue(doc, key);
    if (val === undefined || val === null || val === '') continue;

    if (instance === 'ObjectId' || st.options?.type === Types.ObjectId) {
      const raw = unwrapRefId(val);
      const hex = raw ? ctx.toObjectIdHex(raw) : undefined;
      if (hex && HEX24_RE.test(hex)) {
        setPathValue(doc, key, new Types.ObjectId(hex));
      }
    } else if (instance === 'Array' && st.caster?.instance === 'ObjectId' && Array.isArray(val)) {
      const converted = val
        .map((item) => {
          const raw = unwrapRefId(item);
          const hex = raw ? ctx.toObjectIdHex(raw) : undefined;
          return hex && HEX24_RE.test(hex) ? new Types.ObjectId(hex) : item;
        });
      setPathValue(doc, key, converted);
    } else if (st.schema && isPlainObject(val) && instance !== 'Array') {
      // Recurse into single nested subdocuments (e.g. student.school.tenthSchoolId)
      normalizeObjectIds(val as Record<string, any>, st.schema as mongoose.Schema<any>, ctx);
    } else if (st.schema && Array.isArray(val) && instance === 'Array') {
      // Recurse into document arrays
      for (const item of val) {
        if (isPlainObject(item)) {
          normalizeObjectIds(item as Record<string, any>, st.schema as mongoose.Schema<any>, ctx);
        }
      }
    }
  }
}

function serializeForTarget(doc: mongoose.Document): Record<string, any> {
  return doc.toObject({ depopulate: true, versionKey: false });
}

function compositeUniqueKey(doc: Record<string, any>, fields: string[]): string | null {
  const parts: string[] = [];
  for (const f of fields) {
    const val = getPathValue(doc, f);
    if (val === undefined || val === null || val === '') return null;
    parts.push(val instanceof Types.ObjectId ? val.toString() : String(val).trim().toLowerCase());
  }
  return parts.join('|');
}

export async function runOfflineMigration(options: RunMigrationOptions): Promise<MigrationReport> {
  const startedAt = new Date();
  const dryRun = options.dryRun !== false;
  const batchSize = Math.max(1, Math.min(5000, Number(options.batchSize || 250)));
  const orphanPolicy: OrphanPolicy = options.orphanPolicy || 'skip';
  const maxAnomalies = options.maxAnomalySamples ?? 250;

  if (!dryRun && !options.targetAdapter) {
    throw new Error('Execution mode (`dryRun: false`) requires an explicit MigrationTargetAdapter (offline/staging). Direct live DB connection is disabled.');
  }

  const orderViolations = verifyDependencyOrder(MIGRATION_PIPELINE);
  if (orderViolations.length > 0) {
    throw new Error(`Dependency order violation: ${orderViolations.join('; ')}`);
  }

  let checkpoint: MigrationCheckpoint | null = null;
  let resumed = false;
  if (options.resume && options.checkpointPath && fs.existsSync(options.checkpointPath)) {
    checkpoint = JSON.parse(fs.readFileSync(options.checkpointPath, 'utf8')) as MigrationCheckpoint;
    resumed = true;
  }

  const runId = checkpoint?.runId ?? `mig-${startedAt.toISOString().replace(/[:.]/g, '-')}`;
  const idMap: Record<string, string> = checkpoint?.idMap ? { ...checkpoint.idMap } : {};
  const knownIds: Record<string, Set<string>> = {};
  for (const [k, list] of Object.entries(checkpoint?.knownIds || {})) {
    knownIds[k] = new Set(list);
  }
  const uniqueSeen: Record<string, Set<string>> = {};
  for (const [k, list] of Object.entries(checkpoint?.uniqueSeen || {})) {
    uniqueSeen[k] = new Set(list);
  }
  const statsMap: Record<string, CollectionMigrationStats> = checkpoint?.stats ? { ...checkpoint.stats } : {};
  const rollbackJournal: RollbackJournalEntry[] = checkpoint?.rollbackJournal ? [...checkpoint.rollbackJournal] : [];
  const anomalies: AnomalyRecord[] = checkpoint?.anomalies ? [...checkpoint.anomalies] : [];
  const completedSet = new Set<string>(checkpoint?.completedCollections || []);
  let lastCollection: string | null = checkpoint?.currentCollection ?? null;
  let lastNextOffset: number = checkpoint?.nextOffset ?? 0;

  const recordsByCollection: Record<string, Map<string, Record<string, any>>> = {};
  const ctx: TransformContext = {
    idMap,
    knownIds,
    recordsByCollection,
    toObjectIdHex: (rawId: unknown): string | undefined => {
      const unwrapped = unwrapRefId(rawId);
      if (!unwrapped) return undefined;
      if (idMap[unwrapped]) return idMap[unwrapped];
      const converted = deterministicObjectIdHex(unwrapped);
      idMap[unwrapped] = converted;
      return converted;
    },
  };

  // Preload lightweight parent lookup maps needed when resuming mid-pipeline
  for (const preloadFile of [
    ['departments', 'departments.json'],
    ['batches', 'batches.json'],
    ['students', 'students.json'],
  ] as const) {
    const { rows } = readJsonCollectionSafe(path.join(options.dataDir, preloadFile[1]));
    const recMap = new Map<string, Record<string, any>>();
    for (const r of rows) {
      const hex = ctx.toObjectIdHex(r?._id);
      if (hex) recMap.set(hex, r);
    }
    recordsByCollection[preloadFile[0]] = recMap;
  }

  const pushAnomaly = (item: AnomalyRecord) => {
    if (anomalies.length < maxAnomalies) anomalies.push(item);
  };

  const persistCheckpoint = (status: MigrationCheckpoint['status'], currentCollection: string | null, nextOffset: number) => {
    lastCollection = currentCollection;
    lastNextOffset = nextOffset;
    if (!options.checkpointPath) return;
    const knownSnapshot: Record<string, string[]> = {};
    for (const [col, set] of Object.entries(knownIds)) knownSnapshot[col] = [...set];
    const uniqueSnapshot: Record<string, string[]> = {};
    for (const [col, set] of Object.entries(uniqueSeen)) uniqueSnapshot[col] = [...set];

    const payload: MigrationCheckpoint = {
      version: 1,
      runId,
      sourceDir: options.dataDir,
      dryRun,
      status,
      startedAt: checkpoint?.startedAt ?? startedAt.toISOString(),
      updatedAt: new Date().toISOString(),
      batchSize,
      orphanPolicy,
      completedCollections: [...completedSet],
      currentCollection,
      nextOffset,
      idMap,
      knownIds: knownSnapshot,
      uniqueSeen: uniqueSnapshot,
      stats: statsMap,
      rollbackJournal,
      anomalies,
    };
    writeJsonAtomic(options.checkpointPath, payload);
  };

  try {
    for (const spec of MIGRATION_PIPELINE) {
      if (completedSet.has(spec.collectionName)) {
        if (!knownIds[spec.collectionName]) knownIds[spec.collectionName] = new Set();
        continue;
      }

      if (!knownIds[spec.collectionName]) knownIds[spec.collectionName] = new Set();
      if (!recordsByCollection[spec.collectionName]) recordsByCollection[spec.collectionName] = new Map();

      const stats: CollectionMigrationStats = statsMap[spec.collectionName] ?? {
        collection: spec.collectionName,
        localFile: spec.localFile,
        tier: spec.tier,
        sourceCount: 0,
        validCount: 0,
        migratedCount: 0,
        skippedDuplicates: 0,
        skippedOrphans: 0,
        optionalRefNullifications: 0,
        validationErrors: 0,
        batchesProcessed: 0,
      };
      statsMap[spec.collectionName] = stats;

      if (!spec.localFile || spec.mongoOnly) {
        completedSet.add(spec.collectionName);
        persistCheckpoint('RUNNING', null, 0);
        continue;
      }

      const filePath = path.join(options.dataDir, spec.localFile);
      const { rows, error } = readJsonCollectionSafe(filePath);
      if (error) {
        pushAnomaly({
          collection: spec.collectionName,
          recordId: '(file)',
          kind: 'INVALID_JSON',
          detail: error,
        });
        completedSet.add(spec.collectionName);
        persistCheckpoint('RUNNING', null, 0);
        continue;
      }

      stats.sourceCount = rows.length;
      const startOffset =
        resumed && checkpoint?.currentCollection === spec.collectionName ? checkpoint.nextOffset : 0;

      const model = mongoModels[spec.mongoModelKey] as Model<any>;
      const mappingRule = getMongoMapping(spec.localModelName)?.fields;

      for (let offset = startOffset; offset < rows.length; offset += batchSize) {
        const batch = rows.slice(offset, offset + batchSize);
        const readyDocs: Array<Record<string, any>> = [];

        for (let idx = 0; idx < batch.length; idx++) {
          const raw = batch[idx];
          if (!raw || typeof raw !== 'object') {
            stats.validationErrors++;
            pushAnomaly({
              collection: spec.collectionName,
              recordId: String(offset + idx),
              kind: 'INVALID_JSON',
              detail: 'Row is not an object',
            });
            continue;
          }

          const rawId = unwrapRefId(raw._id) ?? `${spec.collectionName}:${offset + idx}`;
          const targetIdHex = ctx.toObjectIdHex(rawId)!;
          if (knownIds[spec.collectionName].has(targetIdHex)) {
            stats.skippedDuplicates++;
            pushAnomaly({
              collection: spec.collectionName,
              recordId: rawId,
              kind: 'DUPLICATE_ID',
              detail: `Duplicate _id "${targetIdHex}" in ${spec.collectionName}`,
            });
            continue;
          }

          const enriched = spec.enrich ? spec.enrich({ ...raw }, ctx) : { ...raw };
          let mapped = mappingRule ? mapDocument(enriched, mappingRule, 'toMongo') : enriched;
          mapped._id = targetIdHex;

          // Normalize ObjectId fields & populated object refs according to schema
          normalizeObjectIds(mapped, model.schema, ctx);

          // 1) Check required foreign keys against already migrated/known ID sets
          let orphanFailure: string | null = null;
          for (const ref of spec.requiredRefs ?? []) {
            const targetSet = knownIds[ref.targetCollection] ?? new Set<string>();
            const val = getPathValue(mapped, ref.path);
            if (ref.isArray) {
              const list = Array.isArray(val) ? val : [];
              const missing = list
                .map((x) => ctx.toObjectIdHex(x))
                .find((id) => id && !targetSet.has(id));
              if (missing) {
                orphanFailure = `${ref.path} -> ${ref.targetCollection}:${missing}`;
                break;
              }
            } else {
              const hex = ctx.toObjectIdHex(val);
              if (!hex || !targetSet.has(hex)) {
                orphanFailure = `${ref.path} -> ${ref.targetCollection}:${hex ?? '(missing)'}`;
                break;
              }
            }
          }

          if (orphanFailure) {
            stats.skippedOrphans++;
            pushAnomaly({
              collection: spec.collectionName,
              recordId: rawId,
              kind: 'ORPHAN_REQUIRED_REF',
              detail: orphanFailure,
              quarantined: orphanPolicy === 'quarantine' ? raw : undefined,
            });
            continue;
          }

          // 2) Sanitize dangling optional refs without dropping valid parent data
          for (const ref of spec.optionalRefs ?? []) {
            const targetSet = knownIds[ref.targetCollection] ?? new Set<string>();
            const val = getPathValue(mapped, ref.path);
            if (val === undefined || val === null) continue;
            if (ref.isArray && Array.isArray(val)) {
              const filtered = val.filter((item) => {
                const hex = ctx.toObjectIdHex(item);
                return hex ? targetSet.has(hex) : false;
              });
              if (filtered.length !== val.length) {
                stats.optionalRefNullifications++;
                pushAnomaly({
                  collection: spec.collectionName,
                  recordId: rawId,
                  kind: 'ORPHAN_OPTIONAL_REF',
                  detail: `Removed ${val.length - filtered.length} dangling ref(s) in ${ref.path} -> ${ref.targetCollection}`,
                });
                setPathValue(mapped, ref.path, filtered);
              }
            } else {
              const hex = ctx.toObjectIdHex(val);
              if (hex && !targetSet.has(hex)) {
                stats.optionalRefNullifications++;
                pushAnomaly({
                  collection: spec.collectionName,
                  recordId: rawId,
                  kind: 'ORPHAN_OPTIONAL_REF',
                  detail: `Cleared missing optional ref ${ref.path} -> ${ref.targetCollection}:${hex}`,
                });
                deletePathValue(mapped, ref.path);
              }
            }
          }

          // 3) Check composite / business unique constraints before writing
          let duplicateKeyFailure: string | null = null;
          for (const uq of spec.uniqueKeys ?? []) {
            if (uq.partialStatus) {
              const actual = getPathValue(mapped, uq.partialStatus.field);
              if (actual !== uq.partialStatus.value) continue;
            }
            const keyStr = compositeUniqueKey(mapped, uq.fields);
            if (!keyStr) continue;
            const seenKeyName = `${spec.collectionName}:${uq.name}`;
            if (!uniqueSeen[seenKeyName]) uniqueSeen[seenKeyName] = new Set();
            if (uniqueSeen[seenKeyName].has(keyStr)) {
              duplicateKeyFailure = `${uq.name} (${uq.fields.join(',')}=${keyStr})`;
              break;
            }
          }

          if (duplicateKeyFailure) {
            stats.skippedDuplicates++;
            pushAnomaly({
              collection: spec.collectionName,
              recordId: rawId,
              kind: 'DUPLICATE_KEY',
              detail: duplicateKeyFailure,
            });
            continue;
          }

          // 4) Run real Mongoose schema validation offline
          const doc = new model(mapped);
          try {
            await doc.validate();
          } catch (valErr: any) {
            stats.validationErrors++;
            pushAnomaly({
              collection: spec.collectionName,
              recordId: rawId,
              kind: 'VALIDATION_ERROR',
              detail: valErr?.message || String(valErr),
            });
            continue;
          }

          // Record unique keys and valid _id only after validation succeeds
          for (const uq of spec.uniqueKeys ?? []) {
            if (uq.partialStatus) {
              const actual = getPathValue(mapped, uq.partialStatus.field);
              if (actual !== uq.partialStatus.value) continue;
            }
            const keyStr = compositeUniqueKey(mapped, uq.fields);
            if (!keyStr) continue;
            const seenKeyName = `${spec.collectionName}:${uq.name}`;
            if (!uniqueSeen[seenKeyName]) uniqueSeen[seenKeyName] = new Set();
            uniqueSeen[seenKeyName].add(keyStr);
          }

          knownIds[spec.collectionName].add(targetIdHex);
          recordsByCollection[spec.collectionName].set(targetIdHex, mapped);
          readyDocs.push(serializeForTarget(doc));
          stats.validCount++;
        }

        if (!dryRun && options.targetAdapter && readyDocs.length > 0) {
          const inserted = await options.targetAdapter.insertBatch(spec.collectionName, readyDocs);
          rollbackJournal.push({
            collection: spec.collectionName,
            insertedIds: inserted.insertedIds,
          });
          stats.migratedCount += inserted.insertedIds.length;
        }

        stats.batchesProcessed++;
        const nextOffset = offset + batch.length;
        persistCheckpoint('RUNNING', spec.collectionName, nextOffset);

        if (options.onAfterBatch) {
          options.onAfterBatch({
            collection: spec.collectionName,
            batchIndex: stats.batchesProcessed,
            offset: nextOffset,
          });
        }
      }

      completedSet.add(spec.collectionName);
      persistCheckpoint('RUNNING', null, 0);
    }

    persistCheckpoint('COMPLETED', null, 0);
  } catch (err) {
    persistCheckpoint('INTERRUPTED', lastCollection, lastNextOffset);
    throw err;
  }

  const finishedAt = new Date();
  const collections = MIGRATION_PIPELINE.map(
    (s) =>
      statsMap[s.collectionName] ?? {
        collection: s.collectionName,
        localFile: s.localFile,
        tier: s.tier,
        sourceCount: 0,
        validCount: 0,
        migratedCount: 0,
        skippedDuplicates: 0,
        skippedOrphans: 0,
        optionalRefNullifications: 0,
        validationErrors: 0,
        batchesProcessed: 0,
      }
  );

  return {
    runId,
    dryRun,
    resumedFromCheckpoint: resumed,
    status: 'COMPLETED',
    sourceDir: options.dataDir,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    batchSize,
    orphanPolicy,
    totalCollectionsDefined: MIGRATION_PIPELINE.length,
    totalSourceRecords: collections.reduce((a, c) => a + c.sourceCount, 0),
    totalValidRecords: collections.reduce((a, c) => a + c.validCount, 0),
    totalMigratedRecords: collections.reduce((a, c) => a + c.migratedCount, 0),
    totalDuplicates: collections.reduce((a, c) => a + c.skippedDuplicates, 0),
    totalOrphansSkipped: collections.reduce((a, c) => a + c.skippedOrphans, 0),
    totalOptionalRefNullified: collections.reduce((a, c) => a + c.optionalRefNullifications, 0),
    totalValidationErrors: collections.reduce((a, c) => a + c.validationErrors, 0),
    executionOrder: MIGRATION_PIPELINE.map((s) => `${s.order}. ${s.collectionName} (tier ${s.tier})`),
    collections,
    anomalies,
    checkpointPath: options.checkpointPath,
  };
}

export async function rollbackMigration(
  adapter: MigrationTargetAdapter,
  checkpointPath: string
): Promise<RollbackResult> {
  if (!fs.existsSync(checkpointPath)) {
    throw new Error(`Checkpoint not found for rollback: ${checkpointPath}`);
  }
  const cp = JSON.parse(fs.readFileSync(checkpointPath, 'utf8')) as MigrationCheckpoint;
  const deletedByCollection: Record<string, number> = {};
  let totalDeleted = 0;

  for (let i = cp.rollbackJournal.length - 1; i >= 0; i--) {
    const entry = cp.rollbackJournal[i];
    if (!entry.insertedIds.length) continue;
    const res = await adapter.deleteByIds(entry.collection, entry.insertedIds);
    deletedByCollection[entry.collection] = (deletedByCollection[entry.collection] || 0) + res.deletedCount;
    totalDeleted += res.deletedCount;
  }

  cp.status = 'ROLLED_BACK';
  cp.updatedAt = new Date().toISOString();
  writeJsonAtomic(checkpointPath, cp);

  return { runId: cp.runId, deletedByCollection, totalDeleted };
}

export function formatMigrationReportMarkdown(report: MigrationReport): string {
  const lines: string[] = [
    `# MongoDB Migration ${report.dryRun ? 'Dry-Run' : 'Execution'} Report`,
    '',
    `- **Run ID:** \`${report.runId}\``,
    `- **Mode:** \`${report.dryRun ? 'DRY_RUN (no target writes)' : 'TARGET_EXECUTION'}\``,
    `- **Resumed:** \`${report.resumedFromCheckpoint}\``,
    `- **Source Directory:** \`${report.sourceDir}\``,
    `- **Duration:** ${report.durationMs} ms (batch size ${report.batchSize}, orphan policy \`${report.orphanPolicy}\`)`,
    `- **Collections Covered:** ${report.totalCollectionsDefined}`,
    `- **Totals:** source=${report.totalSourceRecords}, valid=${report.totalValidRecords}, migrated=${report.totalMigratedRecords}, duplicates=${report.totalDuplicates}, orphanSkips=${report.totalOrphansSkipped}, optionalRefsCleared=${report.totalOptionalRefNullified}, validationErrors=${report.totalValidationErrors}`,
    '',
    '## Per-Collection Breakdown',
    '',
    '| Tier | Collection | Source File | Source | Valid | Migrated | Duplicates | Orphan Skips | Opt Refs Cleared | Validation Errs |',
    '|---:|---|---|---:|---:|---:|---:|---:|---:|---:|',
  ];

  for (const c of report.collections) {
    lines.push(
      `| ${c.tier} | \`${c.collection}\` | \`${c.localFile ?? '(mongo-only)'}\` | ${c.sourceCount} | ${c.validCount} | ${c.migratedCount} | ${c.skippedDuplicates} | ${c.skippedOrphans} | ${c.optionalRefNullifications} | ${c.validationErrors} |`
    );
  }

  if (report.anomalies.length > 0) {
    lines.push('', '## Sample Anomalies Detected', '');
    for (const a of report.anomalies.slice(0, 50)) {
      lines.push(`- [${a.kind}] \`${a.collection}\` (${a.recordId}): ${a.detail}`);
    }
  }

  return lines.join('\n') + '\n';
}
