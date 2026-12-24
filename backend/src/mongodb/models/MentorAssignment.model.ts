import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMentorAssignmentHistoryEntry {
  previousMentor?: Types.ObjectId;
  changedBy?: Types.ObjectId;
  changedAt: Date;
  reason?: string;
}

export interface IMongoMentorAssignment {
  student: Types.ObjectId;
  mentor: Types.ObjectId;
  department: Types.ObjectId;
  /** Running app's redundant department reference and canonical code. */
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  classSection?: Types.ObjectId;
  batch?: Types.ObjectId;
  academicYear?: string;
  assignedBy?: Types.ObjectId;
  /** Catalogue timestamp. */
  assignedAt: Date;
  /** Running app's assignment window and reason. */
  assignedFrom?: Date;
  assignedUntil?: Date;
  changeReason?: string;
  status: 'ACTIVE' | 'COMPLETED' | 'TRANSFERRED' | 'REASSIGNED';
  remarks?: string;
  history: IMentorAssignmentHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const AssignmentHistorySchema = new Schema<IMentorAssignmentHistoryEntry>(
  {
    previousMentor: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty },
    changedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    changedAt: { type: Date, default: Date.now },
    reason: { type: String, trim: true },
  },
  { _id: false }
);

const MentorAssignmentSchema = new Schema<IMongoMentorAssignment>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    mentor: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Faculty,
      required: [true, 'Mentor is required'],
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: true,
    },
    departmentId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department, index: true },
    departmentCode: { type: String, uppercase: true, trim: true, index: true },
    classSection: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.ClassSection },
    batch: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Batch },
    academicYear: {
      type: String,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
      index: true,
    },
    assignedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    assignedAt: { type: Date, default: Date.now, immutable: true },
    assignedFrom: { type: Date, default: Date.now },
    assignedUntil: { type: Date },
    changeReason: { type: String, trim: true, default: 'Initial Allocation' },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'TRANSFERRED', 'REASSIGNED'],
      default: 'ACTIVE',
    },
    remarks: { type: String, trim: true },
    history: { type: [AssignmentHistorySchema], default: () => [] },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.mentorAssignments }
);

// One active mentor per student per academic session.
MentorAssignmentSchema.index(
  { student: 1, academicYear: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
    name: 'uq_active_mentor_per_student_year',
  }
);
MentorAssignmentSchema.index({ mentor: 1, status: 1 });
MentorAssignmentSchema.index({ department: 1, academicYear: 1 });
MentorAssignmentSchema.index({ classSection: 1 });

export const MongoMentorAssignment = registerModel<IMongoMentorAssignment>(
  mongoose,
  MONGO_MODEL_NAMES.MentorAssignment,
  MentorAssignmentSchema
);
