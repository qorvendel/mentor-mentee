import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_PLACEMENT_TASK_ACADEMIC_YEARS = [
  'ALL_YEARS',
  'FIRST_YEAR',
  'SECOND_YEAR',
  'THIRD_YEAR',
  'FINAL_YEAR',
] as const;

export const MONGO_PLACEMENT_EVIDENCE_TYPES = [
  'PDF_UPLOAD',
  'EXTERNAL_URL',
  'PDF_OR_URL',
  'MULTIPLE',
] as const;

export const MONGO_PLACEMENT_URL_RULES = [
  'ANY_URL',
  'LINKEDIN',
  'GOOGLE_DRIVE',
  'GITHUB',
] as const;

export interface IMongoPlacementReadinessTask {
  title: string;
  normalizedTitle: string;
  description: string;
  academicYear: (typeof MONGO_PLACEMENT_TASK_ACADEMIC_YEARS)[number];
  targetYears: number[];
  departmentScope: 'ALL' | 'DEPARTMENT';
  department?: Types.ObjectId;
  departmentCode: string;
  departmentName: string;
  category: string;
  evidenceType: (typeof MONGO_PLACEMENT_EVIDENCE_TYPES)[number];
  urlValidationRule?: (typeof MONGO_PLACEMENT_URL_RULES)[number];
  evidenceInstructions?: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: number;
  isArchived: boolean;
  archivedAt?: Date;
  archivedBy?: Types.ObjectId;
  archivedByName?: string;
  isSystemDefault?: boolean;
  createdBy?: Types.ObjectId;
  createdByName?: string;
  updatedBy?: Types.ObjectId;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PlacementReadinessTaskSchema = new Schema<IMongoPlacementReadinessTask>(
  {
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      maxlength: 120,
    },
    normalizedTitle: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    academicYear: {
      type: String,
      enum: MONGO_PLACEMENT_TASK_ACADEMIC_YEARS,
      default: 'ALL_YEARS',
      required: true,
      index: true,
    },
    targetYears: {
      type: [Number],
      default: () => [1, 2, 3, 4],
      required: true,
      validate: {
        validator: (vals: number[]) =>
          Array.isArray(vals) && vals.length > 0 && vals.every((n) => n >= 1 && n <= 4),
        message: 'Target years must contain values between 1 and 4',
      },
    },
    departmentScope: {
      type: String,
      enum: ['ALL', 'DEPARTMENT'],
      default: 'ALL',
      required: true,
      index: true,
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      index: true,
    },
    departmentCode: { type: String, trim: true, uppercase: true, default: 'ALL' },
    departmentName: { type: String, trim: true, default: 'All Departments' },
    category: {
      type: String,
      required: [true, 'Task category is required'],
      trim: true,
      maxlength: 60,
      index: true,
    },
    evidenceType: {
      type: String,
      enum: MONGO_PLACEMENT_EVIDENCE_TYPES,
      default: 'PDF_OR_URL',
      required: true,
    },
    urlValidationRule: {
      type: String,
      enum: MONGO_PLACEMENT_URL_RULES,
      default: 'ANY_URL',
    },
    evidenceInstructions: { type: String, trim: true, maxlength: 400, default: '' },
    isRequired: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true, index: true },
    displayOrder: { type: Number, min: 1, default: 1, index: true },
    isArchived: { type: Boolean, default: false, index: true },
    archivedAt: { type: Date },
    archivedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    archivedByName: { type: String, trim: true, default: '' },
    isSystemDefault: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    createdByName: { type: String, trim: true, default: '' },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedByName: { type: String, trim: true, default: '' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.placementReadinessTasks }
);

PlacementReadinessTaskSchema.index(
  { normalizedTitle: 1, academicYear: 1, departmentScope: 1, departmentCode: 1 },
  {
    unique: true,
    partialFilterExpression: { isArchived: false },
    name: 'uq_active_placement_task_scope',
  }
);
PlacementReadinessTaskSchema.index({ isArchived: 1, isActive: 1, displayOrder: 1 });
PlacementReadinessTaskSchema.index({ departmentScope: 1, department: 1 });

export const MongoPlacementReadinessTask = registerModel<IMongoPlacementReadinessTask>(
  mongoose,
  MONGO_MODEL_NAMES.PlacementReadinessTask,
  PlacementReadinessTaskSchema
);
