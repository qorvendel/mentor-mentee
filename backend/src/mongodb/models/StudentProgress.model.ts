import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import { MONGO_DOCUMENT_VERIFICATION_STATUSES } from './StudentDocument.model.js';

export const MONGO_STUDENT_PROGRESS_CATEGORIES = [
  'Event Certificate',
  'NPTEL Certificate',
  'Global Certification',
  'Hackathon Certificate',
  'Symposium Certificate',
  'Award Certificate',
  'Program attended in other state',
  'Extension Activity',
  'Extra Curricular',
  'Other approved achievements/activities',
] as const;

export const MONGO_STUDENT_PROGRESS_LEVELS = [
  'College',
  'State',
  'National',
  'International',
] as const;

export interface IMongoStudentProgress {
  studentId: Types.ObjectId;
  registerNumber: string;
  studentName: string;
  department?: string;
  batch?: string;
  section?: string;
  category: (typeof MONGO_STUDENT_PROGRESS_CATEGORIES)[number];
  activityName: string;
  organization?: string;
  eventName?: string;
  date?: string;
  level?: (typeof MONGO_STUDENT_PROGRESS_LEVELS)[number];
  description?: string;
  certificateUrl?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  uploadedFile?: Types.ObjectId;
  status: (typeof MONGO_DOCUMENT_VERIFICATION_STATUSES)[number];
  rejectionReason?: string;
  reviewedBy?: Types.ObjectId;
  reviewerName?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const StudentProgressSchema = new Schema<IMongoStudentProgress>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'studentId is required'],
      index: true,
    },
    registerNumber: {
      type: String,
      required: [true, 'registerNumber is required'],
      trim: true,
      uppercase: true,
      index: true,
    },
    studentName: { type: String, required: [true, 'studentName is required'], trim: true },
    department: { type: String, trim: true, default: 'Information Technology' },
    batch: { type: String, trim: true },
    section: { type: String, trim: true, default: 'A' },
    category: {
      type: String,
      required: [true, 'category is required'],
      enum: MONGO_STUDENT_PROGRESS_CATEGORIES,
      index: true,
    },
    activityName: { type: String, required: [true, 'activityName is required'], trim: true },
    organization: { type: String, trim: true, default: '' },
    eventName: { type: String, trim: true, default: '' },
    date: { type: String, trim: true, default: '' },
    level: { type: String, enum: MONGO_STUDENT_PROGRESS_LEVELS, default: 'College' },
    description: { type: String, trim: true, default: '' },
    certificateUrl: { type: String, trim: true, default: '' },
    fileName: { type: String, trim: true, default: '' },
    fileSize: { type: Number, default: 0, min: 0 },
    fileType: { type: String, trim: true, default: '' },
    uploadedFile: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile },
    status: {
      type: String,
      enum: MONGO_DOCUMENT_VERIFICATION_STATUSES,
      default: 'Pending',
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: '' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty },
    reviewerName: { type: String, trim: true, default: '' },
    reviewedAt: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.studentProgress }
);

StudentProgressSchema.index({ studentId: 1, category: 1 });
StudentProgressSchema.index({ registerNumber: 1, category: 1 });
StudentProgressSchema.index({ studentId: 1, createdAt: -1 });

export const MongoStudentProgress = registerModel<IMongoStudentProgress>(
  mongoose,
  MONGO_MODEL_NAMES.StudentProgress,
  StudentProgressSchema
);
