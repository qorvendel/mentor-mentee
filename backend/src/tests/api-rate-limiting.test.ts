import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyRequest,
  endpointRateLimit,
  resetEndpointRateLimits,
} from '../middleware/endpoint-rate-limit.middleware.js';
import { FileRateLimitStore, getRateLimitStore } from '../middleware/rate-limit-store.js';

/**
 * Unit coverage for the endpoint-specific rate limits. No server is booted:
 * fake Express request/response objects drive the exact middleware used by
 * src/index.ts, so a failure here is a failure of production behaviour.
 */
const ORIGINAL: Record<string, string | undefined> = {};
const KEYS = [
  'NODE_ENV',
  'RENDER',
  'RATE_LIMIT_ENABLED',
  'RATE_LIMIT_LOGIN',
  'RATE_LIMIT_LOGIN_WINDOW_MS',
  'RATE_LIMIT_EXPORT',
  'RATE_LIMIT_GENERAL',
  'RATE_LIMIT_STUDENT_SEARCH',
  'RATE_LIMIT_STUDENT_SEARCH_STUDENT',
];
for (const key of KEYS) ORIGINAL[key] = process.env[key];

process.env.NODE_ENV = 'development';
process.env.RENDER = '';
process.env.RATE_LIMIT_ENABLED = 'true';

const SHARED_DIR = path.resolve(process.cwd(), '.test-data', 'rate-limit-store-shared');

after(() => {
  for (const [key, value] of Object.entries(ORIGINAL)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEndpointRateLimits();
  fs.rmSync(SHARED_DIR, { recursive: true, force: true });
});

beforeEach(() => {
  resetEndpointRateLimits();
  for (const key of KEYS.slice(3)) delete process.env[key];
});

function fakeRequest(method: string, pathValue: string, user?: { id: string; role: string }): any {
  const req: any = {
    method,
    path: pathValue,
    originalUrl: pathValue,
    ip: '198.51.100.7',
    socket: { remoteAddress: '198.51.100.7' },
  };
  if (user) req.authClaims = user;
  return req;
}

function fakeResponse() {
  const state = { status: 200, body: null as any, headers: new Map<string, string>() };
  const res: any = {
    statusCode: 200,
    setHeader(key: string, value: string) {
      state.headers.set(key.toLowerCase(), String(value));
      return res;
    },
    status(code: number) {
      state.status = code;
      res.statusCode = code;
      return res;
    },
    json(body: any) {
      state.body = body;
      return res;
    },
    on() {
      return res;
    },
  };
  return { res, state };
}

function run(req: any) {
  const { res, state } = fakeResponse();
  let nextCalls = 0;
  endpointRateLimit(req, res, () => {
    nextCalls++;
  });
  return { state, nextCalls };
}

describe('Endpoint rate-limit classification', () => {
  it('routes every required endpoint family to its own policy', () => {
    const cases: Array<[string, string, string | null]> = [
      ['POST', '/auth/login', 'login'],
      ['POST', '/auth/change-password', 'passwordChange'],
      ['POST', '/admin/directors/d1/reset-password', 'passwordReset'],
      ['GET', '/students', 'studentSearch'],
      ['GET', '/students/selection/ids', 'studentSearch'],
      ['GET', '/hod/students', 'studentSearch'],
      ['POST', '/documents/upload', 'upload'],
      ['POST', '/admin/bulk-upload/validate', 'bulkUpload'],
      ['GET', '/documents/d1/file', 'download'],
      ['GET', '/uploads/documents/x.pdf', 'download'],
      ['POST', '/counselling', 'counsellingWrite'],
      ['PUT', '/counselling/c1', 'counsellingWrite'],
      ['GET', '/pdf/student/s1', 'export'],
      ['GET', '/reports/export/students', 'export'],
      ['GET', '/health', null],
      ['GET', '/reference/departments', 'general'],
    ];
    for (const [method, requestPath, expected] of cases) {
      assert.strictEqual(classifyRequest({ method, path: requestPath }), expected, `${method} ${requestPath}`);
    }
  });
});

describe('Endpoint rate-limit activation', () => {
  it('engages automatically in production and stays off by default in development', () => {
    const originalEnv = process.env.NODE_ENV;
    const originalEnabled = process.env.RATE_LIMIT_ENABLED;
    try {
      process.env.NODE_ENV = 'production';
      process.env.RENDER = '';
      delete process.env.RATE_LIMIT_ENABLED;
      process.env.RATE_LIMIT_GENERAL = '1';
      resetEndpointRateLimits();

      const request = () => fakeRequest('GET', '/reference/departments', { id: 'P-1', role: 'ADMIN' });
      assert.strictEqual(run(request()).state.status, 200);
      assert.strictEqual(run(request()).state.status, 429);

      process.env.NODE_ENV = 'development';
      resetEndpointRateLimits();
      assert.strictEqual(run(request()).state.status, 200);
      assert.strictEqual(run(request()).state.status, 200);
    } finally {
      if (originalEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnv;
      if (originalEnabled === undefined) delete process.env.RATE_LIMIT_ENABLED;
      else process.env.RATE_LIMIT_ENABLED = originalEnabled;
      resetEndpointRateLimits();
    }
  });
});

describe('Endpoint rate-limit responses', () => {
  it('returns HTTP 429, a clear message and Retry-After when exhausted', () => {
    process.env.RATE_LIMIT_LOGIN = '2';
    resetEndpointRateLimits();

    assert.strictEqual(run(fakeRequest('POST', '/auth/login')).nextCalls, 1);
    assert.strictEqual(run(fakeRequest('POST', '/auth/login')).nextCalls, 1);

    const blocked = run(fakeRequest('POST', '/auth/login'));
    assert.strictEqual(blocked.nextCalls, 0);
    assert.strictEqual(blocked.state.status, 429);
    assert.strictEqual(blocked.state.body?.success, false);
    assert.match(blocked.state.body?.message || '', /too many login requests/i);
    assert.ok(Number(blocked.state.headers.get('retry-after')) >= 1);
    assert.strictEqual(blocked.state.headers.get('x-ratelimit-limit'), '2');
    assert.strictEqual(blocked.state.headers.get('x-ratelimit-remaining'), '0');
  });

  it('resets counters on demand and after the window expires', () => {
    process.env.RATE_LIMIT_LOGIN = '1';
    process.env.RATE_LIMIT_LOGIN_WINDOW_MS = '1000';
    resetEndpointRateLimits();

    assert.strictEqual(run(fakeRequest('POST', '/auth/login')).nextCalls, 1);
    assert.strictEqual(run(fakeRequest('POST', '/auth/login')).state.status, 429);

    resetEndpointRateLimits();
    assert.strictEqual(run(fakeRequest('POST', '/auth/login')).state.status, 200);

    // Explicit timestamp proves the fixed window rolls over without real time.
    const decision = getRateLimitStore().consume('manual:window', 1, 1000, 1_000_000);
    assert.strictEqual(decision.allowed, true);
    const rolled = getRateLimitStore().consume('manual:window', 1, 1000, 1_000_000 + 1_001);
    assert.strictEqual(rolled.allowed, true);
    assert.ok(rolled.resetAt > 1_000_000);
  });

  it('admits exactly the configured budget under concurrent requests', async () => {
    process.env.RATE_LIMIT_EXPORT = '5';
    resetEndpointRateLimits();

    const results = await Promise.all(
      Array.from({ length: 25 }, async () => run(fakeRequest('GET', '/reports/export/students')))
    );
    const allowed = results.filter((r) => r.nextCalls === 1).length;
    const blocked = results.filter((r) => r.state.status === 429);
    assert.strictEqual(allowed, 5, 'concurrent requests exceeded the export budget');
    assert.strictEqual(blocked.length, 20);
    assert.ok(blocked.every((r) => Number(r.state.headers.get('retry-after')) >= 1));
  });
});

describe('Role-based rate limits', () => {
  it('keys authenticated users separately and gives students a stricter search budget', () => {
    process.env.RATE_LIMIT_STUDENT_SEARCH = '4';
    process.env.RATE_LIMIT_STUDENT_SEARCH_STUDENT = '2';
    resetEndpointRateLimits();

    const student = fakeRequest('GET', '/students', { id: 'STU-1', role: 'STUDENT' });
    const hod = fakeRequest('GET', '/students', { id: 'HOD-1', role: 'HOD' });

    assert.strictEqual(run(student).state.status, 200);
    assert.strictEqual(run(student).state.status, 200);
    const studentBlocked = run(student);
    assert.strictEqual(studentBlocked.state.status, 429);
    assert.match(studentBlocked.state.body?.message || '', /student search/i);

    for (let i = 0; i < 4; i++) {
      assert.strictEqual(run(hod).state.status, 200, `HOD request ${i + 1} should be allowed`);
    }
    assert.strictEqual(run(hod).state.status, 429);

    // A different student has an independent bucket despite the same IP.
    assert.strictEqual(
      run(fakeRequest('GET', '/students', { id: 'STU-2', role: 'STUDENT' })).state.status,
      200
    );
  });

  it('never counts one IP as a single anonymous user for authenticated routes', () => {
    process.env.RATE_LIMIT_GENERAL = '1';
    resetEndpointRateLimits();
    assert.strictEqual(
      run(fakeRequest('GET', '/reference/departments', { id: 'U-1', role: 'FACULTY' })).state.status,
      200
    );
    assert.strictEqual(
      run(fakeRequest('GET', '/reference/departments', { id: 'U-2', role: 'FACULTY' })).state.status,
      200
    );
    assert.strictEqual(
      run(fakeRequest('GET', '/reference/departments', { id: 'U-1', role: 'FACULTY' })).state.status,
      429
    );
  });
});

describe('Shared JSON storage (multi-instance opt-in)', () => {
  it('coordinates counters across independent store instances on one filesystem', () => {
    fs.mkdirSync(SHARED_DIR, { recursive: true });
    const first = new FileRateLimitStore(SHARED_DIR);
    const second = new FileRateLimitStore(SHARED_DIR);
    const key = 'shared-test|user:1';

    assert.strictEqual(first.consume(key, 2, 60_000).allowed, true);
    assert.strictEqual(first.consume(key, 2, 60_000).allowed, true);
    assert.strictEqual(second.consume(key, 2, 60_000).allowed, false);
    assert.ok(fs.existsSync(path.join(SHARED_DIR, 'rate-limits.json')));

    first.reset();
    assert.strictEqual(second.consume(key, 2, 60_000).allowed, true);
  });
});

describe('Existing login brute-force limiter is preserved', () => {
  it('still counts 401 failures and blocks with 429 + Retry-After', async () => {
    const previous = process.env.LOGIN_MAX_ATTEMPTS;
    process.env.LOGIN_MAX_ATTEMPTS = '2';
    const { loginRateLimit, resetLoginRateLimit } = await import(
      '../middleware/login-rate-limit.middleware.js'
    );
    resetLoginRateLimit();

    const handlers: Array<() => void> = [];
    const state = { status: 200, body: null as any, headers: new Map<string, string>() };
    const res: any = {
      statusCode: 200,
      setHeader(key: string, value: string) {
        state.headers.set(key.toLowerCase(), String(value));
        return res;
      },
      on(event: string, cb: () => void) {
        if (event === 'finish') handlers.push(cb);
        return res;
      },
      status(code: number) {
        state.status = code;
        res.statusCode = code;
        return res;
      },
      json(body: any) {
        state.body = body;
        return res;
      },
    };
    const req: any = { ip: '203.0.113.9', socket: { remoteAddress: '203.0.113.9' }, body: { username: 'victim' } };

    for (let i = 0; i < 2; i++) {
      let nextCalls = 0;
      loginRateLimit(req, res, () => nextCalls++);
      assert.strictEqual(nextCalls, 1);
      res.statusCode = 401;
      handlers.splice(0).forEach((handler) => handler());
    }

    let nextCalls = 0;
    loginRateLimit(req, res, () => nextCalls++);
    assert.strictEqual(nextCalls, 0);
    assert.strictEqual(state.status, 429);
    assert.ok(Number(state.headers.get('retry-after')) >= 1);

    resetLoginRateLimit();
    if (previous === undefined) delete process.env.LOGIN_MAX_ATTEMPTS;
    else process.env.LOGIN_MAX_ATTEMPTS = previous;
  });
});

describe('Updated bulkUpload and upload limits (100/hour) with per-user isolation', () => {
  it('allows 100 faculty bulk-upload validate requests per hour and blocks the 101st with 429 + Retry-After', () => {
    const adminA = { id: 'admin-a', role: 'ADMIN' };
    const adminB = { id: 'admin-b', role: 'ADMIN' };
    for (let i = 1; i <= 100; i++) {
      const result = run(fakeRequest('POST', '/admin/bulk-upload/faculty/validate', adminA));
      assert.strictEqual(result.nextCalls, 1, `request ${i} should pass`);
      assert.strictEqual(result.state.headers.get('x-ratelimit-limit'), '100');
    }
    const blocked = run(fakeRequest('POST', '/admin/bulk-upload/faculty/validate', adminA));
    assert.strictEqual(blocked.nextCalls, 0);
    assert.strictEqual(blocked.state.status, 429);
    assert.ok(Number(blocked.state.headers.get('retry-after')) >= 1);
    assert.match(blocked.state.body?.message || '', /bulk upload/i);

    // Separate authenticated admin keeps an independent bucket
    const otherAdmin = run(fakeRequest('POST', '/admin/bulk-upload/faculty/validate', adminB));
    assert.strictEqual(otherAdmin.nextCalls, 1);
  });

  it('allows 100 normal upload requests per hour and blocks the 101st with 429', () => {
    const user = { id: 'staff-1', role: 'FACULTY' };
    for (let i = 1; i <= 100; i++) {
      const result = run(fakeRequest('POST', '/documents/upload', user));
      assert.strictEqual(result.nextCalls, 1, `upload ${i} should pass`);
      assert.strictEqual(result.state.headers.get('x-ratelimit-limit'), '100');
    }
    const blocked = run(fakeRequest('POST', '/documents/upload', user));
    assert.strictEqual(blocked.nextCalls, 0);
    assert.strictEqual(blocked.state.status, 429);
  });

  it('keeps passwordReset at 10/hour and passwordChange at 30/hour', () => {
    const user = { id: 'user-sec-1', role: 'ADMIN' };
    for (let i = 1; i <= 10; i++) {
      assert.strictEqual(run(fakeRequest('POST', '/admin/directors/d1/reset-password', user)).nextCalls, 1);
    }
    assert.strictEqual(run(fakeRequest('POST', '/admin/directors/d1/reset-password', user)).state.status, 429);

    for (let i = 1; i <= 30; i++) {
      assert.strictEqual(run(fakeRequest('POST', '/auth/change-password', user)).nextCalls, 1);
    }
    assert.strictEqual(run(fakeRequest('POST', '/auth/change-password', user)).state.status, 429);
  });
});
