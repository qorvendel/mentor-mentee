import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoMonthlyProgress {
  student: Types.ObjectId;
  mentor: Types.ObjectId;
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  academicYear: string;
  monthName: string;
  academicRating: number;
  academicNotes?: string;
  placementRating: number;
  placementNotes?: string;
  ecRating: number;
  ecNotes?: string;
  innovationRating: number;
  innovationNotes?: string;
  skillRating: number;
  skillNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ratingField = { type: Number, min: 1, max: 5, default: 4 } as const;

const MonthlyProgressSchema = new Schema<IMongoMonthlyProgress>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    mentor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Faculty,
      required: [true, 'Mentor is required'],
      index: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      index: true,
    },
    departmentCode: { type: String, uppercase: true, trim: true, index: true },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
      default: '2026-2027',
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
      index: true,
    },
    monthName: {
      type: String,
      required: [true, 'Month name or evaluation interval is required'],
      default: 'End of Month 1',
      trim: true,
    },
    academicRating: ratingField,
    academicNotes: { type: String, default: '' },
    placementRating: ratingField,
    placementNotes: { type: String, default: '' },
    ecRating: ratingField,
    ecNotes: { type: String, default: '' },
    innovationRating: ratingField,
    innovationNotes: { type: String, default: '' },
    skillRating: ratingField,
    skillNotes: { type: String, default: '' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.monthlyProgresses }
);

MonthlyProgressSchema.index({ academicYear: 1, monthName: 1 });
MonthlyProgressSchema.index({ student: 1, academicYear: 1, monthName: 1 });
MonthlyProgressSchema.index({ mentor: 1, academicYear: -1 });

export const MongoMonthlyProgress = registerModel<IMongoMonthlyProgress>(
  mongoose,
  MONGO_MODEL_NAMES.MonthlyProgress,
  MonthlyProgressSchema
);
