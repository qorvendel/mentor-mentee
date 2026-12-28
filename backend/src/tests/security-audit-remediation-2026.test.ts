/**
 * SECURITY AUDIT REMEDIATION REGRESSION SUITE (2026-12-26)
 * ---------------------------------------------------------------------------
 * Boots the real backend entrypoint against an isolated temporary local store
 * and verifies every confirmed fix applied from SECURITY_AUDIT_REPORT_2026-12-26.md.
 * Never touches live backend/data or backend/storage/uploads.
 *
 * Run: npm --prefix backend run test:security-remediation
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('security-remediation-2026');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5167;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'synthetic-remediation-test-secret-only-not-prod-0001';
process.env.ADMIN_USERNAME = 'remediation.admin';
process.env.ADMIN_EMAIL = 'remediation.admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'SyntheticAdmin!Test#99';
process.env.ADMIN_DEPT = 'Administration';
process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD = 'SyntheticDev!Test#99';

const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
let failed = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function check(name: string, fn: () => Promise<string> | string) {
  try {
    const detail = await fn();
    passed += 1;
    console.log(`  [PASS] ${name}\n         ${detail}`);
  } catch (err: any) {
    failed += 1;
    console.log(`  [FAIL] ${name}\n         ${err?.message || String(err)}`);
  }
}

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
) {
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
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, headers: res.headers, text };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become healthy.');
}

async function main() {
  console.log(`\n### Security remediation isolated store: ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();

  const {
    User,
    Department,
    Batch,
    Faculty,
    Student,
    MentorAssignment,
    SaturdayMeeting,
    CounsellingRecord,
    SystemSetting,
  } = await import('../models/index.js');
  const { JWT_SECRET } = await import('../middleware/auth.middleware.js');
  const { classifyRequest } = await import('../middleware/endpoint-rate-limit.middleware.js');
  const { sanitizeFileName } = await import('../utils/universal-export.util.js');
  const { disconnectDB } = await import('../config/database.js');

  const pwHash = await bcrypt.hash('SyntheticUser!Test#1', 10);
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const batch: any = await Batch.findOne({ name: '2024-2028' });
  assert(cse && ece && batch, 'Seeded CSE/ECE departments and batch required');

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const devUser: any = await User.findOne({ role: 'PLATFORM_DEVELOPER' });

  const hodCseUser: any = await User.create({
    username: 'rem.hod.cse',
    email: 'rem.hod.cse@ksrce.test',
    passwordHash: pwHash,
    role: 'HOD',
    fullName: 'Rem HOD CSE',
    department: cse._id,
    isActive: true,
    tokenVersion: 0,
  });

  const hodNoDeptUser: any = await User.create({
    username: 'rem.hod.nodept',
    email: 'rem.hod.nodept@ksrce.test',
    passwordHash: pwHash,
    role: 'HOD',
    fullName: 'Rem HOD NoDept',
    isActive: true,
    tokenVersion: 0,
  });

  const facCseUser: any = await User.create({
    username: 'rem.fac.cse',
    email: 'rem.fac.cse@ksrce.test',
    passwordHash: pwHash,
    role: 'FACULTY',
    fullName: 'Rem Faculty CSE',
    department: cse._id,
    isActive: true,
    tokenVersion: 0,
  });
  const facCse: any = await Faculty.create({
    user: facCseUser._id,
    employeeId: 'REMFAC01',
    department: cse._id,
    designation: 'AP',
    isActive: true,
  });

  const facEceUser: any = await User.create({
    username: 'rem.fac.ece',
    email: 'rem.fac.ece@ksrce.test',
    passwordHash: pwHash,
    role: 'FACULTY',
    fullName: 'Rem Faculty ECE',
    department: ece._id,
    isActive: true,
    tokenVersion: 0,
  });
  const facEce: any = await Faculty.create({
    user: facEceUser._id,
    employeeId: 'REMFAC02',
    department: ece._id,
    designation: 'AP',
    isActive: true,
  });

  const stuCseUser: any = await User.create({
    username: '731624REM001',
    email: 'rem.stu1@ksrce.test',
    passwordHash: pwHash,
    role: 'STUDENT',
    fullName: 'Rem Student CSE',
    department: cse._id,
    isActive: true,
    tokenVersion: 0,
  });
  const stuCse: any = await Student.create({
    user: stuCseUser._id,
    registerNumber: '731624REM001',
    fullName: 'Rem Student CSE',
    email: 'rem.stu1@ksrce.test',
    department: cse._id,
    batch: batch._id,
    year: 2,
    section: 'A',
    isActive: true,
  });

  const stuEceUser: any = await User.create({
    username: '731624REM002',
    email: 'rem.stu2@ksrce.test',
    passwordHash: pwHash,
    role: 'STUDENT',
    fullName: 'Rem Student ECE',
    department: ece._id,
    batch: batch._id,
    year: 2,
    section: 'A',
    isActive: true,
  });
  const stuEce: any = await Student.create({
    user: stuEceUser._id,
    registerNumber: '731624REM002',
    fullName: 'Rem Student ECE',
    email: 'rem.stu2@ksrce.test',
    department: ece._id,
    batch: batch._id,
    year: 2,
    section: 'A',
    isActive: true,
  });

  await MentorAssignment.create({
    student: stuCse._id,
    mentor: facCse._id,
    department: cse._id,
    assignedBy: adminUser._id,
    status: 'ACTIVE',
    assignedFrom: new Date('2026-07-01'),
  });

  await SaturdayMeeting.create({
    mentor: facCse._id,
    meetingDate: '2026-10-03',
    meetingTime: '10:00 AM',
    challengesDiscussed: 'CSE Meeting',
    attendanceList: [],
  });
  await SaturdayMeeting.create({
    mentor: facEce._id,
    meetingDate: '2026-10-03',
    meetingTime: '10:00 AM',
    challengesDiscussed: 'ECE Secret Meeting',
    attendanceList: [],
  });

  await CounsellingRecord.create({
    student: stuCse._id,
    studentId: stuCse._id,
    mentor: facCse._id,
    mentorId: facCse._id,
    categories: ['Academic Development'],
    category: 'Academic Development',
    discussionWith: ['student'],
    challengeObserved: 'CSE challenge',
    correctiveAction: 'CSE action',
    expectedImprovement: 'CSE improve',
    date: '2026-10-03',
    sessionDate: '2026-10-03',
  });
  await CounsellingRecord.create({
    student: stuEce._id,
    studentId: stuEce._id,
    mentor: facEce._id,
    mentorId: facEce._id,
    categories: ['Career Development'],
    category: 'Career Development',
    discussionWith: ['student'],
    challengeObserved: 'ECE challenge',
    correctiveAction: 'ECE action',
    expectedImprovement: 'ECE improve',
    date: '2026-10-03',
    sessionDate: '2026-10-03',
  });

  const sign = (u: any, extra: Record<string, any> = {}) =>
    jwt.sign(
      {
        id: String(u._id),
        username: u.username,
        role: u.role,
        email: u.email,
        fullName: u.fullName,
        departmentId: u.department ? String(u.department) : null,
        tokenVersion: u.tokenVersion || 0,
        jti: randomUUID(),
        ...extra,
      },
      JWT_SECRET,
      { expiresIn: '1h' }
    );

  const adminToken = sign(adminUser);
  const devToken = sign(devUser);
  const hodCseToken = sign(hodCseUser);
  const hodNoDeptToken = sign(hodNoDeptUser);
  const facCseToken = sign(facCseUser, { facultyId: String(facCse._id) });
  const facEceToken = sign(facEceUser, { facultyId: String(facEce._id) });
  const stuCseMustChange = sign(stuCseUser, {
    studentId: String(stuCse._id),
    mustChangePassword: true,
  });

  // H-1: clearArrear IDOR
  await check('H-1: unassigned faculty cannot clear arrears of another mentor student', async () => {
    const r = await http('POST', `/api/students/${stuCse._id}/clear-arrear`, {
      token: facEceToken,
      body: { subjectCode: 'CS101', originalSemester: 1, clearedInSemester: 2 },
    });
    assert(r.status === 403, `expected 403 got ${r.status}`);
    return `status=${r.status}`;
  });

  await check('H-1: clearArrear rejects non-string subjectCode with 400', async () => {
    const r = await http('POST', `/api/students/${stuCse._id}/clear-arrear`, {
      token: adminToken,
      body: { subjectCode: 12345, originalSemester: 1, clearedInSemester: 2 },
    });
    assert(r.status === 400, `expected 400 got ${r.status}`);
    return `status=${r.status}`;
  });

  await check('H-1: assigned mentor can clear arrear on own mentee', async () => {
    const r = await http('POST', `/api/students/${stuCse._id}/clear-arrear`, {
      token: facCseToken,
      body: { subjectCode: 'CS101', originalSemester: 1, clearedInSemester: 2 },
    });
    assert(r.status === 200, `expected 200 got ${r.status} ${JSON.stringify(r.body)}`);
    return `status=${r.status}`;
  });

  // H-2: HOD scoping & fail-closed checks
  await check('H-2: saturday history without mentorId is scoped to HOD own department', async () => {
    const r = await http('GET', '/api/meetings/saturday/history', { token: hodCseToken });
    assert(r.status === 200, `expected 200 got ${r.status}`);
    const list = Array.isArray(r.body?.data) ? r.body.data : [];
    const topics = list.map((m: any) => m.challengesDiscussed || m.topic);
    assert(!topics.includes('ECE Secret Meeting'), `leaked ECE meeting: ${JSON.stringify(topics)}`);
    return `count=${list.length}, topics=${JSON.stringify(topics)}`;
  });

  await check('H-2: saturday history denies departmentless HOD with 403', async () => {
    const r = await http('GET', '/api/meetings/saturday/history', { token: hodNoDeptToken });
    assert(r.status === 403, `expected 403 got ${r.status}`);
    return `status=${r.status}`;
  });

  await check('H-2: department report scopes counsellingByCategory to HOD department', async () => {
    const r = await http('GET', '/api/reports/departments', { token: hodCseToken });
    assert(r.status === 200, `expected 200 got ${r.status}`);
    const cats = (r.body?.data?.counsellingByCategory || []).map((c: any) => c.category);
    assert(!cats.includes('Career Development'), `leaked ECE counselling category: ${JSON.stringify(cats)}`);
    return `cats=${JSON.stringify(cats)}`;
  });

  await check('H-2: departmentless HOD denied on reports, marks overview, mentor mentees, and faculty bulk', async () => {
    const checks = [
      await http('GET', `/api/reports/departments`, { token: hodNoDeptToken }),
      await http('GET', `/api/reports/export/students?departmentId=${ece._id}`, { token: hodNoDeptToken }),
      await http('GET', `/api/reports/export/faculty?departmentId=${ece._id}`, { token: hodNoDeptToken }),
      await http('GET', `/api/marks/overview?departmentId=${ece._id}`, { token: hodNoDeptToken }),
      await http('GET', `/api/admin/mentors/${facEce._id}/mentees`, { token: hodNoDeptToken }),
      await http('GET', '/api/admin/faculty/selection/ids', { token: hodNoDeptToken }),
      await http('POST', '/api/admin/faculty/bulk-delete', { token: hodNoDeptToken, body: { ids: [String(facEce._id)] } }),
    ];
    const statuses = checks.map((c) => c.status);
    assert(
      statuses[0] === 403 &&
        statuses[1] === 403 &&
        statuses[2] === 403 &&
        statuses[3] === 403 &&
        statuses[4] === 404 &&
        statuses[5] === 403 &&
        statuses[6] === 403,
      `unexpected statuses: ${JSON.stringify(statuses)}`
    );
    return `statuses=${JSON.stringify(statuses)}`;
  });

  // M-1: CollegeConfig validation
  await check('M-1: PUT college-config rejects javascript:, protocol-relative, backslash, and invalid theme color', async () => {
    const bad1 = await http('PUT', '/api/platform-developer/college-config', {
      token: devToken,
      body: { collegeWebsite: 'javascript:alert(1)' },
    });
    const bad2 = await http('PUT', '/api/platform-developer/college-config', {
      token: devToken,
      body: { logoUrl: '//evil.example/logo.png' },
    });
    const bad3 = await http('PUT', '/api/platform-developer/college-config', {
      token: devToken,
      body: { faviconUrl: '/\\evil.example/fav.ico' },
    });
    const bad4 = await http('PUT', '/api/platform-developer/college-config', {
      token: devToken,
      body: { theme: { backgroundColor: 'url(https://evil.example/x)' } },
    });
    assert([bad1, bad2, bad3, bad4].every((r) => r.status === 400), 'expected all 400');
    const ok = await http('PUT', '/api/platform-developer/college-config', {
      token: devToken,
      body: { collegeWebsite: 'https://ksrce.ac.in/', theme: { backgroundColor: '#F8FAFC' }, isActive: false },
    });
    assert(ok.status === 200 && ok.body?.data?.isActive === true, 'expected isActive preserved true');
    return `bad=${[bad1.status, bad2.status, bad3.status, bad4.status]}, ok.isActive=${ok.body?.data?.isActive}`;
  });

  // M-2: Developer password change revokes old JWT + issues jti
  await check('M-2: PLATFORM_DEVELOPER password change revokes prior JWT and sets jti', async () => {
    const ch = await http('POST', '/api/platform-developer/change-password', {
      token: devToken,
      body: {
        currentPassword: 'SyntheticDev!Test#99',
        newPassword: 'SyntheticDev!New#123',
        confirmPassword: 'SyntheticDev!New#123',
      },
    });
    assert(ch.status === 200 && ch.body?.data?.token, `change failed: ${ch.status}`);
    const newToken = ch.body.data.token;
    const decoded: any = jwt.decode(newToken);
    assert(typeof decoded?.jti === 'string' && decoded.jti.length > 0, 'missing jti on new developer token');
    const oldMe = await http('GET', '/api/platform-developer/me', { token: devToken });
    const newMe = await http('GET', '/api/platform-developer/me', { token: newToken });
    assert(oldMe.status === 401 && newMe.status === 200, `old=${oldMe.status}, new=${newMe.status}`);
    return `old=${oldMe.status}, new=${newMe.status}, hasJti=true`;
  });

  // M-3: endpointRateLimit case & trailing-slash normalization
  await check('M-3: classifyRequest normalizes case and trailing slashes', () => {
    assert(classifyRequest({ method: 'POST', path: '/AUTH/LOGIN' }) === 'login', 'AUTH/LOGIN failed');
    assert(classifyRequest({ method: 'POST', path: '/auth/login/' }) === 'login', 'trailing slash failed');
    assert(classifyRequest({ method: 'POST', path: '/AUTH/CHANGE-PASSWORD' }) === 'passwordChange', 'change-pw failed');
    assert(classifyRequest({ method: 'GET', path: '/STUDENTS' }) === 'studentSearch', 'STUDENTS failed');
    assert(classifyRequest({ method: 'GET', path: '/REPORTS/EXPORT/STUDENTS' }) === 'export', 'EXPORT failed');
    assert(classifyRequest({ method: 'GET', path: '/HEALTH' }) === null, 'HEALTH failed');
    return 'all 6 normalized cases match expected policy';
  });

  // M-4: Regex metacharacters handled safely
  await check('M-4: malformed regex inputs do not return 500 on schools or admin students', async () => {
    const s = await http('GET', '/api/schools?district=%5Binvalid&city=((a%2B)%2B)$');
    const a = await http('GET', '/api/admin/students?search=%5Binvalid', { token: adminToken });
    assert(s.status === 200 && a.status === 200, `schools=${s.status}, students=${a.status}`);
    return `schools=${s.status}, adminStudents=${a.status}`;
  });

  // M-5: Content-Disposition uses normalized type
  await check('M-5: bulk error-report Content-Disposition ignores tampered type value', async () => {
    const r = await http('POST', '/api/admin/bulk-upload/error-report', {
      token: adminToken,
      body: {
        type: 'STUDENTS";evil=1',
        rows: [{ status: 'INVALID', errors: ['bad row'], raw: { 'Register No.': 'X' } }],
      },
    });
    const cd = r.headers.get('content-disposition') || '';
    assert(
      r.status === 200 && cd === 'attachment; filename="KSRCE_Bulk_Upload_STUDENTS_Invalid_Records_Report.xlsx"',
      `status=${r.status}, cd=${cd}`
    );
    return `cd=${cd}`;
  });

  // M-9: Account reactivation revokes pre-deactivation token
  await check('M-9: deactivating and reactivating HOD/Faculty/Student keeps old tokens revoked', async () => {
    const freshStuToken = sign(stuCseUser, { studentId: String(stuCse._id) });
    const t1 = await http('PATCH', `/api/students/${stuCse._id}/toggle-status`, { token: adminToken });
    const t2 = await http('PATCH', `/api/students/${stuCse._id}/toggle-status`, { token: adminToken });
    assert(t1.status === 200 && t2.status === 200, `toggle failed ${t1.status}/${t2.status}`);
    const afterStu = await http('GET', '/api/auth/me', { token: freshStuToken });
    assert(afterStu.status === 401, `expected 401 for reactivated student old token, got ${afterStu.status}`);

    const freshFacToken = sign(facEceUser, { facultyId: String(facEce._id) });
    await http('PATCH', `/api/admin/faculty/${facEce._id}/toggle-status`, { token: adminToken });
    await http('PATCH', `/api/admin/faculty/${facEce._id}/toggle-status`, { token: adminToken });
    const afterFac = await http('GET', '/api/auth/me', { token: freshFacToken });
    assert(afterFac.status === 401, `expected 401 for reactivated faculty old token, got ${afterFac.status}`);

    const freshHodToken = sign(hodCseUser);
    await http('PATCH', `/api/admin/hods/${hodCseUser._id}/status`, { token: adminToken, body: { isActive: false } });
    await http('PATCH', `/api/admin/hods/${hodCseUser._id}/status`, { token: adminToken, body: { isActive: true } });
    const afterHod = await http('GET', '/api/auth/me', { token: freshHodToken });
    assert(afterHod.status === 401, `expected 401 for reactivated hod old token, got ${afterHod.status}`);

    return `student=${afterStu.status}, faculty=${afterFac.status}, hod=${afterHod.status}`;
  });

  // M-11: Counselling AI suggestion enforces student access
  await check('M-11: counselling ai-suggestion rejects unassigned faculty with 403', async () => {
    const freshFacEceUser = await User.findById(facEceUser._id);
    const activeFacEceToken = sign(freshFacEceUser, { facultyId: String(facEce._id) });
    const r = await http('POST', `/api/counselling/student/${stuCse._id}/ai-suggestion`, {
      token: activeFacEceToken,
      body: { category: 'Skill Development', mentorPrompt: 'Needs practice' },
    });
    assert(r.status === 403, `expected 403 got ${r.status}`);
    return `status=${r.status}`;
  });

  // L-1: /uploads/* enforces mustChangePassword & handles malformed % encoding as 400
  await check('L-1: /uploads/* blocks mustChangePassword (403) and returns 400 on malformed URI encoding', async () => {
    const mc = await http('GET', '/uploads/documents/test.pdf', { token: stuCseMustChange });
    const bad = await http('GET', '/uploads/documents/%E0%A4%A', { token: adminToken });
    assert(mc.status === 403, `expected 403 for mustChangePassword on /uploads/*, got ${mc.status}`);
    assert(bad.status === 400, `expected 400 for malformed URI encoding, got ${bad.status}`);
    return `mustChange=${mc.status}, malformed=${bad.status}`;
  });

  // L-1b: /uploads/* blocked during maintenance for non-admin
  await check('L-1: /uploads/* returns 503 during maintenance mode for non-admin', async () => {
    const prev: any = await SystemSetting.findOne({ key: 'maintenance_mode_enabled' });
    await SystemSetting.findOneAndUpdate(
      { key: 'maintenance_mode_enabled' },
      { $set: { value: 'ENABLED' } },
      { upsert: true }
    );
    const freshCse = await User.findById(stuCseUser._id);
    const stuToken = sign(freshCse, { studentId: String(stuCse._id) });
    const r = await http('GET', '/uploads/documents/test.pdf', { token: stuToken });
    await SystemSetting.findOneAndUpdate(
      { key: 'maintenance_mode_enabled' },
      { $set: { value: prev ? prev.value : 'DISABLED' } },
      { upsert: true }
    );
    assert(r.status === 503, `expected 503 got ${r.status}`);
    return `status=${r.status}`;
  });

  // F-08: Content-Disposition filename sanitization neutralizes malicious input.
  await check('F-08: sanitizeFileName strips CR/LF, quotes, semicolons and path traversal', () => {
    const cases: Array<[string, string]> = [
      [`evil.xlsx";filename*=UTF-8''evil.html`, 'evil_xlsx_filename_UTF-8_evil_html'],
      ['a\r\nb.xlsx', 'a_b_xlsx'],
      ['../../../etc/passwd', 'etc_passwd'],
      ['normal file (CSE).xlsx', 'normal_file_CSE_xlsx'],
      ['Marks_Template_2026-2027_Y3_CSE_IA1.xlsx', 'Marks_Template_2026-2027_Y3_CSE_IA1_xlsx'],
    ];
    for (const [input, expected] of cases) {
      assert(sanitizeFileName(input) === expected, `sanitizeFileName(${JSON.stringify(input)}) = ${JSON.stringify(sanitizeFileName(input))}, expected ${JSON.stringify(expected)}`);
    }
    return `sanitized ${cases.length} malicious/normal filename cases`;
  });

  // F-09: endpointRateLimit double-slash normalization + HEAD handling.
  await check('F-09: classifyRequest collapses double slashes and classifies HEAD as GET', () => {
    assert(classifyRequest({ method: 'POST', path: '/auth//login' }) === 'login', 'double-slash login failed');
    assert(classifyRequest({ method: 'POST', path: '/AUTH//CHANGE-PASSWORD' }) === 'passwordChange', 'double-slash change-password failed');
    assert(classifyRequest({ method: 'HEAD', path: '/students' }) === 'studentSearch', 'HEAD student search failed');
    assert(classifyRequest({ method: 'HEAD', path: '/marks/export' }) === 'export', 'HEAD export failed');
    assert(classifyRequest({ method: 'HEAD', path: '/uploads/documents/x.pdf' }) === 'download', 'HEAD download failed');
    assert(classifyRequest({ method: 'POST', path: '/platform-developer/change-password' }) === 'passwordChange', 'developer change-password failed');
    assert(classifyRequest({ method: 'POST', path: '/progress' }) === 'upload', 'progress upload failed');
    assert(classifyRequest({ method: 'POST', path: '/hod/class-management/attendance/import' }) === 'upload', 'attendance import upload failed');
    return 'double-slash + HEAD + missing-expensive-route classification correct';
  });

  console.log(`\n================================================================`);
  console.log(`SECURITY REMEDIATION 2026: ${passed} passed, ${failed} failed`);
  console.log(`================================================================\n`);

  await disconnectDB();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Fatal test harness error:', err);
  process.exit(1);
});
