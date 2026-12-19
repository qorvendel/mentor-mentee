/**
 * RATE LIMITING — REAL SERVER REGRESSION SUITE
 * ---------------------------------------------------------------------------
 * Boots the real Express entrypoint against an isolated local JSON store and
 * verifies the new per-endpoint budgets over HTTP, alongside the unchanged
 * login brute-force limiter and existing RBAC boundaries.
 *
 * Run: npm run test:api-rate-limiting-runtime
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('api-rate-limiting-runtime');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5136;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.RENDER = '';
process.env.JWT_SECRET = 'api-rate-limiting-runtime-secret-not-for-production';
process.env.ADMIN_USERNAME = 'rate.limit.admin';
process.env.ADMIN_EMAIL = 'rate.limit.admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'RateLimitAdmin@123';
process.env.ADMIN_DEPT = 'Administration';
// Opt in outside production; the unit suite covers production activation.
process.env.RATE_LIMIT_ENABLED = 'true';
process.env.LOGIN_MAX_ATTEMPTS = '2';

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
const rows: Array<{ requirement: string; status: Status; evidence: string }> = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function check(requirement: string, fn: () => Promise<string> | string) {
  try {
    const evidence = await fn();
    rows.push({ requirement, status: 'PASS', evidence });
    console.log(`  [PASS] ${requirement}\n         ${evidence}`);
  } catch (err: any) {
    rows.push({ requirement, status: 'FAIL', evidence: err?.message || String(err) });
    console.log(`  [FAIL] ${requirement}\n         ${err?.message || String(err)}`);
  }
}

async function http(method: string, urlPath: string, token?: string, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as any, retryAfter: res.headers.get('retry-after') };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server never became healthy');
}

async function main() {
  console.log(`\n### Isolated local store: ${store.dataDir}`);
  await import('../index.js');
  const { resetEndpointRateLimits } = await import('../middleware/endpoint-rate-limit.middleware.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User } = await import('../models/index.js');

  const adminLogin = await http('POST', '/api/auth/login', undefined, {
    username: process.env.ADMIN_USERNAME,
    password: process.env.ADMIN_PASSWORD,
  });
  assert(adminLogin.status === 200, `admin login -> ${adminLogin.status}: ${JSON.stringify(adminLogin.body)}`);
  const adminToken = adminLogin.body?.data?.token || adminLogin.body?.token;
  assert(adminToken, 'admin login returned no token');

  const hash = bcrypt.hashSync('RateLimitStudent@123', 10);
  const studentUser: any = await User.create({
    username: 'rate.limit.student',
    passwordHash: hash,
    role: 'STUDENT',
    email: 'rate.limit.student@ksrce.test',
    fullName: 'Rate Limit Student',
    department: null,
    isActive: true,
  } as any);
  assert(studentUser, 'student fixture was not created');

  const studentLogin = await http('POST', '/api/auth/login', undefined, {
    username: 'rate.limit.student',
    password: 'RateLimitStudent@123',
  });
  assert(studentLogin.status === 200, `student login -> ${studentLogin.status}`);
  const studentToken = studentLogin.body?.data?.token || studentLogin.body?.token;
  assert(studentToken, 'student login returned no token');

  await check('Per-user API budget returns 429 with a clear message and Retry-After', async () => {
    process.env.RATE_LIMIT_GENERAL = '2';
    resetEndpointRateLimits();
    assert((await http('GET', '/api/reference/departments', adminToken)).status === 200, 'first request');
    assert((await http('GET', '/api/reference/departments', adminToken)).status === 200, 'second request');
    const blocked = await http('GET', '/api/reference/departments', adminToken);
    assert(blocked.status === 429, `third request expected 429, got ${blocked.status}`);
    assert(/too many requests/i.test(blocked.body?.message || ''), `unclear message: ${blocked.body?.message}`);
    assert(blocked.retryAfter && Number(blocked.retryAfter) >= 1, 'Retry-After missing or invalid');
    return `2x200 -> 429 with Retry-After=${blocked.retryAfter}s`;
  });

  await check('Health endpoint stays exempt while the API budget is exhausted', async () => {
    const first = await http('GET', '/api/health');
    const second = await http('GET', '/api/health');
    assert(first.status === 200 && second.status === 200, `health -> ${first.status}, ${second.status}`);
    return '2x GET /api/health -> 200, 200';
  });

  await check('Reset restores the budget immediately', async () => {
    resetEndpointRateLimits();
    const ok = await http('GET', '/api/reference/departments', adminToken);
    assert(ok.status === 200, `after reset -> ${ok.status}`);
    return `429 -> reset -> ${ok.status}`;
  });

  await check('Role boundaries are unchanged after rate limiting', async () => {
    process.env.RATE_LIMIT_GENERAL = '100';
    resetEndpointRateLimits();
    const studentDenied = await http('GET', '/api/audit-logs', studentToken);
    const adminAllowed = await http('GET', '/api/audit-logs', adminToken);
    assert(studentDenied.status === 403, `student audit-logs expected 403, got ${studentDenied.status}`);
    assert(adminAllowed.status === 200, `admin audit-logs expected 200, got ${adminAllowed.status}`);
    return `STUDENT -> ${studentDenied.status}, ADMIN -> ${adminAllowed.status}`;
  });

  await check('Student search budget is role-aware and does not merge users', async () => {
    process.env.RATE_LIMIT_STUDENT_SEARCH = '2';
    process.env.RATE_LIMIT_STUDENT_SEARCH_STUDENT = '2';
    resetEndpointRateLimits();

    // Students are refused by RBAC while their own budget is available.
    assert((await http('GET', '/api/students', studentToken)).status === 403, 'student RBAC check 1');
    assert((await http('GET', '/api/students', studentToken)).status === 403, 'student RBAC check 2');
    const studentBlocked = await http('GET', '/api/students', studentToken);
    assert(studentBlocked.status === 429, `student third request expected 429, got ${studentBlocked.status}`);
    assert(/student search/i.test(studentBlocked.body?.message || ''), 'student message is not specific');

    // The admin has an independent bucket and keeps the normal response.
    assert((await http('GET', '/api/students', adminToken)).status === 200, 'admin search 1');
    assert((await http('GET', '/api/students', adminToken)).status === 200, 'admin search 2');
    const adminBlocked = await http('GET', '/api/students', adminToken);
    assert(adminBlocked.status === 429, `admin third request expected 429, got ${adminBlocked.status}`);
    return 'student: 403, 403, 429; admin: 200, 200, 429 (separate buckets)';
  });

  await check('Original failed-login throttle still locks out guessing', async () => {
    resetEndpointRateLimits();
    for (let i = 0; i < 2; i++) {
      const wrong = await http('POST', '/api/auth/login', undefined, {
        username: 'rate.limit.student',
        password: 'definitely-wrong',
      });
      assert(wrong.status === 401, `failed attempt ${i + 1} -> ${wrong.status}`);
    }
    const blocked = await http('POST', '/api/auth/login', undefined, {
      username: 'rate.limit.student',
      password: 'definitely-wrong',
    });
    assert(blocked.status === 429, `third failed login expected 429, got ${blocked.status}`);
    assert(blocked.retryAfter && Number(blocked.retryAfter) >= 1, 'login Retry-After missing');
    return `2x401 -> 429 with Retry-After=${blocked.retryAfter}s (unchanged limiter)`;
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n================================================================`);
  console.log(`API RATE LIMITING RUNTIME: ${passed} passed, ${failed} failed`);
  console.log(`================================================================\n`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await store.teardown();
    // The real entrypoint owns listeners and schedulers; exit explicitly.
    process.exit(process.exitCode ?? 0);
  });
