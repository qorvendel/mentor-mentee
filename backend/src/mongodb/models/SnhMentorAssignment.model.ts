import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export type MongoSnhAssignmentStatus = 'ACTIVE' | 'COMPLETED' | 'INACTIVE';

/**
 * First-year Science & Humanities (SNH) cross-department mentor allocation.
 * Logically separate from regular department-scoped MongoMentorAssignment.
 */
export interface IMongoSnhMentorAssignment {
  student: Types.ObjectId;
  mentor: Types.ObjectId;
  studentDepartment: Types.ObjectId;
  mentorDepartment: Types.ObjectId;
  academicYear?: string;
  assignedFrom: Date;
  assignedUntil?: Date;
  status: MongoSnhAssignmentStatus;
  assignedBy: Types.ObjectId;
  notes?: string;
  changeReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SnhMentorAssignmentSchema = new Schema<IMongoSnhMentorAssignment>(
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
    studentDepartment: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Student department is required'],
      index: true,
    },
    mentorDepartment: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Mentor department is required'],
      index: true,
    },
    academicYear: {
      type: String,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    assignedFrom: { type: Date, default: Date.now, required: true },
    assignedUntil: { type: Date },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    assignedBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Assigning user is required'],
    },
    notes: { type: String, trim: true, default: '' },
    changeReason: { type: String, trim: true, default: 'Initial SNH Allocation' },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.snhMentorAssignments }
);

SnhMentorAssignmentSchema.index(
  { student: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'ACTIVE' },
    name: 'uq_active_snh_student',
  }
);
SnhMentorAssignmentSchema.index({ student: 1, status: 1 });
SnhMentorAssignmentSchema.index({ mentor: 1, status: 1 });
SnhMentorAssignmentSchema.index({ assignedFrom: -1 });

export const MongoSnhMentorAssignment = registerModel<IMongoSnhMentorAssignment>(
  mongoose,
  MONGO_MODEL_NAMES.SnhMentorAssignment,
  SnhMentorAssignmentSchema
);
