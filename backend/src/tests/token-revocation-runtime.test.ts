/**
 * JWT SESSION SECURITY — REAL SERVER RUNTIME SUITE
 * ---------------------------------------------------------------------------
 * Boots the actual Express entrypoint against an isolated JSON store and drives
 * the exact HTTP routes a client uses. Verifies every role, RBAC boundaries,
 * per-session logout, global invalidation on credential changes, expired/tampered
 * tokens, and that no raw JWT is written to disk.
 *
 * Run: npm run test:token-revocation-runtime
 */
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { createHash, randomUUID } from 'crypto';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('token-revocation-runtime');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5143;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.RENDER = '';
process.env.JWT_SECRET = 'token-revocation-runtime-secret-not-for-production';
process.env.ADMIN_USERNAME = 'session.admin';
process.env.ADMIN_EMAIL = 'session.admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'SessionAdmin@123';
process.env.ADMIN_DEPT = 'Administration';
// Session security must be tested independently of the rate-limit suite.
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.LOGIN_MAX_ATTEMPTS = '100';
process.env.LOGIN_MAX_IP_ATTEMPTS = '1000';

const BASE = `http://127.0.0.1:${PORT}`;
const FIXTURE_PASSWORD = 'SessionFixture@123';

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
  return { status: res.status, body: parsed as any };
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
  const { JWT_SECRET } = await import('../middleware/auth.middleware.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User, Student, Department, Batch } = await import('../models/index.js');
  const hash = bcrypt.hashSync(FIXTURE_PASSWORD, 10);

  async function login(username: string, password: string) {
    const result = await http('POST', '/api/auth/login', undefined, { username, password });
    assert(result.status === 200, `login ${username} -> ${result.status}: ${result.body?.message}`);
    const token = result.body?.data?.token || result.body?.token;
    assert(token, `login ${username} returned no token`);
    return { token, user: result.body?.data?.user || {} };
  }

  async function me(token?: string) {
    return http('GET', '/api/auth/me', token);
  }

  async function makeUser(username: string, role: string) {
    return await User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username}@ksrce.test`,
      fullName: `Session ${role}`,
      department: null,
      isActive: true,
    } as any);
  }

  const admin = await login(process.env.ADMIN_USERNAME!, process.env.ADMIN_PASSWORD!);

  const hodUser: any = await makeUser('session.hod', 'HOD');
  const facultyUser: any = await makeUser('session.faculty', 'FACULTY');
  const principalUser: any = await makeUser('session.principal', 'PRINCIPAL');
  const studentUser: any = await makeUser('session.student', 'STUDENT');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const batch: any = await Batch.findOne();
  assert(cse && batch, 'bootstrap reference data missing');
  const studentDoc: any = await Student.create({
    user: studentUser._id,
    registerNumber: 'TOK100001',
    fullName: 'Session Student',
    department: cse._id,
    batch: batch._id,
    year: 3,
    section: 'A',
    residentialType: 'DAY_SCHOLAR',
    parent: {},
    siblings: [],
    school: {},
    profileCompleted: false,
    isActive: true,
  } as any);

  const hodLogin = await login(hodUser.username, FIXTURE_PASSWORD);
  const facultyLogin = await login(facultyUser.username, FIXTURE_PASSWORD);
  const principalLogin = await login(principalUser.username, FIXTURE_PASSWORD);

  // ── 1. Roles and protected routes ─────────────────────────────────────────
  await check('all five roles still reach a protected route; RBAC remains intact', async () => {
    const tokens: Record<string, string> = {
      ADMIN: admin.token,
      HOD: hodLogin.token,
      FACULTY: facultyLogin.token,
      STUDENT: '',
      PRINCIPAL: principalLogin.token,
    };
    tokens.STUDENT = (await login(studentUser.username, FIXTURE_PASSWORD)).token;

    for (const [role, token] of Object.entries(tokens)) {
      const response = await me(token);
      assert(response.status === 200, `${role} /auth/me -> ${response.status}`);
      assert(response.body?.data?.role === role, `${role} /auth/me returned wrong role`);
    }

    const studentDenied = await http('GET', '/api/admin/dashboard-stats', tokens.STUDENT);
    const adminAllowed = await http('GET', '/api/admin/dashboard-stats', admin.token);
    assert(studentDenied.status === 403, `STUDENT admin dashboard -> ${studentDenied.status}`);
    assert(adminAllowed.status === 200, `ADMIN admin dashboard -> ${adminAllowed.status}`);
    return 'ADMIN/HOD/FACULTY/STUDENT/PRINCIPAL -> 200 on /auth/me; STUDENT admin route -> 403';
  });

  // ── 2. Per-session logout ─────────────────────────────────────────────────
  const studentSessionA = (await login(studentUser.username, FIXTURE_PASSWORD)).token;
  const studentSessionB = (await login(studentUser.username, FIXTURE_PASSWORD)).token;

  await check('logout revokes only the presented session and keeps other devices signed in', async () => {
    assert((await me(studentSessionA)).status === 200, 'session A before logout');
    assert((await me(studentSessionB)).status === 200, 'session B before logout');

    const out = await http('POST', '/api/auth/logout', studentSessionA);
    assert(out.status === 200, `logout -> ${out.status}`);
    assert(out.body?.data?.scope === 'session', `unexpected logout scope: ${out.body?.data?.scope}`);

    const afterA = await me(studentSessionA);
    const afterB = await me(studentSessionB);
    assert(afterA.status === 401, `revoked session A -> ${afterA.status}`);
    assert(afterB.status === 200, `other session B -> ${afterB.status}`);
    return 'session A: 200 -> logout -> 401; concurrent session B stays 200';
  });

  await check('the revocation ledger contains only a hash, never the raw JWT or jti', async () => {
    const raw = jwt.decode(studentSessionA) as any;
    const ledgerPath = path.join(store.dataDir, 'token_revocations.json');
    assert(fs.existsSync(ledgerPath), 'token_revocations.json was not written');
    const contents = fs.readFileSync(ledgerPath, 'utf8');
    assert(!contents.includes(studentSessionA), 'raw JWT was persisted');
    assert(!contents.includes(String(raw.jti)), 'raw jti was persisted');
    assert(contents.includes(raw.jti ? createHash('sha256').update(String(raw.jti)).digest('hex') : 'never'), 'jti hash is missing');
    return 'hashed jti present; raw token and raw jti absent on disk';
  });

  // ── 3. Password change invalidates every session ──────────────────────────
  await check('self-service password change invalidates all sessions and issues a fresh one', async () => {
    const thirdSession = (await login(studentUser.username, FIXTURE_PASSWORD)).token;
    const changed = await http('POST', '/api/auth/change-password', studentSessionB, {
      currentPassword: FIXTURE_PASSWORD,
      newPassword: 'ChangedSession@123',
      confirmPassword: 'ChangedSession@123',
    });
    assert(changed.status === 200, `change-password -> ${changed.status}: ${changed.body?.message}`);
    const freshToken = changed.body?.data?.token;
    assert(freshToken, 'password change returned no fresh token');

    assert((await me(studentSessionB)).status === 401, 'presenting session survived password change');
    assert((await me(thirdSession)).status === 401, 'other session survived password change');
    assert((await me(freshToken)).status === 200, 'fresh token rejected');
    return 'old sessions -> 401, 401; freshly issued token -> 200';
  });

  // ── 4. Administrator-initiated invalidation ───────────────────────────────
  const studentForRbac = (await login(studentUser.username, 'ChangedSession@123')).token;
  await check('only an administrator can invalidate sessions', async () => {
    const byStudent = await http(
      'POST',
      `/api/admin/users/${String(hodUser._id)}/invalidate-sessions`,
      studentForRbac
    );
    const byHod = await http(
      'POST',
      `/api/admin/users/${String(hodUser._id)}/invalidate-sessions`,
      hodLogin.token
    );
    assert(byStudent.status === 403, `STUDENT invalidation -> ${byStudent.status}`);
    assert(byHod.status === 403, `HOD invalidation -> ${byHod.status}`);
    return 'STUDENT -> 403, HOD -> 403';
  });

  await check('administrator invalidation revokes the target and leaves the admin working', async () => {
    const out = await http(
      'POST',
      `/api/admin/users/${String(hodUser._id)}/invalidate-sessions`,
      admin.token
    );
    assert(out.status === 200, `admin invalidation -> ${out.status}: ${out.body?.message}`);
    assert(out.body?.data?.sessionsInvalidated === true, 'response did not confirm invalidation');
    assert((await me(hodLogin.token)).status === 401, 'target session survived admin invalidation');
    assert((await me(admin.token)).status === 200, 'admin session was affected');

    const relogin = await login(hodUser.username, FIXTURE_PASSWORD);
    assert((await me(relogin.token)).status === 200, 'target could not start a fresh session');
    return 'target -> 401; fresh login -> 200; ADMIN session unaffected';
  });

  // ── 5. Password reset paths invalidate sessions ───────────────────────────
  await check('admin student password reset invalidates the student session', async () => {
    const beforeReset = (await login(studentUser.username, 'ChangedSession@123')).token;
    const reset = await http('POST', `/api/students/${String(studentDoc._id)}/reset-password`, admin.token, {
      newPassword: 'ResetSession@123',
    });
    assert(reset.status === 200, `reset-password -> ${reset.status}: ${reset.body?.message}`);
    assert((await me(beforeReset)).status === 401, 'session survived admin password reset');

    const relogin = await login(studentUser.username, 'ResetSession@123');
    assert((await me(relogin.token)).status === 200, 'new password could not be used');
    return 'pre-reset token -> 401; login with reset password -> 200';
  });

  await check('admin profile credential change invalidates the student session', async () => {
    const beforeUpdate = (await login(studentUser.username, 'ResetSession@123')).token;
    const update = await http('PUT', `/api/students/${String(studentDoc._id)}`, admin.token, {
      newPassword: 'ProfileSession@123',
    });
    assert(update.status === 200, `profile password update -> ${update.status}: ${update.body?.message}`);
    assert((await me(beforeUpdate)).status === 401, 'session survived admin profile password change');

    const relogin = await login(studentUser.username, 'ProfileSession@123');
    assert((await me(relogin.token)).status === 200, 'updated password could not be used');
    return 'pre-update token -> 401; login with updated password -> 200';
  });

  // ── 6. Expired and tampered tokens ────────────────────────────────────────
  await check('expired and tampered tokens are refused on protected APIs', async () => {
    const claims = jwt.decode(admin.token) as any;
    const expired = jwt.sign(
      {
        ...claims,
        jti: `expired-${randomUUID()}`,
        iat: Math.floor(Date.now() / 1000) - 7200,
        exp: Math.floor(Date.now() / 1000) - 3600,
      },
      JWT_SECRET
    );
    const expiredResult = await me(expired);
    const tamperedResult = await me(admin.token.slice(0, -4) + 'AAAA');
    assert(expiredResult.status === 401, `expired token -> ${expiredResult.status}`);
    assert(tamperedResult.status === 401, `tampered token -> ${tamperedResult.status}`);
    assert((await me(admin.token)).status === 200, 'valid token was affected');
    return 'expired -> 401, tampered -> 401, valid -> 200';
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n================================================================`);
  console.log(`JWT SESSION SECURITY RUNTIME: ${passed} passed, ${failed} failed`);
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
    process.exit(process.exitCode ?? 0);
  });
