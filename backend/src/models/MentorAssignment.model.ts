import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoMentorAssignment } from '../mongodb/models/MentorAssignment.model.js';
import { ACADEMIC_YEAR_PATTERN } from '../utils/academicYear.util.js';

export type AssignmentStatus = 'ACTIVE' | 'COMPLETED' | 'TRANSFERRED';

export interface IMentorAssignment extends LocalDocument {
  student: LocalId;
  mentor: LocalId;
  department: LocalId;
  departmentId?: LocalId;
  departmentCode?: string;
  academicYear?: string;
  assignedFrom: Date | string;
  assignedUntil?: Date | string;
  status: AssignmentStatus;
  assignedBy: LocalId;
  changeReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MentorAssignmentSchema = new Schema<IMentorAssignment>(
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
    department: {
      type: 'ObjectId',
      ref: 'Department',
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
      enum: ['ACTIVE', 'COMPLETED', 'TRANSFERRED'],
      default: 'ACTIVE',
      index: true,
    },
    assignedBy: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
    },
    changeReason: {
      type: String,
      trim: true,
      default: 'Initial Allocation',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
MentorAssignmentSchema.index({ student: 1, status: 1 });
MentorAssignmentSchema.index({ mentor: 1, status: 1 });
MentorAssignmentSchema.index({ assignedFrom: -1 });

/** Local store stays first writer; MongoMentorAssignment receives opt-in write-through. */
export const MentorAssignment = defineHybridModel<IMentorAssignment>(
  'MentorAssignment',
  defineModel<IMentorAssignment>('MentorAssignment', MentorAssignmentSchema),
  MongoMentorAssignment
);
