import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoFaculty } from '../mongodb/models/Faculty.model.js';
import { ACADEMIC_YEAR_PATTERN } from '../utils/academicYear.util.js';

export interface IFaculty extends LocalDocument {
  user: LocalId;
  employeeId: string;
  department: LocalId;
  departmentId?: LocalId;
  departmentCode?: string;
  academicYear?: string;
  designation: string;
  cabinLocation: string;
  phoneNumber?: string;
  maxMentees: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const FacultySchema = new Schema<IFaculty>(
  {
    user: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    employeeId: {
      type: String,
      required: [true, 'Employee ID is required'],
      unique: true,
      uppercase: true,
      trim: true,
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
    designation: {
      type: String,
      required: [true, 'Designation is required'],
      trim: true,
      default: 'Assistant Professor',
    },
    cabinLocation: {
      type: String,
      trim: true,
      default: 'Faculty Cabin',
    },
    phoneNumber: {
      type: String,
      trim: true,
    },
    maxMentees: {
      type: Number,
      default: 25,
      min: 1,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

/** Local store stays first writer; MongoFaculty receives opt-in write-through. */
export const Faculty = defineHybridModel<IFaculty>(
  'Faculty',
  defineModel<IFaculty>('Faculty', FacultySchema),
  MongoFaculty
);
