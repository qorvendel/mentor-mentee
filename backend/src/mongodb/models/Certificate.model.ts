import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export interface IMongoCertificate {
  student: Types.ObjectId;
  title: string;
  category: string;
  issuingOrganization?: string;
  issuedOn: Date;
  description?: string;
  skills: string[];
  document?: Types.ObjectId;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
  verifiedBy?: Types.ObjectId;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CertificateSchema = new Schema<IMongoCertificate>(
  {
    student: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Student is required'],
    },
    title: { type: String, required: [true, 'Certificate title is required'], trim: true },
    category: { type: String, required: true, trim: true, default: 'Other', index: true },
    issuingOrganization: { type: String, trim: true },
    issuedOn: { type: Date, required: true, default: Date.now },
    description: { type: String, trim: true },
    skills: { type: [String], default: () => [] },
    document: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.UploadedFile,
      unique: true,
      sparse: true,
    },
    verificationStatus: {
      type: String,
      enum: ['PENDING', 'VERIFIED', 'REJECTED'],
      default: 'PENDING',
    },
    verifiedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    verifiedAt: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.certificates }
);

CertificateSchema.index({ student: 1, issuedOn: -1 });
CertificateSchema.index({ verificationStatus: 1 });

export const MongoCertificate = registerModel<IMongoCertificate>(
  mongoose,
  MONGO_MODEL_NAMES.Certificate,
  CertificateSchema
);
