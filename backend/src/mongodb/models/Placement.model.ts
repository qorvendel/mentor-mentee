import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_PLACEMENT_STATUSES = [
  'NOT_STARTED',
  'TRAINING',
  'APPLYING',
  'INTERVIEW',
  'SELECTED',
  'NOT_SELECTED',
  'PLACED',
  'NOT_PLACED',
] as const;

export type MongoPlacementStatus = (typeof MONGO_PLACEMENT_STATUSES)[number];

export interface IMongoPlacement {
  student: Types.ObjectId;
  department: Types.ObjectId;
  mentor?: Types.ObjectId;
  registerNumber: string;
  trainingStatus?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'NA';
  trainingProgress?: number;
  trainingCompletionDate?: string;
  assessmentStatus?: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'PASSED' | 'FAILED';
  companyName?: string;
  applicationStatus?: 'NOT_APPLIED' | 'APPLIED' | 'PENDING' | 'REJECTED';
  interviewStatus?: 'NOT_SCHEDULED' | 'SCHEDULED' | 'COMPLETED' | 'REJECTED';
  selectionStatus?: 'PENDING' | 'SELECTED' | 'NOT_SELECTED' | 'WAITLIST';
  overallStatus: MongoPlacementStatus;
  placed: boolean;
  notPlaced?: boolean;
  placementDate?: string;
  placedCompanyName?: string;
  package?: number;
  salaryDetails?: string;
  mentorRemarks?: string;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PlacementSchema = new Schema<IMongoPlacement>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      unique: true,
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Department is required'],
      index: true,
    },
    mentor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Faculty,
      index: true,
    },
    registerNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    trainingStatus: {
      type: String,
      enum: ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'NA'],
      default: 'NOT_STARTED',
    },
    trainingProgress: { type: Number, min: 0, max: 100, default: 0 },
    trainingCompletionDate: { type: String, trim: true },
    assessmentStatus: {
      type: String,
      enum: ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED', 'PASSED', 'FAILED'],
      default: 'NOT_STARTED',
    },
    companyName: { type: String, trim: true, default: '' },
    applicationStatus: {
      type: String,
      enum: ['NOT_APPLIED', 'APPLIED', 'PENDING', 'REJECTED'],
      default: 'NOT_APPLIED',
    },
    interviewStatus: {
      type: String,
      enum: ['NOT_SCHEDULED', 'SCHEDULED', 'COMPLETED', 'REJECTED'],
      default: 'NOT_SCHEDULED',
    },
    selectionStatus: {
      type: String,
      enum: ['PENDING', 'SELECTED', 'NOT_SELECTED', 'WAITLIST'],
      default: 'PENDING',
    },
    overallStatus: {
      type: String,
      enum: MONGO_PLACEMENT_STATUSES,
      default: 'NOT_STARTED',
      index: true,
    },
    placed: { type: Boolean, default: false, index: true },
    notPlaced: { type: Boolean, default: false },
    placementDate: { type: String, trim: true },
    placedCompanyName: { type: String, trim: true, default: '' },
    package: { type: Number, min: 0 },
    salaryDetails: { type: String, trim: true, default: '' },
    mentorRemarks: { type: String, trim: true, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User, index: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User, index: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.placements }
);

PlacementSchema.index({ department: 1, overallStatus: 1 });
PlacementSchema.index({ mentor: 1, overallStatus: 1 });

export const MongoPlacement = registerModel<IMongoPlacement>(
  mongoose,
  MONGO_MODEL_NAMES.Placement,
  PlacementSchema
);
