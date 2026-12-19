/**
 * PHASE 10.A - STAGING MONGODB TARGET SAFETY (OFFLINE)
 * ====================================================
 * Verifies staging-target safety guards without opening any MongoDB connection.
 *
 * Run: npm run test:mongodb-staging-safety
 */
import assert from 'node:assert/strict';
import {
  assertMongoTargetSafe,
  getMongoTargetSafety,
  isMongoPersistenceEnabled,
  redactMongoUri,
  resolveMongoConfig,
} from '../mongodb/connection.js';

type EnvSnapshot = Record<string, string | undefined>;

const ENV_KEYS = [
  'NODE_ENV',
  'MONGODB_URI',
  'MONGODB_ATLAS_URI',
  'MONGODB_LOCAL_URI',
  'MONGODB_DB_NAME',
  'MONGODB_STAGING_MODE',
  'MONGODB_ALLOWED_HOSTS',
  'MONGODB_ALLOWED_DB_NAMES',
  'MONGODB_ALLOW_REMOTE_IN_PRODUCTION',
  'MONGODB_PERSISTENCE_ENABLED',
  'MONGODB_PERSISTENCE_STRICT',
];

function snapshotEnv(): EnvSnapshot {
  const snap: EnvSnapshot = {};
  for (const key of ENV_KEYS) snap[key] = process.env[key];
  return snap;
}

function restoreEnv(snap: EnvSnapshot): void {
  for (const key of ENV_KEYS) {
    const value = snap[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearMongoEnv(): void {
  for (const key of ENV_KEYS) delete process.env[key];
  process.env.NODE_ENV = 'test';
}

const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  const snap = snapshotEnv();
  try {
    clearMongoEnv();
    await fn();
    checks.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    checks.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  } finally {
    restoreEnv(snap);
  }
}

async function main(): Promise<void> {
  console.log('==============================================================');
  console.log('PHASE 10.A - STAGING MONGODB TARGET SAFETY (OFFLINE)');
  console.log('==============================================================\n');

  await check('1. Unconfigured MongoDB is safe and persistence remains disabled by default', () => {
    const cfg = resolveMongoConfig();
    const safety = getMongoTargetSafety(cfg, false);
    assert.equal(safety.ok, true);
    assert.equal(safety.configured, false);
    assert.equal(isMongoPersistenceEnabled(), false);
  });

  await check('2. Local loopback Mongo target is allowed for local development', () => {
    process.env.MONGODB_LOCAL_URI = 'mongodb://127.0.0.1:27017';
    process.env.MONGODB_DB_NAME = 'ksrce_mentor_mentee_local';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, true);
    assert.deepEqual(safety.reasons, []);
    assert.doesNotThrow(() => assertMongoTargetSafe(resolveMongoConfig(), true));
  });

  await check('3. Remote Mongo target is blocked without staging mode and allowlists', () => {
    process.env.MONGODB_URI = 'mongodb+srv://user:secret@example-cluster.mongodb.net/?retryWrites=true&w=majority';
    process.env.MONGODB_DB_NAME = 'ksrce_staging';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, false);
    assert.ok(safety.reasons.some((r) => r.includes('MONGODB_STAGING_MODE=true')));
    assert.ok(safety.reasons.some((r) => r.includes('MONGODB_ALLOWED_HOSTS')));
    assert.ok(safety.reasons.some((r) => r.includes('MONGODB_ALLOWED_DB_NAMES')));
    assert.throws(() => assertMongoTargetSafe(resolveMongoConfig(), true), /staging safety guard/i);
  });

  await check('4. Remote target is blocked when host allowlist does not match', () => {
    process.env.MONGODB_URI = 'mongodb+srv://user:secret@example-cluster.mongodb.net/?retryWrites=true&w=majority';
    process.env.MONGODB_DB_NAME = 'ksrce_staging';
    process.env.MONGODB_STAGING_MODE = 'true';
    process.env.MONGODB_ALLOWED_HOSTS = 'other-host.example.net';
    process.env.MONGODB_ALLOWED_DB_NAMES = 'ksrce_staging';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, false);
    assert.ok(safety.reasons.some((r) => r.includes('host is not in MONGODB_ALLOWED_HOSTS')));
  });

  await check('5. Remote target is blocked when DB name allowlist does not match', () => {
    process.env.MONGODB_URI = 'mongodb+srv://user:secret@example-cluster.mongodb.net/?retryWrites=true&w=majority';
    process.env.MONGODB_DB_NAME = 'ksrce_production';
    process.env.MONGODB_STAGING_MODE = 'true';
    process.env.MONGODB_ALLOWED_HOSTS = 'example-cluster.mongodb.net';
    process.env.MONGODB_ALLOWED_DB_NAMES = 'ksrce_staging';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, false);
    assert.ok(safety.reasons.some((r) => r.includes('database name is not in MONGODB_ALLOWED_DB_NAMES')));
  });

  await check('6. Remote staging target is allowed only when staging mode and allowlists match', () => {
    process.env.MONGODB_URI = 'mongodb+srv://user:secret@example-cluster.mongodb.net/?retryWrites=true&w=majority';
    process.env.MONGODB_DB_NAME = 'ksrce_staging';
    process.env.MONGODB_STAGING_MODE = 'true';
    process.env.MONGODB_ALLOWED_HOSTS = 'example-cluster.mongodb.net';
    process.env.MONGODB_ALLOWED_DB_NAMES = 'ksrce_staging';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, true);
    assert.deepEqual(safety.reasons, []);
    assert.doesNotThrow(() => assertMongoTargetSafe(resolveMongoConfig(), true));
  });

  await check('7. Persistence enablement is blocked without staging mode (even for local targets)', () => {
    process.env.MONGODB_LOCAL_URI = 'mongodb://127.0.0.1:27017';
    process.env.MONGODB_DB_NAME = 'ksrce_mentor_mentee_local';
    process.env.MONGODB_PERSISTENCE_ENABLED = 'true';
    const safety = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(safety.ok, false);
    assert.ok(safety.reasons.some((r) => r.includes('MONGODB_PERSISTENCE_ENABLED requires MONGODB_STAGING_MODE=true')));
  });

  await check('8. Remote target is blocked in production unless explicitly allowed and allowlists match', () => {
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_URI = 'mongodb+srv://user:secret@example-cluster.mongodb.net/?retryWrites=true&w=majority';
    process.env.MONGODB_DB_NAME = 'ksrce_staging';
    process.env.MONGODB_STAGING_MODE = 'true';
    process.env.MONGODB_ALLOWED_HOSTS = 'example-cluster.mongodb.net';
    process.env.MONGODB_ALLOWED_DB_NAMES = 'ksrce_staging';
    const blocked = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(blocked.ok, false);
    assert.ok(blocked.reasons.some((r) => r.includes('blocked when NODE_ENV=production')));

    process.env.MONGODB_ALLOW_REMOTE_IN_PRODUCTION = 'true';
    const allowed = getMongoTargetSafety(resolveMongoConfig(), true);
    assert.equal(allowed.ok, true);
  });

  await check('9. Mongo URI redaction hides credentials', () => {
    const redacted = redactMongoUri('mongodb+srv://admin:super-secret@example-cluster.mongodb.net/mydb?retryWrites=true');
    assert.equal(redacted.includes('super-secret'), false);
    assert.equal(redacted.includes('admin'), false);
    assert.equal(redacted.includes('***:***@'), true);
    assert.equal(redacted.includes('example-cluster.mongodb.net'), true);
  });

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((c) => c.name).join('; ')}`);
    process.exit(1);
  }
  console.log('All Phase 10.A staging safety checks passed (offline, no DB connection).');
  process.exit(0);
}

main().catch((err) => {
  console.error('Phase 10.A staging safety suite error:', err);
  process.exit(1);
});
