import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  EMAIL_PATTERN,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  PASSWORD_RESET_ACTOR_ROLES,
  REGISTER_NUMBER_PATTERN,
  registerModel,
} from '../common.js';

export const MONGO_PASSWORD_RESET_STATUS = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
} as const;

export type MongoPasswordResetStatus =
  (typeof MONGO_PASSWORD_RESET_STATUS)[keyof typeof MONGO_PASSWORD_RESET_STATUS];

/**
 * Active admin-controlled reset request.
 *
 * Deliberately contains no password field of any kind. The new password is
 * bcrypt-hashed on `users.passwordHash`; a generated temporary password is
 * returned once and never persisted here or in the history collection.
 */
export interface IMongoPasswordResetRequest {
  student: Types.ObjectId;
  studentUser: Types.ObjectId;
  studentName: string;
  registerNumber: string;
  email?: string;
  department?: Types.ObjectId;
  departmentName?: string;
  classSection?: Types.ObjectId;
  year?: number;
  section?: string;
  requestedAt: Date;
  status: MongoPasswordResetStatus;
  processedBy?: Types.ObjectId;
  processedByRole?: 'ADMIN';
  processedByName?: string;
  processedAt?: Date;
  remarks?: string;
  temporaryPasswordIssued: boolean;
  forcePasswordChange: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetRequestSchema = new Schema<IMongoPasswordResetRequest>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    studentUser: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Student user account is required'],
    },
    studentName: { type: String, required: true, trim: true },
    registerNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: [REGISTER_NUMBER_PATTERN, 'Enter a valid register number'],
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      match: [EMAIL_PATTERN, 'Enter a valid email address'],
    },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    departmentName: { type: String, trim: true },
    classSection: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.ClassSection },
    year: { type: Number, min: 1, max: 6 },
    section: { type: String, uppercase: true, trim: true, maxlength: 10 },
    requestedAt: { type: Date, required: true, default: Date.now, immutable: true },
    status: {
      type: String,
      required: true,
      enum: Object.values(MONGO_PASSWORD_RESET_STATUS),
      default: MONGO_PASSWORD_RESET_STATUS.PENDING,
    },
    processedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    processedByRole: {
      type: String,
      enum: PASSWORD_RESET_ACTOR_ROLES,
      default: undefined,
    },
    processedByName: { type: String, trim: true },
    processedAt: { type: Date },
    remarks: { type: String, trim: true },
    temporaryPasswordIssued: { type: Boolean, default: false },
    forcePasswordChange: { type: Boolean, default: true },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.passwordResetRequests }
);

// Database-level duplicate guard. Application code must still perform an atomic
// check so a concurrent submit returns a friendly duplicate response.
PasswordResetRequestSchema.index(
  { student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: MONGO_PASSWORD_RESET_STATUS.PENDING },
    name: 'uq_one_pending_reset_per_student',
  }
);
PasswordResetRequestSchema.index({ registerNumber: 1, status: 1 });
PasswordResetRequestSchema.index({ requestedAt: -1 });
PasswordResetRequestSchema.index({ status: 1, requestedAt: -1 });
PasswordResetRequestSchema.index({ processedBy: 1, processedAt: -1 });

PasswordResetRequestSchema.pre('validate', async function () {
  if (this.status !== MONGO_PASSWORD_RESET_STATUS.PENDING) {
    if (!this.processedBy || this.processedByRole !== 'ADMIN' || !this.processedAt) {
      throw new Error('Only an ADMIN may complete or reject a password reset.');
    }
  }
});

export const MongoPasswordResetRequest = registerModel<IMongoPasswordResetRequest>(
  mongoose,
  MONGO_MODEL_NAMES.PasswordResetRequest,
  PasswordResetRequestSchema
);
