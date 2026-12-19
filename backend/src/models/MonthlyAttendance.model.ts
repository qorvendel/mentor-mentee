import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoMonthlyAttendanceRecord } from '../mongodb/models/MonthlyAttendanceRecord.model.js';

export interface IMonthlyAttendance extends LocalDocument {
  student: LocalId;
  registerNumber: string;
  studentName?: string;
  department: LocalId;
  batch?: LocalId;
  year: number;
  section: string;
  academicYear?: string;
  month: string; // e.g. "2026-09" or "September 2026"
  workingDays: number;
  presentDays: number;
  absentDays: number;
  attendancePercentage: number;
  isLowAttendance: boolean; // true when attendancePercentage < 80
  uploadedBy: LocalId;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyAttendanceSchema = new Schema<IMonthlyAttendance>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    registerNumber: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    studentName: {
      type: String,
      trim: true,
      default: '',
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
      required: true,
      index: true,
    },
    batch: {
      type: 'ObjectId',
      ref: 'Batch',
    },
    year: {
      type: Number,
      required: true,
      index: true,
    },
    section: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    academicYear: {
      type: String,
      trim: true,
      default: '',
    },
    month: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    workingDays: {
      type: Number,
      required: true,
      min: 1,
    },
    presentDays: {
      type: Number,
      required: true,
      min: 0,
    },
    absentDays: {
      type: Number,
      required: true,
      min: 0,
    },
    attendancePercentage: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
    },
    isLowAttendance: {
      type: Boolean,
      required: true,
      default: false,
      index: true,
    },
    uploadedBy: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'monthly_attendances',
  }
);

MonthlyAttendanceSchema.index({ department: 1, year: 1, section: 1, month: 1 });
MonthlyAttendanceSchema.index({ student: 1, month: 1 });
MonthlyAttendanceSchema.index({ registerNumber: 1, month: 1 });

/**
 * Local JSON remains the fallback writer; the 1:1 monthly aggregate receives
 * opt-in write-through to MongoDB. Event-level `MongoAttendanceRecord` remains
 * available for a future per-day attendance source without changing this API.
 */
export const MonthlyAttendance = defineHybridModel<IMonthlyAttendance>(
  'MonthlyAttendance',
  defineModel<IMonthlyAttendance>('MonthlyAttendance', MonthlyAttendanceSchema),
  MongoMonthlyAttendanceRecord
);
