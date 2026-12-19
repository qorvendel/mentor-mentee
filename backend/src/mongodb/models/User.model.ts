import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  BCRYPT_HASH_PATTERN,
  EMAIL_PATTERN,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  MONGO_ROLES,
  registerModel,
  type MongoRole,
} from '../common.js';

export interface IMongoUserPreferences {
  theme?: 'light' | 'dark' | 'system' | 'midnight' | 'emerald' | 'purple' | 'neutral';
  density?: 'comfortable' | 'compact';
  fontSize?: 'normal' | 'medium' | 'large';
  reduceAnimations?: boolean;
  notifications?: {
    email?: boolean;
    inApp?: boolean;
    counselling?: boolean;
    announcements?: boolean;
    achievements?: boolean;
  };
}

/** Authentication identity shared by students, admins, faculty and guests. */
export interface IMongoUser {
  username: string;
  /** bcrypt hash only. Plaintext passwords are never represented in MongoDB. */
  passwordHash: string;
  role: MongoRole;
  email: string;
  fullName: string;
  department?: Types.ObjectId;
  departmentIds: Types.ObjectId[];
  designation?: string;
  phoneNumber?: string;
  address?: string;
  preferences?: IMongoUserPreferences;
  isActive: boolean;
  lastLoginAt?: Date;
  mustChangePassword: boolean;
  tokenVersion: number;
  passwordChangedAt?: Date;
  failedLoginAttempts: number;
  lockedUntil?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IMongoUser>(
  {
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      lowercase: true,
      trim: true,
      minlength: [3, 'Username must be at least 3 characters'],
      maxlength: [80, 'Username must not exceed 80 characters'],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
      validate: {
        validator: (value: string) => BCRYPT_HASH_PATTERN.test(value),
        message: 'Password must be stored as a bcrypt hash',
      },
    },
    role: {
      type: String,
      required: [true, 'Role is required'],
      enum: { values: MONGO_ROLES, message: '{VALUE} is not a valid role' },
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [EMAIL_PATTERN, 'Enter a valid email address'],
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
    },
    department: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department },
    departmentIds: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department }],
      default: () => [],
    },
    designation: { type: String, trim: true },
    phoneNumber: { type: String, trim: true },
    address: { type: String, trim: true },
    preferences: {
      type: {
        theme: { type: String, enum: ['light', 'dark', 'system', 'midnight', 'emerald', 'purple', 'neutral'], default: 'system' },
        density: { type: String, enum: ['comfortable', 'compact'], default: 'comfortable' },
        fontSize: { type: String, enum: ['normal', 'medium', 'large'], default: 'normal' },
        reduceAnimations: { type: Boolean, default: false },
        notifications: {
          email: { type: Boolean, default: true },
          inApp: { type: Boolean, default: true },
          counselling: { type: Boolean, default: true },
          announcements: { type: Boolean, default: true },
          achievements: { type: Boolean, default: true },
        },
      },
      default: () => ({}),
    },
    isActive: { type: Boolean, default: true },
    lastLoginAt: { type: Date },
    mustChangePassword: { type: Boolean, default: false },
    tokenVersion: { type: Number, default: 0, min: 0 },
    passwordChangedAt: { type: Date },
    failedLoginAttempts: { type: Number, default: 0, min: 0 },
    lockedUntil: { type: Date },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.users }
);

UserSchema.index({ role: 1, isActive: 1 });
UserSchema.index({ department: 1, role: 1 });
UserSchema.index({ createdAt: -1 });

export const MongoUser = registerModel<IMongoUser>(mongoose, MONGO_MODEL_NAMES.User, UserSchema);
