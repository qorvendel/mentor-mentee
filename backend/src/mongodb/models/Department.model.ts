import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoDepartment {
  name: string;
  code: string;
  /** Running app's optional display name for the department head. */
  hodName?: string;
  description?: string;
  head?: Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const DepartmentSchema = new Schema<IMongoDepartment>(
  {
    name: {
      type: String,
      required: [true, 'Department name is required'],
      trim: true,
    },
    code: {
      type: String,
      required: [true, 'Department code is required'],
      unique: true,
      uppercase: true,
      trim: true,
      maxlength: 20,
    },
    hodName: { type: String, trim: true },
    description: { type: String, trim: true },
    head: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty },
    isActive: { type: Boolean, default: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.departments }
);

DepartmentSchema.index({ isActive: 1 });

export const MongoDepartment = registerModel<IMongoDepartment>(
  mongoose,
  MONGO_MODEL_NAMES.Department,
  DepartmentSchema
);
