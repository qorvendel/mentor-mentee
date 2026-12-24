import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  DATE_ONLY_PATTERN,
  MENTORING_EVIDENCE_REF_FIELDS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_MEETING_TYPES = ['INDIVIDUAL', 'SATURDAY_COMMON'] as const;
export const MONGO_MEETING_ATTENDANCE_STATUSES = ['PRESENT', 'ABSENT', 'ON_DUTY'] as const;
export const MONGO_MEETING_STATUSES = ['SCHEDULED', 'COMPLETED', 'PENDING', 'PENDING_UPDATE'] as const;

export interface IMongoMeetingEvidenceRef {
  evidenceId: string;
  addedAt: string;
  addedBy: string;
}

/**
 * Architectural Decision D: Per-student mentoring meeting record.
 * Individual 1:1 sessions and per-student rows fanned out from a Saturday
 * cohort session both live here (distinguished by `meetingType` and optional
 * `saturdayMeeting` ref), keeping notifications and scheduling unified.
 */
export interface IMongoMeeting {
  student: Types.ObjectId;
  mentor: Types.ObjectId;
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  academicYear?: string;
  meetingType: (typeof MONGO_MEETING_TYPES)[number];
  saturdayMeeting?: Types.ObjectId;
  meetingDate: string;
  meetingTime: string;
  location: string;
  attendanceStatus: (typeof MONGO_MEETING_ATTENDANCE_STATUSES)[number];
  meetingStatus: (typeof MONGO_MEETING_STATUSES)[number];
  challengesDiscussed: string;
  studentFeedback: string;
  counsellingProvided: string;
  correctiveAction: string;
  followUpRequired: boolean;
  followUpDate?: string;
  mentorRemarks: string;
  evidence: IMongoMeetingEvidenceRef[];
  evidenceGroupId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const EvidenceRefSubSchema = new Schema<IMongoMeetingEvidenceRef>(
  { ...MENTORING_EVIDENCE_REF_FIELDS },
  { _id: false }
);

const MeetingSchema = new Schema<IMongoMeeting>(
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
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
      index: true,
    },
    meetingType: {
      type: String,
      enum: MONGO_MEETING_TYPES,
      default: 'INDIVIDUAL',
      index: true,
    },
    saturdayMeeting: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.SaturdayMeeting,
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
    attendanceStatus: {
      type: String,
      enum: MONGO_MEETING_ATTENDANCE_STATUSES,
      default: 'PRESENT',
    },
    meetingStatus: {
      type: String,
      enum: MONGO_MEETING_STATUSES,
      default: 'COMPLETED',
    },
    challengesDiscussed: { type: String, trim: true, default: '' },
    studentFeedback: { type: String, trim: true, default: '' },
    counsellingProvided: { type: String, trim: true, default: '' },
    correctiveAction: { type: String, trim: true, default: '' },
    followUpRequired: { type: Boolean, default: false },
    followUpDate: { type: String, trim: true },
    mentorRemarks: { type: String, trim: true, default: 'Satisfactory' },
    evidence: { type: [EvidenceRefSubSchema], default: () => [] },
    evidenceGroupId: { type: String, index: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.meetings }
);

MeetingSchema.index({ meetingDate: -1, student: 1 });
MeetingSchema.index({ mentor: 1, meetingDate: -1 });
MeetingSchema.index({ student: 1, meetingDate: -1 });

export const MongoMeeting = registerModel<IMongoMeeting>(
  mongoose,
  MONGO_MODEL_NAMES.Meeting,
  MeetingSchema
);
