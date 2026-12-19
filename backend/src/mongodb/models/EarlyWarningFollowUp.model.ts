import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_EARLY_WARNING_TYPES = ['MARKS_DECLINE', 'ACTIVE_ARREAR'] as const;
export const MONGO_EARLY_WARNING_STATUSES = [
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'RESOLVED',
  'DISMISSED',
] as const;

export interface IMongoEarlyWarningFollowUp {
  alertKey: string;
  student: Types.ObjectId;
  warningType: (typeof MONGO_EARLY_WARNING_TYPES)[number];
  subjectCode: string;
  assessmentPeriod: string;
  status: (typeof MONGO_EARLY_WARNING_STATUSES)[number];
  note: string;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const EarlyWarningFollowUpSchema = new Schema<IMongoEarlyWarningFollowUp>(
  {
    alertKey: {
      type: String,
      required: [true, 'Alert key is required'],
      unique: true,
      trim: true,
    },
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    warningType: {
      type: String,
      enum: MONGO_EARLY_WARNING_TYPES,
      required: [true, 'Warning type is required'],
    },
    subjectCode: { type: String, trim: true, uppercase: true, default: '' },
    assessmentPeriod: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: MONGO_EARLY_WARNING_STATUSES,
      default: 'OPEN',
    },
    note: { type: String, trim: true, default: '', maxlength: 1000 },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Updating user is required'],
    },
    updatedByName: {
      type: String,
      required: [true, 'Updating user name is required'],
      trim: true,
    },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.earlyWarningFollowUps }
);

EarlyWarningFollowUpSchema.index(
  { student: 1, warningType: 1, subjectCode: 1, assessmentPeriod: 1 },
  { unique: true, name: 'uq_early_warning_student_key' }
);
EarlyWarningFollowUpSchema.index({ status: 1, updatedAt: -1 });

export const MongoEarlyWarningFollowUp = registerModel<IMongoEarlyWarningFollowUp>(
  mongoose,
  MONGO_MODEL_NAMES.EarlyWarningFollowUp,
  EarlyWarningFollowUpSchema
);
