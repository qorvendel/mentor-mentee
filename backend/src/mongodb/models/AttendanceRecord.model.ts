import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoAttendanceRecord {
  student: Types.ObjectId;
  classSection: Types.ObjectId;
  subject: Types.ObjectId;
  attendanceDate: Date;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'ON_DUTY';
  hours: number;
  markedBy?: Types.ObjectId;
  remarks?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AttendanceRecordSchema = new Schema<IMongoAttendanceRecord>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    classSection: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.ClassSection,
      required: [true, 'Class section is required'],
    },
    subject: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Subject,
      required: [true, 'Subject is required'],
    },
    attendanceDate: { type: Date, required: [true, 'Attendance date is required'] },
    status: {
      type: String,
      enum: ['PRESENT', 'ABSENT', 'LATE', 'ON_DUTY'],
      required: true,
      default: 'PRESENT',
    },
    hours: { type: Number, default: 1, min: 0, max: 12 },
    markedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    remarks: { type: String, trim: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.attendanceRecords }
);

AttendanceRecordSchema.index(
  { student: 1, subject: 1, attendanceDate: 1 },
  { unique: true, name: 'uq_student_subject_attendance_date' }
);
AttendanceRecordSchema.index({ classSection: 1, attendanceDate: -1 });
AttendanceRecordSchema.index({ student: 1, attendanceDate: -1 });
AttendanceRecordSchema.index({ status: 1, attendanceDate: -1 });

export const MongoAttendanceRecord = registerModel<IMongoAttendanceRecord>(
  mongoose,
  MONGO_MODEL_NAMES.AttendanceRecord,
  AttendanceRecordSchema
);
