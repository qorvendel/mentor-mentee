import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  MONGO_ROLES,
  PASSWORD_RESET_ACTOR_ROLES,
  REGISTER_NUMBER_PATTERN,
  registerModel,
  type MongoRole,
} from '../common.js';
import { MONGO_PASSWORD_RESET_STATUS, type MongoPasswordResetStatus } from './PasswordResetRequest.model.js';

export const MONGO_PASSWORD_RESET_ACTIONS = ['REQUESTED', 'COMPLETED', 'REJECTED'] as const;
export type MongoPasswordResetAction = (typeof MONGO_PASSWORD_RESET_ACTIONS)[number];

/**
 * Append-only audit/history record for the admin-controlled reset workflow.
 * It stores who requested, who processed and when, but NEVER a plaintext or
 * hashed password.
 */
export interface IMongoPasswordResetHistory {
  request: Types.ObjectId;
  student: Types.ObjectId;
  studentName: string;
  registerNumber: string;
  action: MongoPasswordResetAction;
  status: MongoPasswordResetStatus;
  requestedAt: Date;
  completedAt?: Date;
  actor: Types.ObjectId;
  actorRole: MongoRole;
  processedBy?: Types.ObjectId;
  processedByRole?: 'ADMIN';
  processedByName?: string;
  remarks?: string;
  temporaryPasswordDelivered: boolean;
  forcePasswordChangeAtNextLogin: boolean;
  passwordHashUpdatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetHistorySchema = new Schema<IMongoPasswordResetHistory>(
  {
    request: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.PasswordResetRequest,
      required: [true, 'Reset request is required'],
    },
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: true,
    },
    studentName: { type: String, required: true, trim: true },
    registerNumber: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      match: [REGISTER_NUMBER_PATTERN, 'Enter a valid register number'],
    },
    action: {
      type: String,
      enum: MONGO_PASSWORD_RESET_ACTIONS,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(MONGO_PASSWORD_RESET_STATUS),
      required: true,
      default: MONGO_PASSWORD_RESET_STATUS.PENDING,
    },
    requestedAt: { type: Date, required: true, default: Date.now, immutable: true },
    completedAt: { type: Date },
    actor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Actor is required'],
    },
    actorRole: { type: String, enum: MONGO_ROLES, required: true },
    processedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    processedByRole: { type: String, enum: PASSWORD_RESET_ACTOR_ROLES, default: undefined },
    processedByName: { type: String, trim: true },
    remarks: { type: String, trim: true },
    temporaryPasswordDelivered: { type: Boolean, default: false },
    forcePasswordChangeAtNextLogin: { type: Boolean, default: false },
    passwordHashUpdatedAt: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.passwordResetHistory }
);

PasswordResetHistorySchema.index({ request: 1, action: 1 });
PasswordResetHistorySchema.index({ student: 1, requestedAt: -1 });
PasswordResetHistorySchema.index({ processedBy: 1, completedAt: -1 });
PasswordResetHistorySchema.index({ completedAt: -1 });

PasswordResetHistorySchema.pre('validate', async function () {
  if (this.action === 'COMPLETED' || this.action === 'REJECTED') {
    if (this.actorRole !== 'ADMIN' || !this.processedBy) {
      throw new Error('Only an ADMIN may complete or reject a password reset.');
    }
    if (!this.completedAt) {
      this.completedAt = new Date();
    }
  }
});

export const MongoPasswordResetHistory = registerModel<IMongoPasswordResetHistory>(
  mongoose,
  MONGO_MODEL_NAMES.PasswordResetHistory,
  PasswordResetHistorySchema
);
