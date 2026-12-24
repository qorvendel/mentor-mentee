import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_EVIDENCE_CONTEXTS = ['INDIVIDUAL', 'SATURDAY_MEETING'] as const;
export const MONGO_EVIDENCE_LOCATION_STATUSES = [
  'NOT_REQUESTED',
  'CAPTURED',
  'DENIED',
  'UNAVAILABLE',
  'TIMEOUT',
  'ERROR',
] as const;
export const MONGO_EVIDENCE_PLACE_STATUSES = [
  'NOT_ATTEMPTED',
  'RESOLVED',
  'NOT_FOUND',
  'RATE_LIMITED',
  'ERROR',
  'UNAVAILABLE',
  'DISABLED',
  'MANUAL',
] as const;

/** Max compressed evidence photo size enforced at schema layer (200 KB). */
export const MAX_MENTORING_EVIDENCE_BYTES = 200 * 1024;

export interface IMongoMentoringEvidence {
  evidenceId: string;
  fileUrl: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  uploadedBy?: Types.ObjectId;
  uploadedByName?: string;
  context: (typeof MONGO_EVIDENCE_CONTEXTS)[number];
  evidenceGroupId?: string;
  meetingId?: Types.ObjectId;
  saturdayMeetingId?: Types.ObjectId;
  uploadedFile?: Types.ObjectId;
  students: string[];
  compression?: {
    quality: number;
    width: number;
    height: number;
    attempts: number;
    resized: boolean;
    maxBytes: number;
  };
  locationStatus: (typeof MONGO_EVIDENCE_LOCATION_STATUSES)[number];
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
  locationCapturedAt?: Date | null;
  placeName?: string | null;
  placeNameStatus: (typeof MONGO_EVIDENCE_PLACE_STATUSES)[number];
  placeDetails?: {
    locality?: string;
    city?: string;
    district?: string;
    state?: string;
    country?: string;
  } | null;
  placeResolvedAt?: Date | null;
  captureTime?: string | null;
  captureTimeSource?: string;
  captureTimeStatus?: string;
  uploadedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const MentoringEvidenceSchema = new Schema<IMongoMentoringEvidence>(
  {
    evidenceId: {
      type: String,
      required: [true, 'Evidence reference is required'],
      unique: true,
      trim: true,
    },
    fileUrl: { type: String, required: [true, 'Stored file reference is required'], trim: true },
    fileName: { type: String, default: '', trim: true },
    fileSize: {
      type: Number,
      required: [true, 'Stored file size is required'],
      min: 0,
      max: MAX_MENTORING_EVIDENCE_BYTES,
    },
    fileType: { type: String, default: 'image/jpeg', trim: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Faculty, index: true },
    uploadedByName: { type: String, default: '', trim: true },
    context: {
      type: String,
      enum: MONGO_EVIDENCE_CONTEXTS,
      default: 'INDIVIDUAL',
      index: true,
    },
    evidenceGroupId: { type: String, index: true },
    meetingId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Meeting, index: true },
    saturdayMeetingId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.SaturdayMeeting },
    uploadedFile: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile },
    students: { type: [String], default: () => [], index: true },
    compression: {
      quality: { type: Number, default: 0 },
      width: { type: Number, default: 0 },
      height: { type: Number, default: 0 },
      attempts: { type: Number, default: 0 },
      resized: { type: Boolean, default: false },
      maxBytes: { type: Number, default: MAX_MENTORING_EVIDENCE_BYTES },
    },
    locationStatus: {
      type: String,
      enum: MONGO_EVIDENCE_LOCATION_STATUSES,
      default: 'NOT_REQUESTED',
      index: true,
    },
    latitude: { type: Number, min: -90, max: 90, default: null },
    longitude: { type: Number, min: -180, max: 180, default: null },
    accuracyMeters: { type: Number, min: 0, default: null },
    locationCapturedAt: { type: Date, default: null },
    placeName: { type: String, trim: true, default: '' },
    placeNameStatus: {
      type: String,
      enum: MONGO_EVIDENCE_PLACE_STATUSES,
      default: 'NOT_ATTEMPTED',
    },
    placeDetails: {
      locality: { type: String, default: '' },
      city: { type: String, default: '' },
      district: { type: String, default: '' },
      state: { type: String, default: '' },
      country: { type: String, default: '' },
    },
    placeResolvedAt: { type: Date, default: null },
    captureTime: { type: String, default: null },
    captureTimeSource: { type: String, default: '' },
    captureTimeStatus: { type: String, default: 'UNAVAILABLE' },
    uploadedAt: { type: Date, default: null },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.mentoringEvidences }
);

MentoringEvidenceSchema.pre('save', function () {
  const ids = Array.isArray(this.students) ? this.students : [];
  this.students = Array.from(
    new Set(
      ids
        .map((s: any) => (s && typeof s === 'object' && s._id ? String(s._id) : String(s)))
        .filter((s: string) => s.length > 0)
    )
  );
});

MentoringEvidenceSchema.index({ evidenceGroupId: 1, context: 1 });
MentoringEvidenceSchema.index({ uploadedBy: 1, createdAt: -1 });

export const MongoMentoringEvidence = registerModel<IMongoMentoringEvidence>(
  mongoose,
  MONGO_MODEL_NAMES.MentoringEvidence,
  MentoringEvidenceSchema
);
