/**
 * GROUP B SECURITY REMEDIATION REGRESSION SUITE (F-05, F-06, F-07)
 * ===========================================================================
 * Isolated end-to-end verification against temporary local store (`useTemporaryLocalStore`):
 *   F-06: PUT /api/auth/profile strict allowlist, student fullName/identity protection,
 *         mass-assignment/malformed payload rejection, & admin approval workflow parity.
 *   F-07: Complete invalidateAllSessions coverage on PUT /api/hod/faculty/:id,
 *         PUT /api/hod/students/:id, PUT /api/admin/hods/:id, PUT /api/students/:id,
 *         PATCH /api/admin/faculty/:id/department, & PUT /api/auth/profile email changes,
 *         plus non-sensitive session preservation & strict boolean parsing ("false" -> false).
 *
 * Run: npx tsx src/tests/security-phase2-group-b.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('security-phase2-group-b');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5093;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'group-b-security-test-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
const rows: Array<{ n: number; name: string; status: Status; evidence: string }> = [];

async function check(name: string, fn: () => Promise<string>) {
  const n = rows.length + 1;
  try {
    const evidence = await fn();
    rows.push({ n, name, status: 'PASS', evidence });
    console.log(`  [PASS] ${n}. ${name}\n         evidence: ${evidence}`);
  } catch (err: any) {
    const evidence = err?.message || String(err);
    rows.push({ n, name, status: 'FAIL', evidence });
    console.log(`  [FAIL] ${n}. ${name}\n         evidence: ${evidence}`);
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
  return { status: res.status, body: parsed as any };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = res.body?.data?.token || res.body?.token;
  assert(res.status === 200 && token, `Login failed for ${username}: status=${res.status}`);
  return token;
}

async function main() {
  console.log(`\n### Group B Security isolated store: ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();
  console.log(`### Server listening on ${BASE}\n`);

  const { User, Department, Batch, Faculty, Student } = await import('../models/index.js');
  const { currentAcademicYear } = await import('../utils/academicYear.util.js');
  const acadYear = currentAcademicYear();

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const batch: any = await Batch.findOne({});
  assert(cse && ece && batch, 'Missing bootstrapped ref data');

  const passHash = bcrypt.hashSync('GroupB@123', 10);
  const mkUser = (username: string, role: string, dept: any) =>
    User.create({
      username,
      passwordHash: passHash,
      role,
      email: `${username}@ksrce.test`,
      fullName: `${username.toUpperCase()} Original`,
      department: dept?._id || null,
      isActive: true,
      mustChangePassword: false,
    } as any);

  const adminToken = await login('admin', 'Admin@12345');

  const hodCseUser: any = await mkUser('gb.hodcse', 'HOD', cse);
  const hodCseToken = await login('gb.hodcse', 'GroupB@123');

  const facUser: any = await mkUser('gb.fac1', 'FACULTY', cse);
  const fac: any = await Faculty.create({
    user: facUser._id,
    employeeId: 'GBFAC01',
    department: cse._id,
    departmentId: cse._id,
    departmentCode: 'CSE',
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const facToken = await login('gb.fac1', 'GroupB@123');

  const stuUser: any = await mkUser('731524104901', 'STUDENT', cse);
  const stu: any = await Student.create({
    user: stuUser._id,
    registerNumber: '731524104901',
    fullName: 'GB.STU Original',
    email: '731524104901@ksrce.test',
    mobileNumber: '9876500001',
    department: cse._id,
    departmentId: cse._id,
    departmentCode: 'CSE',
    academicYear: acadYear,
    batch: batch._id,
    section: 'A',
    residentialType: 'DAY_SCHOLAR',
    parent: {},
    siblings: [],
    school: {},
    isActive: true,
  } as any);
  const stuToken = await login('731524104901', 'GroupB@123');

  // ── F-05 / F-06 checks ─────────────────────────────────────────────────────
  await check('F-05/F-06: Guest account is refused PUT /api/auth/profile (403)', async () => {
    const guestRes = await http('POST', '/api/auth/guest-login');
    assert(guestRes.status === 200 && guestRes.body?.data?.token, 'guest login failed');
    const profRes = await http('PUT', '/api/auth/profile', {
      token: guestRes.body.data.token,
      body: { phoneNumber: '9876543210' },
    });
    assert(profRes.status === 403, `guest PUT /auth/profile returned ${profRes.status}`);
    return 'Guest blocked 403 on PUT /api/auth/profile';
  });

  await check('F-06: Student cannot alter fullName/identity/privilege fields or inject unknown keys', async () => {
    const tryFullName = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { fullName: 'Tampered Student Name' },
    });
    const tryPrivilege = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { role: 'ADMIN', tokenVersion: 999 },
    });
    const tryUnknown = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { randomExtraProp: 'mass-assign' },
    });
    const tryMalformed = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { email: { $ne: '' } },
    });
    const tryBadRes = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { residentialType: 'MARS_COLONY' },
    });
    assert(tryFullName.status === 403, `fullName=${tryFullName.status}`);
    assert(tryPrivilege.status === 403, `privilege=${tryPrivilege.status}`);
    assert(tryUnknown.status === 400, `unknown=${tryUnknown.status}`);
    assert(tryMalformed.status === 400, `malformed=${tryMalformed.status}`);
    assert(tryBadRes.status === 400, `badRes=${tryBadRes.status}`);

    const freshStu = await Student.findById(stu._id);
    const freshUser = await User.findById(stuUser._id);
    assert(freshStu?.fullName === 'GB.STU Original' && freshUser?.role === 'STUDENT', 'DB mutated on rejected call');
    return 'Restricted (403), mass-assign/unknown (400), malformed email/enum (400) blocked without DB change';
  });

  await check('F-06/F-07: Non-sensitive student profile update preserves active session & Admin identity request works', async () => {
    const okUpdate = await http('PUT', '/api/auth/profile', {
      token: stuToken,
      body: { phoneNumber: '9123450009', address: 'Updated Dorm 12', bloodGroup: 'O+' },
    });
    assert(okUpdate.status === 200 && !okUpdate.body?.data?.token, `okUpdate=${okUpdate.status}`);
    const stillValid = await http('GET', '/api/auth/me', { token: stuToken });
    assert(stillValid.status === 200 && stillValid.body?.data?.phoneNumber === '9123450009', 'session broken after harmless contact edit');

    // Legitimate Admin-approved Identity Edit Request updates Student fullName
    const reqRes = await http('POST', '/api/students/identity-edit-request', {
      token: stuToken,
      body: {
        requestedChanges: { fullName: 'Arun Approved Name' },
        reason: 'Gazette spelling correction',
      },
    });
    assert(reqRes.status === 201, `edit req create=${reqRes.status}`);
    const reqId = reqRes.body.data.id || reqRes.body.data._id;
    const approveRes = await http('PATCH', `/api/admin/identity-edit-requests/${reqId}/review`, {
      token: adminToken,
      body: { action: 'APPROVE', adminComments: 'Verified certificate' },
    });
    assert(approveRes.status === 200, `approve=${approveRes.status}`);
    const freshStu = await Student.findById(stu._id);
    assert(freshStu?.fullName === 'Arun Approved Name', 'Admin identity approval did not apply fullName');
    return 'Harmless update preserved session; Identity Edit Request + Admin approval updated fullName cleanly';
  });

  // ── F-07 Session Invalidation Matrix ──────────────────────────────────────
  await check('F-07: PUT /api/auth/profile email change revokes prior concurrent token and rotates current token', async () => {
    const stuTokenA = await login('731524104901', 'GroupB@123');
    const stuTokenB = await login('731524104901', 'GroupB@123');
    const emailRes = await http('PUT', '/api/auth/profile', {
      token: stuTokenA,
      body: { email: 'arun.updated@ksrce.test' },
    });
    assert(emailRes.status === 200 && emailRes.body?.data?.token, `email change=${emailRes.status}`);
    const rotated = emailRes.body.data.token;

    const oldA = await http('GET', '/api/auth/me', { token: stuTokenA });
    const oldB = await http('GET', '/api/auth/me', { token: stuTokenB });
    const newCall = await http('GET', '/api/auth/me', { token: rotated });
    assert(oldA.status === 401 && oldB.status === 401, `old tokens not revoked: A=${oldA.status}, B=${oldB.status}`);
    assert(newCall.status === 200 && newCall.body?.data?.email === 'arun.updated@ksrce.test', 'rotated token failed');
    return 'Old sessions (A & B) revoked 401 after email change; rotated token valid 200';
  });

  await check('F-07: PUT /api/hod/faculty/:id parses "false" cleanly and revokes tokens across deactivate/reactivate & email changes', async () => {
    const fTokBefore = await login('gb.fac1', 'GroupB@123');
    const stringFalse = await http('PUT', `/api/hod/faculty/${fac._id}`, {
      token: hodCseToken,
      body: { isActive: 'false' },
    });
    assert(stringFalse.status === 200, `deact=${stringFalse.status}`);
    const meBlocked = await http('GET', '/api/auth/me', { token: fTokBefore });
    assert(meBlocked.status === 403, `deactivated string "false" coerced wrong: ${meBlocked.status}`);

    const reactivate = await http('PUT', `/api/hod/faculty/${fac._id}`, {
      token: hodCseToken,
      body: { isActive: true },
    });
    assert(reactivate.status === 200, `reactivate=${reactivate.status}`);
    const oldAfterReactivate = await http('GET', '/api/auth/me', { token: fTokBefore });
    assert(oldAfterReactivate.status === 401, `pre-deactivation faculty token resumed cleanly! status=${oldAfterReactivate.status}`);

    const fTok2 = await login('gb.fac1', 'GroupB@123');
    const facEmailRes = await http('PUT', `/api/hod/faculty/${fac._id}`, {
      token: hodCseToken,
      body: { email: 'gb.fac1.new@ksrce.test' },
    });
    assert(facEmailRes.status === 200, `fac email=${facEmailRes.status}`);
    const afterEmail = await http('GET', '/api/auth/me', { token: fTok2 });
    assert(afterEmail.status === 401, `faculty email change kept stale token: ${afterEmail.status}`);
    return 'String "false" suspended cleanly (403); pre-deactivation & pre-email tokens revoked (401)';
  });

  await check('F-07: PUT /api/hod/students/:id & PUT /api/students/:id revoke tokens across suspend/reactivate, email & department moves', async () => {
    const sTok1 = await login('731524104901', 'GroupB@123');
    const hodSuspend = await http('PUT', `/api/hod/students/${stu._id}`, {
      token: hodCseToken,
      body: { isActive: 'false' },
    });
    assert(hodSuspend.status === 200, `hodSuspend=${hodSuspend.status}`);
    const suspended = await http('GET', '/api/auth/me', { token: sTok1 });
    assert(suspended.status === 403, `hodSuspend failed: ${suspended.status}`);

    await http('PUT', `/api/hod/students/${stu._id}`, { token: hodCseToken, body: { isActive: true } });
    const oldAfterReact = await http('GET', '/api/auth/me', { token: sTok1 });
    assert(oldAfterReact.status === 401, `pre-suspension student token survived reactivation: ${oldAfterReact.status}`);

    const sTok2 = await login('731524104901', 'GroupB@123');
    const adminDeptMove = await http('PUT', `/api/students/${stu._id}`, {
      token: adminToken,
      body: { departmentId: String(ece._id) },
    });
    assert(adminDeptMove.status === 200, `adminDeptMove=${adminDeptMove.status}`);
    const staleDeptTok = await http('GET', '/api/auth/me', { token: sTok2 });
    assert(staleDeptTok.status === 401, `student token survived department change: ${staleDeptTok.status}`);
    return 'HOD suspend/reactivate and Admin student department reassignment revoked stale JWTs (401)';
  });

  await check('F-07: PUT /api/admin/hods/:id & PATCH /api/admin/faculty/:id/department revoke old tokens cleanly', async () => {
    // 1. HOD email change + status toggle via PUT /api/admin/hods/:id
    const hodTok1 = await login('gb.hodcse', 'GroupB@123');
    const hodUpdEmail = await http('PUT', `/api/admin/hods/${hodCseUser._id}`, {
      token: adminToken,
      body: { email: 'gb.hodcse.new@ksrce.test' },
    });
    assert(hodUpdEmail.status === 200, `hodUpdEmail=${hodUpdEmail.status}`);
    const oldHodAfterEmail = await http('GET', '/api/auth/me', { token: hodTok1 });
    assert(oldHodAfterEmail.status === 401, `HOD token survived email change: ${oldHodAfterEmail.status}`);

    const hodTok2 = await login('gb.hodcse', 'GroupB@123');
    await http('PUT', `/api/admin/hods/${hodCseUser._id}`, { token: adminToken, body: { isActive: false } });
    await http('PUT', `/api/admin/hods/${hodCseUser._id}`, { token: adminToken, body: { isActive: true } });
    const oldHodAfterReact = await http('GET', '/api/auth/me', { token: hodTok2 });
    assert(oldHodAfterReact.status === 401, `HOD token survived deactivation/reactivation: ${oldHodAfterReact.status}`);

    // 2. Faculty department reassignment via PATCH /api/admin/faculty/:id/department
    const facTokReassign = await login('gb.fac1', 'GroupB@123');
    const reassign = await http('PATCH', `/api/admin/faculty/${fac._id}/department`, {
      token: adminToken,
      body: { departmentId: String(ece._id) },
    });
    assert(reassign.status === 200, `reassign=${reassign.status}`);
    const staleFacTok = await http('GET', '/api/auth/me', { token: facTokReassign });
    assert(staleFacTok.status === 401, `faculty token survived department reassignment: ${staleFacTok.status}`);
    return 'HOD email/status updates and Faculty department reassignment revoked stale JWTs (401)';
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n${'='.repeat(72)}`);
  console.log(`GROUP B SECURITY SUITE (F-05/F-06/F-07): ${passed}/${rows.length} PASS, ${failed} FAIL`);
  console.log(`${'='.repeat(72)}\n`);

  await store.teardown();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error('FATAL', err);
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
