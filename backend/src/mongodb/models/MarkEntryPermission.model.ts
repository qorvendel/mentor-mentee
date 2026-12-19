import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';
import { MONGO_INTERNAL_MARK_TYPES, type MongoInternalMarkType } from './InternalMark.model.js';

/** Admin-controlled singleton window governing internal mark edits. */
export interface IMongoMarkEntryPermission {
  key: string;
  enabled: boolean;
  markTypes: MongoInternalMarkType[];
  durationDays: number;
  startsAt?: Date;
  expiresAt?: Date;
  updatedBy?: Types.ObjectId;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const MarkEntryPermissionSchema = new Schema<IMongoMarkEntryPermission>(
  {
    key: {
      type: String,
      required: [true, 'Permission key is required'],
      unique: true,
      trim: true,
      default: 'mark_entry',
    },
    enabled: { type: Boolean, required: true, default: false },
    markTypes: {
      type: [{ type: String, enum: MONGO_INTERNAL_MARK_TYPES }],
      default: () => [],
    },
    durationDays: {
      type: Number,
      required: true,
      min: 1,
      max: 365,
      default: 7,
    },
    startsAt: { type: Date },
    expiresAt: { type: Date },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
    updatedByName: { type: String, trim: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.markEntryPermissions }
);

MarkEntryPermissionSchema.index({ enabled: 1, expiresAt: 1 });

export const MongoMarkEntryPermission = registerModel<IMongoMarkEntryPermission>(
  mongoose,
  MONGO_MODEL_NAMES.MarkEntryPermission,
  MarkEntryPermissionSchema
);
