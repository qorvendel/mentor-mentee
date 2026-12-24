import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

/** Supporting catalog: an admission cohort such as 2024-2028. */
export interface IMongoBatch {
  code: string;
  label: string;
  name?: string;
  admissionYear: string;
  graduationYear: string;
  startYear?: number;
  endYear?: number;
  courseDuration: number;
  department?: Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const BatchSchema = new Schema<IMongoBatch>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Batch code must look like 2024-2028'],
    },
    label: { type: String, required: true, trim: true },
    name: { type: String, trim: true, uppercase: true },
    admissionYear: { type: String, required: true, match: [/^\d{4}$/, 'Enter a 4-digit year'] },
    graduationYear: { type: String, required: true, match: [/^\d{4}$/, 'Enter a 4-digit year'] },
    startYear: { type: Number, min: 1990, max: 2100 },
    endYear: { type: Number, min: 1990, max: 2100 },
    courseDuration: { type: Number, required: true, min: 1, max: 8, default: 4 },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    isActive: { type: Boolean, default: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.batches }
);

BatchSchema.pre('validate', function () {
  // Bidirectional parity between local `{ name, startYear, endYear }` and canonical fields.
  const hasRange = typeof this.startYear === 'number' && typeof this.endYear === 'number';
  const derivedName = this.name || (hasRange ? `${this.startYear}-${this.endYear}` : undefined);
  if (!this.code && derivedName) this.code = String(derivedName).trim().toUpperCase();
  if (!this.label && (derivedName || this.code)) this.label = String(derivedName || this.code).trim();
  if (!this.name && this.code) this.name = this.code;
  if (!this.admissionYear && typeof this.startYear === 'number') {
    this.admissionYear = String(this.startYear);
  }
  if (!this.graduationYear && typeof this.endYear === 'number') {
    this.graduationYear = String(this.endYear);
  }
  if (typeof this.startYear !== 'number' && /^\d{4}$/.test(String(this.admissionYear || ''))) {
    this.startYear = Number(this.admissionYear);
  }
  if (typeof this.endYear !== 'number' && /^\d{4}$/.test(String(this.graduationYear || ''))) {
    this.endYear = Number(this.graduationYear);
  }
  if (typeof this.startYear === 'number' && typeof this.endYear === 'number' && !this.courseDuration) {
    this.courseDuration = Math.max(1, Math.min(8, this.endYear - this.startYear));
  }
});

BatchSchema.index({ department: 1, isActive: 1 });

export const MongoBatch = registerModel<IMongoBatch>(mongoose, MONGO_MODEL_NAMES.Batch, BatchSchema);
