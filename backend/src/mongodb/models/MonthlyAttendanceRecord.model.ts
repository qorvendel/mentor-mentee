import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/**
 * Canonical MongoDB form of the active monthly attendance ledger.
 *
 * The application imports Excel attendance in monthly aggregates (one row per
 * student per month), not as per-day events. `AttendanceRecord` remains the
 * event-level schema for future fine-grained imports; this model is the 1:1
 * Mongo target for the existing attendance API so reports never lose the
 * working/present/absent counts.
 */
export interface IMongoMonthlyAttendanceRecord {
  student: Types.ObjectId;
  registerNumber: string;
  studentName?: string;
  department: Types.ObjectId;
  batch?: Types.ObjectId;
  year: number;
  section: string;
  academicYear?: string;
  month: string;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  attendancePercentage: number;
  isLowAttendance: boolean;
  uploadedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyAttendanceRecordSchema = new Schema<IMongoMonthlyAttendanceRecord>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      index: true,
    },
    registerNumber: { type: String, required: true, trim: true, index: true },
    studentName: { type: String, trim: true, default: '' },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: true,
      index: true,
    },
    batch: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Batch },
    year: { type: Number, required: true, min: 1, index: true },
    section: { type: String, required: true, trim: true, uppercase: true, index: true },
    academicYear: { type: String, trim: true, default: '' },
    month: { type: String, required: true, trim: true, index: true },
    workingDays: { type: Number, required: true, min: 1 },
    presentDays: { type: Number, required: true, min: 0 },
    absentDays: { type: Number, required: true, min: 0 },
    attendancePercentage: { type: Number, required: true, min: 0, max: 100 },
    isLowAttendance: { type: Boolean, required: true, default: false, index: true },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: true,
    },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.monthlyAttendanceRecords }
);

MonthlyAttendanceRecordSchema.index({ department: 1, year: 1, section: 1, month: 1 });
MonthlyAttendanceRecordSchema.index({ student: 1, month: 1 }, { unique: true });
MonthlyAttendanceRecordSchema.index({ registerNumber: 1, month: 1 });

export const MongoMonthlyAttendanceRecord = registerModel<IMongoMonthlyAttendanceRecord>(
  mongoose,
  MONGO_MODEL_NAMES.MonthlyAttendanceRecord,
  MonthlyAttendanceRecordSchema
);
