/**
 * Department / academic-year server isolation contract.
 *
 * Boots the REAL entrypoint over HTTP against an isolated temporary JSON store.
 * Verifies Admin access, HOD/Faculty restrictions, academic-year filtering,
 * legacy-row safety and all eight record list surfaces.
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('department-year-scope');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5109;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_NOT_A_REAL_SECRET';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_ADMIN_LOGIN';
process.env.ADMIN_DEPT = 'CSE';

const BASE = `http://127.0.0.1:${PORT}`;
const failures: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
  } catch (error: any) {
    failures.push(`${name}: ${error?.message || String(error)}`);
    console.log(`  [FAIL] ${name}\n         ${error?.message || String(error)}`);
  }
}

async function http(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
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
  return { status: res.status, body: parsed };
}

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(res.status === 200, `login ${username} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${username} returned no token`);
  return token;
}

async function main() {
  await import('../index.js');
  await waitForHealth();

  const models = await import('../models/index.js');
  const { scopeFieldsForWrite } = await import('../utils/recordScope.util.js');
  const hash = bcrypt.hashSync('TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_USER_LOGIN', 10);

  const adminToken = await login('admin', 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_ADMIN_LOGIN');
  const cse: any = await models.Department.findOne({ code: 'CSE' });
  const ece: any = await models.Department.findOne({ code: 'ECE' });
  const batch: any = await models.Batch.findOne();
  const adminUser: any = await models.User.findOne({ role: 'ADMIN' });
  assert(cse && ece && batch && adminUser, 'bootstrap reference data is missing');

  async function makeUser(role: string, username: string, dept: any) {
    const user: any = await models.User.create({
      username, passwordHash: hash, role, email: `${username}@ksrce.test`,
      fullName: username.replace(/\./g, ' '), department: dept._id, isActive: true,
    });
    return user;
  }

  const hodUser = await makeUser('HOD', 'scope.hod.cse', cse);
  const mentorCseUser = await makeUser('FACULTY', 'scope.mentor.cse', cse);
  const mentorEceUser = await makeUser('FACULTY', 'scope.mentor.ece', ece);
  const hodToken = await login('scope.hod.cse', 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_USER_LOGIN');

  const cseMentor: any = await models.Faculty.create({
    user: mentorCseUser._id, employeeId: 'SCOPECSE1', department: cse._id,
    designation: 'Assistant Professor', cabinLocation: 'C-1', isActive: true,
    ...scopeFieldsForWrite(cse, '2026-2027'),
  } as any);
  const eceMentor: any = await models.Faculty.create({
    user: mentorEceUser._id, employeeId: 'SCOPEECE1', department: ece._id,
    designation: 'Assistant Professor', cabinLocation: 'E-1', isActive: true,
    ...scopeFieldsForWrite(ece, '2026-2027'),
  } as any);
  // Login after the Faculty profile exists so the token carries facultyId.
  const facultyToken = await login('scope.mentor.cse', 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_SCOPE_USER_LOGIN');

  async function makeStudent(reg: string, dept: any, year?: string) {
    const user: any = await models.User.create({
      username: reg.toLowerCase(), passwordHash: hash, role: 'STUDENT',
      email: `${reg.toLowerCase()}@ksrce.test`, fullName: reg, department: dept._id, isActive: true,
    });
    const student: any = await models.Student.create({
      user: user._id, registerNumber: reg, fullName: reg, department: dept._id, batch: batch._id,
      residentialType: 'DAY_SCHOLAR', parent: {}, siblings: [], school: {},
      profileCompleted: false, isActive: true,
      ...(year ? scopeFieldsForWrite(dept, year) : {}),
    } as any);
    return student;
  }

  const cseStudent = await makeStudent('SCOPECSE001', cse, '2026-2027');
  const cseNextStudent = await makeStudent('SCOPECSE002', cse, '2027-2028');
  const eceStudent = await makeStudent('SCOPEECE001', ece, '2026-2027');
  const legacyStudent = await makeStudent('SCOPELEGACY1', cse);

  async function makeAssignment(student: any, mentor: any, dept: any, year: string) {
    return models.MentorAssignment.create({
      student: student._id, mentor: mentor._id, department: dept._id, assignedBy: adminUser._id,
      assignedFrom: new Date('2026-07-01').toISOString(), status: 'ACTIVE', changeReason: 'Scope test',
      ...scopeFieldsForWrite(dept, year),
    } as any);
  }

  await makeAssignment(cseStudent, cseMentor, cse, '2026-2027');
  await makeAssignment(cseNextStudent, cseMentor, cse, '2027-2028');
  await makeAssignment(eceStudent, eceMentor, ece, '2026-2027');

  async function makeLinkedRecords(student: any, dept: any, year: string) {
    const scope = scopeFieldsForWrite(dept, year);
    await models.AcademicRecord.create({ student: student._id, semesterNumber: 1, ...scope } as any);
    await models.Meeting.create({
      student: student._id, mentor: dept.code === 'CSE' ? cseMentor._id : eceMentor._id,
      meetingDate: '2026-09-05', ...scope,
    } as any);
    await models.MonthlyProgress.create({
      student: student._id, mentor: dept.code === 'CSE' ? cseMentor._id : eceMentor._id,
      academicYear: year, monthName: 'September', ...scope,
    } as any);
    await models.StudentDocument.create({
      studentId: student._id, documentType: 'other', isPrimary: false, fileName: 'scope.txt',
      fileUrl: '/uploads/documents/scope.txt', fileType: 'text/plain', fileSize: 4,
      title: 'Scope test', category: 'Other', verificationStatus: 'Verified', ...scope,
    } as any);
    await models.CounsellingRecord.create({
      student: student._id, studentId: student._id, mentor: dept.code === 'CSE' ? cseMentor._id : eceMentor._id,
      date: '2026-09-05', sessionDate: '2026-09-05', categories: ['Academic Development'],
      challengeObserved: 'Scope test', correctiveAction: 'Scope test', ...scope,
    } as any);
  }

  await makeLinkedRecords(cseStudent, cse, '2026-2027');
  await makeLinkedRecords(eceStudent, ece, '2026-2027');
  if (await models.SystemSetting.findOne({ key: 'five_domain_mentoring_enabled' })) {
    await models.SystemSetting.updateOne(
      { key: 'five_domain_mentoring_enabled' },
      { $set: { value: 'ENABLED' } }
    );
  } else {
    await models.SystemSetting.create({
      key: 'five_domain_mentoring_enabled',
      value: 'ENABLED',
      description: 'Scope test',
    });
  }

  const studentList = await http('GET', '/api/students?departmentCode=CSE&academicYear=2026-2027', { token: adminToken });
  check('Admin can filter students by department code and academic year', () => {
    assert(studentList.status === 200, `status ${studentList.status}`);
    const rows = studentList.body?.data?.students || [];
    assert(rows.length === 1, `expected 1 row, got ${rows.length}`);
    assert(rows[0].register_number === 'SCOPECSE001', 'wrong student returned');
  });

  const hodOwn = await http('GET', '/api/students', { token: hodToken });
  check('HOD sees only own-department students', () => {
    assert(hodOwn.status === 200, `status ${hodOwn.status}`);
    const regs = (hodOwn.body?.data?.students || []).map((row: any) => row.register_number);
    assert(regs.every((reg: string) => reg.startsWith('SCOPEC') || reg === 'SCOPELEGACY1'), `cross-dept leak: ${regs}`);
  });

  const hodForeign = await http('GET', `/api/students?departmentId=${String(ece._id)}`, { token: hodToken });
  check('HOD cannot widen to another department', () => {
    assert(hodForeign.status === 403, `expected 403, got ${hodForeign.status}`);
  });

  const hodYear = await http('GET', '/api/students?academicYear=2026-2027', { token: hodToken });
  check('HOD academic-year filter excludes legacy and other sessions', () => {
    assert(hodYear.status === 200, `status ${hodYear.status}`);
    const regs = (hodYear.body?.data?.students || []).map((row: any) => row.register_number);
    assert(regs.length === 1 && regs[0] === 'SCOPECSE001', `unexpected rows: ${regs}`);
  });

  const facultyForeign = await http('GET', '/api/meetings?departmentCode=ECE', { token: facultyToken });
  check('Faculty department filter cannot widen past assigned mentees', () => {
    assert(facultyForeign.status === 200, `status ${facultyForeign.status}`);
    assert((facultyForeign.body?.data || []).length === 0, 'Faculty saw a foreign-department meeting');
  });

  const facultyOwn = await http('GET', '/api/meetings', { token: facultyToken });
  check('Faculty still sees assigned-mentee meetings', () => {
    assert(facultyOwn.status === 200, `status ${facultyOwn.status}`);
    assert((facultyOwn.body?.data || []).length >= 1, 'Faculty lost existing meeting access');
  });

  const invalidYear = await http('GET', '/api/students?academicYear=2024-2028', { token: adminToken });
  check('Invalid academic-year filter is rejected', () => {
    assert(invalidYear.status === 400, `expected 400, got ${invalidYear.status}`);
  });

  const surfaces: Array<[string, string, string, string]> = [
    ['students/academic-records', '/api/students/academic-records', 'records', 'SCOPECSE001'],
    ['mentorship assignments', '/api/mentorship/assignments', 'assignments', 'SCOPECSE001'],
    ['counselling records', '/api/counselling/records', 'records', 'SCOPECSE001'],
    ['monthly progress', '/api/progress', 'records', 'SCOPECSE001'],
    ['student documents', '/api/documents', 'documents', 'SCOPECSE001'],
  ];

  for (const [name, url, dataKey, expectedRegister] of surfaces) {
    const res = await http('GET', `${url}?departmentCode=CSE&academicYear=2026-2027`, { token: adminToken });
    check(`${name} endpoint filters by department and academic year`, () => {
      assert(res.status === 200, `status ${res.status}: ${JSON.stringify(res.body)}`);
      const rows = res.body?.data?.[dataKey] || [];
      assert(rows.length === 1, `expected 1 row, got ${rows.length}`);
      const row = rows[0];
      const student = row?.student;
      const studentId =
        typeof student === 'object' && student !== null ? String(student._id || student.id || '') : String(student || '');
      const identity = row?.register_number || row?.registerNumber || row?.student_id || row?.studentId || row?.registerNumberFromStudent || studentId;
      const nestedIdentity = student?.registerNumber || student?.register_number;
      assert(
        identity === expectedRegister ||
          identity === String(cseStudent._id) ||
          nestedIdentity === expectedRegister,
        `unexpected row identity in ${name}: ${JSON.stringify(row)}`
      );
    });
  }

  const meetingsScoped = await http('GET', '/api/meetings?departmentCode=CSE&academicYear=2026-2027', { token: adminToken });
  check('Meetings endpoint filters by department and academic year', () => {
    assert(meetingsScoped.status === 200, `status ${meetingsScoped.status}`);
    assert((meetingsScoped.body?.data || []).length === 1, 'meeting filter did not narrow to one row');
  });

  const legacyFiltered = await http('GET', '/api/students/academic-records?academicYear=2026-2027', { token: adminToken });
  check('Legacy rows without a stored session are excluded only when filtering by year', () => {
    assert(legacyFiltered.status === 200, `status ${legacyFiltered.status}`);
    const rows = legacyFiltered.body?.data?.records || [];
    assert(rows.length === 2, `expected 2 scoped rows, got ${rows.length}`);
    assert(!rows.some((row: any) => row.student === String(legacyStudent._id)), 'legacy row leaked into year filter');
  });
}

main()
  .then(async () => {
    await store.teardown();
    console.log(`\n${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
    process.exit(failures.length === 0 ? 0 : 1);
  })
  .catch(async (error) => {
    console.error('Department/year scope test crashed:', error);
    await store.teardown();
    process.exit(1);
  });
