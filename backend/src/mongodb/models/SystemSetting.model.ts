import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  registerModel,
} from '../common.js';

export const MONGO_SYSTEM_SETTING_VALUE_TYPES = ['string', 'number', 'boolean', 'json'] as const;
export const MONGO_SYSTEM_SETTING_CATEGORIES = [
  'schedule',
  'feature_flag',
  'early_warning',
  'bootstrap',
  'general',
] as const;

/** Secrets, passwords, tokens, and API keys belong in env/vault, never here. */
export const FORBIDDEN_SETTING_KEY_PATTERN =
  /password|secret|api[_-]?key|token|private[_-]?key|credential/i;

/**
 * Architectural Decision G: Unique non-secret application configuration store
 * supporting typed hints and validation while preserving existing string value
 * parity with local `system_settings.json`.
 */
export interface IMongoSystemSetting {
  key: string;
  value: string;
  valueType: (typeof MONGO_SYSTEM_SETTING_VALUE_TYPES)[number];
  category: (typeof MONGO_SYSTEM_SETTING_CATEGORIES)[number];
  isPublic: boolean;
  description?: string;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const SystemSettingSchema = new Schema<IMongoSystemSetting>(
  {
    key: {
      type: String,
      required: [true, 'Setting key is required'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[a-z0-9][a-z0-9_.-]{1,100}$/, 'Setting key must use lowercase letters, digits, underscores, dots, or hyphens'],
      validate: {
        validator: (value: string) => !FORBIDDEN_SETTING_KEY_PATTERN.test(value),
        message: 'SystemSetting cannot store secrets, tokens, API keys, or credentials',
      },
    },
    value: { type: String, required: [true, 'Setting value is required'] },
    valueType: {
      type: String,
      enum: MONGO_SYSTEM_SETTING_VALUE_TYPES,
      default: 'string',
    },
    category: {
      type: String,
      enum: MONGO_SYSTEM_SETTING_CATEGORIES,
      default: 'general',
      index: true,
    },
    isPublic: { type: Boolean, default: false },
    description: { type: String, trim: true, maxlength: 500 },
    updatedBy: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.User },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.systemSettings }
);

export const MongoSystemSetting = registerModel<IMongoSystemSetting>(
  mongoose,
  MONGO_MODEL_NAMES.SystemSetting,
  SystemSettingSchema
);
