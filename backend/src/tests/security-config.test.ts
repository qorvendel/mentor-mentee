import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  buildCorsOptions,
  normalizeAllowedOrigins,
  parseAllowedOrigins,
  resolveJwtExpiresIn,
  resolveTrustProxy,
  isProduction,
} from '../config/security.js';

/**
 * Unit coverage for the security settings that were previously documented but
 * ignored by the running server (`CLIENT_URL`, `JWT_EXPIRES_IN`) plus the new
 * explicit proxy-hop setting and the fail-closed production CORS policy.
 */
describe('Security configuration', () => {
  it('parses a comma-separated origin allowlist', () => {
    assert.deepStrictEqual(
      parseAllowedOrigins(' https://app.example/ , http://localhost:5173 ,, '),
      ['https://app.example', 'http://localhost:5173']
    );
    assert.deepStrictEqual(parseAllowedOrigins(''), []);
    assert.deepStrictEqual(parseAllowedOrigins(undefined), []);
  });

  it('completes Render host-only CORS entries to HTTPS origins', async () => {
    assert.deepStrictEqual(
      normalizeAllowedOrigins(['app.onrender.com', 'https://app2.onrender.com', 'http://localhost:3000', '*']),
      ['https://app.onrender.com', 'https://app2.onrender.com', 'http://localhost:3000', '*']
    );
    const options = buildCorsOptions('app.onrender.com');
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => void;
    const decide = (requestOrigin: string) =>
      new Promise<boolean>((resolve, reject) => {
        origin(requestOrigin, (err, allow) => (err ? reject(err) : resolve(allow === true)));
      });
    assert.strictEqual(await decide('https://app.onrender.com'), true);
    assert.strictEqual(await decide('https://evil.example'), false);
  });

  it('keeps the permissive wildcard in development when CLIENT_URL is not configured', () => {
    assert.strictEqual(buildCorsOptions(undefined, false).origin, '*');
    assert.strictEqual(buildCorsOptions('', false).origin, '*');
  });

  it('fails closed in production when CLIENT_URL is not configured', async () => {
    const options = buildCorsOptions(undefined, true);
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => void;

    // Fail closed is expressed as a function that refuses every browser origin
    // rather than a wildcard string.
    assert.strictEqual(typeof origin, 'function');
    const decide = (requestOrigin: string | undefined) =>
      new Promise<boolean>((resolve, reject) => {
        origin(requestOrigin, (err, allow) => (err ? reject(err) : resolve(allow === true)));
      });
    assert.strictEqual(await decide('https://app.example'), false);
    // Non-browser clients (no Origin header) are still allowed through.
    assert.strictEqual(await decide(undefined), true);
  });

  it('fails closed for an explicit wildcard in production', async () => {
    const options = buildCorsOptions('*', true);
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => void;
    assert.strictEqual(typeof origin, 'function');
    const allow = await new Promise<boolean>((resolve, reject) => {
      origin('https://app.example', (err, ok) => (err ? reject(err) : resolve(ok === true)));
    });
    assert.strictEqual(allow, false);
  });

  it('enforces an exact-origin allowlist when CLIENT_URL is configured', async () => {
    const options = buildCorsOptions('https://app.example, http://localhost:5173/');
    const origin = options.origin as (
      requestOrigin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void
    ) => void;

    assert.strictEqual(typeof origin, 'function');

    const decide = (requestOrigin: string | undefined) =>
      new Promise<boolean>((resolve, reject) => {
        origin(requestOrigin, (err, allow) => (err ? reject(err) : resolve(allow === true)));
      });

    assert.strictEqual(await decide('https://app.example'), true);
    assert.strictEqual(await decide('https://app.example/'), true);
    assert.strictEqual(await decide('http://localhost:5173'), true);
    assert.strictEqual(await decide('https://evil.example'), false);
    // Non-browser clients (no Origin header) are never blocked by CORS.
    assert.strictEqual(await decide(undefined), true);
  });

  it('classifies the runtime environment (NODE_ENV, Render)', () => {
    assert.strictEqual(isProduction({ NODE_ENV: 'production' } as NodeJS.ProcessEnv), true);
    assert.strictEqual(isProduction({ NODE_ENV: 'development' } as NodeJS.ProcessEnv), false);
    assert.strictEqual(isProduction({ NODE_ENV: 'test' } as NodeJS.ProcessEnv), false);
    assert.strictEqual(isProduction({ RENDER: 'true' } as NodeJS.ProcessEnv), true);
    assert.strictEqual(isProduction({} as NodeJS.ProcessEnv), false);
  });

  it('uses JWT_EXPIRES_IN when set and preserves the previous default otherwise', () => {
    assert.strictEqual(resolveJwtExpiresIn(undefined), '30d');
    assert.strictEqual(resolveJwtExpiresIn('  '), '30d');
    assert.strictEqual(resolveJwtExpiresIn('7d'), '7d');
    assert.strictEqual(resolveJwtExpiresIn('12h'), '12h');
  });

  it('only trusts a proxy when explicitly configured', () => {
    assert.strictEqual(resolveTrustProxy(undefined), null);
    assert.strictEqual(resolveTrustProxy(''), null);
    assert.strictEqual(resolveTrustProxy('1'), 1);
    assert.strictEqual(resolveTrustProxy('2'), 2);
    assert.strictEqual(resolveTrustProxy('loopback'), 'loopback');
  });
});
