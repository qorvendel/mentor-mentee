import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const FILE_STORAGE_PROVIDERS = ['LOCAL', 'S3', 'CLOUDINARY'] as const;
export type FileStorageProvider = (typeof FILE_STORAGE_PROVIDERS)[number];

/**
 * Metadata only. Existing file bytes stay in `backend/storage/uploads` and the
 * current upload/download APIs remain untouched. `storageProvider` plus
 * `storageKey` make a later switch to S3 or Cloudinary a configuration change
 * rather than a schema rewrite.
 */
export interface IMongoUploadedFile {
  originalName: string;
  storedName: string;
  storageProvider: FileStorageProvider;
  storageKey: string;
  bucket?: string;
  region?: string;
  url: string;
  mimeType: string;
  size: number;
  checksum: string;
  uploadedBy?: Types.ObjectId;
  ownerModel?: string;
  ownerId?: Types.ObjectId;
  isPublic: boolean;
  status: 'ACTIVE' | 'DELETED';
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

const UploadedFileSchema = new Schema<IMongoUploadedFile>(
  {
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, trim: true },
    storageProvider: {
      type: String,
      enum: FILE_STORAGE_PROVIDERS,
      required: true,
      default: 'LOCAL',
    },
    storageKey: { type: String, required: true, trim: true },
    bucket: { type: String, trim: true },
    region: { type: String, trim: true },
    url: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, default: 'application/octet-stream' },
    size: { type: Number, required: true, default: 0, min: 0 },
    checksum: { type: String, required: true, trim: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    ownerModel: {
      type: String,
      enum: [
        MONGO_MODEL_NAMES.Student,
        MONGO_MODEL_NAMES.Faculty,
        MONGO_MODEL_NAMES.Admin,
        MONGO_MODEL_NAMES.Department,
        MONGO_MODEL_NAMES.ClassSection,
        MONGO_MODEL_NAMES.CounsellingRecord,
        MONGO_MODEL_NAMES.Certificate,
        MONGO_MODEL_NAMES.Achievement,
        MONGO_MODEL_NAMES.Announcement,
        MONGO_MODEL_NAMES.User,
        MONGO_MODEL_NAMES.StudentDocument,
        MONGO_MODEL_NAMES.MentoringEvidence,
        MONGO_MODEL_NAMES.PlacementReadinessCompletion,
        MONGO_MODEL_NAMES.StudentProgress,
        MONGO_MODEL_NAMES.AcademicEditRequest,
      ],
    },
    ownerId: { type: Schema.Types.ObjectId, refPath: 'ownerModel' },
    isPublic: { type: Boolean, default: false },
    status: { type: String, enum: ['ACTIVE', 'DELETED'], default: 'ACTIVE' },
    metadata: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { ...BASE_SCHEMA_OPTIONS, strict: false, collection: MONGO_COLLECTIONS.uploadedFiles }
);

UploadedFileSchema.index(
  { storageProvider: 1, storageKey: 1 },
  { unique: true, name: 'uq_storage_provider_key' }
);
UploadedFileSchema.index({ checksum: 1 });
UploadedFileSchema.index({ uploadedBy: 1, createdAt: -1 });
UploadedFileSchema.index({ ownerModel: 1, ownerId: 1 });
UploadedFileSchema.index({ status: 1, createdAt: -1 });

export const MongoUploadedFile = registerModel<IMongoUploadedFile>(
  mongoose,
  MONGO_MODEL_NAMES.UploadedFile,
  UploadedFileSchema
);
