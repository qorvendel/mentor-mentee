import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoAcademicRecord } from '../mongodb/models/AcademicRecord.model.js';
import { ACADEMIC_YEAR_PATTERN } from '../utils/academicYear.util.js';

export interface IClearedSubject {
  subjectCode: string;
  clearedInSemester: number;
  originalSemester?: number;
  clearedDate?: string;
  remarks?: string;
}

export interface IArrearSubjectDetail {
  subjectCode: string;
  subjectName: string;
}

export interface IAcademicRecord extends LocalDocument {
  student: LocalId;
  departmentId?: LocalId;
  departmentCode?: string;
  academicYear?: string;
  semesterNumber: number;
  cgpa: number;
  sgpa: number;
  /**
   * Derived from `arrearSubjectDetails` on every write. Retained for
   * backwards compatibility / fast filtering, never treated as the source
   * of truth (see utils/arrears.util.ts).
   */
  arrearsCount: number;
  arrearsSubjects: string;
  /** Authoritative structured arrear list, including subject names. */
  arrearSubjectDetails?: IArrearSubjectDetail[];
  clearedSubjects?: IClearedSubject[];
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AcademicRecordSchema = new Schema<IAcademicRecord>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    departmentId: {
      type: 'ObjectId',
      ref: 'Department',
      index: true,
    },
    departmentCode: {
      type: String,
      uppercase: true,
      trim: true,
      index: true,
    },
    academicYear: {
      type: String,
      trim: true,
      pattern: ACADEMIC_YEAR_PATTERN,
      index: true,
    },
    semesterNumber: {
      type: Number,
      required: true,
      min: 1,
      max: 8,
    },
    cgpa: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
    },
    sgpa: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
    },
    arrearsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    arrearsSubjects: {
      type: String,
      default: '',
      trim: true,
    },
    arrearSubjectDetails: [
      {
        subjectCode: { type: String, trim: true, uppercase: true },
        subjectName: { type: String, trim: true, default: 'Not Provided' },
      },
    ],
    clearedSubjects: [
      {
        subjectCode: { type: String, trim: true, uppercase: true },
        clearedInSemester: { type: Number, min: 1, max: 8 },
        originalSemester: { type: Number, min: 1, max: 8 },
        clearedDate: { type: String },
        remarks: { type: String, trim: true },
      },
    ],
    remarks: {
      type: String,
      default: '',
      trim: true,
    },
    /**
     * One-time student editing state per semester.
     * NOT_EDITED: first edit not yet used.
     * EDITED_AND_LOCKED: one-time edit completed, student cannot edit directly again.
     * CORRECTION_PENDING: correction request submitted, awaiting review.
     * CORRECTION_APPROVED: correction approved, record updated.
     * CORRECTION_REJECTED: correction rejected, original value preserved.
     */
    studentEditStatus: {
      type: String,
      enum: ['NOT_EDITED', 'EDITED_AND_LOCKED', 'CORRECTION_PENDING', 'CORRECTION_APPROVED', 'CORRECTION_REJECTED'],
      default: 'NOT_EDITED',
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound unique index ensuring one record per student per semester
AcademicRecordSchema.index({ student: 1, semesterNumber: 1 }, { unique: true });

/** Local store stays first writer; MongoAcademicRecord receives opt-in write-through. */
export const AcademicRecord = defineHybridModel<IAcademicRecord>(
  'AcademicRecord',
  defineModel<IAcademicRecord>('AcademicRecord', AcademicRecordSchema),
  MongoAcademicRecord
);
