/**
 * DIRECTOR ACCOUNT SUITE
 * ============================================================================
 * Drives the REAL server over HTTP against an isolated temporary local store.
 *
 * It proves the Director Management module end to end:
 *   1. Admin can create multiple independent DIRECTOR logins; each is
 *      provisioned with the shared default password, a bcrypt hash and
 *      designation.
 *   2. Every Director signs in independently, changes their own password and
 *      reaches the institution-wide leadership surface.
 *   3. Director Management is strictly ADMIN-only: Directors, Principals and
 *      other roles are refused by the API even though Directors share the
 *      operational surface everywhere else.
 *   4. Deactivation, reactivation and password reset affect exactly one
 *      Director; the other accounts keep working.
 *   5. The per-Director activity log exposes management + login events and
 *      never leaks the default password.
 *
 * Run: npm run test:director-accounts
 */
import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// Store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('director-accounts');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5102;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'director-accounts-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
process.env.PRINCIPAL_USERNAME = 'Principal';
process.env.PRINCIPAL_EMAIL = 'Principal@ksrce.ac.in';
process.env.PRINCIPAL_PASSWORD = 'PrincipalTest!Password#00';

const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = 'Admin@12345';
const FIRST_EMAIL = 'director.one@ksrce.test';
const SECOND_EMAIL = 'director.two@ksrce.test';
const FIRST_PASSWORD = 'FirstDirector@123';
const SECOND_PASSWORD = 'SecondDirector@123';
const PRINCIPAL_PASSWORD = 'PrincipalTest!Password#00';
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$/;

function isStrongTemporaryPassword(value: string | undefined): boolean {
  return (
    typeof value === 'string' &&
    value.length >= 12 &&
    /[A-Z]/.test(value) &&
    /[a-z]/.test(value) &&
    /[0-9]/.test(value) &&
    /[^A-Za-z0-9]/.test(value) &&
    value.toLowerCase() !== 'password@123'
  );
}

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
  console.log('DIRECTOR ACCOUNTS — independent credentials, leadership access, Admin-only management');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();

  const { User } = await import('../models/index.js');

  const adminLogin = await login('admin', ADMIN_PASSWORD);
  check('admin: login works', adminLogin.status === 200 && Boolean(adminLogin.token));
  const adminToken = adminLogin.token!;

  // ── 1. Admin provisions two independent Directors ────────────────────────
  const createFirst = await http('POST', '/api/admin/directors', {
    token: adminToken,
    body: {
      fullName: 'Test Director One',
      email: FIRST_EMAIL,
      designation: 'Director of Academics',
    },
  });
  check('admin: create first Director succeeds (201)', createFirst.status === 201);
  const firstRow = createFirst.body?.data;
  const firstTemp = firstRow?.temporaryPassword as string | undefined;
  check('admin: first Director receives a strong one-time temporary password',
    isStrongTemporaryPassword(firstTemp));
  check('create: first Director designation persisted', firstRow?.designation === 'Director of Academics');

  const createSecond = await http('POST', '/api/admin/directors', {
    token: adminToken,
    body: { fullName: 'Test Director Two', email: SECOND_EMAIL },
  });
  check('admin: create second Director succeeds (201)', createSecond.status === 201);
  const secondRow = createSecond.body?.data;
  const secondTemp = secondRow?.temporaryPassword as string | undefined;
  check('admin: second Director receives a distinct strong one-time temporary password',
    isStrongTemporaryPassword(secondTemp) && secondTemp !== firstTemp);
  check('create: default designation is Director', secondRow?.designation === 'Director');

  const directorCount = await User.countDocuments({ role: 'DIRECTOR' });
  check('storage: exactly two independent DIRECTOR user rows', directorCount === 2);

  for (const [label, row, expectedTemp] of [
    ['first', firstRow, firstTemp!],
    ['second', secondRow, secondTemp!],
  ] as const) {
    const stored: any = await User.findById(row.id);
    check(`${label}: password stored as bcrypt hash`, BCRYPT_RE.test(stored?.passwordHash || ''));
    check(`${label}: stored hash matches the issued temporary password`,
      bcrypt.compareSync(expectedTemp, stored?.passwordHash || ''));
    check(`${label}: temporary password is never stored in plain text`,
      stored?.passwordHash !== expectedTemp);
    check(`${label}: mandatory password change flagged`, stored?.mustChangePassword === true);
    check(`${label}: role is DIRECTOR`, stored?.role === 'DIRECTOR');
  }

  const duplicateEmail = await http('POST', '/api/admin/directors', {
    token: adminToken,
    body: { fullName: 'Duplicate', email: FIRST_EMAIL },
  });
  check('admin: duplicate Director email rejected (no overwrite)', duplicateEmail.status === 409);

  // ── 2. Independent login + mandatory first-login change ──────────────────
  const firstLogin = await login(firstRow.username, firstTemp!);
  const secondLogin = await login(secondRow.username, secondTemp!);
  check('first Director: default credential logs in', firstLogin.status === 200);
  check('second Director: default credential logs in', secondLogin.status === 200);
  check('two logins resolve to two distinct user ids',
    Boolean(firstLogin.user?.id) && firstLogin.user?.id !== secondLogin.user?.id);
  check('login: Director token carries the DIRECTOR role', firstLogin.user?.role === 'DIRECTOR');

  const flaggedDashboard = await http('GET', '/api/admin/overview/dashboard', { token: firstLogin.token });
  check('flagged Director: dashboard blocked before password change', flaggedDashboard.status === 403);

  const changeFirst = await changePassword(firstLogin.token!, firstTemp!, FIRST_PASSWORD);
  check('first Director: self-service password change succeeds', changeFirst.status === 200);
  const firstFreshToken = changeFirst.body?.data?.token as string | undefined;

  const changeSecond = await changePassword(secondLogin.token!, secondTemp!, SECOND_PASSWORD);
  check('second Director: self-service password change succeeds', changeSecond.status === 200);
  const secondFreshToken = changeSecond.body?.data?.token as string | undefined;

  // The pre-change tokens still carry mustChangePassword=true, so the global
  // gate refuses them with 403 even though the version bump also revoked them.
  check('password change: first old token inert (403)',
    (await http('GET', '/api/admin/overview/dashboard', { token: firstLogin.token })).status === 403);
  check('password change: second old token inert (403)',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondLogin.token })).status === 403);

  // ── 3. Directors reach the institution-wide leadership surface ───────────
  const operational: Array<[string, string]> = [
    ['GET', '/api/admin/overview/dashboard'],
    ['GET', '/api/admin/dashboard-stats'],
    ['GET', '/api/admin/students'],
    ['GET', '/api/admin/departments'],
    ['GET', '/api/admin/settings'],
    ['GET', '/api/admin/hods'],
    ['GET', '/api/admin/faculty'],
    ['GET', '/api/reports/exports'],
  ];
  for (const [method, urlPath] of operational) {
    const res = await http(method, urlPath, { token: firstFreshToken });
    check(`Director: ${method} ${urlPath} is allowed (200)`, res.status === 200);
  }

  // Directors are operationally equivalent to Admin: prove a representative
  // write path (department + HOD provisioning) and institutional settings, not
  // just read-only dashboard access.
  const directorDepartment = await http('POST', '/api/admin/departments', {
    token: firstFreshToken,
    body: { code: 'DIRT', name: 'Director Operations' },
  });
  check('Director: can create a department (201)', directorDepartment.status === 201);
  const directorDepartmentId = directorDepartment.body?.data?.id as string | undefined;

  const directorHod = await http('POST', '/api/admin/hods', {
    token: firstFreshToken,
    body: {
      fullName: 'Director Created HOD',
      email: 'director.created.hod@ksrce.test',
      departmentId: directorDepartmentId,
    },
  });
  check('Director: can provision a HOD account (201)', directorHod.status === 201);

  const directorSettings = await http('PUT', '/api/admin/settings', {
    token: firstFreshToken,
    body: { meetingLocation: 'Director Operations Hall' },
  });
  check('Director: can update institutional settings (200)', directorSettings.status === 200);

  // ── 4. Director Management stays strictly Admin-only ─────────────────────
  for (const [label, token] of [['first Director', firstFreshToken], ['second Director', secondFreshToken]] as const) {
    check(`${label}: cannot list Director accounts (403)`,
      (await http('GET', '/api/admin/directors', { token })).status === 403);
    check(`${label}: cannot create Director accounts (403)`,
      (await http('POST', '/api/admin/directors', {
        token,
        body: { fullName: 'Escalation', email: 'escalation@ksrce.test' },
      })).status === 403);
    check(`${label}: cannot deactivate another Director (403)`,
      (await http('PATCH', `/api/admin/directors/${secondRow.id}/status`, {
        token,
        body: { isActive: false },
      })).status === 403);
  }

  // The shipped Principal is provisioned flagged for a first-login change; the
  // flag blocks every protected surface, so clear it before testing its role.
  const principalLogin = await login('Principal', PRINCIPAL_PASSWORD);
  check('existing Principal: login still works', principalLogin.status === 200 && Boolean(principalLogin.token));
  const principalChange = await changePassword(
    principalLogin.token!,
    PRINCIPAL_PASSWORD,
    'PrincipalDirector@123'
  );
  check('existing Principal: mandatory password change succeeds', principalChange.status === 200);
  const principalToken = principalChange.body?.data?.token as string | undefined;
  check('existing Principal: remains read-only and cannot list Directors (403)',
    (await http('GET', '/api/admin/directors', { token: principalToken })).status === 403);
  check('existing Principal: cannot mint a Director (403)',
    (await http('POST', '/api/admin/directors', {
      token: principalToken,
      body: { fullName: 'Principal Escalation', email: 'principal.escalation@ksrce.test' },
    })).status === 403);
  check('existing Principal: college-wide overview still readable (200)',
    (await http('GET', '/api/admin/overview/dashboard', { token: principalToken })).status === 200);
  check('existing Principal: Admin student directory still refused (403)',
    (await http('GET', '/api/admin/students', { token: principalToken })).status === 403);
  check('existing Principal: Admin write surface still refused (403)',
    (await http('POST', '/api/admin/departments', {
      token: principalToken,
      body: { code: 'PRINWRITE', name: 'Principal Write Attempt' },
    })).status === 403);

  // ── 5. Per-account deactivation / reactivation ───────────────────────────
  const deactivateSecond = await http('PATCH', `/api/admin/directors/${secondRow.id}/status`, {
    token: adminToken,
    body: { isActive: false },
  });
  check('admin: deactivate second Director succeeds', deactivateSecond.status === 200);
  check('deactivation: second Director login refused (403)',
    (await login(secondRow.username, SECOND_PASSWORD)).status === 403);
  check('deactivation: first Director still logs in',
    (await login(firstRow.username, FIRST_PASSWORD)).status === 200);
  // Inactive accounts are refused by authenticate with 403 before RBAC runs.
  check('deactivation: pre-deactivation token cannot use the dashboard (403)',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondFreshToken })).status === 403);

  const reactivateSecond = await http('PATCH', `/api/admin/directors/${secondRow.id}/status`, {
    token: adminToken,
    body: { isActive: true },
  });
  check('admin: reactivate second Director succeeds', reactivateSecond.status === 200);
  check('reactivation: second Director logs in with its own password',
    (await login(secondRow.username, SECOND_PASSWORD)).status === 200);
  check('reactivation: old token remains revoked',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondFreshToken })).status === 401);

  // ── 6. Reset only the second Director's password ─────────────────────────
  const resetSecond = await http('POST', `/api/admin/directors/${secondRow.id}/reset-password`, {
    token: adminToken,
  });
  check('admin: reset second Director password succeeds', resetSecond.status === 200);
  const resetTemp = resetSecond.body?.data?.temporaryPassword as string | undefined;
  check('reset: issues a new strong one-time temporary password',
    isStrongTemporaryPassword(resetTemp) && resetTemp !== secondTemp && resetTemp !== SECOND_PASSWORD);
  check('reset: second Director old password rejected',
    (await login(secondRow.username, SECOND_PASSWORD)).status === 401);
  const resetLogin = await login(secondRow.username, resetTemp!);
  check('reset: second Director default password works',
    resetLogin.status === 200 && resetLogin.user?.mustChangePassword === true);
  check('reset: first Director password unaffected',
    (await login(firstRow.username, FIRST_PASSWORD)).status === 200);

  // ── 7. Activity log: management + login, never the password ──────────────
  const activity = await http('GET', `/api/admin/directors/${firstRow.id}/activity?limit=100`, {
    token: adminToken,
  });
  check('admin: Director activity log is readable', activity.status === 200);
  const entries: any[] = activity.body?.data?.activity || [];
  check('activity: CREATE_DIRECTOR recorded for the target',
    entries.some((e) => e.action === 'CREATE_DIRECTOR'));
  check('activity: LOGIN recorded for the target',
    entries.some((e) => e.action === 'LOGIN'));
  check('activity: no temporary password appears in the log',
    !entries.some((e) => {
      const json = JSON.stringify(e);
      return json.includes(firstTemp!) || json.includes(secondTemp!) || json.includes(resetTemp!);
    }));

  // ── 8. Other roles gain nothing from Director Management ─────────────────
  const { Department } = await import('../models/index.js');
  const itDept: any = await Department.findOne({ code: 'IT' });
  assert(itDept, 'bootstrap did not create the IT department');
  const hodUser = await User.create({
    username: 'director.hod',
    email: 'director.hod@ksrce.test',
    passwordHash: bcrypt.hashSync('OtherRole@123', 10),
    role: 'HOD',
    fullName: 'HOD Check',
    department: itDept._id,
    isActive: true,
  });
  check('HOD: account created for the boundary check', Boolean(hodUser?._id));
  const hodLogin = await login('director.hod', 'OtherRole@123');
  check('HOD: login still works', hodLogin.status === 200);
  check('HOD: cannot list Director accounts (403)',
    (await http('GET', '/api/admin/directors', { token: hodLogin.token })).status === 403);
  check('HOD: cannot reach the college dashboard (403)',
    (await http('GET', '/api/admin/overview/dashboard', { token: hodLogin.token })).status === 403);

  check('admin: Director account list remains available',
    (await http('GET', '/api/admin/directors', { token: adminToken })).status === 200);
  check('admin: college dashboard remains available',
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
    console.log('All Director account checks passed.');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\nSuite error:', err);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
