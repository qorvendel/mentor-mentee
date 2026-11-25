import { defineModel, getModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import type { MentoringEvidenceRef } from './CounsellingRecord.model.js';

export interface ISaturdayMeetingAttendance {
  student: LocalId;
  registerNumber: string;
  studentName: string;
  attendanceStatus: 'PRESENT' | 'ABSENT';
}

export interface ISaturdayMeeting extends LocalDocument {
  mentor: LocalId;
  meetingDate: string; // YYYY-MM-DD
  meetingTime: string;
  location: string;
  challengesDiscussed: string;
  correctiveAction: string;
  mentorRemarks?: string;
  attendanceList: ISaturdayMeetingAttendance[];
  presentStudentIds: LocalId[];
  absentStudentIds: LocalId[];
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  pointsAwardedPerPresentStudent: number;
  totalPointsAwarded: number;
  evidence: MentoringEvidenceRef[];
  evidenceGroupId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SaturdayMeetingSchema = new Schema<ISaturdayMeeting>(
  {
    mentor: {
      type: 'ObjectId',
      ref: 'Faculty',
      required: true,
      index: true,
    },
    meetingDate: {
      type: String,
      required: [true, 'Meeting date is required'],
      index: true,
    },
    meetingTime: {
      type: String,
      default: '10:30 AM',
    },
    location: {
      type: String,
      default: 'Faculty Cabin',
    },
    challengesDiscussed: {
      type: String,
      trim: true,
      default: '',
    },
    correctiveAction: {
      type: String,
      trim: true,
      default: '',
    },
    mentorRemarks: {
      type: String,
      trim: true,
      default: '',
    },
    attendanceList: [
      {
        student: { type: 'ObjectId', ref: 'Student', required: true },
        registerNumber: { type: String, required: true },
        studentName: { type: String, required: true },
        attendanceStatus: { type: String, enum: ['PRESENT', 'ABSENT'], required: true },
      },
    ],
    presentStudentIds: [
      {
        type: 'ObjectId',
        ref: 'Student',
      },
    ],
    absentStudentIds: [
      {
        type: 'ObjectId',
        ref: 'Student',
      },
    ],
    totalStudents: {
      type: Number,
      default: 0,
    },
    presentCount: {
      type: Number,
      default: 0,
    },
    absentCount: {
      type: Number,
      default: 0,
    },
    pointsAwardedPerPresentStudent: {
      type: Number,
      default: 2,
    },
    totalPointsAwarded: {
      type: Number,
      default: 0,
    },
    evidence: [
      {
        evidenceId: { type: String, required: true },
        addedAt: { type: String, required: true },
        addedBy: { type: String },
      },
    ],
    evidenceGroupId: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

SaturdayMeetingSchema.index({ mentor: 1, meetingDate: -1 });

export const SaturdayMeeting = defineModel<ISaturdayMeeting>('SaturdayMeeting', SaturdayMeetingSchema);
