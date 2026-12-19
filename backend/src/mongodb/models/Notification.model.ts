import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/**
 * Notification types mirror the active local Notification model exactly so
 * existing rows can be migrated without a type rewrite. The password-reset
 * entries were added to the running app's own list in the prior feature work.
 */
export const MONGO_NOTIFICATION_TYPES = [
  'MEETING_REMINDER',
  'MEETING_PENDING',
  'PROFILE_COMPLETION',
  'REASSIGNMENT',
  'GENERAL',
  'MENTOR_ASSIGNMENT',
  'SYSTEM_ANNOUNCEMENT',
  'MEETING_REMINDER_FRIDAY',
  'MEETING_TODAY_SATURDAY',
  'FACULTY_NOTIFICATION',
  'FOLLOW_UP_DUE_SOON',
  'FOLLOW_UP_OVERDUE',
  'PASSWORD_RESET_REQUEST',
  'PASSWORD_RESET_COMPLETED',
  'PASSWORD_RESET_REJECTED',
] as const;

export type MongoNotificationType = (typeof MONGO_NOTIFICATION_TYPES)[number];

export interface IMongoNotification {
  /** Stored field is `recipient`; `user` is a Mongoose alias for active code. */
  recipient: Types.ObjectId;
  type: MongoNotificationType;
  title: string;
  message: string;
  /** Entity kind, e.g. "Meeting" or "PasswordResetRequest". */
  relatedEntity?: string;
  /** ObjectId form of the active app's string `relatedEntityId`. */
  relatedEntityId?: Types.ObjectId;
  actionUrl?: string;
  scheduledFor?: Date;
  /** Faculty -> HOD notices: department is stamped server-side. */
  department?: Types.ObjectId;
  facultyId?: string;
  facultyName?: string;
  recipientRole?: string;
  isRead: boolean;
  readAt?: Date;
  priority: 'LOW' | 'NORMAL' | 'HIGH';
  /** Stable per-recipient event key; unique and sparse. */
  dedupeKey?: string;
  metadata?: Record<string, unknown>;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<IMongoNotification>(
  {
    recipient: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      alias: 'user',
      required: [true, 'Recipient is required'],
    },
    type: {
      type: String,
      enum: { values: MONGO_NOTIFICATION_TYPES, message: '{VALUE} is not a valid notification type' },
      required: true,
      default: 'GENERAL',
    },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    relatedEntity: { type: String, trim: true },
    relatedEntityId: { type: Schema.Types.ObjectId },
    actionUrl: { type: String, trim: true },
    scheduledFor: { type: Date },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department, index: true },
    facultyId: { type: String, trim: true, index: true },
    facultyName: { type: String, trim: true },
    recipientRole: { type: String, trim: true, index: true },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date },
    priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH'], default: 'NORMAL' },
    dedupeKey: { type: String, unique: true, sparse: true, trim: true },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
    expiresAt: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.notifications }
);

NotificationSchema.index({ recipient: 1, isRead: 1, createdAt: -1 });
NotificationSchema.index({ recipient: 1, type: 1, createdAt: -1 });
NotificationSchema.index({ department: 1, isRead: 1 });
NotificationSchema.index({ createdAt: -1 });
NotificationSchema.index({ relatedEntityId: 1 });
NotificationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, sparse: true, name: 'ttl_notification_expiry' }
);

export const MongoNotification = registerModel<IMongoNotification>(
  mongoose,
  MONGO_MODEL_NAMES.Notification,
  NotificationSchema
);
