import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  evaluateProductionConfig,
  enforceProductionConfig,
  isPersistentPath,
  RENDER_PERSISTENT_MOUNT,
} from '../config/production-config.js';

/**
 * Unit coverage for the production configuration guard.
 *
 * The guard is what stops the server from booting into a state where sessions
 * can be forged or records silently land on an ephemeral disk. Every case here
 * is pure (no filesystem, no listening socket): the persistent-disk probe is
 * injected.
 */

const baseEnv = (over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv =>
  ({ NODE_ENV: 'production', EXPECTED_BACKEND_INSTANCES: '1', ...over }) as NodeJS.ProcessEnv;

const exists = (paths: string[]) => (p: string) => paths.includes(p);

describe('Production configuration guard', () => {
  it('is a no-op in development even with nothing configured', () => {
    const result = evaluateProductionConfig({
      env: { NODE_ENV: 'development' } as NodeJS.ProcessEnv,
      dataDir: '/tmp/dev-data',
      uploadsDir: '/tmp/dev-uploads',
      production: false,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
    assert.deepStrictEqual(result.issues, []);
  });

  it('fails closed when JWT_SECRET is missing in production', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ CLIENT_URL: 'https://app.example' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, true);
    assert.ok(result.fatal.some((i) => i.code === 'JWT_SECRET_MISSING'));
  });

  it('warns (but does not block) on a short JWT_SECRET', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'short', CLIENT_URL: 'https://app.example' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
    assert.ok(result.warnings.some((i) => i.code === 'JWT_SECRET_WEAK'));
  });

  it('fails closed when CLIENT_URL is missing in production', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64) }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, true);
    assert.ok(result.fatal.some((i) => i.code === 'CLIENT_URL_MISSING'));
  });

  it('fails closed when CLIENT_URL is an explicit wildcard', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: '*' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.ok(result.fatal.some((i) => i.code === 'CLIENT_URL_WILDCARD'));
    // Wildcard CORS would expose every authenticated response to any origin.
    assert.strictEqual(result.blocked, true);
  });

  it('fails closed when CLIENT_URL still points at localhost in production', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({
        JWT_SECRET: 'x'.repeat(64),
        CLIENT_URL: 'http://localhost:3000,http://127.0.0.1:5173',
      }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.ok(result.fatal.some((i) => i.code === 'CLIENT_URL_LOCALHOST'));
    assert.strictEqual(result.blocked, true);
  });

  it('warns on a scheme-less production CLIENT_URL host', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'app.onrender.com' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
    assert.ok(result.warnings.some((i) => i.code === 'CLIENT_URL_SCHEMELESS'));
  });

  it('detects a /tmp data directory as non-persistent', () => {
    assert.strictEqual(isPersistentPath('/tmp/app-data', baseEnv(), exists([])), false);
    assert.strictEqual(isPersistentPath('/var/tmp/app-data', baseEnv(), exists([])), false);
    assert.strictEqual(isPersistentPath('/var/app/data', baseEnv(), exists([])), true);
  });

  it('on Render, only the mounted disk counts as persistent', () => {
    const env = baseEnv({ RENDER: 'true' });
    // No disk attached at all (free plan): nothing is persistent.
    assert.strictEqual(isPersistentPath('/var/app/data', env, exists([])), false);
    // Disk attached: only paths under the mount are persistent.
    assert.strictEqual(
      isPersistentPath(`${RENDER_PERSISTENT_MOUNT}/data`, env, exists([RENDER_PERSISTENT_MOUNT])),
      true
    );
    assert.strictEqual(
      isPersistentPath('/var/app/data', env, exists([RENDER_PERSISTENT_MOUNT])),
      false
    );
  });

  it('fails closed when production storage is on an ephemeral volume', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'https://app.example' }),
      dataDir: '/tmp/app-data',
      uploadsDir: '/tmp/app-uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, true);
    assert.ok(result.fatal.some((i) => i.code === 'DATA_DIR_NOT_PERSISTENT'));
    assert.ok(result.fatal.some((i) => i.code === 'UPLOADS_DIR_NOT_PERSISTENT'));
  });

  it('fails closed when production declares more than one JSON writer', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ EXPECTED_BACKEND_INSTANCES: '2' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, true);
    assert.ok(result.fatal.some((i) => i.code === 'SINGLE_WRITER_INSTANCE_COUNT_INVALID'));
  });

  it('fails closed when scheduled backups are enabled without an off-host destination', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ BACKUP_INTERVAL_MINUTES: '360' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, true);
    assert.ok(result.fatal.some((i) => i.code === 'BACKUP_CONFIG_INCOMPLETE'));
  });

  it('accepts a complete scheduled-backup configuration without printing values', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({
        JWT_SECRET: 'x'.repeat(64),
        CLIENT_URL: 'https://app.example',
        BACKUP_INTERVAL_MINUTES: '360',
        BACKUP_S3_ENDPOINT: 'https://s3.example.invalid',
        BACKUP_S3_BUCKET: 'backups',
        BACKUP_S3_REGION: 'auto',
        BACKUP_S3_ACCESS_KEY_ID: 'name-only',
        BACKUP_S3_SECRET_ACCESS_KEY: 'name-only',
      }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
  });

  it('throws from enforceProductionConfig on fatal issues', () => {
    assert.throws(
      () =>
        enforceProductionConfig({
          env: baseEnv({}),
          dataDir: '/var/app/data',
          uploadsDir: '/var/app/uploads',
        }),
      /Refusing to start in production/
    );
  });

  it('the escape hatch does not bypass a missing JWT secret', () => {
    assert.throws(
      () =>
        enforceProductionConfig({
          env: baseEnv({}),
          dataDir: '/var/app/data',
          uploadsDir: '/var/app/uploads',
          allowInsecure: true,
        }),
      /Refusing to start in production/
    );
  });

  it('the escape hatch cannot bypass the single-writer declaration', () => {
    assert.throws(
      () =>
        enforceProductionConfig({
          env: baseEnv({
            JWT_SECRET: 'x'.repeat(64),
            CLIENT_URL: 'https://app.example',
            EXPECTED_BACKEND_INSTANCES: '3',
          }),
          dataDir: '/var/app/data',
          uploadsDir: '/var/app/uploads',
          allowInsecure: true,
        }),
      /Refusing to start in production/
    );
  });

  it('the escape hatch allows start-up past storage issues only', () => {
    const result = enforceProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'https://app.example' }),
      dataDir: '/tmp/app-data',
      uploadsDir: '/tmp/app-uploads',
      allowInsecure: true,
    });
    assert.strictEqual(result.blocked, true);
  });
});
