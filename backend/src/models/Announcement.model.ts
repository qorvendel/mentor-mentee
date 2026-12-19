import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoAnnouncement } from '../mongodb/models/Announcement.model.js';

export const ANNOUNCEMENT_AUDIENCES = ['ALL', 'ROLES', 'DEPARTMENTS'] as const;
export const ANNOUNCEMENT_PRIORITIES = ['LOW', 'NORMAL', 'HIGH'] as const;
export const ANNOUNCEMENT_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;

export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

/**
 * Announcements were previously schema-only. This local facade gives the API a
 * fallback store while MongoAnnouncement is authoritative when the persistence
 * flag is enabled. Fields intentionally match the canonical Mongo schema so
 * role/department targeting survives a round trip unchanged.
 */
export interface IAnnouncement extends LocalDocument {
  title: string;
  body: string;
  category?: string;
  audience: AnnouncementAudience;
  roles: string[];
  departments: LocalId[];
  priority: AnnouncementPriority;
  status: AnnouncementStatus;
  publishedBy?: LocalId;
  publishedAt?: Date;
  startsAt?: Date;
  endsAt?: Date;
  attachments: LocalId[];
  createdAt: Date;
  updatedAt: Date;
}

const AnnouncementSchema = new Schema<IAnnouncement>(
  {
    title: { type: String, required: [true, 'Announcement title is required'], trim: true },
    body: { type: String, required: [true, 'Announcement body is required'], trim: true },
    category: { type: String, trim: true },
    audience: { type: String, enum: [...ANNOUNCEMENT_AUDIENCES], default: 'ALL', index: true },
    roles: { type: [String], default: () => [] },
    departments: { type: ['ObjectId'], ref: 'Department', default: () => [] },
    priority: { type: String, enum: [...ANNOUNCEMENT_PRIORITIES], default: 'NORMAL' },
    status: { type: String, enum: [...ANNOUNCEMENT_STATUSES], default: 'DRAFT', index: true },
    publishedBy: { type: 'ObjectId', ref: 'User' },
    publishedAt: { type: Date, index: true },
    startsAt: { type: Date },
    endsAt: { type: Date },
    attachments: { type: ['ObjectId'], ref: 'UploadedFile', default: () => [] },
  },
  { timestamps: true }
);

AnnouncementSchema.index({ status: 1, publishedAt: -1 });

export const Announcement = defineHybridModel<IAnnouncement>(
  'Announcement',
  defineModel<IAnnouncement>('Announcement', AnnouncementSchema),
  MongoAnnouncement
);
