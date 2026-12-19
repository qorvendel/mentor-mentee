import mongoose, { Schema, Types } from 'mongoose';
import { COUNSELLING_5_CATEGORIES, type CounsellingCategory } from '../../config/constants.js';
import {
  BASE_SCHEMA_OPTIONS,
  DATE_ONLY_PATTERN,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import { MONGO_ACTION_STATUSES, type MongoActionStatus } from './MentorActionItem.model.js';

/** Long-horizon student development goal grouped under the 5 mentoring domains. */
export interface IMongoStudentGoal {
  student: Types.ObjectId;
  category: CounsellingCategory;
  title: string;
  description: string;
  targetDate: string;
  status: MongoActionStatus;
  note: string;
  completedAt?: string;
  completedBy?: Types.ObjectId;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const StudentGoalSchema = new Schema<IMongoStudentGoal>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    category: {
      type: String,
      enum: COUNSELLING_5_CATEGORIES,
      required: [true, 'A goal category (mentoring domain) is required'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'A goal title is required'],
      trim: true,
      maxlength: 200,
    },
    description: { type: String, trim: true, default: '', maxlength: 2000 },
    targetDate: {
      type: String,
      required: [true, 'A target date is required'],
      trim: true,
      match: [DATE_ONLY_PATTERN, 'Target date must use YYYY-MM-DD format'],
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
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.studentGoals }
);

StudentGoalSchema.index({ student: 1, targetDate: 1 });
StudentGoalSchema.index({ status: 1, targetDate: 1 });
StudentGoalSchema.index({ category: 1, status: 1 });

export const MongoStudentGoal = registerModel<IMongoStudentGoal>(
  mongoose,
  MONGO_MODEL_NAMES.StudentGoal,
  StudentGoalSchema
);
