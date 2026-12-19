import { defineModel, Schema, LocalDocument } from '../services/localModel.js';

/**
 * Per-session JWT revocation ledger.
 *
 * This is deliberately NOT a cache of raw bearer tokens. Login/change-password
 * issue a random `jti`; logout stores only a SHA-256 hash of that id, the owning
 * user id and the token's own expiry. The record is pruned once the JWT could no
 * longer be used anyway.
 *
 * Stored in the same JSON collection architecture as every other record
 * (`backend/data/token_revocations.json`), so no new database or runtime
 * dependency is introduced.
 */
export interface ITokenRevocation extends LocalDocument {
  /** SHA-256 of the signed `jti` claim. The raw token is never written here. */
  jtiHash: string;
  /** User the session belonged to; used to clear records on global revocation. */
  userId: string;
  /** Expiry copied from the signed token so expired rows can be pruned safely. */
  expiresAt: Date;
  /** Why the session was revoked (audit readability only, never a secret). */
  reason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const TokenRevocationSchema = new Schema<ITokenRevocation>(
  {
    jtiHash: {
      type: String,
      required: [true, 'Token id hash is required'],
      unique: true,
      index: true,
    },
    userId: {
      type: String,
      required: [true, 'User id is required'],
      index: true,
    },
    expiresAt: {
      type: Date,
      required: [true, 'Token expiry is required'],
      index: true,
    },
    reason: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
);

export const TokenRevocation = defineModel<ITokenRevocation>('TokenRevocation', TokenRevocationSchema);
