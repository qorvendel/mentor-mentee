import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoAchievement {
  student: Types.ObjectId;
  department?: Types.ObjectId;
  registerNumber?: string;
  title: string;
  category: string;
  level: 'COLLEGE' | 'UNIVERSITY' | 'STATE' | 'NATIONAL' | 'INTERNATIONAL' | string;
  eventName?: string;
  organizer?: string;
  position?: string;
  achievedOn: Date;
  description?: string;
  evidence: Types.ObjectId[];
  documentId?: Types.ObjectId;
  meetingId?: Types.ObjectId;
  points?: number;
  pointsAwarded?: number;
  verified?: boolean;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  rejectionReason?: string;
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const AchievementSchema = new Schema<IMongoAchievement>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    registerNumber: { type: String, trim: true, uppercase: true },
    title: { type: String, required: [true, 'Achievement title is required'], trim: true },
    category: { type: String, required: true, trim: true, default: 'Other' },
    level: { type: String, default: 'COLLEGE' },
    eventName: { type: String, trim: true },
    organizer: { type: String, trim: true },
    position: { type: String, trim: true },
    achievedOn: { type: Date, required: true, default: Date.now },
    description: { type: String, trim: true },
    evidence: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile }],
      default: () => [],
    },
    documentId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.StudentDocument },
    meetingId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.SaturdayMeeting, index: true },
    points: { type: Number, min: 0, default: 0 },
    pointsAwarded: { type: Number, min: 0, default: 0 },
    verified: { type: Boolean, default: false },
    verificationStatus: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
    },
    rejectionReason: { type: String, trim: true, default: '' },
    verifiedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    verifiedAt: { type: Date },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.achievements }
);

AchievementSchema.index({ student: 1, achievedOn: -1 });
AchievementSchema.index({ category: 1, level: 1 });
AchievementSchema.index({ verificationStatus: 1 });

export const MongoAchievement = registerModel<IMongoAchievement>(
  mongoose,
  MONGO_MODEL_NAMES.Achievement,
  AchievementSchema
);
