import { describe, it } from 'node:test';
import assert from 'node:assert';
import { evaluateProductionConfig, enforceProductionConfig } from '../config/production-config.js';

/**
 * Unit coverage for the production configuration guard.
 *
 * Temporary JSON storage is allowed to run on ephemeral hosting, so the guard
 * only blocks security problems (session signing and browser origins). Every
 * case here is pure: no filesystem and no listening socket.
 */

const baseEnv = (over: Record<string, string | undefined> = {}): NodeJS.ProcessEnv =>
  ({ NODE_ENV: 'production', ...over }) as NodeJS.ProcessEnv;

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

  it('allows ephemeral storage paths when the security settings are valid', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'https://app.example' }),
      dataDir: '/tmp/app-data',
      uploadsDir: '/tmp/app-uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
    assert.deepStrictEqual(result.fatal, []);
  });

  it('does not require a single-writer declaration or an S3 backup destination', () => {
    const result = evaluateProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'https://app.example' }),
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: exists([]),
    });
    assert.strictEqual(result.blocked, false);
    assert.ok(!result.issues.some((i) => i.code.startsWith('SINGLE_WRITER')));
    assert.ok(!result.issues.some((i) => i.code.startsWith('BACKUP_')));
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

  it('the escape hatch cannot bypass a placeholder JWT secret', () => {
    assert.throws(
      () =>
        enforceProductionConfig({
          env: baseEnv({
            JWT_SECRET: 'changeme',
            CLIENT_URL: 'https://app.example',
          }),
          dataDir: '/var/app/data',
          uploadsDir: '/var/app/uploads',
          allowInsecure: true,
        }),
      /Refusing to start in production/
    );
  });

  it('accepts ephemeral storage with valid security settings', () => {
    const result = enforceProductionConfig({
      env: baseEnv({ JWT_SECRET: 'x'.repeat(64), CLIENT_URL: 'https://app.example' }),
      dataDir: '/tmp/app-data',
      uploadsDir: '/tmp/app-uploads',
      allowInsecure: true,
    });
    assert.strictEqual(result.blocked, false);
  });
});
