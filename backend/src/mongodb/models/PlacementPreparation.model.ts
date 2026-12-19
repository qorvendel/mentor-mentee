import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_PREPARATION_CATEGORIES = [
  'RESUME',
  'TECHNICAL_SKILLS',
  'APTITUDE',
  'COMMUNICATION',
  'PROJECTS',
  'MOCK_INTERVIEWS',
  'CERTIFICATIONS',
  'CAREER_GOALS',
  'ACADEMIC_ELIGIBILITY',
] as const;

export const MONGO_PREPARATION_STATUSES = [
  'NOT_RECORDED',
  'IN_PROGRESS',
  'COMPLETED',
] as const;

export interface IMongoPreparationItem {
  category: (typeof MONGO_PREPARATION_CATEGORIES)[number];
  status: (typeof MONGO_PREPARATION_STATUSES)[number];
  note: string;
  updatedBy?: Types.ObjectId;
  updatedByName: string;
  updatedAt?: string;
}

export interface IMongoPlacementPreparation {
  student: Types.ObjectId;
  department?: Types.ObjectId;
  registerNumber: string;
  items: IMongoPreparationItem[];
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PreparationItemSubSchema = new Schema<IMongoPreparationItem>(
  {
    category: {
      type: String,
      enum: MONGO_PREPARATION_CATEGORIES,
      required: true,
    },
    status: {
      type: String,
      enum: MONGO_PREPARATION_STATUSES,
      default: 'NOT_RECORDED',
    },
    note: { type: String, trim: true, maxlength: 500, default: '' },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedByName: { type: String, trim: true, default: '' },
    updatedAt: { type: String },
  },
  { _id: false }
);

const PlacementPreparationSchema = new Schema<IMongoPlacementPreparation>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
      unique: true,
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      index: true,
    },
    registerNumber: { type: String, trim: true, uppercase: true, default: '' },
    items: { type: [PreparationItemSubSchema], default: () => [] },
    createdBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.placementPreparations }
);

export const MongoPlacementPreparation = registerModel<IMongoPlacementPreparation>(
  mongoose,
  MONGO_MODEL_NAMES.PlacementPreparation,
  PlacementPreparationSchema
);
