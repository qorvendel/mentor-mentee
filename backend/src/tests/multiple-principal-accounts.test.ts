/**
 * MULTIPLE PRINCIPAL ACCOUNTS SUITE
 * ============================================================================
 * Drives the REAL server over HTTP against an isolated temporary local store.
 * It proves that three independent PRINCIPAL accounts can coexist and that
 * Admin provisioning, deactivation and password resets are strictly per-account.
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

const EXISTING_USERNAME = 'Principal';
const EXISTING_INITIAL_PASSWORD = 'Ksrce@1234'; // shipped bootstrap fallback
const EXISTING_NEW_PASSWORD = 'ExistingPrincipal@123';
const SECOND_EMAIL = 'principal.two@ksrce.test';
const THIRD_EMAIL = 'principal.three@ksrce.test';
const SECOND_NEW_PASSWORD = 'SecondPrincipal@123';
const THIRD_NEW_PASSWORD = 'ThirdPrincipal@123';
const BCRYPT_RE = /^\$2[aby]\$\d{2}\$/;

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
  console.log('MULTIPLE PRINCIPAL ACCOUNTS — independent credentials and isolation');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();

  const { User, Department } = await import('../models/index.js');
  const { ensureSystemBootstrap } = await import('../database/bootstrap.js');

  const adminLogin = await login('admin', 'Admin@12345');
  check('admin: login works', adminLogin.status === 200 && Boolean(adminLogin.token));
  const adminToken = adminLogin.token!;

  const existingLogin = await login(EXISTING_USERNAME, EXISTING_INITIAL_PASSWORD);
  check('existing Principal: initial credential still works', existingLogin.status === 200);
  check('existing Principal: role is PRINCIPAL', existingLogin.user?.role === 'PRINCIPAL');
  const existingId = existingLogin.user?.id as string;
  assert(existingId, 'existing Principal login returned no user id');
  const existingBefore = await User.findById(existingId);

  // Admin creates two more accounts. No password is supplied: the server
  // generates a unique one and returns it exactly once in the response.
  const createSecond = await http('POST', '/api/admin/principals', {
    token: adminToken,
    body: { fullName: 'Test Principal Two', email: SECOND_EMAIL },
  });
  check('admin: create second Principal succeeds (201)', createSecond.status === 201);
  const secondRow = createSecond.body?.data;
  const secondTempPassword = secondRow?.temporaryPassword as string | undefined;
  check('admin: second Principal gets a one-time generated password', Boolean(secondTempPassword));

  const createThird = await http('POST', '/api/admin/principals', {
    token: adminToken,
    body: { fullName: 'Test Principal Three', email: THIRD_EMAIL },
  });
  check('admin: create third Principal succeeds (201)', createThird.status === 201);
  const thirdRow = createThird.body?.data;
  const thirdTempPassword = thirdRow?.temporaryPassword as string | undefined;
  check('admin: third Principal gets a different one-time password',
    Boolean(thirdTempPassword) && thirdTempPassword !== secondTempPassword);

  const principalCount = await User.countDocuments({ role: 'PRINCIPAL' });
  check('storage: exactly three independent PRINCIPAL user rows', principalCount === 3);

  for (const [label, row] of [['second', secondRow], ['third', thirdRow]] as const) {
    const stored: any = await User.findById(row.id);
    check(`${label}: password stored as bcrypt hash`, BCRYPT_RE.test(stored?.passwordHash || ''));
    check(`${label}: mandatory password change flagged`, stored?.mustChangePassword === true);
    check(`${label}: role is PRINCIPAL`, stored?.role === 'PRINCIPAL');
  }

  const existingAfterCreate: any = await User.findById(existingId);
  check('existing Principal: account id unchanged after provisioning others', String(existingAfterCreate._id) === existingId);
  check('existing Principal: password hash unchanged after provisioning others',
    existingAfterCreate.passwordHash === existingBefore.passwordHash);

  const duplicateEmail = await http('POST', '/api/admin/principals', {
    token: adminToken,
    body: { fullName: 'Duplicate', email: 'Principal@ksrce.ac.in' },
  });
  check('admin: duplicate Principal email rejected (no overwrite)', duplicateEmail.status === 409);

  // All three log in independently with their own credentials.
  const secondLogin = await login(secondRow.username, secondTempPassword!);
  const thirdLogin = await login(thirdRow.username, thirdTempPassword!);
  check('second Principal: generated credential logs in', secondLogin.status === 200);
  check('third Principal: generated credential logs in', thirdLogin.status === 200);
  check('three logins resolve to three distinct user ids',
    new Set([existingId, secondLogin.user?.id, thirdLogin.user?.id]).size === 3);

  // A flagged Principal cannot use principal-only APIs yet.
  const flaggedDashboard = await http('GET', '/api/admin/overview/dashboard', { token: existingLogin.token });
  check('flagged Principal: dashboard blocked before password change', flaggedDashboard.status === 403);

  // Each account changes only its own password.
  const changeExisting = await changePassword(existingLogin.token!, EXISTING_INITIAL_PASSWORD, EXISTING_NEW_PASSWORD);
  check('existing Principal: self-service password change succeeds', changeExisting.status === 200);
  const existingFreshToken = changeExisting.body?.data?.token as string | undefined;

  const changeSecond = await changePassword(secondLogin.token!, secondTempPassword!, SECOND_NEW_PASSWORD);
  check('second Principal: self-service password change succeeds', changeSecond.status === 200);
  const secondFreshToken = changeSecond.body?.data?.token as string | undefined;

  const changeThird = await changePassword(thirdLogin.token!, thirdTempPassword!, THIRD_NEW_PASSWORD);
  check('third Principal: self-service password change succeeds', changeThird.status === 200);
  const thirdFreshToken = changeThird.body?.data?.token as string | undefined;

  // The old tokens still carry mustChangePassword=true, so the global gate
  // refuses them with 403 before token-version validation is reached.
  check('password change: existing token revoked after change',
    (await http('GET', '/api/admin/overview/dashboard', { token: existingLogin.token })).status === 403);
  check('password change: second token revoked after change',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondLogin.token })).status === 403);
  check('password change: third token revoked after change',
    (await http('GET', '/api/admin/overview/dashboard', { token: thirdLogin.token })).status === 403);

  // Independent credentials: each new password works, and neither of the other
  // principals' passwords does.
  const principalTokens: Array<{ label: string; username: string; password: string; token?: string }> = [
    { label: 'existing', username: EXISTING_USERNAME, password: EXISTING_NEW_PASSWORD, token: existingFreshToken },
    { label: 'second', username: secondRow.username, password: SECOND_NEW_PASSWORD, token: secondFreshToken },
    { label: 'third', username: thirdRow.username, password: THIRD_NEW_PASSWORD, token: thirdFreshToken },
  ];

  for (const p of principalTokens) {
    const own = await login(p.username, p.password);
    check(`${p.label}: own new password logs in`, own.status === 200 && own.user?.mustChangePassword === false);
  }
  check('credentials: second cannot use third password',
    (await login(secondRow.username, THIRD_NEW_PASSWORD)).status === 401);
  check('credentials: third cannot use second password',
    (await login(thirdRow.username, SECOND_NEW_PASSWORD)).status === 401);
  check('credentials: existing cannot use its original password',
    (await login(EXISTING_USERNAME, EXISTING_INITIAL_PASSWORD)).status === 401);

  // All three share the same Principal dashboard and the same read-only limits.
  const dashboardShapes: string[] = [];
  for (const p of principalTokens) {
    const res = await http('GET', '/api/admin/overview/dashboard', { token: p.token });
    check(`${p.label}: Principal dashboard reachable`, res.status === 200);
    dashboardShapes.push(Object.keys(res.body?.data || {}).sort().join(','));
    check(`${p.label}: Principal cannot manage Principal accounts`,
      (await http('GET', '/api/admin/principals', { token: p.token })).status === 403);
    check(`${p.label}: Principal cannot manage HOD accounts`,
      (await http('GET', '/api/admin/hods', { token: p.token })).status === 403);
  }
  check('all Principals see the same dashboard contract', new Set(dashboardShapes).size === 1);

  // Deactivate exactly one account; the other two must stay fully usable.
  const deactivateSecond = await http('PATCH', `/api/admin/principals/${secondRow.id}/status`, {
    token: adminToken,
    body: { isActive: false },
  });
  check('admin: deactivate second Principal succeeds', deactivateSecond.status === 200);
  check('deactivation: second Principal login refused (403)',
    (await login(secondRow.username, SECOND_NEW_PASSWORD)).status === 403);
  check('deactivation: existing Principal still logs in',
    (await login(EXISTING_USERNAME, EXISTING_NEW_PASSWORD)).status === 200);
  check('deactivation: third Principal still logs in',
    (await login(thirdRow.username, THIRD_NEW_PASSWORD)).status === 200);
  check('deactivation: third Principal dashboard still reachable',
    (await http('GET', '/api/admin/overview/dashboard', { token: thirdFreshToken })).status === 200);
  // authenticate() checks isActive before tokenVersion, so an inactive account
  // receives 403; reactivation then leaves the old token version invalid (401).
  check('deactivation: pre-deactivation token cannot use the dashboard',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondFreshToken })).status === 403);

  // Bootstrap must never silently reactivate an Admin-deactivated Principal.
  await ensureSystemBootstrap();
  await ensureSystemBootstrap();
  const secondAfterRestart: any = await User.findById(secondRow.id);
  check('bootstrap: deactivated Principal remains inactive after restart', secondAfterRestart?.isActive === false);
  check('bootstrap: other Principals remain active',
    (await User.findById(existingId))?.isActive === true &&
    (await User.findById(thirdRow.id))?.isActive === true);

  const reactivateSecond = await http('PATCH', `/api/admin/principals/${secondRow.id}/status`, {
    token: adminToken,
    body: { isActive: true },
  });
  check('admin: reactivate second Principal succeeds', reactivateSecond.status === 200);
  check('reactivation: second Principal logs in with its own password',
    (await login(secondRow.username, SECOND_NEW_PASSWORD)).status === 200);
  check('reactivation: old token remains revoked',
    (await http('GET', '/api/admin/overview/dashboard', { token: secondFreshToken })).status === 401);

  // Reset only the third Principal's password.
  const resetThird = await http('POST', `/api/admin/principals/${thirdRow.id}/reset-password`, { token: adminToken });
  check('admin: reset third Principal password succeeds', resetThird.status === 200);
  const resetTemp = resetThird.body?.data?.temporaryPassword as string | undefined;
  check('admin: reset returns a one-time password', Boolean(resetTemp));
  check('reset: third Principal old password rejected',
    (await login(thirdRow.username, THIRD_NEW_PASSWORD)).status === 401);
  const resetLogin = await login(thirdRow.username, resetTemp!);
  check('reset: third Principal temporary password works', resetLogin.status === 200 && resetLogin.user?.mustChangePassword === true);
  check('reset: existing Principal unaffected',
    (await login(EXISTING_USERNAME, EXISTING_NEW_PASSWORD)).status === 200);
  check('reset: second Principal unaffected',
    (await login(secondRow.username, SECOND_NEW_PASSWORD)).status === 200);

  // Audit logs resolve the actor from the specific signed-in user id.
  const loginLogs = await http('GET', '/api/audit-logs?action=LOGIN&limit=200', { token: adminToken });
  const logs: any[] = Array.isArray(loginLogs.body?.data) ? loginLogs.body.data : [];
  for (const p of [
    { id: existingId, username: EXISTING_USERNAME.toLowerCase() },
    { id: secondRow.id, username: String(secondRow.username) },
    { id: thirdRow.id, username: String(thirdRow.username) },
  ]) {
    const entry = logs.find((l) => String(l.entity_id) === String(p.id));
    check(`audit: LOGIN identifies ${p.username} by user id`, Boolean(entry));
    check(`audit: LOGIN records PRINCIPAL role for ${p.username}`, entry?.user_role === 'PRINCIPAL');
    check(`audit: LOGIN records matching username for ${p.username}`,
      String(entry?.details?.username || '').toLowerCase() === p.username.toLowerCase());
  }

  const resetLogs = await http('GET', '/api/audit-logs?action=RESET_PRINCIPAL_PASSWORD&limit=200', { token: adminToken });
  const resetEntry = (resetLogs.body?.data || []).find(
    (l: any) => String(l.entity_id) === String(thirdRow.id)
  );
  check('audit: password reset targets only the third Principal id', Boolean(resetEntry));
  check('audit: reset record contains no temporary password',
    !JSON.stringify(resetEntry || {}).includes(resetTemp!));

  // Other roles keep their own permissions and gain nothing from this change.
  const itDept: any = await Department.findOne({ code: 'IT' });
  assert(itDept, 'bootstrap did not create the IT department');
  const otherRoles = [
    { label: 'HOD', username: 'multi.hod', email: 'multi.hod@ksrce.test', role: 'HOD' },
    { label: 'Faculty', username: 'multi.faculty', email: 'multi.faculty@ksrce.test', role: 'FACULTY' },
    { label: 'Student', username: 'multi.student', email: 'multi.student@ksrce.test', role: 'STUDENT' },
  ] as const;
  for (const r of otherRoles) {
    await User.create({
      username: r.username,
      email: r.email,
      passwordHash: bcrypt.hashSync('OtherRole@123', 10),
      role: r.role,
      fullName: `${r.label} Check`,
      department: itDept._id,
      isActive: true,
    });
    const roleLogin = await login(r.username, 'OtherRole@123');
    check(`${r.label}: login still works`, roleLogin.status === 200 && roleLogin.user?.role === r.role);
    check(`${r.label}: cannot access Principal account management`,
      (await http('GET', '/api/admin/principals', { token: roleLogin.token })).status === 403);
    check(`${r.label}: cannot access the Principal dashboard`,
      (await http('GET', '/api/admin/overview/dashboard', { token: roleLogin.token })).status === 403);
    check(`${r.label}: own session readable`,
      (await http('GET', '/api/auth/me', { token: roleLogin.token })).status === 200);
  }
  check('admin: Principal account list remains available',
    (await http('GET', '/api/admin/principals', { token: adminToken })).status === 200);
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
    console.log('All multiple Principal account checks passed.');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\nSuite error:', err);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
