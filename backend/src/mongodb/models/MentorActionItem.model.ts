import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  DATE_ONLY_PATTERN,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_ACTION_SOURCES = ['FOLLOW_UP', 'COUNSELLING_ACTION'] as const;
export const MONGO_ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

export type MongoActionSource = (typeof MONGO_ACTION_SOURCES)[number];
export type MongoActionStatus = (typeof MONGO_ACTION_STATUSES)[number];

/**
 * Shared follow-up & counselling action tracker. Urgency/overdue states are
 * always derived server-side at read time and never persisted.
 */
export interface IMongoMentorActionItem {
  source: MongoActionSource;
  student: Types.ObjectId;
  counsellingRecord?: Types.ObjectId;
  title: string;
  description: string;
  dueDate: string;
  status: MongoActionStatus;
  note: string;
  completedAt?: string;
  completedBy?: Types.ObjectId;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const MentorActionItemSchema = new Schema<IMongoMentorActionItem>(
  {
    source: {
      type: String,
      enum: MONGO_ACTION_SOURCES,
      default: 'FOLLOW_UP',
      index: true,
    },
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    counsellingRecord: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.CounsellingRecord,
      index: true,
    },
    title: {
      type: String,
      required: [true, 'A follow-up title is required'],
      trim: true,
      maxlength: 200,
    },
    description: { type: String, trim: true, default: '', maxlength: 2000 },
    dueDate: {
      type: String,
      required: [true, 'A due date is required'],
      trim: true,
      match: [DATE_ONLY_PATTERN, 'Due date must use YYYY-MM-DD format'],
    },
    status: {
      type: String,
      enum: MONGO_ACTION_STATUSES,
      default: 'OPEN',
      index: true,
    },
    note: { type: String, trim: true, default: '', maxlength: 1000 },
    completedAt: { type: String, trim: true },
    completedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Creator user is required'],
    },
    createdByName: { type: String, trim: true, default: '' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.mentorActionItems }
);

MentorActionItemSchema.index({ student: 1, dueDate: 1 });
MentorActionItemSchema.index({ status: 1, dueDate: 1 });
MentorActionItemSchema.index({ source: 1, status: 1, dueDate: 1 });

export const MongoMentorActionItem = registerModel<IMongoMentorActionItem>(
  mongoose,
  MONGO_MODEL_NAMES.MentorActionItem,
  MentorActionItemSchema
);
