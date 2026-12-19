import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoPasswordResetHistory } from '../mongodb/models/PasswordResetHistory.model.js';

export const PASSWORD_RESET_ACTIONS = ['REQUESTED', 'COMPLETED', 'REJECTED'] as const;
export type PasswordResetAction = (typeof PASSWORD_RESET_ACTIONS)[number];

/**
 * Append-only workflow history. One row is written for each state transition of
 * a PasswordResetRequest. It never stores a plaintext or hashed password.
 * Local JSON is the fallback copy; MongoPasswordResetHistory is canonical when
 * MongoDB persistence is enabled.
 */
export interface IPasswordResetHistory extends LocalDocument {
  requestId: LocalId;
  studentId: LocalId;
  studentName: string;
  registerNumber: string;
  action: PasswordResetAction;
  status: 'PENDING' | 'COMPLETED' | 'REJECTED';
  requestedAt: Date;
  completedAt?: Date;
  actor: LocalId;
  actorRole: string;
  processedBy?: LocalId;
  processedByRole?: 'ADMIN';
  processedByName?: string;
  remarks?: string;
  temporaryPasswordDelivered: boolean;
  forcePasswordChangeAtNextLogin: boolean;
  passwordHashUpdatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PasswordResetHistorySchema = new Schema<IPasswordResetHistory>(
  {
    requestId: { type: 'ObjectId', ref: 'PasswordResetRequest', required: true, index: true },
    studentId: { type: 'ObjectId', ref: 'Student', required: true, index: true },
    studentName: { type: String, required: true, trim: true },
    registerNumber: { type: String, required: true, uppercase: true, trim: true, index: true },
    action: { type: String, enum: [...PASSWORD_RESET_ACTIONS], required: true, index: true },
    status: { type: String, enum: ['PENDING', 'COMPLETED', 'REJECTED'], required: true, index: true },
    requestedAt: { type: Date, required: true, index: true },
    completedAt: { type: Date, index: true },
    actor: { type: 'ObjectId', ref: 'User', required: true },
    actorRole: { type: String, required: true },
    processedBy: { type: 'ObjectId', ref: 'User', index: true },
    processedByRole: { type: String },
    processedByName: { type: String, trim: true },
    remarks: { type: String, trim: true },
    temporaryPasswordDelivered: { type: Boolean, default: false },
    forcePasswordChangeAtNextLogin: { type: Boolean, default: false },
    passwordHashUpdatedAt: { type: Date },
  },
  { timestamps: true }
);

PasswordResetHistorySchema.index({ requestId: 1, action: 1 });
PasswordResetHistorySchema.index({ studentId: 1, requestedAt: -1 });

export const PasswordResetHistory = defineHybridModel<IPasswordResetHistory>(
  'PasswordResetHistory',
  defineModel<IPasswordResetHistory>('PasswordResetHistory', PasswordResetHistorySchema),
  MongoPasswordResetHistory
);
