import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_INTERNAL_MARK_TYPES = ['IA1', 'IA2', 'END_SEM'] as const;
export type MongoInternalMarkType = (typeof MONGO_INTERNAL_MARK_TYPES)[number];

/**
 * Architectural Decision A: Standalone subject-wise mark ledger.
 * Kept separate from MongoAcademicRecord (semester CGPA/SGPA summaries) so
 * MarkEntryPermission and MarkUpdateRequest operate cleanly per subject.
 */
export interface IMongoInternalMark {
  student: Types.ObjectId;
  subject?: Types.ObjectId;
  registerNumber: string;
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1?: number | null;
  ia2?: number | null;
  endSem?: number | null;
  updatedBy?: Types.ObjectId;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const InternalMarkSchema = new Schema<IMongoInternalMark>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    subject: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Subject,
    },
    registerNumber: {
      type: String,
      required: [true, 'Register number is required'],
      trim: true,
      uppercase: true,
      index: true,
    },
    semesterNumber: {
      type: Number,
      required: [true, 'Semester number is required'],
      min: 1,
      max: 8,
      index: true,
    },
    subjectCode: {
      type: String,
      required: [true, 'Subject code is required'],
      trim: true,
      uppercase: true,
    },
    subjectName: {
      type: String,
      required: [true, 'Subject name is required'],
      trim: true,
      maxlength: 120,
    },
    ia1: { type: Number, min: 0, max: 50, default: null },
    ia2: { type: Number, min: 0, max: 50, default: null },
    endSem: { type: Number, min: 0, max: 100, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedByName: { type: String, trim: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.internalMarks }
);

InternalMarkSchema.index(
  { student: 1, semesterNumber: 1, subjectCode: 1 },
  { unique: true, name: 'uq_internal_mark_student_sem_subject' }
);
InternalMarkSchema.index({ registerNumber: 1, semesterNumber: 1 });
InternalMarkSchema.index({ subjectCode: 1, semesterNumber: 1 });

export const MongoInternalMark = registerModel<IMongoInternalMark>(
  mongoose,
  MONGO_MODEL_NAMES.InternalMark,
  InternalMarkSchema
);
