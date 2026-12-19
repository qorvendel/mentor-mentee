import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoUploadedFile } from '../mongodb/models/UploadedFile.model.js';

export interface IUploadedFileMetadata extends LocalDocument {
  originalName: string;
  storedName: string;
  storageProvider: 'LOCAL' | 'S3' | 'CLOUDINARY';
  storageKey: string;
  url: string;
  mimeType: string;
  size: number;
  checksum: string;
  uploadedBy?: LocalId;
  /** Canonical Mongo model name of the record that owns this file. */
  ownerModel?: string;
  ownerId?: LocalId;
  isPublic: boolean;
  status: 'ACTIVE' | 'DELETED';
  metadata?: Record<string, any>;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Metadata-only facade for files created outside StudentDocument (progress
 * certificates, counselling evidence and placement evidence). File BYTES stay
 * in the existing local upload directories; only the reference is mirrored to
 * MongoUploadedFile.
 */
const UploadedFileMetadataSchema = new Schema<IUploadedFileMetadata>(
  {
    originalName: { type: String, required: true, trim: true },
    storedName: { type: String, required: true, trim: true },
    storageProvider: { type: String, enum: ['LOCAL', 'S3', 'CLOUDINARY'], default: 'LOCAL', index: true },
    storageKey: { type: String, required: true, trim: true, index: true },
    url: { type: String, required: true, trim: true },
    mimeType: { type: String, required: true, default: 'application/octet-stream' },
    size: { type: Number, required: true, default: 0, min: 0 },
    checksum: { type: String, required: true, trim: true, default: '', index: true },
    uploadedBy: { type: 'ObjectId', ref: 'User', index: true },
    ownerModel: { type: String, index: true },
    ownerId: { type: 'ObjectId', index: true },
    isPublic: { type: Boolean, default: false },
    status: { type: String, enum: ['ACTIVE', 'DELETED'], default: 'ACTIVE', index: true },
    metadata: { type: 'Mixed', default: () => ({}) },
  },
  { timestamps: true }
);

export const UploadedFileMetadata = defineHybridModel<IUploadedFileMetadata>(
  'UploadedFileMetadata',
  defineModel<IUploadedFileMetadata>('UploadedFileMetadata', UploadedFileMetadataSchema),
  MongoUploadedFile
);
