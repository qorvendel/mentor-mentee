import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_STUDENT_DOCUMENT_TYPES = [
  'student_details_form',
  'certificate',
  'other',
] as const;

export const MONGO_DOCUMENT_WATERMARK_STATUSES = [
  'applied',
  'unsupported',
  'failed',
] as const;

export const MONGO_DOCUMENT_VERIFICATION_STATUSES = [
  'Pending',
  'Approved',
  'Editing',
  'Submitted',
  'Verified',
  'Rejected',
] as const;

/**
 * Architectural Decision B: Domain-specific student document record.
 * Separated cleanly from MongoUploadedFile (physical storage metadata) while
 * holding an optional `uploadedFile` ObjectId link. Certificates continue to
 * project into MongoCertificate (`certificates`) as well.
 */
export interface IMongoStudentDocument {
  studentId: Types.ObjectId;
  uploadedFile?: Types.ObjectId;
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  academicYear?: string;
  documentType: (typeof MONGO_STUDENT_DOCUMENT_TYPES)[number] | string;
  isPrimary: boolean;
  fileName: string;
  fileUrl: string;
  uploadedBy?: Types.ObjectId;
  title: string;
  category: string;
  eventName?: string;
  organizer?: string;
  eventDate?: string;
  description?: string;
  fileType: string;
  fileSize: number;
  watermarkedFileUrl?: string;
  watermarkStatus?: (typeof MONGO_DOCUMENT_WATERMARK_STATUSES)[number];
  watermarkText?: string;
  watermarkAppliedAt?: Date | null;
  contentHash?: string;
  renderVersion?: string;
  verificationStatus: (typeof MONGO_DOCUMENT_VERIFICATION_STATUSES)[number];
  rejectionReason?: string;
  rejectedBy?: Types.ObjectId;
  rejectedDate?: Date;
  uploadedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const StudentDocumentSchema = new Schema<IMongoStudentDocument>(
  {
    studentId: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Student,
      required: [true, 'Permanent studentId is mandatory for document storage'],
      index: true,
    },
    uploadedFile: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.UploadedFile,
      index: true,
    },
    departmentId: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      index: true,
    },
    departmentCode: { type: String, uppercase: true, trim: true, index: true },
    academicYear: {
      type: String,
      trim: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
      index: true,
    },
    documentType: {
      type: String,
      enum: MONGO_STUDENT_DOCUMENT_TYPES,
      default: 'certificate',
      index: true,
    },
    isPrimary: { type: Boolean, default: false, index: true },
    fileName: { type: String, required: [true, 'File name is required'], trim: true },
    fileUrl: { type: String, required: [true, 'File URL is required'], trim: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User, index: true },
    title: {
      type: String,
      trim: true,
      default: function (this: any) {
        return this.fileName || 'Document';
      },
    },
    category: {
      type: String,
      required: [true, 'Document category is required'],
      trim: true,
      default: 'Other',
      index: true,
    },
    eventName: { type: String, trim: true, default: '' },
    organizer: { type: String, trim: true, default: '' },
    eventDate: { type: String, trim: true, default: '' },
    description: { type: String, trim: true, default: '' },
    fileType: { type: String, default: 'application/pdf', trim: true },
    fileSize: { type: Number, default: 0, min: 0 },
    watermarkedFileUrl: { type: String, trim: true, default: '' },
    watermarkStatus: {
      type: String,
      enum: MONGO_DOCUMENT_WATERMARK_STATUSES,
      default: 'unsupported',
    },
    watermarkText: { type: String, default: '' },
    watermarkAppliedAt: { type: Date, default: null },
    contentHash: { type: String, trim: true, index: true },
    renderVersion: { type: String, default: '' },
    verificationStatus: {
      type: String,
      enum: MONGO_DOCUMENT_VERIFICATION_STATUSES,
      default: 'Pending',
      index: true,
    },
    rejectionReason: { type: String, trim: true, default: '' },
    rejectedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    rejectedDate: { type: Date },
    uploadedAt: { type: Date, default: Date.now },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.studentDocuments }
);

StudentDocumentSchema.index({ studentId: 1, isPrimary: -1, uploadedAt: -1 });
StudentDocumentSchema.index({ studentId: 1, verificationStatus: 1 });
StudentDocumentSchema.index({ departmentId: 1, academicYear: 1 });

export const MongoStudentDocument = registerModel<IMongoStudentDocument>(
  mongoose,
  MONGO_MODEL_NAMES.StudentDocument,
  StudentDocumentSchema
);
