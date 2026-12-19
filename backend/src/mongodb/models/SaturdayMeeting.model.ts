import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  DATE_ONLY_PATTERN,
  MENTORING_EVIDENCE_REF_FIELDS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import type { IMongoMeetingEvidenceRef } from './Meeting.model.js';

export interface IMongoSaturdayMeetingAttendance {
  student: Types.ObjectId;
  registerNumber: string;
  studentName: string;
  attendanceStatus: 'PRESENT' | 'ABSENT';
}

/**
 * Architectural Decision D: Cohort-level header for common Saturday mentoring
 * meetings and +2 attendance point awards. Pairwise per-student rows live in
 * MongoMeeting (`meetings`), keeping session rosters and achievement point
 * credits distinct from individual student meeting histories.
 */
export interface IMongoSaturdayMeeting {
  mentor: Types.ObjectId;
  meetingDate: string;
  meetingTime: string;
  location: string;
  challengesDiscussed: string;
  correctiveAction: string;
  mentorRemarks: string;
  attendanceList: IMongoSaturdayMeetingAttendance[];
  presentStudentIds: Types.ObjectId[];
  absentStudentIds: Types.ObjectId[];
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  pointsAwardedPerPresentStudent: number;
  totalPointsAwarded: number;
  evidence: IMongoMeetingEvidenceRef[];
  evidenceGroupId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SaturdayAttendanceSubSchema = new Schema<IMongoSaturdayMeetingAttendance>(
  {
    student: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Student, required: true },
    registerNumber: { type: String, required: true, trim: true, uppercase: true },
    studentName: { type: String, required: true, trim: true },
    attendanceStatus: { type: String, enum: ['PRESENT', 'ABSENT'], required: true },
  },
  { _id: false }
);

const EvidenceRefSubSchema = new Schema<IMongoMeetingEvidenceRef>(
  { ...MENTORING_EVIDENCE_REF_FIELDS },
  { _id: false }
);

const SaturdayMeetingSchema = new Schema<IMongoSaturdayMeeting>(
  {
    mentor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Faculty,
      required: [true, 'Mentor is required'],
      index: true,
    },
    meetingDate: {
      type: String,
      required: [true, 'Meeting date is required'],
      trim: true,
      match: [DATE_ONLY_PATTERN, 'Meeting date must use YYYY-MM-DD format'],
      index: true,
    },
    meetingTime: { type: String, default: '10:30 AM', trim: true },
    location: { type: String, default: 'Faculty Cabin', trim: true },
    challengesDiscussed: { type: String, trim: true, default: '' },
    correctiveAction: { type: String, trim: true, default: '' },
    mentorRemarks: { type: String, trim: true, default: '' },
    attendanceList: { type: [SaturdayAttendanceSubSchema], default: () => [] },
    presentStudentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Student }],
      default: () => [],
    },
    absentStudentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Student }],
      default: () => [],
    },
    totalStudents: { type: Number, min: 0, default: 0 },
    presentCount: { type: Number, min: 0, default: 0 },
    absentCount: { type: Number, min: 0, default: 0 },
    pointsAwardedPerPresentStudent: { type: Number, min: 0, default: 2 },
    totalPointsAwarded: { type: Number, min: 0, default: 0 },
    evidence: { type: [EvidenceRefSubSchema], default: () => [] },
    evidenceGroupId: { type: String, index: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.saturdayMeetings }
);

SaturdayMeetingSchema.index(
  { mentor: 1, meetingDate: 1 },
  { unique: true, name: 'uq_saturday_meeting_mentor_date' }
);
SaturdayMeetingSchema.index({ meetingDate: -1 });

export const MongoSaturdayMeeting = registerModel<IMongoSaturdayMeeting>(
  mongoose,
  MONGO_MODEL_NAMES.SaturdayMeeting,
  SaturdayMeetingSchema
);
