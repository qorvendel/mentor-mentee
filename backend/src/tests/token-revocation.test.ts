/**
 * JWT SESSION SECURITY — UNIT SUITE
 * ---------------------------------------------------------------------------
 * Exercises the revocation ledger and the atomic token-version counter against
 * the real local JSON store. No HTTP server is booted here; the runtime suite
 * covers the full Express path.
 *
 * Run: npm run test:token-revocation
 */
import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import { TokenRevocation, User } from '../models/index.js';
import {
  hashTokenId,
  invalidateAllSessions,
  isSessionRevoked,
  resetTokenRevocations,
  revokeSession,
} from '../services/session-security.service.js';

const store = useTemporaryLocalStore('token-revocation-unit');
process.env.JWT_SECRET = 'token-revocation-unit-secret-not-for-production';
process.env.NODE_ENV = 'development';

const futureExp = () => Math.floor(Date.now() / 1000) + 300;

after(async () => {
  await resetTokenRevocations();
  await store.teardown();
});

beforeEach(async () => {
  await resetTokenRevocations();
});

describe('JWT revocation ledger', () => {
  it('stores only a hash of the jti — never the raw JWT', async () => {
    const jti = 'session-raw-jti-value-123';
    const rawToken = `header.${jti}.signature`;

    assert.equal(await revokeSession({ id: 'user-1', jti, exp: futureExp() }, 'logout'), true);

    const rows = await TokenRevocation.find({});
    assert.equal(rows.length, 1);
    assert.equal(rows[0].jtiHash, hashTokenId(jti));
    assert.notEqual(rows[0].jtiHash, jti);

    const serialised = JSON.stringify(rows.map((row) => row.toObject()));
    assert.ok(!serialised.includes(jti), 'raw jti leaked into the ledger');
    assert.ok(!serialised.includes(rawToken), 'raw token leaked into the ledger');

    const onDisk = path.join(store.dataDir, 'token_revocations.json');
    assert.ok(fs.existsSync(onDisk), 'revocation collection was not persisted');
    const contents = fs.readFileSync(onDisk, 'utf8');
    assert.ok(!contents.includes(jti), 'raw jti leaked onto disk');
    assert.ok(!contents.includes(rawToken), 'raw token leaked onto disk');
  });

  it('revokes exactly the logged-out session under concurrent writes', async () => {
    const sessionA = { id: 'user-2', jti: 'jti-a', exp: futureExp() };
    const sessionB = { id: 'user-2', jti: 'jti-b', exp: futureExp() };

    // Three devices/requests racing to log out the SAME token must not throw
    // on the unique jti hash and must all observe a successful revocation.
    const results = await Promise.all([
      revokeSession(sessionA, 'logout'),
      revokeSession(sessionA, 'logout'),
      revokeSession(sessionA, 'logout'),
    ]);
    assert.deepEqual(results, [true, true, true]);

    assert.equal(await isSessionRevoked(sessionA), true, 'session A was not revoked');
    assert.equal(await isSessionRevoked(sessionB), false, 'revoking A must not revoke B');
  });

  it('ignores and prunes denylist rows once the JWT would have expired', async () => {
    const claims = { id: 'user-3', jti: 'jti-expired-row', exp: futureExp() };
    await revokeSession(claims, 'logout');
    assert.equal(await isSessionRevoked(claims), true);

    const row: any = await TokenRevocation.findOne({ jtiHash: hashTokenId(claims.jti) });
    assert.ok(row, 'denylist row missing');
    await TokenRevocation.findByIdAndUpdate(row._id, {
      expiresAt: new Date(Date.now() - 60_000),
    });

    assert.equal(await isSessionRevoked(claims), false, 'expired row still blocked the token');
    assert.equal(await TokenRevocation.countDocuments({ jtiHash: hashTokenId(claims.jti) }), 0);
  });

  it('falls back to the global version for legacy tokens with no jti', async () => {
    assert.equal(await isSessionRevoked({ id: 'legacy-user' }), false);
    assert.equal(await revokeSession({ id: 'legacy-user' }), false);
  });
});

describe('Global token version', () => {
  it('increments atomically under concurrent invalidations', async () => {
    const user: any = await User.create({
      username: `revocation.concurrent.${Date.now()}`,
      passwordHash: bcrypt.hashSync('Concurrency@123', 10),
      role: 'STUDENT',
      email: `revocation.concurrent.${Date.now()}@ksrce.test`,
      fullName: 'Concurrency Fixture',
      isActive: true,
    });

    const updates = await Promise.all(
      Array.from({ length: 12 }, () => invalidateAllSessions(String(user._id)))
    );
    assert.equal(updates.length, 12);
    assert.ok(updates.every((version) => typeof version === 'number'));

    const fresh: any = await User.findById(user._id);
    assert.equal(fresh.tokenVersion, 12, 'a concurrent increment was lost');
  });

  it('clears obsolete per-session rows when all sessions are invalidated', async () => {
    const user: any = await User.create({
      username: `revocation.clear.${Date.now()}`,
      passwordHash: bcrypt.hashSync('ClearRows@123', 10),
      role: 'FACULTY',
      email: `revocation.clear.${Date.now()}@ksrce.test`,
      fullName: 'Clear Rows Fixture',
      isActive: true,
    });

    await revokeSession({ id: String(user._id), jti: 'jti-to-clear', exp: futureExp() }, 'logout');
    assert.equal(await TokenRevocation.countDocuments({ userId: String(user._id) }), 1);

    const version = await invalidateAllSessions(String(user._id));
    assert.equal(version, 1);
    assert.equal(await TokenRevocation.countDocuments({ userId: String(user._id) }), 0);
  });

  it('returns null instead of creating state for an unknown user', async () => {
    assert.equal(await invalidateAllSessions('missing-user-id'), null);
  });
});
