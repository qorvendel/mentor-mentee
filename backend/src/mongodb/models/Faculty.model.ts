import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/**
 * Faculty profile. A faculty member becomes a Mentor through a dated
 * MentorAssignment, so there is no duplicate Mentor profile collection.
 */
export interface IMongoFaculty {
  user: Types.ObjectId;
  employeeId: string;
  department: Types.ObjectId;
  /** Running app's redundant department reference and canonical code. */
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  designation?: string;
  specialization?: string;
  subjects: Types.ObjectId[];
  cabinLocation?: string;
  maxMentees: number;
  academicYear?: string;
  canMentor: boolean;
  isActive: boolean;
  joiningDate?: Date;
  officeLocation?: string;
  phoneNumber?: string;
  createdAt: Date;
  updatedAt: Date;
}

const FacultySchema = new Schema<IMongoFaculty>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'User account is required'],
      unique: true,
    },
    employeeId: {
      type: String,
      required: [true, 'Employee ID is required'],
      unique: true,
      uppercase: true,
      trim: true,
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Department is required'],
    },
    departmentId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department, index: true },
    departmentCode: { type: String, uppercase: true, trim: true, index: true },
    designation: { type: String, trim: true },
    specialization: { type: String, trim: true },
    subjects: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Subject }],
      default: () => [],
    },
    cabinLocation: { type: String, trim: true, default: 'Faculty Cabin' },
    maxMentees: { type: Number, min: 1, default: 25 },
    academicYear: {
      type: String,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    canMentor: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true },
    joiningDate: { type: Date },
    officeLocation: { type: String, trim: true },
    phoneNumber: { type: String, trim: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.faculty }
);

FacultySchema.index({ department: 1, canMentor: 1, isActive: 1 });
FacultySchema.index({ subjects: 1 });

export const MongoFaculty = registerModel<IMongoFaculty>(
  mongoose,
  MONGO_MODEL_NAMES.Faculty,
  FacultySchema
);

/** Mentor is the same profile record; exported as an alias, not a second model. */
export const MongoMentor = MongoFaculty;
