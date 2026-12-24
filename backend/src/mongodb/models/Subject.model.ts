import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_SUBJECT_TYPES = ['THEORY', 'PRACTICAL', 'PROJECT', 'ELECTIVE'] as const;
export const MONGO_SUBJECT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

/**
 * Supporting catalog referenced by academic and attendance records.
 *
 * The active Subject master allows the same `code` in disjoint department /
 * semester / academic-year scopes, so global code uniqueness would be wrong.
 * Canonical multi-select scope is stored in arrays; scalar fields mirror the
 * first element of each array and carry the compound unique index.
 */
export interface IMongoSubject {
  code: string;
  name: string;
  departments: Types.ObjectId[];
  semesters: number[];
  academicYears: string[];
  regulations: string[];
  years?: number[];
  department: Types.ObjectId;
  semester: number;
  academicYear: string;
  regulation?: string;
  subjectType: (typeof MONGO_SUBJECT_TYPES)[number];
  maxMarks: number;
  passMarks: number;
  credits: number;
  assignedFaculty: Types.ObjectId[];
  status: (typeof MONGO_SUBJECT_STATUSES)[number];
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SubjectSchema = new Schema<IMongoSubject>(
  {
    code: {
      type: String,
      required: [true, 'Subject code is required'],
      uppercase: true,
      trim: true,
      maxlength: 30,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
      index: true,
    },
    departments: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department }],
      default: () => [],
      validate: [(value: Types.ObjectId[]) => value.length > 0, 'At least one department is required'],
    },
    semesters: {
      type: [Number],
      default: () => [],
      validate: [(value: number[]) => value.length > 0, 'At least one semester is required'],
    },
    academicYears: {
      type: [String],
      default: () => [],
      validate: [(value: string[]) => value.length > 0, 'At least one academic year is required'],
    },
    regulations: { type: [String], default: () => [] },
    years: { type: [Number], default: () => [] },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: true,
    },
    semester: { type: Number, required: true, min: 1, max: 8 },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    regulation: { type: String, trim: true, uppercase: true },
    subjectType: {
      type: String,
      enum: MONGO_SUBJECT_TYPES,
      default: 'THEORY',
    },
    maxMarks: { type: Number, min: 1, max: 1000, default: 100 },
    passMarks: {
      type: Number,
      min: 0,
      max: 1000,
      default: 0,
      validate: {
        validator: function (this: any, value: number) {
          return value <= (this.maxMarks ?? 100);
        },
        message: 'Pass marks cannot exceed maximum marks',
      },
    },
    credits: { type: Number, min: 0, max: 20, default: 3 },
    assignedFaculty: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty }],
      default: () => [],
    },
    status: {
      type: String,
      enum: MONGO_SUBJECT_STATUSES,
      default: 'ACTIVE',
    },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.subjects }
);

SubjectSchema.index({ department: 1, semester: 1 });
SubjectSchema.index(
  { code: 1, department: 1, semester: 1, academicYear: 1 },
  { unique: true, name: 'uq_subject_scope' }
);
SubjectSchema.index({ status: 1 });

export const MongoSubject = registerModel<IMongoSubject>(
  mongoose,
  MONGO_MODEL_NAMES.Subject,
  SubjectSchema
);
