/**
 * ACADEMIC PERFORMANCE INTELLIGENCE — full-stack runtime verification
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against a real local file
 * store, writes marks through the REAL Admin-controlled mark-entry workflow,
 * then reads the new `GET /api/marks/student/:studentId/performance` surface
 * over HTTP as Admin, mentor, HOD, student and Principal.
 *
 * Nothing is stubbed and no mark is fabricated outside the API: every value
 * asserted below was PUT through `/api/marks/student/:id` exactly as a mentor
 * would, so the analysis is proven against genuinely stored records.
 *
 * Covers all twelve required areas:
 *   1. IA1 / IA2 percentage calculation          7. empty academic records
 *   2. semester percentage calculation           8. student access restrictions
 *   3. different maximum marks (50/50/100)       9. mentor assignment restrictions
 *   4. missing / incomplete assessments         10. HOD department restrictions
 *   5. subject-wise comparisons                 11. Admin + Principal permissions
 *   6. improvement / decline / unchanged        12. API error handling
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/academic-performance.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('academic-performance');

const PORT = 5119;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'academic-performance-secret-do-not-use-in-prod';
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

/** Compare two numbers with a small tolerance for 1-dp rounding. */
function near(a: unknown, b: number, tolerance = 0.051): boolean {
  return typeof a === 'number' && Math.abs(a - b) <= tolerance;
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

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const { Faculty, Department, Batch, Student, User, MentorAssignment, InternalMark } =
    await import('../models/index.js');

  // ---- SEED (setup only; not part of the system under test) ----------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  const batch = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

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
    employeeId: 'FAC-AP1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor B: same department, assigned to nobody (scope probe).
  const mentorBUser: any = await mkFacultyUser('mentor.stranger', 'Dr Rahul Mentor', cse);
  const mentorBFaculty: any = await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-AP2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor of the ECE student (other department).
  const mentorCUser: any = await mkFacultyUser('mentor.ece', 'Dr Lakshmi Mentor', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-AP3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkFacultyUser('hod.cse', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-AP1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkFacultyUser('hod.ece', 'Dr Nandha HOD', ece, 'HOD');
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-AP2',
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

  // Student A: mentee of mentor A, has a full mark record.
  const studentA: any = await mkStudent('731523301001', 'Aruna K', cse, 'A');
  // Student B: same department, mentored by nobody, NO marks (empty record).
  const studentB: any = await mkStudent('731523301002', 'Bharath S', cse, 'B');
  // Student C: ECE, mentee of mentor C, uniform marks (the "unchanged" case).
  const studentC: any = await mkStudent('731523301003', 'Chitra R', ece, 'A');

  // PRINCIPAL: provisioned directly (not via bootstrap) so the first-login
  // password-change gate is not in scope for this read-permission check.
  await User.create({
    username: 'principal.ap',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.ap@ksrce.test',
    fullName: 'Dr Principal',
    isActive: true,
    mustChangePassword: false,
  });

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  await MentorAssignment.create({
    student: studentA._id,
    mentor: mentorAFaculty._id,
    department: cse._id,
    status: 'ACTIVE',
    assignedBy: adminUser?._id || mentorAUser._id,
  });
  await MentorAssignment.create({
    student: studentC._id,
    mentor: mentorCFaculty._id,
    department: ece._id,
    status: 'ACTIVE',
    assignedBy: adminUser?._id || mentorCUser._id,
  });

  console.log('\n=== Academic Performance Intelligence: full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('admin', 'admin', 'Admin@12345');
  const mentorAToken = await loginAs('mentor A', 'mentor.analyst', 'Mentor@123');
  const mentorBToken = await loginAs('mentor B', 'mentor.stranger', 'Mentor@123');
  const mentorCToken = await loginAs('mentor C', 'mentor.ece', 'Mentor@123');
  const hodCseToken = await loginAs('HOD CSE', 'hod.cse', 'Mentor@123');
  const hodEceToken = await loginAs('HOD ECE', 'hod.ece', 'Mentor@123');
  const studentAToken = await loginAs('student A', '731523301001', 'Mentor@123');
  const studentBToken = await loginAs('student B', '731523301002', 'Mentor@123');
  const principalToken = await loginAs('principal', 'principal.ap', 'Mentor@123');
  check('admin, 3 mentors, 2 HODs, 2 students and the Principal all authenticate', true);

  const PERM = `/api/marks/student/${studentA._id.toString()}/performance`;

  // ---------------------------------------------------------------------------
  console.log('\n[setup] enable the Admin-controlled mark-entry window for IA1/IA2/END_SEM');
  // ---------------------------------------------------------------------------
  {
    const enabled = await http('PUT', '/api/marks/permission', {
      token: adminToken,
      body: { enabled: true, markTypes: ['IA1', 'IA2', 'END_SEM'], durationDays: 30 },
    });
    check('Admin enables IA1, IA2 and End Semester for 30 days', enabled.status === 200, JSON.stringify(enabled.body));

    // Write Student A's marks through the REAL workflow.
    const rows: Array<[string, string, number, Record<string, number | null>]> = [
      ['CS8491', 'Computer Architecture', 3, { ia1: 42, ia2: 38, endSem: 76 }],
      ['CS8492', 'Data Structures', 3, { ia1: 30, ia2: 45, endSem: 88 }],
      ['CS8451', 'Design & Analysis of Algorithms', 3, { ia1: null, ia2: 0, endSem: null }],
      ['CS8501', 'Operating Systems', 5, { ia1: 25, ia2: 27, endSem: null }],
    ];
    for (const [code, name, sem, marks] of rows) {
      const payload: any = { semesterNumber: sem, subjectCode: code, subjectName: name };
      for (const [k, v] of Object.entries(marks)) if (v !== null) payload[k] = v;
      const res = await http('PUT', `/api/marks/student/${studentA._id.toString()}`, {
        token: mentorAToken,
        body: payload,
      });
      assert(res.status === 200, `mark write ${code} failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    // A row that exists but carries NO component: impossible through the API
    // (it requires at least one mark), so it is created directly to prove the
    // engine treats it as "not recorded" rather than an all-zero subject.
    await InternalMark.create({
      student: studentA._id,
      registerNumber: studentA.registerNumber,
      semesterNumber: 5,
      subjectCode: 'CS8591',
      subjectName: 'Computer Networks',
      ia1: null,
      ia2: null,
      endSem: null,
      updatedBy: mentorAUser._id,
      updatedByName: mentorAUser.fullName,
    });

    // Student C: identical 90% across every component -> the "unchanged" case.
    const cRes = await http('PUT', `/api/marks/student/${studentC._id.toString()}`, {
      token: mentorCToken,
      body: { semesterNumber: 3, subjectCode: 'EC8401', subjectName: 'Signals & Systems', ia1: 45, ia2: 45, endSem: 90 },
    });
    assert(cRes.status === 200, `mark write EC8401 failed: ${JSON.stringify(cRes.body)}`);

    const storedA = await InternalMark.find({ student: studentA._id }).lean();
    check('Student A has 5 genuinely stored subject rows', storedA.length === 5, `got ${storedA.length}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n1-3. IA1 / IA2 / semester percentages and normalised maxima');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', PERM, { token: adminToken });
    check('Admin reads the performance payload with 200', res.status === 200, `status=${res.status}`);
    const p = data(res.body)?.performance;
    assert(p, 'performance payload missing');

    const byCode = Object.fromEntries(p.subjects.map((s: any) => [s.subjectCode, s]));

    // CS8491: IA1 42/50 = 84%, IA2 38/50 = 76%, EndSem 76/100 = 76%.
    const s1 = byCode.CS8491;
    check('CS8491 IA1 percentage = 42/50 = 84%', near(s1.ia1.percentage, 84), JSON.stringify(s1.ia1));
    check('CS8491 IA2 percentage = 38/50 = 76%', near(s1.ia2.percentage, 76), JSON.stringify(s1.ia2));
    check('CS8491 End Semester percentage = 76/100 = 76%', near(s1.endSem.percentage, 76), JSON.stringify(s1.endSem));
    check('CS8491 carries each component maximum (50 / 50 / 100)', s1.ia1.max === 50 && s1.ia2.max === 50 && s1.endSem.max === 100, JSON.stringify([s1.ia1.max, s1.ia2.max, s1.endSem.max]));

    // The institution's record-book rule: sum of RECORDED components only.
    check('CS8491 totalOfRecorded = 42+38+76 = 156 (record-book PDF rule)', s1.totalOfRecorded === 156, `got ${s1.totalOfRecorded}`);
    check('CS8491 internalTotal = 42+38 = 80 over 100 -> 80%', s1.internalTotal === 80 && near(s1.internalPercentage, 80), JSON.stringify({ t: s1.internalTotal, p: s1.internalPercentage }));

    // Semester percentage: the trend point for semester 3.
    const sem3 = p.trend.find((t: any) => t.semesterNumber === 3);
    check('semester 3 groups 3 subject rows', sem3 && sem3.subjectCount === 3, JSON.stringify(sem3));
    check('semester 3 mean IA1% = (84+60)/2 = 72 (CS8451 IA1 is blank, excluded)', near(sem3.ia1Percentage, 72), `got ${sem3.ia1Percentage}`);
    check('semester 3 mean IA2% = (76+90+0)/4... recorded mean = 55.3', near(sem3.ia2Percentage, 55.3), `got ${sem3.ia2Percentage}`);
    check('semester 3 mean EndSem% = (76+88)/2 = 82', near(sem3.endSemPercentage, 82), `got ${sem3.endSemPercentage}`);

    // Different maxima are normalised, never compared as raw scores.
    const c1 = s1.comparisons.find((c: any) => c.from === 'IA2' && c.to === 'END_SEM');
    check('raw 38 vs 76 is NOT compared: percentages 76% -> 76% give delta 0', c1 && c1.deltaPercentage === 0, JSON.stringify(c1));
    check('CS8491 IA2->EndSem therefore reads UNCHANGED', c1 && c1.direction === 'UNCHANGED', JSON.stringify(c1));
  }

  // ---------------------------------------------------------------------------
  console.log('\n4. Missing / incomplete assessments are never treated as zero');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', PERM, { token: adminToken });
    const p = data(res.body)?.performance;
    const byCode = Object.fromEntries(p.subjects.map((s: any) => [s.subjectCode, s]));

    // CS8451: IA1 absent, IA2 a GENUINE recorded zero, EndSem absent.
    const s2 = byCode.CS8451;
    check('CS8451 missing IA1 yields percentage null (not 0)', s2.ia1.percentage === null && s2.ia1.recorded === false, JSON.stringify(s2.ia1));
    check('CS8451 IA2 = 0 is RECORDED and yields 0% (a real zero)', s2.ia2.percentage === 0 && s2.ia2.recorded === true, JSON.stringify(s2.ia2));
    check('CS8451 End Semester absent yields percentage null', s2.endSem.percentage === null, JSON.stringify(s2.endSem));
    check('CS8451 counts exactly 1 recorded component', s2.recordedComponents === 1, `got ${s2.recordedComponents}`);
    check('CS8451 totalOfRecorded = 0 (only the recorded zero summed)', s2.totalOfRecorded === 0, `got ${s2.totalOfRecorded}`);
    check('CS8451 internalTotal = 0 over the ONE recorded internal (50) -> 0%', s2.internalTotal === 0 && near(s2.internalPercentage, 0), JSON.stringify({ t: s2.internalTotal, p: s2.internalPercentage }));
    check('CS8451 comparison IA1->IA2 is INSUFFICIENT_DATA (IA1 missing)', s2.comparisons[0].direction === 'INSUFFICIENT_DATA' && s2.comparisons[0].deltaPercentage === null, JSON.stringify(s2.comparisons[0]));

    // CS8591: a stored row with no component at all.
    const s3 = byCode.CS8591;
    check('CS8591 (row with no components) records 0 components', s3.recordedComponents === 0, `got ${s3.recordedComponents}`);
    check('CS8591 totalOfRecorded is null, not 0', s3.totalOfRecorded === null, `got ${s3.totalOfRecorded}`);
    check('CS8591 internalTotal/internalPercentage are null', s3.internalTotal === null && s3.internalPercentage === null, JSON.stringify({ t: s3.internalTotal, p: s3.internalPercentage }));
    check('CS8591 has no status band (nothing recorded)', s3.status === null && s3.statusPercentage === null, JSON.stringify({ s: s3.status, p: s3.statusPercentage }));

    // Averages must EXCLUDE missing components rather than count them as zero.
    const a = p.summary.assessments;
    const ia1 = a.find((x: any) => x.markType === 'IA1');
    const ia2 = a.find((x: any) => x.markType === 'IA2');
    const es = a.find((x: any) => x.markType === 'END_SEM');
    check('IA1 average excludes the 2 missing IA1s (3 recorded)', ia1.recorded === 3 && ia1.missing === 2, JSON.stringify(ia1));
    check('IA1 mean = (84+60+50)/3 = 64.7, NOT dragged to 43 by blanks', near(ia1.averagePercentage, 64.7), `got ${ia1.averagePercentage}`);
    check('IA2 average counts all 4 recorded IA2s including the 0', ia2.recorded === 4 && near(ia2.averagePercentage, 55), JSON.stringify(ia2));
    check('End Semester average over 2 recorded only', es.recorded === 2 && es.missing === 3 && near(es.averagePercentage, 82), JSON.stringify(es));
    check('summary.internal.missing = 3 of 10 possible components', p.summary.internal.missing === 3, `got ${p.summary.internal.missing}`);
    check('summary.endSemester.missing = 3 subjects', p.summary.endSemester.missing === 3, `got ${p.summary.endSemester.missing}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n5-6. Subject-wise comparison, improvement / decline / unchanged');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', PERM, { token: adminToken });
    const p = data(res.body)?.performance;
    const byCode = Object.fromEntries(p.subjects.map((s: any) => [s.subjectCode, s]));

    check('CS8492 IA1->IA2 60% -> 90% is a +30 IMPROVED', byCode.CS8492.comparisons[0].direction === 'IMPROVED' && byCode.CS8492.comparisons[0].deltaPercentage === 30, JSON.stringify(byCode.CS8492.comparisons[0]));
    check('CS8492 IA2->EndSem 90% -> 88% is a -2 DECLINED (boundary)', byCode.CS8492.comparisons[1].direction === 'DECLINED' && byCode.CS8492.comparisons[1].deltaPercentage === -2, JSON.stringify(byCode.CS8492.comparisons[1]));
    check('CS8491 IA1->IA2 84% -> 76% is a -8 DECLINED', byCode.CS8491.comparisons[0].direction === 'DECLINED' && byCode.CS8491.comparisons[0].deltaPercentage === -8, JSON.stringify(byCode.CS8491.comparisons[0]));
    check('CS8501 IA1->IA2 50% -> 54% is a +4 IMPROVED', byCode.CS8501.comparisons[0].direction === 'IMPROVED' && byCode.CS8501.comparisons[0].deltaPercentage === 4, JSON.stringify(byCode.CS8501.comparisons[0]));
    check('CS8501 EndSem missing -> IA2->EndSem INSUFFICIENT_DATA', byCode.CS8501.comparisons[1].direction === 'INSUFFICIENT_DATA', JSON.stringify(byCode.CS8501.comparisons[1]));

    // A change below the significance band is UNCHANGED, not a noisy arrow.
    const { classifyDirection, SIGNIFICANT_CHANGE_PCT_POINTS } = await import('../modules/academic-performance/academic-performance.service.js');
    check(`a 1.5pp move (< ${SIGNIFICANT_CHANGE_PCT_POINTS}pp) is UNCHANGED`, classifyDirection(70, 71.5).direction === 'UNCHANGED');
    check('a 0pp move is UNCHANGED', classifyDirection(76, 76).direction === 'UNCHANGED');

    const t = p.summary;
    check('Student A ia1ToIa2 tally = 2 improved / 1 declined / 0 unchanged / 2 insufficient', t.ia1ToIa2.improved === 2 && t.ia1ToIa2.declined === 1 && t.ia1ToIa2.unchanged === 0 && t.ia1ToIa2.insufficientData === 2, JSON.stringify(t.ia1ToIa2));
    check('Student A ia2ToEndSem tally = 0 improved / 1 declined / 1 unchanged / 3 insufficient', t.ia2ToEndSem.improved === 0 && t.ia2ToEndSem.declined === 1 && t.ia2ToEndSem.unchanged === 1 && t.ia2ToEndSem.insufficientData === 3, JSON.stringify(t.ia2ToEndSem));
    check('summary reports 5 distinct subjects across semesters [3,5]', t.totalSubjects === 5 && JSON.stringify(t.semesters) === JSON.stringify([3, 5]), JSON.stringify({ n: t.totalSubjects, s: t.semesters }));

    // Transparent thresholds are shipped to the client, not re-derived there.
    check('payload carries the server thresholds block', p.thresholds && p.thresholds.significantChangePctPoints === 2 && Array.isArray(p.thresholds.bands) && p.thresholds.bands.length === 5, JSON.stringify(p.thresholds));

    // Status band preference: End Semester leads, else best recorded internal.
    check('CS8492 band = DISTINCTION from EndSem 88%', byCode.CS8492.status === 'DISTINCTION' && near(byCode.CS8492.statusPercentage, 88), JSON.stringify({ s: byCode.CS8492.status, p: byCode.CS8492.statusPercentage }));
    check('CS8501 (no EndSem) falls back to IA2 54% -> PASS', byCode.CS8501.status === 'PASS' && near(byCode.CS8501.statusPercentage, 54), JSON.stringify({ s: byCode.CS8501.status, p: byCode.CS8501.statusPercentage }));
  }

  // ---------------------------------------------------------------------------
  console.log('\n7. Empty academic records');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', `/api/marks/student/${studentB._id.toString()}/performance`, { token: studentBToken });
    check('a student with no marks reads their own payload with 200', res.status === 200, `status=${res.status} ${JSON.stringify(res.body)}`);
    const p = data(res.body)?.performance;
    check('empty record: 0 subjects, empty semester list', p.summary.totalSubjects === 0 && JSON.stringify(p.summary.semesters) === JSON.stringify([]), JSON.stringify(p.summary.semesters));
    check('empty record: every assessment average is null, not 0', p.summary.assessments.every((a: any) => a.averagePercentage === null && a.recorded === 0), JSON.stringify(p.summary.assessments));
    check('empty record: internal + endSem averages are null', p.summary.internal.averagePercentage === null && p.summary.endSemester.averagePercentage === null, JSON.stringify({ i: p.summary.internal, e: p.summary.endSemester }));
    check('empty record: trend is an empty array', Array.isArray(p.trend) && p.trend.length === 0, JSON.stringify(p.trend));
  }

  // ---------------------------------------------------------------------------
  console.log('\n8. Student access restrictions');
  // ---------------------------------------------------------------------------
  {
    const own = await http('GET', PERM, { token: studentAToken });
    check('a student CAN read their OWN performance', own.status === 200 && data(own.body)?.student?.registerNumber === '731523301001', `status=${own.status}`);
    check('their own payload carries no other student', data(own.body)?.performance?.summary?.totalSubjects === 5);

    const cross = await http('GET', `/api/marks/student/${studentB._id.toString()}/performance`, { token: studentAToken });
    check('a student is REFUSED another student (403)', cross.status === 403, `status=${cross.status}`);
    check('the refusal message names the rule', /own record/i.test(String(cross.body?.message)), JSON.stringify(cross.body));

    const byRegister = await http('GET', `/api/marks/student/731523301002/performance`, { token: studentAToken });
    check('lookup by register number is scoped identically (403)', byRegister.status === 403, `status=${byRegister.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n9. Mentor assignment restrictions');
  // ---------------------------------------------------------------------------
  {
    const assigned = await http('GET', PERM, { token: mentorAToken });
    check('the ACTIVE mentor CAN read their mentee performance', assigned.status === 200 && data(assigned.body)?.performance?.summary?.totalSubjects === 5, `status=${assigned.status}`);

    const unassigned = await http('GET', `/api/marks/student/${studentB._id.toString()}/performance`, { token: mentorBToken });
    check('a mentor with no assignment is REFUSED (403)', unassigned.status === 403, `status=${unassigned.status}`);
    check('the refusal names mentor assignment', /assigned mentor/i.test(String(unassigned.body?.message)), JSON.stringify(unassigned.body));

    const otherMentor = await http('GET', PERM, { token: mentorCToken });
    check('a mentor of ANOTHER student is REFUSED (403)', otherMentor.status === 403, `status=${otherMentor.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n10. HOD department restrictions');
  // ---------------------------------------------------------------------------
  {
    const ownDept = await http('GET', PERM, { token: hodCseToken });
    check('the CSE HOD CAN read a CSE student performance', ownDept.status === 200 && data(ownDept.body)?.performance?.summary?.totalSubjects === 5, `status=${ownDept.status}`);

    const crossDept = await http('GET', `/api/marks/student/${studentC._id.toString()}/performance`, { token: hodCseToken });
    check('the CSE HOD is REFUSED an ECE student (403)', crossDept.status === 403, `status=${crossDept.status}`);
    check('the refusal names the department boundary', /department/i.test(String(crossDept.body?.message)), JSON.stringify(crossDept.body));

    const eceOwn = await http('GET', `/api/marks/student/${studentC._id.toString()}/performance`, { token: hodEceToken });
    check('the ECE HOD CAN read their own department student', eceOwn.status === 200, `status=${eceOwn.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n11. Admin institution-wide + Principal view-only rules preserved');
  // ---------------------------------------------------------------------------
  {
    const a = await http('GET', PERM, { token: adminToken });
    const b = await http('GET', `/api/marks/student/${studentB._id.toString()}/performance`, { token: adminToken });
    const c = await http('GET', `/api/marks/student/${studentC._id.toString()}/performance`, { token: adminToken });
    check('Admin reads CSE, un-mentored AND ECE students institution-wide', a.status === 200 && b.status === 200 && c.status === 200, JSON.stringify([a.status, b.status, c.status]));

    const principal = await http('GET', PERM, { token: principalToken });
    check('Principal is REFUSED internal marks exactly as before (403)', principal.status === 403, `status=${principal.status} ${JSON.stringify(principal.body)}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n12. API error handling');
  // ---------------------------------------------------------------------------
  {
    const anon = await http('GET', PERM);
    check('no token -> 401', anon.status === 401, `status=${anon.status}`);

    const badSem = await http('GET', `${PERM}?semester=99`, { token: adminToken });
    check('semester=99 -> 400', badSem.status === 400, `status=${badSem.status}`);
    check('the 400 explains the semester rule', /semester/i.test(String(badSem.body?.message)), JSON.stringify(badSem.body));

    const semText = await http('GET', `${PERM}?semester=abc`, { token: adminToken });
    check('semester=abc -> 400', semText.status === 400, `status=${semText.status}`);

    const unknown = await http('GET', '/api/marks/student/aaaaaaaaaaaaaaaaaaaaaaaa/performance', { token: adminToken });
    check('unknown student id -> 404', unknown.status === 404, `status=${unknown.status}`);

    // A valid semester filter narrows the analysis to that semester only.
    const filtered = await http('GET', `${PERM}?semester=5`, { token: adminToken });
    const fp = data(filtered.body)?.performance;
    check('semester=5 returns only semester-5 subjects', filtered.status === 200 && fp.summary.totalSubjects === 2 && JSON.stringify(fp.summary.semesters) === JSON.stringify([5]), JSON.stringify({ n: fp.summary.totalSubjects, s: fp.summary.semesters }));

    const wrongRoleWrite = await http('PUT', `/api/marks/student/${studentA._id.toString()}/performance`, { token: adminToken });
    check('the performance route is read-only (PUT -> 404)', wrongRoleWrite.status === 404, `status=${wrongRoleWrite.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\nParity: this view agrees with the official record-book rule');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', PERM, { token: adminToken });
    const p = data(res.body)?.performance;
    const stored = await InternalMark.find({ student: studentA._id }).lean();
    let ok = true;
    for (const row of stored as any[]) {
      const sp = p.subjects.find((s: any) => s.subjectCode === row.subjectCode);
      const entered = [row.ia1, row.ia2, row.endSem].filter((v: any) => v != null) as number[];
      const expected = entered.length > 0 ? entered.reduce((x, y) => x + y, 0) : null;
      if (sp.totalOfRecorded !== expected) ok = false;
    }
    check('totalOfRecorded matches the record-book "sum of recorded components" for every row', ok);
    check('the analysed subject count equals the stored row count', p.summary.subjectsRecorded === stored.length, JSON.stringify({ analysed: p.summary.subjectsRecorded, stored: stored.length }));
  }

  // ---------------------------------------------------------------------------
  console.log('\n=== RESULT ===');
  console.log(`  passed: ${pass}`);
  console.log(`  failed: ${fail}`);
  if (fail > 0) {
    console.log('\n  Failures:');
    for (const f of failures) console.log(`   - ${f}`);
  }

  await store.teardown();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error('\nACADEMIC PERFORMANCE SUITE CRASHED:', err);
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
