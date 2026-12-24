import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/** One department + academic session + study year + section. */
export interface IMongoClassSection {
  department: Types.ObjectId;
  batch?: Types.ObjectId;
  batchName?: string;
  academicYear: string;
  yearOfStudy: number;
  section: string;
  classAdvisors: Types.ObjectId[];
  classAdvisorNames: string[];
  classAdvisor?: Types.ObjectId | null;
  classAdvisorName?: string;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  createdBy?: Types.ObjectId;
  createdByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ClassSectionSchema = new Schema<IMongoClassSection>(
  {
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Department is required'],
    },
    batch: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Batch },
    batchName: { type: String, trim: true, default: '' },
    academicYear: {
      type: String,
      required: [true, 'Academic session is required'],
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    yearOfStudy: { type: Number, required: true, min: 1, max: 6 },
    section: { type: String, required: true, uppercase: true, trim: true, maxlength: 10 },
    classAdvisors: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty }],
      default: () => [],
      validate: {
        validator: (value: Types.ObjectId[]) => value.length <= 3,
        message: 'A class can have at most 3 advisors',
      },
    },
    classAdvisorNames: { type: [String], default: () => [] },
    classAdvisor: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty, default: null },
    classAdvisorName: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'ARCHIVED'],
      default: 'ACTIVE',
    },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    createdByName: { type: String, trim: true, default: '' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.classSections }
);

ClassSectionSchema.index(
  { department: 1, academicYear: 1, yearOfStudy: 1, section: 1 },
  { unique: true, name: 'uq_class_section' }
);
ClassSectionSchema.index({ batch: 1 });
ClassSectionSchema.index({ status: 1 });

export const MongoClassSection = registerModel<IMongoClassSection>(
  mongoose,
  MONGO_MODEL_NAMES.ClassSection,
  ClassSectionSchema
);
