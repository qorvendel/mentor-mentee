import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  MONGO_ROLES,
  registerModel,
  type MongoRole,
} from '../common.js';

export interface IMongoAnnouncement {
  title: string;
  body: string;
  category?: string;
  audience: 'ALL' | 'ROLES' | 'DEPARTMENTS' | string;
  roles: MongoRole[];
  departments: Types.ObjectId[];
  priority: 'LOW' | 'NORMAL' | 'HIGH';
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  publishedBy?: Types.ObjectId;
  publishedAt?: Date;
  startsAt?: Date;
  endsAt?: Date;
  attachments: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const AnnouncementSchema = new Schema<IMongoAnnouncement>(
  {
    title: { type: String, required: [true, 'Announcement title is required'], trim: true },
    body: { type: String, required: [true, 'Announcement body is required'], trim: true },
    category: { type: String, trim: true },
    audience: { type: String, default: 'ALL' },
    roles: { type: [{ type: String, enum: MONGO_ROLES }], default: () => [] },
    departments: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department }],
      default: () => [],
    },
    priority: { type: String, enum: ['LOW', 'NORMAL', 'HIGH'], default: 'NORMAL' },
    status: { type: String, enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'], default: 'DRAFT' },
    publishedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    publishedAt: { type: Date },
    startsAt: { type: Date },
    endsAt: { type: Date },
    attachments: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile }],
      default: () => [],
    },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.announcements }
);

AnnouncementSchema.index({ status: 1, publishedAt: -1 });
AnnouncementSchema.index({ audience: 1 });
AnnouncementSchema.index({ roles: 1 });
AnnouncementSchema.index({ departments: 1 });

export const MongoAnnouncement = registerModel<IMongoAnnouncement>(
  mongoose,
  MONGO_MODEL_NAMES.Announcement,
  AnnouncementSchema
);
