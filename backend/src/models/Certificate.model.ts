import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoCertificate } from '../mongodb/models/Certificate.model.js';

export const CERTIFICATE_VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type CertificateVerificationStatus = (typeof CERTIFICATE_VERIFICATION_STATUSES)[number];

/**
 * Canonical certificate domain record. The existing document/progress APIs keep
 * their own state machines; this model gives those records a 1:1 MongoDB
 * projection with ObjectId references to the student and the stored file.
 */
export interface ICertificate extends LocalDocument {
  student: LocalId;
  title: string;
  category: string;
  issuingOrganization?: string;
  issuedOn: Date;
  description?: string;
  skills: string[];
  document?: LocalId;
  verificationStatus: CertificateVerificationStatus;
  verifiedBy?: LocalId;
  verifiedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const CertificateSchema = new Schema<ICertificate>(
  {
    student: { type: 'ObjectId', ref: 'Student', required: true, index: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, required: true, default: 'Other', index: true },
    issuingOrganization: { type: String, trim: true },
    issuedOn: { type: Date, required: true, default: Date.now, index: true },
    description: { type: String, trim: true },
    skills: { type: [String], default: () => [] },
    document: { type: 'ObjectId', ref: 'UploadedFile', index: true },
    verificationStatus: {
      type: String,
      enum: [...CERTIFICATE_VERIFICATION_STATUSES],
      default: 'PENDING',
      index: true,
    },
    verifiedBy: { type: 'ObjectId', ref: 'User' },
    verifiedAt: { type: Date },
  },
  { timestamps: true }
);

export const Certificate = defineHybridModel<ICertificate>(
  'Certificate',
  defineModel<ICertificate>('Certificate', CertificateSchema),
  MongoCertificate
);
