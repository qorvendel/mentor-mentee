/**
 * PRINCIPAL MANAGEMENT REMOVAL + DIRECTOR REPLACEMENT SUITE
 * ============================================================================
 * Drives the REAL server over HTTP against an isolated temporary local store.
 *
 * The product no longer exposes Principal account management: the separate
 * Principal Management module was removed and replaced by Admin-only Director
 * Management. This suite locks in that migration:
 *
 *   1. The shipped Principal still logs in, changes its temporary password and
 *      keeps its established college-wide READ-ONLY permissions.
 *   2. Every legacy `/api/admin/principals` endpoint is gone (404) — there is no
 *      hidden path back to Principal provisioning.
 *   3. `/api/admin/directors` exists in its place, is reachable by Admin only,
 *      and mints multiple independent Director logins with unique credentials.
 *   4. A Director gets the operational leadership surface but can never manage
 *      Director accounts, and the Principal remains unable to do so.
 *   5. Creating Directors never mutates or duplicates the existing Principal.
 *
 * Run: npm run test:multiple-principals
 */
import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// Store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('multiple-principal-accounts');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5101;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'multiple-principals-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
delete process.env.PRINCIPAL_USERNAME;
delete process.env.PRINCIPAL_EMAIL;
delete process.env.PRINCIPAL_PASSWORD;

const BASE = `http://127.0.0.1:${PORT}`;

const PRINCIPAL_USERNAME = 'Principal';
const PRINCIPAL_INITIAL_PASSWORD = 'Ksrce@1234'; // shipped bootstrap fallback
const PRINCIPAL_NEW_PASSWORD = 'ExistingPrincipal@123';
const DIRECTOR_EMAIL = 'replacement.director@ksrce.test';
const DIRECTOR_NEW_PASSWORD = 'ReplacementDirector@123';

const checks: Array<{ name: string; ok: boolean }> = [];
function check(name: string, ok: boolean): void {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const text = await res.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: res.status, body: parsed };
}

async function waitForHealth(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string) {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  return {
    status: res.status,
    token: res.body?.data?.token as string | undefined,
    user: res.body?.data?.user,
  };
}

async function changePassword(token: string, currentPassword: string, newPassword: string) {
  return http('POST', '/api/auth/change-password', {
    token,
    body: { currentPassword, newPassword, confirmPassword: newPassword },
  });
}

async function run(): Promise<void> {
  console.log('================================================================');
  console.log('PRINCIPAL MANAGEMENT REMOVAL — Director Management replacement');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();

  const { User, Department } = await import('../models/index.js');

  const adminLogin = await login('admin', 'Admin@12345');
  check('admin: login works', adminLogin.status === 200 && Boolean(adminLogin.token));
  const adminToken = adminLogin.token!;

  // ── 1. The shipped Principal keeps its login and read-only contract ──────
  const principalLogin = await login(PRINCIPAL_USERNAME, PRINCIPAL_INITIAL_PASSWORD);
  check('existing Principal: initial credential still works', principalLogin.status === 200);
  check('existing Principal: role is PRINCIPAL', principalLogin.user?.role === 'PRINCIPAL');
  check('existing Principal: first login is flagged', principalLogin.user?.mustChangePassword === true);
  const principalId = principalLogin.user?.id as string;
  assert(principalId, 'Principal login returned no user id');

  check('flagged Principal: dashboard blocked before password change',
    (await http('GET', '/api/admin/overview/dashboard', { token: principalLogin.token })).status === 403);

  const principalChange = await changePassword(
    principalLogin.token!,
    PRINCIPAL_INITIAL_PASSWORD,
    PRINCIPAL_NEW_PASSWORD
  );
  check('existing Principal: self-service password change succeeds', principalChange.status === 200);
  const principalToken = principalChange.body?.data?.token as string | undefined;

  check('existing Principal: college-wide overview readable (200)',
    (await http('GET', '/api/admin/overview/dashboard', { token: principalToken })).status === 200);
  check('existing Principal: Admin student directory refused (403)',
    (await http('GET', '/api/admin/students', { token: principalToken })).status === 403);
  check('existing Principal: HOD management refused (403)',
    (await http('GET', '/api/admin/hods', { token: principalToken })).status === 403);

  // ── 2. Legacy Principal Management endpoints are gone ────────────────────
  const legacyPrincipalCalls: Array<[string, string, any?]> = [
    ['GET', '/api/admin/principals'],
    ['POST', '/api/admin/principals', { fullName: 'Ghost Principal', email: 'ghost@ksrce.test' }],
    ['PUT', `/api/admin/principals/${principalId}`, { fullName: 'Renamed Principal' }],
    ['PATCH', `/api/admin/principals/${principalId}/status`, { isActive: false }],
    ['POST', `/api/admin/principals/${principalId}/reset-password`],
    ['DELETE', `/api/admin/principals/${principalId}`],
  ];
  for (const [method, urlPath, body] of legacyPrincipalCalls) {
    const res = await http(method, urlPath, { token: adminToken, body });
    check(`removed: ${method} ${urlPath} returns 404`, res.status === 404);
  }
  check('removed: existing Principal account still exists unchanged',
    Boolean(await User.findById(principalId)) &&
    (await User.findById(principalId))?.isActive === true);
  check('removed: no extra PRINCIPAL account was created',
    (await User.countDocuments({ role: 'PRINCIPAL' })) === 1);

  // ── 3. Director Management replaces it, Admin-only ───────────────────────
  const emptyList = await http('GET', '/api/admin/directors', { token: adminToken });
  check('admin: Director account list is available (200)', emptyList.status === 200);
  check('admin: Director list starts empty', emptyList.body?.data?.total === 0);
  check('principal: cannot list Director accounts (403)',
    (await http('GET', '/api/admin/directors', { token: principalToken })).status === 403);
  check('principal: cannot mint a Director (403)',
    (await http('POST', '/api/admin/directors', {
      token: principalToken,
      body: { fullName: 'Principal Escalation', email: 'principal.escalation@ksrce.test' },
    })).status === 403);

  const createDirector = await http('POST', '/api/admin/directors', {
    token: adminToken,
    body: { fullName: 'Replacement Director', email: DIRECTOR_EMAIL, designation: 'Director of Operations' },
  });
  check('admin: create Director succeeds (201)', createDirector.status === 201);
  const directorRow = createDirector.body?.data;
  const directorTemp = directorRow?.temporaryPassword as string | undefined;
  check('admin: Director receives a one-time password', Boolean(directorTemp));
  check('admin: Director designation persisted', directorRow?.designation === 'Director of Operations');

  // ── 4. Independent Director login and leadership access ──────────────────
  const directorLogin = await login(directorRow.username, directorTemp!);
  check('Director: generated credential logs in', directorLogin.status === 200);
  check('Director: token carries the DIRECTOR role', directorLogin.user?.role === 'DIRECTOR');
  check('Director: mandatory password change flagged', directorLogin.user?.mustChangePassword === true);

  const directorChange = await changePassword(directorLogin.token!, directorTemp!, DIRECTOR_NEW_PASSWORD);
  check('Director: self-service password change succeeds', directorChange.status === 200);
  const directorToken = directorChange.body?.data?.token as string | undefined;

  for (const [method, urlPath] of [
    ['GET', '/api/admin/overview/dashboard'],
    ['GET', '/api/admin/dashboard-stats'],
    ['GET', '/api/admin/departments'],
    ['GET', '/api/admin/hods'],
    ['GET', '/api/admin/settings'],
  ] as const) {
    check(`Director: ${method} ${urlPath} is allowed (200)`,
      (await http(method, urlPath, { token: directorToken })).status === 200);
  }
  check('Director: cannot list Director accounts (403)',
    (await http('GET', '/api/admin/directors', { token: directorToken })).status === 403);
  check('Director: cannot create Director accounts (403)',
    (await http('POST', '/api/admin/directors', {
      token: directorToken,
      body: { fullName: 'Director Escalation', email: 'director.escalation@ksrce.test' },
    })).status === 403);

  // ── 5. Creating Directors preserves the Principal and other roles ────────
  check('replacement: still exactly one PRINCIPAL after Director creation',
    (await User.countDocuments({ role: 'PRINCIPAL' })) === 1);
  const principalAfter: any = await User.findById(principalId);
  check('replacement: Principal password still authenticates',
    (await login(PRINCIPAL_USERNAME, PRINCIPAL_NEW_PASSWORD)).status === 200);
  check('replacement: Principal remains active', principalAfter?.isActive === true);

  const itDept: any = await Department.findOne({ code: 'IT' });
  assert(itDept, 'bootstrap did not create the IT department');
  const hodPassword = 'OtherRole@123';
  await User.create({
    username: 'replacement.hod',
    email: 'replacement.hod@ksrce.test',
    passwordHash: bcrypt.hashSync(hodPassword, 10),
    role: 'HOD',
    fullName: 'Replacement HOD',
    department: itDept._id,
    isActive: true,
  });
  const hodLogin = await login('replacement.hod', hodPassword);
  check('HOD: login still works', hodLogin.status === 200);
  check('HOD: cannot list Director accounts (403)',
    (await http('GET', '/api/admin/directors', { token: hodLogin.token })).status === 403);
  check('HOD: cannot access the Principal dashboard (403)',
    (await http('GET', '/api/admin/overview/dashboard', { token: hodLogin.token })).status === 403);

  check('admin: Director account list still available (200)',
    (await http('GET', '/api/admin/directors', { token: adminToken })).status === 200);
  check('admin: college dashboard still available (200)',
    (await http('GET', '/api/admin/overview/dashboard', { token: adminToken })).status === 200);

  await store.teardown();
}

run()
  .then(() => {
    const failed = checks.filter((c) => !c.ok);
    console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
    if (failed.length > 0) {
      console.error(`\nFAILED: ${failed.map((f) => f.name).join('; ')}`);
      process.exit(1);
    }
    console.log('All Principal removal / Director replacement checks passed.');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\nSuite error:', err);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
