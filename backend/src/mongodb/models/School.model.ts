import mongoose, { Schema } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoSchool {
  schoolName: string;
  city: string;
  district: string;
  state: string;
  schoolType: string;
  schoolCode?: string;
  pincode?: string;
  displayName: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const SchoolSchema = new Schema<IMongoSchool>(
  {
    schoolName: { type: String, required: [true, 'School name is required'], trim: true, index: true },
    city: { type: String, required: [true, 'City/Block is required'], trim: true, index: true },
    district: { type: String, required: [true, 'District is required'], trim: true, index: true },
    state: { type: String, default: 'Tamil Nadu', trim: true },
    schoolType: { type: String, trim: true, default: 'Other' },
    schoolCode: { type: String, trim: true, index: true, sparse: true },
    pincode: { type: String, trim: true },
    displayName: { type: String, required: [true, 'Display name is required'], trim: true, index: true },
    isActive: { type: Boolean, default: true, index: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.schools }
);

SchoolSchema.index(
  { schoolName: 'text', city: 'text', district: 'text', displayName: 'text' },
  {
    weights: { schoolName: 10, displayName: 8, city: 5, district: 3 },
    name: 'SchoolSearchIndex',
  }
);
SchoolSchema.index({ district: 1, city: 1, schoolName: 1 });
SchoolSchema.index({ isActive: 1, schoolName: 1 });

export const MongoSchool = registerModel<IMongoSchool>(
  mongoose,
  MONGO_MODEL_NAMES.School,
  SchoolSchema
);
