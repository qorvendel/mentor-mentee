/**
 * ============================================================================
 * SESSION SECURITY — JWT REVOCATION AND TOKEN VERSIONING
 * ============================================================================
 *
 * Two complementary controls are implemented here:
 *
 *  1. A per-session `jti` denylist. Login and password change issue a random
 *     `jti`. Logout writes ONLY a SHA-256 hash of that id to the existing JSON
 *     file store, so a stolen copy of the exact token stops working without
 *     forcing every other device to log in again. Raw JWTs are never persisted.
 *
 *  2. A global `User.tokenVersion` epoch. Password changes, password resets,
 *     admin-initiated invalidation and identity/role changes increment it with
 *     a single atomic `$inc`. Tokens carry the version they were issued with;
 *     `authenticate` compares it on every protected request.
 *
 * Both controls live in the same local JSON collection architecture as the
 * rest of the application. No Redis, MongoDB or new runtime dependency.
 */
import crypto from 'crypto';
import { User, TokenRevocation } from '../models/index.js';

export interface RevocableSessionClaims {
  /** User id from the signed token. */
  id?: string;
  /** Random JWT id issued with the token. Legacy tokens have none. */
  jti?: string;
  /** `exp` claim (seconds since epoch) added by jsonwebtoken. */
  exp?: number;
}

/** Non-reversible, fixed-length key for a signed `jti`. Never hash the token itself. */
export function hashTokenId(jti: string): string {
  return crypto.createHash('sha256').update(jti).digest('hex');
}

function expiryDate(exp: unknown): Date | null {
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return null;
  const date = new Date(exp * 1000);
  return Number.isFinite(date.getTime()) ? date : null;
}

let pruneCalls = 0;

/** Delete denylist rows whose JWT would be expired anyway. */
export async function pruneExpiredRevocations(): Promise<number> {
  const result = await TokenRevocation.deleteMany({ expiresAt: { $lt: new Date() } });
  return result.deletedCount ?? 0;
}

async function maybePrune(): Promise<void> {
  pruneCalls += 1;
  if (pruneCalls % 25 === 0) await pruneExpiredRevocations();
}

/**
 * Revoke one specific session.
 *
 * Returns TRUE when the token is already unusable (no jti/expiry) or once the
 * hashed jti has been recorded. Returns FALSE only for a malformed active
 * session, in which case the caller must fall back to a global version bump.
 */
export async function revokeSession(
  claims: RevocableSessionClaims,
  reason = 'logout'
): Promise<boolean> {
  if (!claims.jti || !claims.id) return false;

  const expiresAt = expiryDate(claims.exp);
  if (!expiresAt) return false;
  // An already-expired token needs no denylist row.
  if (expiresAt.getTime() <= Date.now()) return true;

  const jtiHash = hashTokenId(claims.jti);
  const existing = await TokenRevocation.findOne({ jtiHash });
  if (!existing) {
    try {
      await TokenRevocation.create({
        jtiHash,
        userId: String(claims.id),
        expiresAt,
        reason,
      });
    } catch (err: any) {
      // A concurrent logout of the same token may win the unique-index race.
      // Both requests still achieve the same result; only a different failure
      // should be surfaced.
      if (!/must be unique/i.test(err?.message || '')) throw err;
    }
  }

  await maybePrune();
  return true;
}

/** True when this exact signed session has been logged out. */
export async function isSessionRevoked(claims: RevocableSessionClaims): Promise<boolean> {
  if (!claims.jti) return false;

  const record: any = await TokenRevocation.findOne({ jtiHash: hashTokenId(claims.jti) });
  if (!record) return false;

  const expiresAt = record.expiresAt ? new Date(record.expiresAt) : null;
  if (expiresAt && Number.isFinite(expiresAt.getTime()) && expiresAt.getTime() <= Date.now()) {
    // The JWT itself has expired; the row is dead weight and can go.
    await TokenRevocation.deleteMany({ jtiHash: record.jtiHash });
    return false;
  }
  // A corrupt/missing expiry fails closed: an explicitly revoked token stays
  // revoked until an administrator clears the ledger.
  return true;
}

/** Remove per-session rows made obsolete by a global version bump. */
async function clearUserRevocations(userId: string): Promise<void> {
  await TokenRevocation.deleteMany({ userId: String(userId) });
}

/**
 * Invalidate EVERY session for a user with one atomic increment.
 *
 * `$inc` is executed inside the JSON store's single-writer lock, so concurrent
 * password resets/invalidations cannot read-modify-write the same version and
 * lose one another's increment. Returns the new version, or null if the user
 * no longer exists.
 */
export async function invalidateAllSessions(userId: string): Promise<number | null> {
  const updated: any = await User.findByIdAndUpdate(userId, { $inc: { tokenVersion: 1 } });
  if (!updated) return null;
  await clearUserRevocations(userId);
  return typeof updated.tokenVersion === 'number' ? updated.tokenVersion : 0;
}

/** Test-only helper: wipe the revocation ledger between isolated suites. */
export async function resetTokenRevocations(): Promise<void> {
  await TokenRevocation.deleteMany({});
}
