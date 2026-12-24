/**
 * GUEST PORTAL VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint against an isolated local JSON store and
 * drives the public Guest portal exactly as the browser does.
 *
 * Covered:
 *   1. Guest authentication issues a distinct GUEST session.
 *   2. Every approved public Guest endpoint returns only public content.
 *   3. Guest sessions cannot reach student, admin or management APIs.
 *   4. Guest sessions are strictly read-only at the API layer.
 *   5. Non-Guest sessions cannot call the Guest API.
 *   6. Expired/logged-out Guest sessions are rejected.
 *
 * The live backend/data directory is never touched.
 *
 * Run: npm run test:guest
 */
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('guest-portal');

const PORT = 5137;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'guest-portal-test-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'guest-suite-admin';
process.env.ADMIN_EMAIL = 'guest-suite-admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'GuestSuiteAdmin@12345';
process.env.ADMIN_DEPT = 'IT';

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
interface Row {
  n: number;
  requirement: string;
  status: Status;
  evidence: string;
}
const rows: Row[] = [];

function record(requirement: string, status: Status, evidence: string) {
  const n = rows.length + 1;
  rows.push({ n, requirement, status, evidence });
  console.log(`  [${status === 'PASS' ? 'PASS' : 'FAIL'}] ${requirement}\n         evidence: ${evidence}`);
}

async function check(requirement: string, fn: () => Promise<string>) {
  try {
    record(requirement, 'PASS', await fn());
  } catch (err: any) {
    record(requirement, 'FAIL', err?.message || String(err));
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function http(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as any, headers: res.headers, text };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server never became healthy');
}

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  let guestToken = '';

  await check('Guest login issues a distinct GUEST session', async () => {
    const login = await http('POST', '/api/auth/guest-login');
    assert(login.status === 200, `expected 200, got ${login.status}`);
    guestToken = login.body?.data?.token || login.body?.token;
    const user = login.body?.data?.user;
    assert(guestToken, 'no token returned');
    assert(user?.role === 'GUEST', `expected GUEST role, got ${user?.role}`);
    assert(!('passwordHash' in (user || {})), 'guest session leaked passwordHash');
    return `role=${user.role}; token issued; no password hash returned`;
  });

  await check('Dashboard returns the complete public overview', async () => {
    const res = await http('GET', '/api/guest/dashboard', { token: guestToken });
    assert(res.status === 200, `expected 200, got ${res.status}`);
    const data = res.body?.data;
    assert(data?.readOnly === true, 'dashboard is not marked read-only');
    assert(data?.welcomeBanner?.badge === 'Welcome, Guest!', 'welcome badge text is wrong');
    assert(data?.summaryCards?.length === 4, 'expected four feature summary cards');
    assert(data?.quickAccessCards?.length === 4, 'expected four quick access cards');
    assert(data?.accessInfo?.allowed?.length === 5, 'expected five allowed permissions');
    assert(data?.accessInfo?.restricted?.length === 9, 'expected nine restricted permissions');
    assert(!/passwordhash|jwt_secret/i.test(res.text), 'dashboard leaked a secret field');
    return `summary=4; quickAccess=4; allow=5; restrict=9; readOnly=true`;
  });

  await check('All approved public Guest pages respond', async () => {
    const endpoints = [
      '/api/guest/about',
      '/api/guest/mentoring-process',
      '/api/guest/features',
      '/api/guest/documents',
      '/api/guest/contact',
    ];
    const statuses: string[] = [];
    for (const endpoint of endpoints) {
      const res = await http('GET', endpoint, { token: guestToken });
      assert(res.status === 200, `${endpoint} expected 200, got ${res.status}`);
      assert(res.body?.success === true, `${endpoint} did not return success`);
      statuses.push(`${endpoint.split('/').pop()}=200`);
    }
    return statuses.join(', ');
  });

  await check('Public guide download works for approved documents only', async () => {
    const ok = await fetch(`${BASE}/api/guest/documents/application-user-guide/download`, {
      headers: { Authorization: `Bearer ${guestToken}` },
    });
    const okText = await ok.text();
    assert(ok.status === 200, `approved download expected 200, got ${ok.status}`);
    assert(/Application User Guide/.test(okText), 'downloaded guide missing its title');
    assert(/attachment/.test(ok.headers.get('content-disposition') || ''), 'download is not an attachment');

    const missing = await http('GET', '/api/guest/documents/not-a-real-guide/download', {
      token: guestToken,
    });
    assert(missing.status === 404, `unknown guide expected 404, got ${missing.status}`);
    return 'approved guide 200 + attachment; unknown guide 404';
  });

  await check('Guest sessions are blocked from private and management APIs', async () => {
    const blocked = [
      '/api/students',
      '/api/admin/overview',
      '/api/mentorship/mentors',
      '/api/counselling/status',
      '/api/reports/export/students?format=csv',
      '/api/audit-logs',
      '/api/notifications',
      '/api/documents',
      '/api/analytics/overview',
    ];
    const statuses: string[] = [];
    for (const endpoint of blocked) {
      const res = await http('GET', endpoint, { token: guestToken });
      assert(res.status === 403, `${endpoint} expected 403, got ${res.status}`);
      statuses.push(`${endpoint.split('?')[0]}=403`);
    }
    return statuses.join(', ');
  });

  await check('Guest sessions are strictly read-only', async () => {
    const attempts = [
      http('POST', '/api/guest/dashboard', { token: guestToken }),
      http('POST', '/api/students', { token: guestToken, body: { fullName: 'Should Not Exist' } }),
      http('POST', '/api/notifications', { token: guestToken, body: { title: 'No' } }),
      http('DELETE', '/api/students/000000000000000000000000', { token: guestToken }),
    ];
    for (const res of await Promise.all(attempts)) {
      assert(res.status === 403, `mutation expected 403, got ${res.status}`);
    }
    return 'POST/DELETE attempts all returned 403';
  });

  await check('Non-Guest sessions are rejected by the Guest API', async () => {
    const login = await http('POST', '/api/auth/login', {
      body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
    });
    assert(login.status === 200, `admin login expected 200, got ${login.status}`);
    const adminToken = login.body?.data?.token || login.body?.token;
    assert(adminToken, 'admin token missing');

    const res = await http('GET', '/api/guest/dashboard', { token: adminToken });
    assert(res.status === 403, `non-guest expected 403, got ${res.status}`);
    assert(!res.body?.data, 'rejected non-guest request must not receive guest data');
    return `ADMIN -> /api/guest/dashboard = 403, no data payload`;
  });

  await check('Unauthenticated and invalid-token requests are rejected', async () => {
    const anonymous = await http('GET', '/api/guest/dashboard');
    assert(anonymous.status === 401, `anonymous expected 401, got ${anonymous.status}`);

    const invalid = await http('GET', '/api/guest/dashboard', { token: 'not-a-real-token' });
    assert(invalid.status === 401, `invalid token expected 401, got ${invalid.status}`);
    return 'missing token 401; invalid token 401';
  });

  await check('Logout revokes the Guest session', async () => {
    const logout = await http('POST', '/api/auth/logout', { token: guestToken });
    assert(logout.status === 200, `logout expected 200, got ${logout.status}`);

    const after = await http('GET', '/api/guest/dashboard', { token: guestToken });
    assert(after.status === 401, `revoked token expected 401, got ${after.status}`);
    return 'logout 200; revoked token then 401';
  });

  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n========== GUEST PORTAL VERIFICATION ==========\n');
  console.log('| # | Requirement | Status | Evidence |');
  console.log('|---|-------------|--------|----------|');
  for (const r of rows) {
    console.log(`| ${r.n} | ${r.requirement} | ${r.status} | ${r.evidence.replace(/\|/g, '/')} |`);
  }
  console.log(`\nTOTAL ${rows.length}  PASS ${pass}  FAIL ${fail}`);
  if (fail > 0) {
    console.log('FAILURES:');
    for (const r of rows.filter((x) => x.status !== 'PASS')) console.log(`  - ${r.requirement}: ${r.evidence}`);
  }

  await store.teardown();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('HARNESS ERROR:', err);
  process.exit(1);
});
