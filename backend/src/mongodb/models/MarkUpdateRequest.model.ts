import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import { MONGO_INTERNAL_MARK_TYPES, type MongoInternalMarkType } from './InternalMark.model.js';

export type MongoMarkUpdateRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/**
 * Audit-preserving request to update an internal/end-sem mark after the admin
 * mark-entry window has expired.
 */
export interface IMongoMarkUpdateRequest {
  student: Types.ObjectId;
  registerNumber: string;
  studentName: string;
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  markType: MongoInternalMarkType;
  existingMark: number | null;
  requestedMark: number;
  reason: string;
  supportingNote?: string;
  status: MongoMarkUpdateRequestStatus;
  requestedBy: Types.ObjectId;
  requestedByName: string;
  requestedByRole?: string;
  requestedAt: Date;
  approvedBy?: Types.ObjectId;
  approvedByName?: string;
  approvedAt?: Date;
  resolvedMark?: number;
  rejectedBy?: Types.ObjectId;
  rejectedByName?: string;
  rejectedAt?: Date;
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MarkUpdateRequestSchema = new Schema<IMongoMarkUpdateRequest>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    registerNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    studentName: { type: String, required: true, trim: true },
    semesterNumber: { type: Number, required: true, min: 1, max: 8, index: true },
    subjectCode: { type: String, required: true, trim: true, uppercase: true },
    subjectName: { type: String, required: true, trim: true, maxlength: 120 },
    markType: {
      type: String,
      enum: MONGO_INTERNAL_MARK_TYPES,
      required: [true, 'Mark type is required'],
    },
    existingMark: { type: Number, min: 0, max: 100, default: null },
    requestedMark: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: {
        validator: function (this: any, value: number) {
          if (this.markType === 'IA1' || this.markType === 'IA2') {
            return value <= 50;
          }
          return value <= 100;
        },
        message: 'Requested mark exceeds the maximum allowed for this mark type (50 for IA1/IA2, 100 for END_SEM)',
      },
    },
    reason: {
      type: String,
      required: [true, 'A reason is required for a mark update request.'],
      trim: true,
      maxlength: 1000,
    },
    supportingNote: { type: String, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    requestedBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: true,
    },
    requestedByName: { type: String, required: true, trim: true },
    requestedByRole: { type: String, trim: true },
    requestedAt: { type: Date, required: true, default: Date.now },
    approvedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    approvedByName: { type: String, trim: true },
    approvedAt: { type: Date },
    resolvedMark: { type: Number, min: 0, max: 100 },
    rejectedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    rejectedByName: { type: String, trim: true },
    rejectedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 1000 },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.markUpdateRequests }
);

MarkUpdateRequestSchema.index({ student: 1, semesterNumber: 1, subjectCode: 1, markType: 1, status: 1 });
MarkUpdateRequestSchema.index({ status: 1, createdAt: -1 });
MarkUpdateRequestSchema.index({ requestedBy: 1, createdAt: -1 });

export const MarkUpdateRequestMongoModel = registerModel<IMongoMarkUpdateRequest>(
  mongoose,
  MONGO_MODEL_NAMES.MarkUpdateRequest,
  MarkUpdateRequestSchema
);
export const MongoMarkUpdateRequest = MarkUpdateRequestMongoModel;
