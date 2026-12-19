import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoIdentityFieldSnapshot {
  fullName?: string;
  registerNumber?: string;
  department?: Types.ObjectId;
  departmentName?: string;
  batch?: Types.ObjectId;
  batchName?: string;
}

export interface IMongoStudentEditRequest {
  student: Types.ObjectId;
  registerNumber: string;
  studentName: string;
  requestedFields: IMongoIdentityFieldSnapshot;
  currentValues: IMongoIdentityFieldSnapshot;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewedBy?: Types.ObjectId;
  reviewerName?: string;
  adminComments?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const IdentityFieldSnapshotSchema = new Schema<IMongoIdentityFieldSnapshot>(
  {
    fullName: { type: String, trim: true },
    registerNumber: { type: String, trim: true, uppercase: true },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    departmentName: { type: String, trim: true },
    batch: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Batch },
    batchName: { type: String, trim: true },
  },
  { _id: false }
);

const StudentEditRequestSchema = new Schema<IMongoStudentEditRequest>(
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
    studentName: { type: String, required: [true, 'Student name is required'], trim: true },
    requestedFields: { type: IdentityFieldSnapshotSchema, default: () => ({}) },
    currentValues: { type: IdentityFieldSnapshotSchema, default: () => ({}) },
    reason: {
      type: String,
      required: [true, 'A reason is required for identity corrections'],
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    reviewerName: { type: String, trim: true },
    adminComments: { type: String, trim: true, maxlength: 1000 },
    reviewedAt: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.studentEditRequests }
);

StudentEditRequestSchema.index({ student: 1, status: 1 });
StudentEditRequestSchema.index({ createdAt: -1 });

export const MongoStudentEditRequest = registerModel<IMongoStudentEditRequest>(
  mongoose,
  MONGO_MODEL_NAMES.StudentEditRequest,
  StudentEditRequestSchema
);
