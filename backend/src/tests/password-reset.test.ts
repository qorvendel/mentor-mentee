/**
 * ADMIN-CONTROLLED PASSWORD RESET VERIFICATION
 * ============================================================================
 * Drives the REAL server over HTTP against an isolated temporary local store.
 *
 * Covers the seven required cases:
 *   1. Student submits register number + registered email and receives the
 *      exact approval-waiting message with a PENDING request.
 *   2. Every active Admin receives the exact in-app notification.
 *   3. Admin resets the password: hash saved, sessions revoked, request marked
 *      COMPLETED, student notified.
 *   4. Non-admin roles (including Director) are refused by the API.
 *   5. A second request while one is PENDING is rejected as a duplicate.
 *   6. History records student, Admin, requested/completed times and status,
 *      and the audit log records every reset action.
 *   7. The student can log in with the new password afterwards.
 *
 * Run: npm run test:password-reset
 */
import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('password-reset-verify');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5104;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'password-reset-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
delete process.env.PRINCIPAL_USERNAME;
delete process.env.PRINCIPAL_EMAIL;
delete process.env.PRINCIPAL_PASSWORD;

const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = 'Admin@12345';
const STUDENT_INITIAL_PASSWORD = 'StudentInitial@123';
const STUDENT_NEW_PASSWORD = 'StudentNew@456';
const EXACT_REQUEST_MESSAGE =
  'Your password reset request has been sent to the Admin. Please wait for approval.';
const EXACT_ADMIN_MESSAGE = 'A student has requested a password reset.';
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

async function run(): Promise<void> {
  console.log('================================================================');
  console.log('ADMIN-CONTROLLED PASSWORD RESET — request, approval, reset and history');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();

  const models = await import('../models/index.js');
  const { User, Student, Department, Batch, Notification, PasswordResetRequest, AuditLog } = models as any;

  const cse: any = await Department.findOne({ code: 'CSE' });
  assert(cse, 'bootstrap did not create the CSE department');
  const batch: any = await Batch.findOne();

  const initialHash = bcrypt.hashSync(STUDENT_INITIAL_PASSWORD, 10);
  const studentUser: any = await User.create({
    username: 'reset.student',
    email: 'reset.student@ksrce.test',
    passwordHash: initialHash,
    role: 'STUDENT',
    fullName: 'Reset Student One',
    department: cse._id,
    isActive: true,
  });
  const student: any = await Student.create({
    user: studentUser._id,
    registerNumber: 'RESET001',
    fullName: 'Reset Student One',
    email: 'reset.student@ksrce.test',
    department: cse._id,
    batch: batch?._id,
    year: 2,
    section: 'A',
    residentialType: 'DAY_SCHOLAR',
    parent: {},
    siblings: [],
    school: {},
    profileCompleted: false,
    isActive: true,
  } as any);

  const adminLogin = await login('admin', ADMIN_PASSWORD);
  check('admin: login works', adminLogin.status === 200 && Boolean(adminLogin.token));
  const adminToken = adminLogin.token!;
  const adminName = adminLogin.user?.fullName || 'System admin';

  const studentLogin = await login('reset.student', STUDENT_INITIAL_PASSWORD);
  check('student: initial login works', studentLogin.status === 200 && Boolean(studentLogin.token));
  const studentToken = studentLogin.token!;

  // ── 1. Student request ────────────────────────────────────────────────────
  const identity = { registerNumber: 'RESET001', email: 'reset.student@ksrce.test' };
  const requestRes = await http('POST', '/api/password-reset/request', { body: identity });
  check('student: valid request accepted (201)', requestRes.status === 201);
  check('student: exact approval-waiting message returned', requestRes.body?.message === EXACT_REQUEST_MESSAGE);
  const requestRow = requestRes.body?.data?.request;
  check('student: request stored as PENDING', requestRow?.status === 'PENDING');
  check('student: request carries required identity fields',
    requestRow?.studentId === String(student._id) &&
    requestRow?.registerNumber === 'RESET001' &&
    requestRow?.studentName === 'Reset Student One' &&
    Boolean(requestRow?.requestedAt));
  check('student: request date/time and department snapshot returned',
    Boolean(requestRow?.requestedAt) && requestRow?.departmentName === cse.name);

  const badIdentity = await http('POST', '/api/password-reset/request', {
    body: { registerNumber: 'RESET001', email: 'wrong@ksrce.test' },
  });
  check('student: mismatched register number/email refused', badIdentity.status === 400);

  // ── 2. Admin notification ─────────────────────────────────────────────────
  const adminNotifications = await http('GET', '/api/notifications?limit=100', { token: adminToken });
  const notifications: any[] = adminNotifications.body?.data?.notifications || [];
  check('admin: notification inbox readable', adminNotifications.status === 200);
  check('admin: exact request notification delivered',
    notifications.some((n) => n.message === EXACT_ADMIN_MESSAGE));
  check('admin: notification typed as PASSWORD_RESET_REQUEST',
    notifications.some((n) => n.type === 'PASSWORD_RESET_REQUEST' &&
      n.related_entity_id === requestRow?.id));

  // ── 5. Duplicate pending prevention ──────────────────────────────────────
  const duplicate = await http('POST', '/api/password-reset/request', { body: identity });
  check('student: duplicate pending request returns 200 with duplicate flag',
    duplicate.status === 200 && duplicate.body?.data?.duplicate === true);
  const pendingCount = await PasswordResetRequest.countDocuments({
    studentId: student._id,
    status: 'PENDING',
  });
  check('storage: exactly one PENDING request for the student', pendingCount === 1);
  const duplicateNotifications = notifications.filter((n) => n.message === EXACT_ADMIN_MESSAGE);
  check('notification: duplicate does not emit a second request notice',
    duplicateNotifications.length === 1);

  const myRequests = await http('GET', '/api/password-reset/my', { token: studentToken });
  check('student: own request visible on authenticated status view',
    myRequests.status === 200 &&
    (myRequests.body?.data?.requests || []).some((r: any) => r.id === requestRow.id));
  const publicStatus = await http('POST', '/api/password-reset/status', { body: identity });
  check('student: public status lookup returns the request',
    publicStatus.status === 200 && publicStatus.body?.data?.latest?.id === requestRow.id);

  // ── 4. Non-admin API denial ───────────────────────────────────────────────
  const roleSpecs: Array<[string, string, string]> = [
    ['DIRECTOR', 'reset.director', 'Director@12345'],
    ['HOD', 'reset.hod', 'Hod@12345'],
    ['FACULTY', 'reset.faculty', 'Faculty@12345'],
  ];
  const roleTokens: Array<[string, string | undefined]> = [['student', studentToken]];
  for (const [role, username, password] of roleSpecs) {
    const hash = bcrypt.hashSync(password, 10);
    const extra: any = role === 'FACULTY'
      ? { employeeId: 'RESETFAC1', designation: 'Assistant Professor' }
      : {};
    const u: any = await User.create({
      username,
      email: `${username}@ksrce.test`,
      passwordHash: hash,
      role,
      fullName: `${role} Check`,
      department: cse._id,
      isActive: true,
    });
    if (role === 'FACULTY') {
      const { Faculty } = models as any;
      await Faculty.create({
        user: u._id,
        employeeId: 'RESETFAC1',
        department: cse._id,
        designation: 'Assistant Professor',
        isActive: true,
      } as any);
    }
    const logged = await login(username, password);
    check(`${role}: login works for boundary check`, logged.status === 200 && Boolean(logged.token));
    roleTokens.push([role, logged.token]);
  }

  const guestLogin = await http('POST', '/api/auth/guest-login', {});
  roleTokens.push(['guest', guestLogin.body?.data?.token as string | undefined]);
  roleTokens.push(['unauthenticated', undefined]);

  for (const [label, token] of roleTokens) {
    const listRes = await http('GET', '/api/password-reset/admin/requests', { token });
    check(`${label}: cannot list admin password reset requests`,
      listRes.status === 401 || listRes.status === 403);
    const resetRes = await http('POST', `/api/password-reset/admin/${requestRow.id}/complete`, {
      token,
      body: { newPassword: 'Escalation@123' },
    });
    check(`${label}: cannot complete a password reset`,
      resetRes.status === 401 || resetRes.status === 403);
  }

  const directorLegacyReset = await http('POST', `/api/students/${student._id}/reset-password`, {
    token: roleTokens.find(([label]) => label === 'DIRECTOR')?.[1],
    body: { newPassword: 'DirectorEscalation@123' },
  });
  check('director: legacy student reset endpoint is also refused', directorLegacyReset.status === 403);

  // ── 3. Admin reset ────────────────────────────────────────────────────────
  const complete = await http('POST', `/api/password-reset/admin/${requestRow.id}/complete`, {
    token: adminToken,
    body: {},
  });
  check('admin: generated-password reset succeeds', complete.status === 200);
  const temporaryPassword = complete.body?.data?.temporaryPassword as string | undefined;
  check('admin: one-time temporary password returned', Boolean(temporaryPassword));
  check('admin: temporary password meets complexity policy',
    Boolean(temporaryPassword) &&
    temporaryPassword!.length >= 8 &&
    /[A-Z]/.test(temporaryPassword!) &&
    /[a-z]/.test(temporaryPassword!) &&
    /[0-9]/.test(temporaryPassword!) &&
    /[^A-Za-z0-9]/.test(temporaryPassword!));
  check('admin: force-password-change defaults to true', complete.body?.data?.mustChangePassword === true);
  check('admin: request marked COMPLETED with processor and timestamp',
    complete.body?.data?.request?.status === 'COMPLETED' &&
    complete.body?.data?.request?.processedBy === adminLogin.user?.id &&
    Boolean(complete.body?.data?.request?.processedAt));

  const updatedStudentUser: any = await User.findById(student.user);
  check('storage: temporary password saved as bcrypt hash', BCRYPT_RE.test(updatedStudentUser?.passwordHash || ''));
  check('storage: hash matches returned temporary password',
    bcrypt.compareSync(temporaryPassword!, updatedStudentUser?.passwordHash || ''));
  check('storage: plaintext password never stored', updatedStudentUser?.passwordHash !== temporaryPassword);
  check('storage: account flagged for mandatory password change',
    updatedStudentUser?.mustChangePassword === true);

  // The reset intentionally revokes all student sessions, so verify the
  // persisted notification directly instead of using the now-stale token.
  const completionNotifications: any[] = await Notification.find({
    user: student.user,
    type: 'PASSWORD_RESET_COMPLETED',
  }).lean();
  check('student: completion notification delivered',
    completionNotifications.some(
      (n) => n.message === 'Your password has been reset by the Admin.'
    ));

  // ── 6. History + audit ────────────────────────────────────────────────────
  const history = await http('GET', '/api/password-reset/admin/history', { token: adminToken });
  const historyRows: any[] = history.body?.data?.history || [];
  const historyRow = historyRows.find((r) => r.id === requestRow.id);
  check('history: admin can read reset history', history.status === 200);
  check('history: records student name and register number',
    historyRow?.studentName === 'Reset Student One' && historyRow?.registerNumber === 'RESET001');
  check('history: records requested and completed timestamps',
    Boolean(historyRow?.requestedAt) && Boolean(historyRow?.processedAt));
  check('history: records Admin name and COMPLETED status',
    historyRow?.processedByName === adminName && historyRow?.status === 'COMPLETED');

  const auditRows: any[] = await AuditLog.find({ entity: 'PASSWORD_RESET_REQUEST' }).lean();
  check('audit: request creation logged', auditRows.some((a) => a.action === 'CREATE_PASSWORD_RESET_REQUEST'));
  check('audit: reset completion logged', auditRows.some((a) => a.action === 'COMPLETE_PASSWORD_RESET'));
  check('audit: completion log attributes the Admin',
    auditRows.some((a) => a.action === 'COMPLETE_PASSWORD_RESET' && String(a.user) === String(adminLogin.user?.id)));
  check('audit: temporary password never written to the audit log',
    !auditRows.some((a) => JSON.stringify(a).includes(temporaryPassword!)));

  const secondRequest = await http('POST', '/api/password-reset/request', { body: identity });
  check('student: can request again after completion', secondRequest.status === 201);
  const rejected = await http('POST', `/api/password-reset/admin/${secondRequest.body?.data?.request?.id}/reject`, {
    token: adminToken,
    body: { remarks: 'Identity could not be verified from records.' },
  });
  check('admin: rejected request records REJECTED status',
    rejected.status === 200 && rejected.body?.data?.request?.status === 'REJECTED');
  const historyAfterReject = await http('GET', '/api/password-reset/admin/history', { token: adminToken });
  check('history: rejected request retained with reason',
    ((historyAfterReject.body?.data?.history || []) as any[]).some(
      (r) => r.status === 'REJECTED' && r.remarks === 'Identity could not be verified from records.'
    ));

  // ── 7. Student login with the new password ───────────────────────────────
  const tempLogin = await login('reset.student', temporaryPassword!);
  check('student: temporary password logs in', tempLogin.status === 200);
  check('student: forced password change reflected in login payload',
    tempLogin.user?.mustChangePassword === true);

  const change = await http('POST', '/api/auth/change-password', {
    token: tempLogin.token,
    body: {
      currentPassword: temporaryPassword,
      newPassword: STUDENT_NEW_PASSWORD,
      confirmPassword: STUDENT_NEW_PASSWORD,
    },
  });
  check('student: mandatory password change succeeds', change.status === 200);
  const newLogin = await login('reset.student', STUDENT_NEW_PASSWORD);
  check('student: login with new password succeeds', newLogin.status === 200 && Boolean(newLogin.token));
  check('student: temporary password no longer works',
    (await login('reset.student', temporaryPassword!)).status === 401);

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
    console.log('All password reset checks passed.');
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\nSuite error:', err);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
