import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/**
 * Audit snapshot recorded whenever an academic session transition is confirmed
 * (one unique confirmation record per target academic session).
 */
export interface IMongoAcademicYearPromotion {
  academicYear: string;
  fromAcademicYear: string;
  confirmedBy: Types.ObjectId;
  completedClassCount: number;
  pendingSetupCount: number;
  confirmedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AcademicYearPromotionSchema = new Schema<IMongoAcademicYearPromotion>(
  {
    academicYear: {
      type: String,
      required: [true, 'Target academic year is required'],
      unique: true,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic year must look like 2026-2027'],
    },
    fromAcademicYear: {
      type: String,
      required: [true, 'Source academic year is required'],
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Source academic year must look like 2025-2026'],
    },
    confirmedBy: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'Confirming user is required'],
    },
    completedClassCount: { type: Number, default: 0, min: 0 },
    pendingSetupCount: { type: Number, default: 0, min: 0 },
    confirmedAt: { type: Date, required: true, default: Date.now },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.academicYearPromotions }
);

AcademicYearPromotionSchema.index({ confirmedAt: -1 });

export const MongoAcademicYearPromotion = registerModel<IMongoAcademicYearPromotion>(
  mongoose,
  MONGO_MODEL_NAMES.AcademicYearPromotion,
  AcademicYearPromotionSchema
);
