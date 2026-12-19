import mongoose, { Schema, Types } from 'mongoose';
import {
  BASE_SCHEMA_OPTIONS,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  SHA256_HEX_PATTERN,
  registerModel,
} from '../common.js';

/**
 * Architectural Decision E: Security-only JWT session revocation ledger.
 * Stores ONLY SHA-256 digests (`jtiHash`) of revoked `jti` claims, owning `userId`,
 * `expiresAt`, and non-sensitive audit `reason`. Raw JWTs are never stored and
 * MongoDB TTL reaps expired rows automatically.
 */
export interface IMongoTokenRevocation {
  jtiHash: string;
  userId: Types.ObjectId;
  expiresAt: Date;
  reason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const TokenRevocationSchema = new Schema<IMongoTokenRevocation>(
  {
    jtiHash: {
      type: String,
      required: [true, 'Token id hash is required'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [SHA256_HEX_PATTERN, 'jtiHash must be a valid 64-character SHA-256 hex digest'],
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'User id is required'],
      index: true,
    },
    expiresAt: {
      type: Date,
      required: [true, 'Token expiry is required'],
    },
    reason: { type: String, trim: true, maxlength: 200 },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.tokenRevocations }
);

TokenRevocationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'ttl_token_revocation_expires_at' }
);
TokenRevocationSchema.index({ userId: 1, expiresAt: -1 });

export const MongoTokenRevocation = registerModel<IMongoTokenRevocation>(
  mongoose,
  MONGO_MODEL_NAMES.TokenRevocation,
  TokenRevocationSchema
);
