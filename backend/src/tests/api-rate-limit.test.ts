import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import { apiRateLimit, resetApiRateLimit } from '../middleware/api-rate-limit.middleware.js';

/**
 * The production API budget is the last-resort guard for expensive endpoints.
 * These unit checks prove the envelope, the health-check exemption and the
 * development bypass without booting the whole server.
 */
const ORIGINAL = {
  NODE_ENV: process.env.NODE_ENV,
  RENDER: process.env.RENDER,
  API_RATE_LIMIT_PER_MIN: process.env.API_RATE_LIMIT_PER_MIN,
};

after(() => {
  for (const [key, value] of Object.entries(ORIGINAL)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetApiRateLimit();
});

function fakeRequest(path: string, ip = '203.0.113.10'): any {
  return { path, ip, socket: { remoteAddress: ip } };
}

function fakeResponse() {
  const state = { status: 200, body: null as any, headers: new Map<string, string>() };
  const res: any = {
    setHeader(key: string, value: string) {
      state.headers.set(key.toLowerCase(), value);
      return res;
    },
    status(code: number) {
      state.status = code;
      return res;
    },
    json(body: any) {
      state.body = body;
      return res;
    },
  };
  return { res, state };
}

function run(req: any) {
  const { res, state } = fakeResponse();
  let nextCalls = 0;
  apiRateLimit(req, res, () => {
    nextCalls++;
  });
  return { state, nextCalls };
}

describe('Production API rate limit', () => {
  it('returns a 429 envelope after the budget is exhausted', () => {
    process.env.NODE_ENV = 'production';
    process.env.RENDER = '';
    process.env.API_RATE_LIMIT_PER_MIN = '1';
    resetApiRateLimit();

    assert.strictEqual(run(fakeRequest('/students')).nextCalls, 1);
    const blocked = run(fakeRequest('/students'));
    assert.strictEqual(blocked.nextCalls, 0);
    assert.strictEqual(blocked.state.status, 429);
    assert.strictEqual(blocked.state.body?.success, false);
    assert.match(blocked.state.body?.message || '', /too many requests/i);
    assert.ok(Number(blocked.state.headers.get('retry-after')) >= 1);
  });

  it('never throttles the health endpoint', () => {
    process.env.NODE_ENV = 'production';
    process.env.RENDER = '';
    process.env.API_RATE_LIMIT_PER_MIN = '1';
    resetApiRateLimit();

    assert.strictEqual(run(fakeRequest('/health')).nextCalls, 1);
    assert.strictEqual(run(fakeRequest('/api/health')).nextCalls, 1);
  });

  it('stays disabled outside production', () => {
    process.env.NODE_ENV = 'development';
    process.env.RENDER = '';
    process.env.API_RATE_LIMIT_PER_MIN = '1';
    resetApiRateLimit();

    assert.strictEqual(run(fakeRequest('/students')).nextCalls, 1);
    assert.strictEqual(run(fakeRequest('/students')).nextCalls, 1);
  });
});
