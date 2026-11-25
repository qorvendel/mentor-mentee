import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';

export type SnhAssignmentStatus = 'ACTIVE' | 'COMPLETED' | 'INACTIVE';

export interface ISnhMentorAssignment extends LocalDocument {
  student: LocalId;
  mentor: LocalId;
  studentDepartment: LocalId;
  mentorDepartment: LocalId;
  academicYear?: string;
  assignedFrom: Date | string;
  assignedUntil?: Date | string;
  status: SnhAssignmentStatus;
  assignedBy: LocalId;
  notes?: string;
  changeReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const SnhMentorAssignmentSchema = new Schema<ISnhMentorAssignment>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    mentor: {
      type: 'ObjectId',
      ref: 'Faculty',
      required: true,
      index: true,
    },
    studentDepartment: {
      type: 'ObjectId',
      ref: 'Department',
      required: true,
      index: true,
    },
    mentorDepartment: {
      type: 'ObjectId',
      ref: 'Department',
      required: true,
      index: true,
    },
    academicYear: {
      type: String,
      trim: true,
    },
    assignedFrom: {
      type: Date,
      default: Date.now,
      required: true,
    },
    assignedUntil: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    assignedBy: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    changeReason: {
      type: String,
      trim: true,
      default: 'Initial SNH Allocation',
    },
  },
  {
    timestamps: true,
    collection: 'snh_mentor_assignments',
  }
);

// Indexes for fast querying & lookup
SnhMentorAssignmentSchema.index({ student: 1, status: 1 });
SnhMentorAssignmentSchema.index({ mentor: 1, status: 1 });
SnhMentorAssignmentSchema.index({ assignedFrom: -1 });

export const SnhMentorAssignment = defineModel<ISnhMentorAssignment>(
  'SnhMentorAssignment',
  SnhMentorAssignmentSchema
);
