import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IInternalAssessment {
  examType: 'IA1' | 'IA2' | 'END_SEM' | 'QUIZ' | 'ASSIGNMENT' | string;
  marksObtained: number;
  maximumMarks: number;
  weightage?: number;
  subject?: Types.ObjectId;
  subjectCode?: string;
  recordedBy?: Types.ObjectId;
  recordedAt?: Date;
}

/**
 * Semester-level academic ledger, matching the existing app's one-record-per-
 * student-per-semester contract. Subject-wise marks are embedded so no extra
 * collection is required, but a Subject ObjectId can be attached for lookups.
 */
export interface IMongoAcademicRecord {
  student: Types.ObjectId;
  department?: Types.ObjectId;
  academicYear: string;
  semesterNumber: number;
  classSection?: Types.ObjectId;
  cgpa: number;
  sgpa: number;
  arrearsCount: number;
  arrearsSubjects: string;
  internalMarks: IInternalAssessment[];
  externalMarks?: number;
  grade?: string;
  credits: number;
  result: 'PASS' | 'FAIL' | 'PENDING' | 'WITHHELD';
  remarks?: string;
  recordedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const InternalAssessmentSchema = new Schema<IInternalAssessment>(
  {
    examType: { type: String, required: true, trim: true },
    marksObtained: { type: Number, required: true, min: 0 },
    maximumMarks: { type: Number, required: true, min: 1 },
    weightage: { type: Number, min: 0, max: 100 },
    subject: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Subject },
    subjectCode: { type: String, uppercase: true, trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    recordedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const AcademicRecordSchema = new Schema<IMongoAcademicRecord>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    academicYear: {
      type: String,
      required: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    semesterNumber: { type: Number, required: true, min: 1, max: 10 },
    classSection: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.ClassSection },
    cgpa: { type: Number, default: 0, min: 0, max: 10 },
    sgpa: { type: Number, default: 0, min: 0, max: 10 },
    arrearsCount: { type: Number, default: 0, min: 0 },
    arrearsSubjects: { type: String, default: '' },
    internalMarks: { type: [InternalAssessmentSchema], default: () => [] },
    externalMarks: { type: Number, min: 0 },
    grade: { type: String, trim: true, uppercase: true },
    credits: { type: Number, default: 3, min: 0, max: 20 },
    result: {
      type: String,
      enum: ['PASS', 'FAIL', 'PENDING', 'WITHHELD'],
      default: 'PENDING',
    },
    remarks: { type: String, trim: true },
    recordedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.academicRecords }
);

AcademicRecordSchema.index(
  { student: 1, semesterNumber: 1 },
  { unique: true, name: 'uq_academic_record_student_semester' }
);
AcademicRecordSchema.index({ department: 1, academicYear: 1 });
AcademicRecordSchema.index({ classSection: 1, semesterNumber: 1 });
AcademicRecordSchema.index({ result: 1 });

export const MongoAcademicRecord = registerModel<IMongoAcademicRecord>(
  mongoose,
  MONGO_MODEL_NAMES.AcademicRecord,
  AcademicRecordSchema
);
