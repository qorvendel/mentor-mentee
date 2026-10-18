/**
 * EARLY WARNING SYSTEM — full-stack runtime verification
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against a real local file
 * store, seeds genuine stored records (InternalMark rows, AcademicRecord rows
 * and the student's own arrear declarations), then exercises the new
 * `/api/early-warning` surface over HTTP as Admin, mentor, HOD, student and
 * Principal.
 *
 * THE SYSTEM UNDER TEST is the early-warning surface: alert derivation, the two
 * independent conditions, severity banding, deduplication, prioritisation,
 * role scoping and mentor follow-up. Marks and academic records are seeded
 * DIRECTLY as stored rows (setup), because the field-write path itself was
 * already proven end-to-end by `academic-performance.test.ts`. No alert value is
 * stubbed and no arithmetic is duplicated here - every number asserted was
 * produced by the running server.
 *
 * COVERAGE
 *   1.  IA1 -> IA2 decline detection (normalised percentages)   8.  Active vs cleared arrears
 *   2.  Different maximum marks / normalisation                 9.  Duplicate prevention
 *   3.  Severity thresholds and boundaries                      10. Multiple (combined) conditions
 *   4.  Missing / incomplete assessments                        11. Role scoping (all five roles)
 *   5.  Unchanged / improving marks                             12. Mentor follow-up + authorisation
 *   6.  Filters (type/severity/status/search/department)        13. Configurable severity rules
 *   7.  Validation / error handling                             14. Attendance deferral (absent)
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/early-warning.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('early-warning');

const PORT = 5121;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'early-warning-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(requirement: string, condition: boolean, evidence = '') {
  if (condition) {
    pass++;
    console.log(`  [PASS] ${requirement}`);
  } else {
    fail++;
    failures.push(requirement);
    console.log(`  [FAIL] ${requirement}${evidence ? `\n         evidence: ${evidence}` : ''}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
): Promise<{ status: number; body: any }> {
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
  return { status: res.status, body: parsed };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not become healthy in time');
}

async function loginAs(role: string, username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(res.status === 200, `login ${role} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${role} returned no token: ${JSON.stringify(res.body)}`);
  return token;
}

/** `data` of a success envelope, tolerating the bare shape. */
function data(body: any): any {
  return body?.data ?? body;
}

/** Find a student group in an /alerts response by register number. */
function group(rows: any[], registerNumber: string): any {
  return (rows || []).find((r) => r.registerNumber === registerNumber) || null;
}

/** Find one warning inside a student group by subject code + type. */
function warning(g: any, subjectCode: string, type?: string): any {
  return (g?.warnings || []).find(
    (w: any) => w.subjectCode === subjectCode && (!type || w.type === type)
  ) || null;
}

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const { Faculty, Department, Batch, Student, User, MentorAssignment, InternalMark, AcademicRecord } =
    await import('../models/index.js');

  // ---- SEED (setup only; not part of the system under test) ----------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  const batch: any = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  const mkFacultyUser = async (username: string, fullName: string, dept: any, role = 'FACULTY') =>
    User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username.replace(/[^a-z0-9]/gi, '.')}@ksrce.test`,
      fullName,
      department: dept._id,
      isActive: true,
      mustChangePassword: false,
    });

  const mentorAUser: any = await mkFacultyUser('mentor.analyst', 'Dr Priya Mentor', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-EW1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor B: same department, assigned to nobody (scope probe).
  const mentorBUser: any = await mkFacultyUser('mentor.stranger', 'Dr Rahul Mentor', cse);
  await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-EW2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorCUser: any = await mkFacultyUser('mentor.ece', 'Dr Lakshmi Mentor', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-EW3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkFacultyUser('hod.cse', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-EW1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkFacultyUser('hod.ece', 'Dr Nandha HOD', ece, 'HOD');
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-EW2',
    designation: 'Head of Department',
    department: ece._id,
    isActive: true,
  });

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string) => {
    const u: any = await User.create({
      username: reg,
      passwordHash: hash,
      role: 'STUDENT',
      email: `${reg}@ksrce.test`,
      fullName,
      department: dept._id,
      isActive: true,
      mustChangePassword: false,
    });
    return Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876500000',
      department: dept._id,
      section,
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    });
  };

  const studentA: any = await mkStudent('731523301001', 'Aruna K', cse, 'A');
  const studentB: any = await mkStudent('731523301002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731523301003', 'Chitra R', ece, 'A');
  const studentD: any = await mkStudent('731523301004', 'Divya M', cse, 'A');
  const studentE: any = await mkStudent('731523301005', 'Ezhil R', cse, 'B');

  // PRINCIPAL: provisioned directly (not via bootstrap) so the first-login
  // password-change gate is not in scope for this read-permission check.
  await User.create({
    username: 'principal.ew',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.ew@ksrce.test',
    fullName: 'Dr Principal',
    isActive: true,
    mustChangePassword: false,
  });

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const assign = (student: any, mentor: any, dept: any) =>
    MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: dept._id,
      status: 'ACTIVE',
      assignedBy: adminUser?._id || mentorAUser._id,
    });
  await assign(studentA, mentorAFaculty, cse);
  await assign(studentC, mentorCFaculty, ece);
  await assign(studentD, mentorAFaculty, cse);
  await assign(studentE, mentorAFaculty, cse);
  // studentB deliberately has NO mentor.

  // ---- Stored marks (the EWS input) ---------------------------------------
  const mark = (student: any, semesterNumber: number, subjectCode: string, subjectName: string, ia1: number | null, ia2: number | null) =>
    InternalMark.create({
      student: student._id,
      registerNumber: student.registerNumber,
      semesterNumber,
      subjectCode,
      subjectName,
      ia1,
      ia2,
      endSem: null,
      updatedByName: 'Dr Priya Mentor',
    });

  // Student A — HIGH decline (-24pp) + HIGH boundary decline (-20pp) + 1 active arrear.
  await mark(studentA, 3, 'CS101', 'Programming in C', 42, 30); // 84% -> 60% = -24pp (raw diff 12!)
  await mark(studentA, 3, 'CS105', 'Engineering Maths', 50, 40); // 100% -> 80% = -20pp (HIGH boundary)
  // Student D — MEDIUM boundary (-10pp), LOW boundary (-2pp), improving (+2pp), missing IA2.
  await mark(studentD, 3, 'CS101', 'Programming in C', 40, 35); // 80% -> 70% = -10pp (MEDIUM boundary)
  await mark(studentD, 3, 'CS102', 'Discrete Maths', 40, 39); // 80% -> 78% = -2pp (LOW boundary)
  await mark(studentD, 3, 'CS103', 'Digital Logic', 40, 41); // 80% -> 82% = +2pp (improving)
  await mark(studentD, 3, 'CS104', 'Physics', 40, null); // missing IA2 -> never an alert
  // Student C — unchanged marks, but 3 active arrears.
  await mark(studentC, 2, 'EC201', 'Signals', 40, 40); // unchanged
  // Student E — clear marks, but a CLEARED arrear only.
  await mark(studentE, 3, 'CS101', 'Programming in C', 40, 45); // improving

  // ---- Stored academic records (arrear declarations) ----------------------
  const record = (
    student: any,
    semesterNumber: number,
    details: Array<{ subjectCode: string; subjectName: string }>,
    cleared: Array<{ subjectCode: string; clearedInSemester: number }> = []
  ) =>
    AcademicRecord.create({
      student: student._id,
      semesterNumber,
      cgpa: 7.5,
      sgpa: 7.2,
      arrearsCount: details.length,
      arrearsSubjects: details.map((d) => d.subjectCode).join(', '),
      arrearSubjectDetails: details,
      clearedSubjects: cleared,
    });

  // A: one ACTIVE arrear (semester 3).
  await record(studentA, 3, [{ subjectCode: 'CS150', subjectName: 'Data Structures' }]);
  // C: three ACTIVE arrears (semesters 2, 3, 4) -> HIGH arrear severity.
  await record(studentC, 2, [{ subjectCode: 'EC210', subjectName: 'Network Theory' }]);
  await record(studentC, 3, [{ subjectCode: 'EC220', subjectName: 'Control Systems' }]);
  await record(studentC, 4, [{ subjectCode: 'EC230', subjectName: 'VLSI Design' }]);
  // E: an arrear that has been CLEARED -> must NOT raise a warning.
  await record(
    studentE,
    3,
    [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }],
    [{ subjectCode: 'CS160', clearedInSemester: 4 }]
  );
  await Student.findByIdAndUpdate(studentE._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS160', clearedInSemester: 4 }] },
  });

  console.log('\n=== Early Warning System: full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('admin', 'admin', 'Admin@12345');
  const mentorAToken = await loginAs('mentor A', 'mentor.analyst', 'Mentor@123');
  const mentorBToken = await loginAs('mentor B', 'mentor.stranger', 'Mentor@123');
  const hodCseToken = await loginAs('HOD CSE', 'hod.cse', 'Mentor@123');
  const hodEceToken = await loginAs('HOD ECE', 'hod.ece', 'Mentor@123');
  const studentAToken = await loginAs('student A', '731523301001', 'Mentor@123');
  const studentBToken = await loginAs('student B', '731523301002', 'Mentor@123');
  const principalToken = await loginAs('principal', 'principal.ew', 'Mentor@123');
  check('admin, 3 mentors, 2 HODs, 2 students and the Principal all authenticate', true);

  const ALERTS = '/api/early-warning/alerts';

  // ---------------------------------------------------------------------------
  console.log('\n1. Consolidated at-risk dashboard (Admin, institution-wide)');
  // ---------------------------------------------------------------------------
  let adminRows: any[] = [];
  {
    const res = await http('GET', ALERTS, { token: adminToken });
    check('Admin GET /api/early-warning/alerts returns 200', res.status === 200, `status=${res.status}`);
    const d = data(res.body);
    adminRows = d?.students || [];

    check('only students with a verified warning appear (A, C, D = 3)', d?.summary?.totalStudents === 3, `got ${d?.summary?.totalStudents}`);
    check('both conditions are counted separately', d?.summary?.byType?.MARKS_DECLINE === 4 && d?.summary?.byType?.ACTIVE_ARREAR === 4, JSON.stringify(d?.summary?.byType));
    check('total warnings = 8', d?.summary?.totalWarnings === 8, `got ${d?.summary?.totalWarnings}`);
    check('severity bands: 5 HIGH, 1 MEDIUM, 2 LOW', d?.summary?.bySeverity?.HIGH === 5 && d?.summary?.bySeverity?.MEDIUM === 1 && d?.summary?.bySeverity?.LOW === 2, JSON.stringify(d?.summary?.bySeverity));
    check('exactly one multi-condition student (A)', d?.summary?.multiConditionStudents === 1, `got ${d?.summary?.multiConditionStudents}`);

    check('students are ordered: multi-condition first', adminRows[0]?.registerNumber === '731523301001', adminRows.map((r) => r.registerNumber).join(','));
    check('then by highest severity (C before D)', adminRows[1]?.registerNumber === '731523301003' && adminRows[2]?.registerNumber === '731523301004', adminRows.map((r) => r.registerNumber).join(','));
    check('multi-condition row explains itself (priorityReasons)', (adminRows[0]?.priorityReasons || []).some((r: string) => /both warning conditions/i.test(r)), JSON.stringify(adminRows[0]?.priorityReasons));

    const allKeys = adminRows.flatMap((r) => (r.warnings || []).map((w: any) => w.alertKey));
    check('every alert key is unique (no duplicate student+condition+subject+period)', new Set(allKeys).size === allKeys.length, `${allKeys.length} keys`);

    const ids = new Set(adminRows.map((r) => r.studentId));
    check('no student appears twice', ids.size === adminRows.length, `${ids.size} vs ${adminRows.length}`);
    check('the response never mentions attendance', !/attendance/i.test(JSON.stringify(d)));
  }

  // ---------------------------------------------------------------------------
  console.log('\n2. Marks-decline maths (normalised percentages) + severity boundaries');
  // ---------------------------------------------------------------------------
  {
    const a = group(adminRows, '731523301001');
    const d = group(adminRows, '731523301004');

    const cs101 = warning(a, 'CS101', 'MARKS_DECLINE');
    check('A/CS101 is flagged as a marks decline', Boolean(cs101), JSON.stringify(a?.warnings));
    check('the drop is measured in PERCENTAGE POINTS, not raw marks (24, not 12)', cs101?.declinePercentagePoints === 24, `got ${cs101?.declinePercentagePoints}`);
    check('IA1 percentage is 84 and IA2 percentage is 60', cs101?.ia1Percentage === 84 && cs101?.ia2Percentage === 60, `${cs101?.ia1Percentage}/${cs101?.ia2Percentage}`);
    check('evidence text names IA1/IA2 and the drop', /IA1 42\/50 \(84%\)/.test(cs101?.evidence || '') && /IA2 30\/50 \(60%\)/.test(cs101?.evidence || ''), cs101?.evidence);
    check('assessment period is IA1 -> IA2', cs101?.assessmentPeriod === 'IA1-IA2' && /IA1/.test(cs101?.periodLabel || ''), `${cs101?.assessmentPeriod}`);
    check('a -24pp drop is HIGH', cs101?.severity === 'HIGH', cs101?.severity);
    check('the severity reason states the banding', /High/.test(cs101?.severityReason || '') && /20/.test(cs101?.severityReason || ''), cs101?.severityReason);

    const cs105 = warning(a, 'CS105', 'MARKS_DECLINE');
    check('a drop of exactly 20pp is HIGH (boundary)', cs105?.severity === 'HIGH' && cs105?.declinePercentagePoints === 20, `${cs105?.severity}/${cs105?.declinePercentagePoints}`);

    const dCs101 = warning(d, 'CS101', 'MARKS_DECLINE');
    check('a drop of exactly 10pp is MEDIUM (boundary)', dCs101?.severity === 'MEDIUM' && dCs101?.declinePercentagePoints === 10, `${dCs101?.severity}/${dCs101?.declinePercentagePoints}`);

    const dCs102 = warning(d, 'CS102', 'MARKS_DECLINE');
    check('a drop of exactly 2pp is LOW (boundary)', dCs102?.severity === 'LOW' && dCs102?.declinePercentagePoints === 2, `${dCs102?.severity}/${dCs102?.declinePercentagePoints}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n3. Missing, unchanged and improving assessments never raise an alert');
  // ---------------------------------------------------------------------------
  {
    const d = group(adminRows, '731523301004');
    check('a subject with a missing IA2 is absent (CS104)', !warning(d, 'CS104'), JSON.stringify(d?.warnings));
    check('an improving subject is absent (CS103)', !warning(d, 'CS103'), JSON.stringify(d?.warnings));
    check('D has exactly the two genuine declines', d?.warnings?.length === 2, `${d?.warnings?.length}`);

    const c = group(adminRows, '731523301003');
    check('an unchanged subject is absent (EC201)', !warning(c, 'EC201'), JSON.stringify(c?.warnings));
  }

  // ---------------------------------------------------------------------------
  console.log('\n4. Active vs cleared arrears');
  // ---------------------------------------------------------------------------
  {
    const a = group(adminRows, '731523301001');
    const arrear = warning(a, 'CS150', 'ACTIVE_ARREAR');
    check('A active arrear is present with semester + subject', arrear?.semester === 3 && arrear?.subjectName === 'Data Structures', JSON.stringify(arrear));
    check('a single active arrear is LOW severity', arrear?.severity === 'LOW', arrear?.severity);
    check('the arrear severity reason states the count', /1 active arrear/.test(arrear?.severityReason || ''), arrear?.severityReason);

    const c = group(adminRows, '731523301003');
    check('C three active arrears produce three warnings', c?.warnings?.filter((w: any) => w.type === 'ACTIVE_ARREAR').length === 3, JSON.stringify(c?.warnings));
    check('three active arrears is HIGH severity', warning(c, 'EC210', 'ACTIVE_ARREAR')?.severity === 'HIGH', JSON.stringify(warning(c, 'EC210', 'ACTIVE_ARREAR')));

    check('a CLEARED arrear never raises a warning (student E absent)', group(adminRows, '731523301005') === null, JSON.stringify(group(adminRows, '731523301005')));
    check('a student with no marks and no arrears is absent (B)', group(adminRows, '731523301002') === null, JSON.stringify(group(adminRows, '731523301002')));
  }

  // ---------------------------------------------------------------------------
  console.log('\n5. Role scoping — the API enforces it, not the client');
  // ---------------------------------------------------------------------------
  {
    const studentAView = data((await http('GET', ALERTS, { token: studentAToken })).body);
    check('a STUDENT sees only their own record', studentAView?.students?.length === 1 && studentAView?.students[0]?.studentId === studentA._id.toString(), JSON.stringify(studentAView?.students?.map((s: any) => s.registerNumber)));

    const studentBView = data((await http('GET', ALERTS, { token: studentBToken })).body);
    check('a STUDENT with no warnings sees an empty list', studentBView?.students?.length === 0 && studentBView?.summary?.totalWarnings === 0, JSON.stringify(studentBView?.summary));

    const mentorAView = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    const mentorARegs = (mentorAView?.students || []).map((s: any) => s.registerNumber).sort();
    check('a MENTOR sees only their own mentees', mentorARegs.join(',') === '731523301001,731523301004', mentorARegs.join(','));
    check('a MENTOR never sees another department student (C absent)', !mentorARegs.includes('731523301003'), mentorARegs.join(','));

    const mentorBView = data((await http('GET', ALERTS, { token: mentorBToken })).body);
    check('a MENTOR with no mentees sees nothing', mentorBView?.students?.length === 0, JSON.stringify(mentorBView?.summary));

    const hodCseView = data((await http('GET', ALERTS, { token: hodCseToken })).body);
    const hodCseRegs = (hodCseView?.students || []).map((s: any) => s.registerNumber).sort();
    check('a HOD sees only their own department', hodCseRegs.join(',') === '731523301001,731523301004', hodCseRegs.join(','));
    check('the CSE HOD never sees the ECE student', !hodCseRegs.includes('731523301003'), hodCseRegs.join(','));

    const hodEceView = data((await http('GET', ALERTS, { token: hodEceToken })).body);
    check('the ECE HOD sees only the ECE student', (hodEceView?.students || []).map((s: any) => s.registerNumber).join(',') === '731523301003', JSON.stringify(hodEceView?.students?.map((s: any) => s.registerNumber)));

    const principalView = data((await http('GET', ALERTS, { token: principalToken })).body);
    check('a PRINCIPAL has institution-wide read access', principalView?.summary?.totalStudents === 3, JSON.stringify(principalView?.summary));
  }

  // ---------------------------------------------------------------------------
  console.log('\n6. Filters and validation');
  // ---------------------------------------------------------------------------
  {
    const byType = data((await http('GET', `${ALERTS}?warningType=ACTIVE_ARREAR`, { token: adminToken })).body);
    check('filter by warningType=ACTIVE_ARREAR narrows to arrear students', byType?.summary?.totalStudents === 2 && byType?.summary?.byType?.MARKS_DECLINE === 0, JSON.stringify(byType?.summary));

    const bySeverity = data((await http('GET', `${ALERTS}?severity=HIGH`, { token: adminToken })).body);
    check('filter by severity=HIGH returns only HIGH warnings', (bySeverity?.students || []).every((s: any) => s.warnings.every((w: any) => w.severity === 'HIGH')), JSON.stringify(bySeverity?.students?.map((s: any) => s.warnings.map((w: any) => w.severity))));

    const byStatus = data((await http('GET', `${ALERTS}?status=OPEN`, { token: adminToken })).body);
    check('filter by status=OPEN (default) returns everything', byStatus?.summary?.totalWarnings === 8, `got ${byStatus?.summary?.totalWarnings}`);

    const search = data((await http('GET', `${ALERTS}?search=chitra`, { token: adminToken })).body);
    check('search matches a student name (case-insensitive)', search?.students?.length === 1 && search?.students[0]?.registerNumber === '731523301003', JSON.stringify(search?.students?.map((s: any) => s.registerNumber)));

    const searchSubject = data((await http('GET', `${ALERTS}?search=EC220`, { token: adminToken })).body);
    check('search matches a subject code', searchSubject?.summary?.totalWarnings === 1, JSON.stringify(searchSubject?.summary));

    const byDept = data((await http('GET', `${ALERTS}?departmentId=${cse._id}`, { token: adminToken })).body);
    check('filter by department returns only that department', (byDept?.students || []).every((s: any) => s.departmentCode === 'CSE') && byDept?.summary?.totalStudents === 2, JSON.stringify(byDept?.students?.map((s: any) => s.departmentCode)));

    const bySection = data((await http('GET', `${ALERTS}?section=B`, { token: adminToken })).body);
    check('filter by section works (CSE-B has no warnings)', bySection?.summary?.totalStudents === 0, JSON.stringify(bySection?.summary));

    const filters = data((await http('GET', ALERTS, { token: adminToken })).body)?.filters;
    check('filter options are exposed (departments/batches/sections)', (filters?.departments || []).length === 2 && (filters?.sections || []).includes('B'), JSON.stringify(filters));

    const badType = await http('GET', `${ALERTS}?warningType=BOGUS`, { token: adminToken });
    check('an unknown warningType is rejected with 400', badType.status === 400, `status=${badType.status}`);
    const badSeverity = await http('GET', `${ALERTS}?severity=BOGUS`, { token: adminToken });
    check('an unknown severity is rejected with 400', badSeverity.status === 400, `status=${badSeverity.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n7. Configurable severity rules (Admin only)');
  // ---------------------------------------------------------------------------
  {
    const before = data((await http('GET', '/api/early-warning/settings', { token: adminToken })).body);
    check('severity settings are readable by Admin with defaults in force', before?.source === 'default' && before?.effective?.marksDecline?.highPp === 20, JSON.stringify(before));
    check('the rule set documents its own keys', before?.keys?.marksDeclineHighPp === 'early_warning_marks_decline_high_pp', JSON.stringify(before?.keys));

    const forbidden = await http('GET', '/api/early-warning/settings', { token: hodCseToken });
    check('a HOD cannot read severity settings (403)', forbidden.status === 403, `status=${forbidden.status}`);

    const invalid = await http('PUT', '/api/early-warning/settings', {
      token: adminToken,
      body: { marksDecline: { highPp: 10, mediumPp: 20, minPp: 2 }, arrear: { highCount: 3, mediumCount: 2 } },
    });
    check('incoherent bands (medium > high) are rejected with 400', invalid.status === 400, `status=${invalid.status} ${JSON.stringify(invalid.body)}`);

    const forbiddenPut = await http('PUT', '/api/early-warning/settings', {
      token: mentorAToken,
      body: { marksDecline: { highPp: 5, mediumPp: 4, minPp: 2 }, arrear: { highCount: 3, mediumCount: 2 } },
    });
    check('a mentor cannot change severity settings (403)', forbiddenPut.status === 403, `status=${forbiddenPut.status}`);

    const changed = await http('PUT', '/api/early-warning/settings', {
      token: adminToken,
      body: { marksDecline: { highPp: 5, mediumPp: 4, minPp: 2 }, arrear: { highCount: 3, mediumCount: 2 } },
    });
    check('Admin can lower the HIGH band to 5pp', changed.status === 200 && data(changed.body)?.effective?.marksDecline?.highPp === 5, JSON.stringify(changed.body));

    const after = data((await http('GET', ALERTS, { token: adminToken })).body);
    const dAfter = group(after?.students || [], '731523301004');
    check('the new banding is applied live (D/CS101 -10pp becomes HIGH)', warning(dAfter, 'CS101', 'MARKS_DECLINE')?.severity === 'HIGH', JSON.stringify(warning(dAfter, 'CS101', 'MARKS_DECLINE')));
    check('the effective banding is returned with the alerts', after?.severityRules?.effective?.marksDecline?.highPp === 5, JSON.stringify(after?.severityRules?.effective));

    // Restore the documented defaults for the remaining checks.
    const restored = await http('PUT', '/api/early-warning/settings', {
      token: adminToken,
      body: { marksDecline: { highPp: 20, mediumPp: 10, minPp: 2 }, arrear: { highCount: 3, mediumCount: 2 } },
    });
    check('defaults can be restored', restored.status === 200 && data(restored.body)?.effective?.marksDecline?.highPp === 20, JSON.stringify(restored.body));
  }

  // ---------------------------------------------------------------------------
  console.log('\n8. Mentor follow-up (status, notes, last-updated) + authorisation');
  // ---------------------------------------------------------------------------
  {
    const mentorAView = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    const aGroup = group(mentorAView?.students || [], '731523301001');
    const cs101 = warning(aGroup, 'CS101', 'MARKS_DECLINE');
    check('a warning starts as OPEN', cs101?.status === 'OPEN' && cs101?.statusLabel === 'Open', `${cs101?.status}`);

    const saved = await http('POST', '/api/early-warning/follow-ups', {
      token: mentorAToken,
      body: { alertKey: cs101.alertKey, status: 'IN_PROGRESS', note: 'Spoke to the student; extra classes arranged.' },
    });
    check('a mentor records a follow-up for their own mentee', saved.status === 200, `status=${saved.status} ${JSON.stringify(saved.body)}`);
    check('the saved follow-up echoes status + note + author', data(saved.body)?.followUp?.status === 'IN_PROGRESS' && /extra classes/.test(data(saved.body)?.followUp?.note || '') && data(saved.body)?.followUp?.updatedByName === 'Dr Priya Mentor', JSON.stringify(data(saved.body)?.followUp));

    const afterView = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    const afterCs101 = warning(group(afterView?.students || [], '731523301001'), 'CS101', 'MARKS_DECLINE');
    check('the follow-up persists on reload with a last-updated timestamp', afterCs101?.status === 'IN_PROGRESS' && Boolean(afterCs101?.updatedAt), JSON.stringify(afterCs101));

    const statusFilter = data((await http('GET', `${ALERTS}?status=IN_PROGRESS`, { token: adminToken })).body);
    check('the status filter finds the updated warning', statusFilter?.summary?.totalWarnings === 1, JSON.stringify(statusFilter?.summary));

    const cGroup = group(data((await http('GET', ALERTS, { token: adminToken })).body)?.students || [], '731523301003');
    const cArrear = warning(cGroup, 'EC210', 'ACTIVE_ARREAR');

    const crossMentor = await http('POST', '/api/early-warning/follow-ups', {
      token: mentorAToken,
      body: { alertKey: cArrear.alertKey, status: 'ACKNOWLEDGED' },
    });
    check('a mentor CANNOT record a follow-up for a non-mentee (403)', crossMentor.status === 403, `status=${crossMentor.status}`);

    const crossHod = await http('POST', '/api/early-warning/follow-ups', {
      token: hodCseToken,
      body: { alertKey: cArrear.alertKey, status: 'ACKNOWLEDGED' },
    });
    check('a HOD CANNOT record a follow-up outside their department (403)', crossHod.status === 403, `status=${crossHod.status}`);

    const studentWrite = await http('POST', '/api/early-warning/follow-ups', {
      token: studentAToken,
      body: { alertKey: cs101.alertKey, status: 'RESOLVED' },
    });
    check('a STUDENT cannot record a follow-up (403)', studentWrite.status === 403, `status=${studentWrite.status}`);

    const principalWrite = await http('POST', '/api/early-warning/follow-ups', {
      token: principalToken,
      body: { alertKey: cArrear.alertKey, status: 'ACKNOWLEDGED' },
    });
    check('a PRINCIPAL is view-only and cannot write (403)', principalWrite.status === 403, `status=${principalWrite.status}`);

    const adminWrite = await http('POST', '/api/early-warning/follow-ups', {
      token: adminToken,
      body: { alertKey: cArrear.alertKey, status: 'ACKNOWLEDGED', note: 'Referred to the department.' },
    });
    check('an Admin CAN record a follow-up institution-wide', adminWrite.status === 200, `status=${adminWrite.status}`);

    const bogus = await http('POST', '/api/early-warning/follow-ups', {
      token: adminToken,
      body: { alertKey: `${studentA._id}::MARKS_DECLINE::NOPE::IA1-IA2`, status: 'OPEN' },
    });
    check('a fabricated alert key is refused with 404', bogus.status === 404, `status=${bogus.status}`);

    const badStatus = await http('POST', '/api/early-warning/follow-ups', {
      token: adminToken,
      body: { alertKey: cs101.alertKey, status: 'NOT_A_STATUS' },
    });
    check('an invalid follow-up status is refused with 400', badStatus.status === 400, `status=${badStatus.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n9. Follow-up updates rather than duplicates (one row per alert)');
  // ---------------------------------------------------------------------------
  {
    const mentorAView = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    const cs101 = warning(group(mentorAView?.students || [], '731523301001'), 'CS101', 'MARKS_DECLINE');

    const second = await http('POST', '/api/early-warning/follow-ups', {
      token: mentorAToken,
      body: { alertKey: cs101.alertKey, status: 'RESOLVED', note: 'Improved in the re-test.' },
    });
    check('a second follow-up updates the same alert (200)', second.status === 200 && data(second.body)?.followUp?.status === 'RESOLVED', JSON.stringify(second.body));

    const view = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    const groupA = group(view?.students || [], '731523301001');
    const cs101Warnings = (groupA?.warnings || []).filter((w: any) => w.subjectCode === 'CS101' && w.type === 'MARKS_DECLINE');
    check('the same alert is never duplicated (still exactly one CS101 decline)', cs101Warnings.length === 1, `${cs101Warnings.length}`);
    check('the latest status wins', cs101Warnings[0]?.status === 'RESOLVED' && /re-test/.test(cs101Warnings[0]?.note || ''), JSON.stringify(cs101Warnings[0]));
  }

  // ---------------------------------------------------------------------------
  console.log('\n10. Pure-engine boundary checks (in-process)');
  // ---------------------------------------------------------------------------
  {
    const svc = await import('../modules/early-warning/early-warning.service.js');
    const rules = svc.DEFAULT_SEVERITY_RULES;
    check('marks decline at the HIGH boundary is HIGH', svc.marksDeclineSeverity(20, rules) === 'HIGH', svc.marksDeclineSeverity(20, rules));
    check('marks decline just below HIGH is MEDIUM', svc.marksDeclineSeverity(19.9, rules) === 'MEDIUM', svc.marksDeclineSeverity(19.9, rules));
    check('marks decline at the MEDIUM boundary is MEDIUM', svc.marksDeclineSeverity(10, rules) === 'MEDIUM', svc.marksDeclineSeverity(10, rules));
    check('marks decline at the LOW floor is LOW', svc.marksDeclineSeverity(2, rules) === 'LOW', svc.marksDeclineSeverity(2, rules));
    check('arrear count 3 is HIGH', svc.arrearSeverity(3, rules) === 'HIGH', svc.arrearSeverity(3, rules));
    check('arrear count 2 is MEDIUM', svc.arrearSeverity(2, rules) === 'MEDIUM', svc.arrearSeverity(2, rules));
    check('arrear count 1 is LOW', svc.arrearSeverity(1, rules) === 'LOW', svc.arrearSeverity(1, rules));

    check('an incoherent rule set is rejected by validation', svc.validateSeverityRules({ marksDecline: { highPp: 5, mediumPp: 10, minPp: 2 }, arrear: { highCount: 3, mediumCount: 2 } }).ok === false);
    check('a minPp below the significant-change floor is rejected', svc.validateSeverityRules({ marksDecline: { highPp: 20, mediumPp: 10, minPp: 1 }, arrear: { highCount: 3, mediumCount: 2 } }).ok === false);
    check('the default rule set is valid', svc.validateSeverityRules(rules).ok === true);

    const key = svc.buildAlertKey('S1', 'MARKS_DECLINE', 'cs101', 'IA1-IA2');
    check('the alert key is stable and upper-cases the subject', key === 'S1::MARKS_DECLINE::CS101::IA1-IA2', key);

    // A raw-subtraction engine would report 8; the normalised engine must report 20.
    const alerts = svc.marksDeclineAlerts(
      'S1',
      [{ semesterNumber: 3, subjectCode: 'X1', subjectName: 'X', ia1: 40, ia2: 32, endSem: null }],
      rules,
      new Map()
    );
    check('normalisation: 40/50 -> 32/50 is reported as 16pp, not the raw 8', alerts.length === 1 && alerts[0].declinePercentagePoints === 16, JSON.stringify(alerts[0]?.declinePercentagePoints));

    const deduped = svc.dedupeAlerts([...alerts, ...alerts]);
    check('dedupeAlerts collapses identical keys', deduped.length === 1, `${deduped.length}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n11. Student self-view: presence counts, missing-data honesty, tamper resistance');
  // ---------------------------------------------------------------------------
  {
    const studentCToken = await loginAs('student C', '731523301003', 'Mentor@123');
    const studentDToken = await loginAs('student D', '731523301004', 'Mentor@123');
    const studentEToken = await loginAs('student E', '731523301005', 'Mentor@123');

    // -- A: both conditions ---------------------------------------------------
    const viewA = data((await http('GET', ALERTS, { token: studentAToken })).body);
    check('SELF (A, both conditions): the student group is their own record only', viewA?.students?.length === 1 && viewA?.students[0]?.registerNumber === '731523301001', JSON.stringify(viewA?.students?.map((s: any) => s.registerNumber)));
    check('SELF (A): marks-decline and active-arrear are both present and separate', viewA?.summary?.byType?.MARKS_DECLINE === 2 && viewA?.summary?.byType?.ACTIVE_ARREAR === 1, JSON.stringify(viewA?.summary?.byType));
    check('SELF (A): the student cannot manage follow-up', viewA?.scope?.canManageFollowUp === false, JSON.stringify(viewA?.scope));
    check('SELF (A): availability = 1 comparable-bearing student, 2 comparable assessments, 1 arrear declaration', viewA?.dataAvailability?.studentsInScope === 1 && viewA?.dataAvailability?.studentsWithMarks === 1 && viewA?.dataAvailability?.comparableAssessments === 2 && viewA?.dataAvailability?.incompleteAssessments === 0 && viewA?.dataAvailability?.arrearDeclarations === 1, JSON.stringify(viewA?.dataAvailability));

    // -- B: no data at all ----------------------------------------------------
    const viewB = data((await http('GET', ALERTS, { token: studentBToken })).body);
    check('SELF (B, no warnings): the student sees an empty list', viewB?.students?.length === 0, JSON.stringify(viewB?.summary));
    check('SELF (B): availability proves NOTHING is recorded (never a zero, never cleared)', viewB?.dataAvailability?.studentsInScope === 1 && viewB?.dataAvailability?.studentsWithMarks === 0 && viewB?.dataAvailability?.studentsWithoutMarks === 1 && viewB?.dataAvailability?.comparableAssessments === 0 && viewB?.dataAvailability?.academicRecords === 0 && viewB?.dataAvailability?.arrearDeclarations === 0, JSON.stringify(viewB?.dataAvailability));

    // -- C: active arrear only ------------------------------------------------
    const viewC = data((await http('GET', ALERTS, { token: studentCToken })).body);
    check('SELF (C, arrear only): only the arrear warnings appear', viewC?.summary?.byType?.ACTIVE_ARREAR === 3 && viewC?.summary?.byType?.MARKS_DECLINE === 0, JSON.stringify(viewC?.summary?.byType));
    check('SELF (C): availability counts 3 arrear declarations and the unchanged mark', viewC?.dataAvailability?.arrearDeclarations === 3 && viewC?.dataAvailability?.academicRecords === 3 && viewC?.dataAvailability?.comparableAssessments === 1, JSON.stringify(viewC?.dataAvailability));

    // -- D: marks decline only, incl. a genuinely incomplete assessment -------
    const viewD = data((await http('GET', ALERTS, { token: studentDToken })).body);
    check('SELF (D, marks only): only the marks declines appear', viewD?.summary?.byType?.MARKS_DECLINE === 2 && viewD?.summary?.byType?.ACTIVE_ARREAR === 0, JSON.stringify(viewD?.summary?.byType));
    check('SELF (D): the incomplete IA2 is counted as incomplete, not as a comparable zero', viewD?.dataAvailability?.comparableAssessments === 3 && viewD?.dataAvailability?.incompleteAssessments === 1, JSON.stringify(viewD?.dataAvailability));

    // -- E: improved + cleared arrear -> no verified warning ------------------
    const viewE = data((await http('GET', ALERTS, { token: studentEToken })).body);
    check('SELF (E): an improving mark and a CLEARED arrear yield no warnings', viewE?.students?.length === 0 && viewE?.summary?.totalWarnings === 0, JSON.stringify(viewE?.summary));
    check('SELF (E): the cleared arrear is visible as a declaration but raises no active warning', viewE?.dataAvailability?.arrearDeclarations === 1 && viewE?.summary?.byType?.ACTIVE_ARREAR === 0, JSON.stringify(viewE?.dataAvailability));

    // -- Tamper resistance: client-supplied identity/scope params are ignored --
    const bId = studentB._id.toString();
    const tampered = data(
      (
        await http(
          'GET',
          `${ALERTS}?studentId=${bId}&registerNumber=731523301002&limit=200`,
          { token: studentAToken }
        )
      ).body
    );
    check('SELF tamper: a supplied studentId/registerNumber cannot widen a student\'s scope', tampered?.students?.length === 1 && tampered?.students[0]?.registerNumber === '731523301001' && tampered?.dataAvailability?.studentsInScope === 1, JSON.stringify(tampered?.students?.map((s: any) => s.registerNumber)));
    check('SELF tamper: every returned warning belongs to the caller', (tampered?.students || []).flatMap((s: any) => s.warnings || []).every((w: any) => w.alertKey.startsWith(`${studentA._id.toString()}::`)), JSON.stringify((tampered?.students || []).flatMap((s: any) => s.warnings || []).map((w: any) => w.alertKey)));

    // A staff-only display filter can only NARROW within the caller's own scope.
    const otherDept = data((await http('GET', `${ALERTS}?departmentId=${ece._id}`, { token: studentAToken })).body);
    check('SELF tamper: a foreign departmentId filter can only narrow to empty, never reveal another student', (otherDept?.students || []).length === 0, JSON.stringify(otherDept?.students?.map((s: any) => s.registerNumber)));
    const otherSection = data((await http('GET', `${ALERTS}?section=B`, { token: studentAToken })).body);
    check('SELF tamper: a foreign section filter can only narrow to empty', (otherSection?.students || []).length === 0, JSON.stringify(otherSection?.students?.map((s: any) => s.registerNumber)));

    const crossSearch = data((await http('GET', `${ALERTS}?search=Chitra`, { token: studentAToken })).body);
    check('SELF tamper: searching another student\'s name reveals nothing', crossSearch?.students?.length === 0 && crossSearch?.dataAvailability?.studentsInScope === 1, JSON.stringify(crossSearch?.students?.map((s: any) => s.registerNumber)));

    // -- Staff views are untouched by the student-facing additions -------------
    const adminAfter = data((await http('GET', ALERTS, { token: adminToken })).body);
    check('STAFF preserved: Admin still sees all three at-risk students', adminAfter?.summary?.totalStudents === 3, JSON.stringify(adminAfter?.summary));
    check('STAFF preserved: Admin still has institution-wide scope and can manage follow-up', adminAfter?.scope?.role === 'ADMIN' && adminAfter?.scope?.canManageFollowUp === true, JSON.stringify(adminAfter?.scope));
    const principalAfter = data((await http('GET', ALERTS, { token: principalToken })).body);
    check('STAFF preserved: Principal is still institution-wide and read-only', principalAfter?.scope?.role === 'PRINCIPAL' && principalAfter?.scope?.canManageFollowUp === false && principalAfter?.summary?.totalStudents === 3, JSON.stringify(principalAfter?.scope));
    const hodAfter = data((await http('GET', ALERTS, { token: hodCseToken })).body);
    check('STAFF preserved: the CSE HOD still sees only their department', (hodAfter?.students || []).map((s: any) => s.registerNumber).sort().join(',') === '731523301001,731523301004', JSON.stringify((hodAfter?.students || []).map((s: any) => s.registerNumber)));
    const mentorAfter = data((await http('GET', ALERTS, { token: mentorAToken })).body);
    check('STAFF preserved: the mentor still sees only their assigned mentees', (mentorAfter?.students || []).map((s: any) => s.registerNumber).sort().join(',') === '731523301001,731523301004', JSON.stringify((mentorAfter?.students || []).map((s: any) => s.registerNumber)));
  }

  // ---------------------------------------------------------------------------
  console.log('\n=== SUMMARY ===');
  console.log(`  passed: ${pass}`);
  console.log(`  failed: ${fail}`);
  if (fail > 0) {
    console.log('  failures:');
    failures.forEach((f) => console.log(`    - ${f}`));
  }
  console.log(`  store: ${store.dataDir}`);
  console.log('');

  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('\nFATAL:', err);
  process.exit(1);
});
