import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoPasswordResetRequest } from '../mongodb/models/PasswordResetRequest.model.js';

export const PASSWORD_RESET_STATUS = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
} as const;

export type PasswordResetStatus =
  (typeof PASSWORD_RESET_STATUS)[keyof typeof PASSWORD_RESET_STATUS];

/**
 * Admin-controlled password reset workflow.
 *
 * Identity and academic descriptors are denormalised at request time so the
 * request queue and the permanent history keep showing who asked, even if the
 * student profile is edited later. The new password is NEVER stored here: it is
 * bcrypt-hashed on the User record and returned to the Admin exactly once.
 */
export interface IPasswordResetRequest extends LocalDocument {
  studentId: LocalId;
  studentName: string;
  registerNumber: string;
  department?: LocalId;
  departmentName?: string;
  departmentCode?: string;
  year?: number;
  section?: string;
  email?: string;
  requestedAt: Date;
  status: PasswordResetStatus;
  processedBy?: LocalId;
  processedByName?: string;
  processedAt?: Date;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetRequestSchema = new Schema<IPasswordResetRequest>(
  {
    studentId: {
      type: 'ObjectId',
      ref: 'Student',
      required: [true, 'Student is required'],
      index: true,
    },
    studentName: {
      type: String,
      required: [true, 'Student name is required'],
      trim: true,
    },
    registerNumber: {
      type: String,
      required: [true, 'Register number is required'],
      uppercase: true,
      trim: true,
      index: true,
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
      index: true,
    },
    departmentName: {
      type: String,
      trim: true,
    },
    departmentCode: {
      type: String,
      uppercase: true,
      trim: true,
    },
    year: {
      type: Number,
      min: 1,
      max: 5,
    },
    section: {
      type: String,
      uppercase: true,
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      index: true,
    },
    requestedAt: {
      type: Date,
      required: [true, 'Request date is required'],
      index: true,
    },
    status: {
      type: String,
      enum: Object.values(PASSWORD_RESET_STATUS),
      default: PASSWORD_RESET_STATUS.PENDING,
      index: true,
    },
    processedBy: {
      type: 'ObjectId',
      ref: 'User',
      index: true,
    },
    processedByName: {
      type: String,
      trim: true,
    },
    processedAt: {
      type: Date,
      index: true,
    },
    remarks: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

PasswordResetRequestSchema.index({ studentId: 1, status: 1 });
PasswordResetRequestSchema.index({ requestedAt: -1 });

/** Local store stays first writer; MongoPasswordResetRequest receives opt-in write-through. */
export const PasswordResetRequest = defineHybridModel<IPasswordResetRequest>(
  'PasswordResetRequest',
  defineModel<IPasswordResetRequest>('PasswordResetRequest', PasswordResetRequestSchema),
  MongoPasswordResetRequest
);
