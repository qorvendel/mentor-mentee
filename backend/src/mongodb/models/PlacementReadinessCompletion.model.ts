import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import { MONGO_PLACEMENT_EVIDENCE_TYPES } from './PlacementReadinessTask.model.js';

export const MONGO_PLACEMENT_COMPLETION_STATUSES = ['PENDING', 'COMPLETED'] as const;
export const MONGO_PLACEMENT_VERIFICATION_STATUSES = [
  'NOT_SUBMITTED',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED',
] as const;

export interface IMongoPlacementEvidenceItem {
  itemId: string;
  kind: 'PDF' | 'URL';
  label?: string;
  fileName?: string;
  storedFileName?: string;
  fileUrl?: string;
  fileType?: string;
  fileSize?: number;
  contentHash?: string;
  url?: string;
  domain?: string;
  submittedAt: Date;
}

export interface IMongoPlacementSubmissionHistoryEntry {
  historyId: string;
  version: number;
  action: 'SUBMITTED' | 'UPDATED' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  statusBefore: (typeof MONGO_PLACEMENT_VERIFICATION_STATUSES)[number];
  statusAfter: (typeof MONGO_PLACEMENT_VERIFICATION_STATUSES)[number];
  actorId?: Types.ObjectId | string;
  actorName: string;
  actorRole: string;
  remarks?: string;
  evidenceSnapshot: IMongoPlacementEvidenceItem[];
  createdAt: Date;
}

export interface IMongoPlacementReadinessCompletion {
  student: Types.ObjectId;
  task: Types.ObjectId;
  studentTaskKey: string;
  status: (typeof MONGO_PLACEMENT_COMPLETION_STATUSES)[number];
  verificationStatus: (typeof MONGO_PLACEMENT_VERIFICATION_STATUSES)[number];
  submissionStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'RESUBMITTED';
  evidenceItems: IMongoPlacementEvidenceItem[];
  submissionCount: number;
  submittedAt?: Date | null;
  studentRemarks?: string;
  verifiedBy?: Types.ObjectId | null;
  verifiedByName?: string;
  verifiedByRole?: string;
  verifiedAt?: Date | null;
  rejectedBy?: Types.ObjectId | null;
  rejectedByName?: string;
  rejectedByRole?: string;
  rejectedAt?: Date | null;
  reviewerRemarks?: string;
  submissionHistory: IMongoPlacementSubmissionHistoryEntry[];
  completedAt?: Date | null;
  lastUpdatedAt: Date;
  updatedBy?: Types.ObjectId;
  updatedByName?: string;
  taskTitleSnapshot: string;
  taskDescriptionSnapshot?: string;
  taskCategorySnapshot: string;
  taskEvidenceTypeSnapshot?: string;
  taskRequiredSnapshot?: boolean;
  academicYearAtUpdate?: number | null;
  studentDepartmentIdSnapshot?: string;
  studentDepartmentNameSnapshot?: string;
  createdAt: Date;
  updatedAt: Date;
}

const EvidenceItemSubSchema = new Schema<IMongoPlacementEvidenceItem>(
  {
    itemId: { type: String, required: true, trim: true },
    kind: { type: String, enum: ['PDF', 'URL'], required: true },
    label: { type: String, trim: true, default: '' },
    fileName: { type: String, trim: true },
    storedFileName: { type: String, trim: true },
    fileUrl: { type: String, trim: true },
    fileType: { type: String, trim: true },
    fileSize: { type: Number, min: 0 },
    contentHash: { type: String, trim: true },
    url: { type: String, trim: true },
    domain: { type: String, trim: true },
    submittedAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const SubmissionHistorySubSchema = new Schema<IMongoPlacementSubmissionHistoryEntry>(
  {
    historyId: { type: String, required: true, trim: true },
    version: { type: Number, required: true, min: 1 },
    action: {
      type: String,
      enum: ['SUBMITTED', 'UPDATED', 'RESUBMITTED', 'APPROVED', 'REJECTED'],
      required: true,
    },
    statusBefore: {
      type: String,
      enum: MONGO_PLACEMENT_VERIFICATION_STATUSES,
      required: true,
    },
    statusAfter: {
      type: String,
      enum: MONGO_PLACEMENT_VERIFICATION_STATUSES,
      required: true,
    },
    actorId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    actorName: { type: String, trim: true, default: '' },
    actorRole: { type: String, trim: true, default: '' },
    remarks: { type: String, trim: true, maxlength: 500, default: '' },
    evidenceSnapshot: { type: [EvidenceItemSubSchema], default: () => [] },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { _id: false }
);

const PlacementReadinessCompletionSchema = new Schema<IMongoPlacementReadinessCompletion>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    task: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.PlacementReadinessTask,
      required: [true, 'Task is required'],
      index: true,
    },
    studentTaskKey: {
      type: String,
      required: [true, 'Composite student-task key is required'],
      unique: true,
      trim: true,
    },
    status: {
      type: String,
      enum: MONGO_PLACEMENT_COMPLETION_STATUSES,
      default: 'PENDING',
      required: true,
      index: true,
    },
    verificationStatus: {
      type: String,
      enum: MONGO_PLACEMENT_VERIFICATION_STATUSES,
      default: 'NOT_SUBMITTED',
      required: true,
      index: true,
    },
    submissionStatus: {
      type: String,
      enum: ['NOT_SUBMITTED', 'SUBMITTED', 'RESUBMITTED'],
      default: 'NOT_SUBMITTED',
    },
    evidenceItems: { type: [EvidenceItemSubSchema], default: () => [] },
    submissionCount: { type: Number, min: 0, default: 0 },
    submittedAt: { type: Date, default: null },
    studentRemarks: { type: String, trim: true, maxlength: 500, default: '' },
    verifiedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User, default: null },
    verifiedByName: { type: String, trim: true, default: '' },
    verifiedByRole: { type: String, trim: true, default: '' },
    verifiedAt: { type: Date, default: null },
    rejectedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User, default: null },
    rejectedByName: { type: String, trim: true, default: '' },
    rejectedByRole: { type: String, trim: true, default: '' },
    rejectedAt: { type: Date, default: null },
    reviewerRemarks: { type: String, trim: true, maxlength: 500, default: '' },
    submissionHistory: { type: [SubmissionHistorySubSchema], default: () => [] },
    completedAt: { type: Date, default: null },
    lastUpdatedAt: { type: Date, required: true, default: Date.now },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedByName: { type: String, trim: true, default: '' },
    taskTitleSnapshot: { type: String, trim: true, default: '' },
    taskDescriptionSnapshot: { type: String, trim: true, default: '' },
    taskCategorySnapshot: { type: String, trim: true, default: '' },
    taskEvidenceTypeSnapshot: {
      type: String,
      enum: [...MONGO_PLACEMENT_EVIDENCE_TYPES],
      default: 'PDF_OR_URL',
    },
    taskRequiredSnapshot: { type: Boolean, default: true },
    academicYearAtUpdate: { type: Number, min: 1, max: 6, default: null },
    studentDepartmentIdSnapshot: { type: String, trim: true, default: '' },
    studentDepartmentNameSnapshot: { type: String, trim: true, default: '' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.placementReadinessCompletions }
);

PlacementReadinessCompletionSchema.index(
  { student: 1, task: 1 },
  { unique: true, name: 'uq_completion_student_task' }
);
PlacementReadinessCompletionSchema.index({ student: 1, status: 1 });
PlacementReadinessCompletionSchema.index({ student: 1, verificationStatus: 1 });
PlacementReadinessCompletionSchema.index({ task: 1, status: 1 });
PlacementReadinessCompletionSchema.index({ verificationStatus: 1, submittedAt: -1 });

export const MongoPlacementReadinessCompletion = registerModel<IMongoPlacementReadinessCompletion>(
  mongoose,
  MONGO_MODEL_NAMES.PlacementReadinessCompletion,
  PlacementReadinessCompletionSchema
);
