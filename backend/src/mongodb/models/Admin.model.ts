import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/** Admin-specific profile; authentication identity lives in the Users collection. */
export interface IMongoAdmin {
  user: Types.ObjectId;
  role: 'ADMIN' | 'PRINCIPAL' | 'DIRECTOR';
  employeeId?: string;
  designation?: string;
  scope: 'INSTITUTE' | 'DEPARTMENT';
  departmentIds: Types.ObjectId[];
  permissions: string[];
  isActive: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const AdminSchema = new Schema<IMongoAdmin>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'User account is required'],
      unique: true,
    },
    role: {
      type: String,
      required: true,
      enum: ['ADMIN', 'PRINCIPAL', 'DIRECTOR'],
      default: 'ADMIN',
    },
    employeeId: {
      type: String,
      unique: true,
      sparse: true,
      uppercase: true,
      trim: true,
    },
    designation: { type: String, trim: true },
    scope: { type: String, enum: ['INSTITUTE', 'DEPARTMENT'], default: 'INSTITUTE' },
    departmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department }],
      default: () => [],
    },
    permissions: { type: [String], default: () => [] },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.admins }
);

AdminSchema.index({ role: 1, isActive: 1 });
AdminSchema.index({ departmentIds: 1 });

export const MongoAdmin = registerModel<IMongoAdmin>(mongoose, MONGO_MODEL_NAMES.Admin, AdminSchema);
