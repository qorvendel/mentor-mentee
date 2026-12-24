import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export type MongoAcademicEditRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/**
 * Student-submitted request to amend recorded semester CGPA/SGPA.
 * One PENDING request per (student, semesterNumber) is enforced by partial index.
 */
export interface IMongoAcademicEditRequest {
  student: Types.ObjectId;
  registerNumber: string;
  studentName: string;
  semesterNumber: number;
  currentCgpa: number;
  currentSgpa: number;
  requestedCgpa: number;
  requestedSgpa: number;
  reason: string;
  supportingDocument?: Types.ObjectId;
  supportingDocumentName?: string;
  supportingDocumentUrl?: string;
  status: MongoAcademicEditRequestStatus;
  approvedBy?: Types.ObjectId;
  approvedByName?: string;
  approvedAt?: Date;
  rejectedBy?: Types.ObjectId;
  rejectedByName?: string;
  rejectedAt?: Date;
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AcademicEditRequestSchema = new Schema<IMongoAcademicEditRequest>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    registerNumber: {
      type: String,
      required: [true, 'Register number is required'],
      trim: true,
      uppercase: true,
      index: true,
    },
    studentName: {
      type: String,
      required: [true, 'Student name is required'],
      trim: true,
    },
    semesterNumber: {
      type: Number,
      required: [true, 'Semester number is required'],
      min: 1,
      max: 8,
      index: true,
    },
    currentCgpa: { type: Number, required: true, min: 0, max: 10 },
    currentSgpa: { type: Number, required: true, min: 0, max: 10 },
    requestedCgpa: { type: Number, required: true, min: 0, max: 10 },
    requestedSgpa: { type: Number, required: true, min: 0, max: 10 },
    reason: {
      type: String,
      required: [true, 'A reason is required for an academic correction request.'],
      trim: true,
      maxlength: 1000,
    },
    supportingDocument: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.StudentDocument,
    },
    supportingDocumentName: { type: String, trim: true },
    supportingDocumentUrl: { type: String, trim: true },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    approvedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    approvedByName: { type: String, trim: true },
    approvedAt: { type: Date },
    rejectedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    rejectedByName: { type: String, trim: true },
    rejectedAt: { type: Date },
    rejectionReason: { type: String, trim: true, maxlength: 1000 },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.academicEditRequests }
);

AcademicEditRequestSchema.index(
  { student: 1, semesterNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'PENDING' },
    name: 'uq_pending_academic_edit_per_semester',
  }
);
AcademicEditRequestSchema.index({ student: 1, semesterNumber: 1, status: 1 });
AcademicEditRequestSchema.index({ status: 1, createdAt: -1 });

export const MongoAcademicEditRequest = registerModel<IMongoAcademicEditRequest>(
  mongoose,
  MONGO_MODEL_NAMES.AcademicEditRequest,
  AcademicEditRequestSchema
);
