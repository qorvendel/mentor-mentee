/**
 * SMART MENTOR DASHBOARD (Step 3) — full-stack runtime verification
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against a real isolated
 * local file store, seeds genuine stored records (InternalMark rows,
 * AcademicRecord rows, CounsellingRecord rows), then exercises the new
 * mentor-scoped aggregate `GET /api/mentorship/dashboard` over HTTP.
 *
 * THE SYSTEM UNDER TEST is the mentor dashboard aggregate: role authorisation,
 * mentor-assignment scoping, the academic overview, the verified-warning
 * summary (reusing the Step-2 engine), mentor follow-up state, counselling
 * aggregation and missing-data honesty. No number is stubbed: every value
 * asserted was produced by the running server from the seeded records.
 *
 * The fixture deliberately contains THREE mentors with DISJOINT mentees so the
 * assignment scoping can be proven, and a mentee with NO marks at all so the
 * "missing is never a zero" rule can be proven.
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/mentor-dashboard.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('mentor-dashboard');

const PORT = 5122;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'mentor-dashboard-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;
const DASH = '/api/mentorship/dashboard';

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

function data(body: any): any {
  return body?.data ?? body;
}

/** A date string `offsetDays` before today, as YYYY-MM-DD. */
function daysAgo(offsetDays: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offsetDays);
  return d.toISOString().slice(0, 10);
}

const mentorRow = (dashboard: any, registerNumber: string) =>
  (dashboard?.mentees || []).find((m: any) => m.registerNumber === registerNumber) || null;

const regs = (dashboard: any) =>
  (dashboard?.mentees || []).map((m: any) => m.registerNumber).sort();

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const { Faculty, Department, Batch, Student, User, MentorAssignment, InternalMark, AcademicRecord, CounsellingRecord } =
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

  // Mentor A — the mentor under test (CSE, assigned A/D/E/H).
  const mentorAUser: any = await mkFacultyUser('mentor.analyst', 'Dr Priya Mentor', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-MD1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor B — SAME department, DISJOINT mentees (F/G) — isolation probe.
  const mentorBUser: any = await mkFacultyUser('mentor.stranger', 'Dr Rahul Mentor', cse);
  const mentorBFaculty: any = await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-MD2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor C — different department (ECE), assigned C.
  const mentorCUser: any = await mkFacultyUser('mentor.ece', 'Dr Lakshmi Mentor', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-MD3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkFacultyUser('hod.cse', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-MD1',
    designation: 'Head of Department',
    department: cse._id,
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
  const studentF: any = await mkStudent('731523301006', 'Farhan M', cse, 'A');
  const studentG: any = await mkStudent('731523301007', 'Gita N', cse, 'B');
  const studentH: any = await mkStudent('731523301008', 'Hari P', cse, 'B');

  await User.create({
    username: 'principal.md',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.md@ksrce.test',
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
  // Mentor A: A, D, E, H
  await assign(studentA, mentorAFaculty, cse);
  await assign(studentD, mentorAFaculty, cse);
  await assign(studentE, mentorAFaculty, cse);
  await assign(studentH, mentorAFaculty, cse);
  // Mentor B: F, G
  await assign(studentF, mentorBFaculty, cse);
  await assign(studentG, mentorBFaculty, cse);
  // Mentor C: C
  await assign(studentC, mentorCFaculty, ece);
  // studentB deliberately has NO mentor.

  // ---- Stored internal marks ----------------------------------------------
  const mark = (
    student: any,
    semesterNumber: number,
    subjectCode: string,
    subjectName: string,
    ia1: number | null,
    ia2: number | null
  ) =>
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

  // A — HIGH decline (-24pp) + HIGH boundary (-20pp) + 1 active arrear.
  await mark(studentA, 3, 'CS101', 'Programming in C', 42, 30); // 84 -> 60 = -24pp
  await mark(studentA, 3, 'CS105', 'Engineering Maths', 50, 40); // 100 -> 80 = -20pp
  // D — MEDIUM boundary (-10pp), LOW (-2pp), improving (+2pp), missing IA2.
  await mark(studentD, 3, 'CS101', 'Programming in C', 40, 35); // 80 -> 70 = -10pp
  await mark(studentD, 3, 'CS102', 'Discrete Maths', 40, 39); // 80 -> 78 = -2pp
  await mark(studentD, 3, 'CS103', 'Digital Logic', 40, 41); // 80 -> 82 = +2pp
  await mark(studentD, 3, 'CS104', 'Physics', 40, null); // missing IA2 -> never an alert
  // E — improving only.
  await mark(studentE, 3, 'CS101', 'Programming in C', 40, 45); // 80 -> 90 = +10pp
  // H — deliberately NO marks at all (missing-data honesty probe).
  // C — unchanged marks, 3 active arrears.
  await mark(studentC, 2, 'EC201', 'Signals', 40, 40);
  // F — one HIGH decline (-40pp).
  await mark(studentF, 3, 'CS201', 'Data Structures', 45, 25); // 90 -> 50 = -40pp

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

  await record(studentA, 3, [{ subjectCode: 'CS150', subjectName: 'Data Structures' }]);
  await record(studentC, 2, [{ subjectCode: 'EC210', subjectName: 'Network Theory' }]);
  await record(studentC, 3, [{ subjectCode: 'EC220', subjectName: 'Control Systems' }]);
  await record(studentC, 4, [{ subjectCode: 'EC230', subjectName: 'VLSI Design' }]);
  await record(
    studentE,
    3,
    [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }],
    [{ subjectCode: 'CS160', clearedInSemester: 4 }]
  );
  await Student.findByIdAndUpdate(studentE._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS160', clearedInSemester: 4 }] },
  });

  // ---- Counselling records ------------------------------------------------
  const counsel = (
    student: any,
    mentor: any,
    date: string,
    categories: string[],
    recordKind = 'INDIVIDUAL'
  ) =>
    CounsellingRecord.create({
      student: student._id,
      mentor: mentor._id,
      sessionDate: date,
      date,
      categories,
      recordKind,
      challengeObserved: 'Seeded challenge for the mentor-dashboard test.',
      correctiveAction: 'Seeded corrective action for the mentor-dashboard test.',
    });

  // A: one recent + one old session. F: one recent session.
  const recentA = daysAgo(5);
  const oldA = daysAgo(100);
  await counsel(studentA, mentorAFaculty, oldA, ['Academic Development']);
  await counsel(studentA, mentorAFaculty, recentA, ['Academic Development', 'Career Development']);
  const recentF = daysAgo(3);
  await counsel(studentF, mentorBFaculty, recentF, ['Skill Development']);

  console.log('\n=== Smart Mentor Dashboard (Step 3): full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('admin', 'admin', 'Admin@12345');
  const mentorAToken = await loginAs('mentor A', 'mentor.analyst', 'Mentor@123');
  const mentorBToken = await loginAs('mentor B', 'mentor.stranger', 'Mentor@123');
  const mentorCToken = await loginAs('mentor C', 'mentor.ece', 'Mentor@123');
  const hodCseToken = await loginAs('HOD CSE', 'hod.cse', 'Mentor@123');
  const studentAToken = await loginAs('student A', '731523301001', 'Mentor@123');
  const principalToken = await loginAs('principal', 'principal.md', 'Mentor@123');
  check('all roles authenticate', true);

  // ---------------------------------------------------------------------------
  console.log('\n1. Authorisation: the aggregate is Faculty-only');
  // ---------------------------------------------------------------------------
  {
    const asAdmin = await http('GET', DASH, { token: adminToken });
    check('ADMIN is refused (this endpoint is mentor-scoped)', asAdmin.status === 403, `${asAdmin.status} ${JSON.stringify(asAdmin.body)}`);

    const asHod = await http('GET', DASH, { token: hodCseToken });
    check('HOD is refused', asHod.status === 403, `${asHod.status}`);

    const asStudent = await http('GET', DASH, { token: studentAToken });
    check('STUDENT is refused', asStudent.status === 403, `${asStudent.status}`);

    const asPrincipal = await http('GET', DASH, { token: principalToken });
    check('PRINCIPAL is refused (view-only, and not a mentor surface here)', asPrincipal.status === 403, `${asPrincipal.status}`);

    const anon = await http('GET', DASH);
    check('unauthenticated request is refused', anon.status === 401 || anon.status === 403, `${anon.status}`);

    const asMentor = await http('GET', DASH, { token: mentorAToken });
    check('FACULTY is allowed and receives a mentor scope', asMentor.status === 200 && data(asMentor.body)?.scope?.role === 'FACULTY', `${asMentor.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n2. Mentor A scope: only assigned mentees, from the token (no param)');
  // ---------------------------------------------------------------------------
  let dashA: any;
  {
    const res = await http('GET', DASH, { token: mentorAToken });
    dashA = data(res.body);

    check('mentee set is exactly the four assigned mentees', regs(dashA).join(',') === '731523301001,731523301004,731523301005,731523301008', JSON.stringify(regs(dashA)));
    check('another mentor\'s mentees are NEVER exposed', !regs(dashA).includes('731523301006') && !regs(dashA).includes('731523301007'), JSON.stringify(regs(dashA)));
    check('an unassigned student and the other department student are absent', !regs(dashA).includes('731523301002') && !regs(dashA).includes('731523301003'), JSON.stringify(regs(dashA)));
    check('mentor identity comes from the token and is named', dashA?.scope?.mentorId && String(dashA?.scope?.mentorName).includes('Priya'), JSON.stringify(dashA?.scope));
    check('totals reconcile (4 mentees, all active)', dashA?.totals?.mentees === 4 && dashA?.totals?.activeMentees === 4, JSON.stringify(dashA?.totals));
    check('student A\'s academic summary is present', mentorRow(dashA, '731523301001')?.academic?.hasMarks === true, JSON.stringify(mentorRow(dashA, '731523301001')?.academic));
    check('an empty dashboard is impossible while mentees exist', (dashA?.mentees || []).length === 4, `${(dashA?.mentees || []).length}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n3. Academic overview: numbers derived from stored marks only');
  // ---------------------------------------------------------------------------
  {
    const a = dashA?.academic;
    check('studentsWithMarks = 3, studentsWithoutMarks = 1 (H has none)', a?.studentsWithMarks === 3 && a?.studentsWithoutMarks === 1, JSON.stringify(a));
    check('subjectsAnalyzed = 7 stored subject rows', a?.subjectsAnalyzed === 7, JSON.stringify(a));
    check('studentsWithDecline = 2 (A, D)', a?.studentsWithDecline === 2, JSON.stringify(a));
    check('studentsWithImprovement = 2 (D, E)', a?.studentsWithImprovement === 2, JSON.stringify(a));
    check('recorded internal components = 13 (all non-null IA1/IA2)', a?.recordedInternalComponents === 13, JSON.stringify(a));
    check('missing internal components = 1 (D\'s IA2 only)', a?.missingInternalComponents === 1, JSON.stringify(a));
    check('average internal % = 80.3 (mean over recorded components only)', a?.averageInternalPercentage === 80.3, JSON.stringify(a));
    check('average End-Sem % = null (nothing recorded — never a zero)', a?.averageEndSemPercentage === null, JSON.stringify(a));
  }

  // ---------------------------------------------------------------------------
  console.log('\n4. Warning summary: only verified Step-2 conditions, kept separate');
  // ---------------------------------------------------------------------------
  {
    const w = dashA?.warnings;
    check('totalWarnings = 5 (A:3 + D:2; E and H contribute none)', w?.totalWarnings === 5, JSON.stringify(w));
    check('byType: 4 marks declines + 1 active arrear', w?.byType?.MARKS_DECLINE === 4 && w?.byType?.ACTIVE_ARREAR === 1, JSON.stringify(w?.byType));
    check('bySeverity: HIGH 2, MEDIUM 1, LOW 2', w?.bySeverity?.HIGH === 2 && w?.bySeverity?.MEDIUM === 1 && w?.bySeverity?.LOW === 2, JSON.stringify(w?.bySeverity));
    check('studentsAtRisk = 2 (A, D); without warnings = 2 (E, H)', w?.studentsAtRisk === 2 && dashA?.totals?.menteesWithoutWarnings === 2, JSON.stringify(w));
    check('multiConditionStudents = 1 (A has both conditions)', w?.multiConditionStudents === 1, JSON.stringify(w));
    check('every warning starts OPEN until a mentor acts', w?.pendingFollowUps === 5 && w?.byStatus?.OPEN === 5, JSON.stringify(w?.byStatus));
  }

  // ---------------------------------------------------------------------------
  console.log('\n5. Mentee rows: academic + warning indicators per student');
  // ---------------------------------------------------------------------------
  {
    const rowA = mentorRow(dashA, '731523301001');
    check('A: 2 declined subjects, internal avg 81%', rowA?.academic?.declinedSubjects === 2 && rowA?.academic?.internalAveragePercentage === 81, JSON.stringify(rowA?.academic));
    check('A: warning summary = 2 declines + 1 arrear, highest HIGH', rowA?.warnings?.marksDecline === 2 && rowA?.warnings?.activeArrear === 1 && rowA?.warnings?.highestSeverity === 'HIGH', JSON.stringify(rowA?.warnings));
    check('A: active arrears surfaced separately from warnings', rowA?.activeArrears === 1, JSON.stringify({ activeArrears: rowA?.activeArrears }));
    check('A: mentoring count + last date reflect the recorded sessions', rowA?.counselling?.count === 2 && rowA?.counselling?.lastDate === recentA, JSON.stringify(rowA?.counselling));

    const rowD = mentorRow(dashA, '731523301004');
    check('D: 4 subjects, 2 declined, 1 improved, internal avg 78.6%', rowD?.academic?.subjectsRecorded === 4 && rowD?.academic?.declinedSubjects === 2 && rowD?.academic?.improvedSubjects === 1 && rowD?.academic?.internalAveragePercentage === 78.6, JSON.stringify(rowD?.academic));
    check('D: the missing IA2 is reported as insufficient, not a zero', rowD?.academic?.insufficientSubjects === 1 && rowD?.academic?.missingInternalComponents === 1, JSON.stringify(rowD?.academic));
    check('D: no arrears and no counselling sessions', rowD?.activeArrears === 0 && rowD?.counselling?.count === 0, JSON.stringify({ a: rowD?.activeArrears, c: rowD?.counselling }));

    const rowE = mentorRow(dashA, '731523301005');
    check('E: improving mark and a CLEARED arrear yield no warning', rowE?.academic?.improvedSubjects === 1 && rowE?.warnings?.total === 0 && rowE?.activeArrears === 0, JSON.stringify({ ac: rowE?.academic, w: rowE?.warnings }));

    const rowH = mentorRow(dashA, '731523301008');
    check('H: no stored marks -> hasMarks false, averages null (never 0/0%)', rowH?.academic?.hasMarks === false && rowH?.academic?.internalAveragePercentage === null && rowH?.academic?.endSemAveragePercentage === null, JSON.stringify(rowH?.academic));
    check('H: subjectsRecorded 0 and no warnings', rowH?.academic?.subjectsRecorded === 0 && rowH?.warnings?.total === 0, JSON.stringify({ ac: rowH?.academic, w: rowH?.warnings }));
  }

  // ---------------------------------------------------------------------------
  console.log('\n6. Counselling aggregation: recent activity across mentees');
  // ---------------------------------------------------------------------------
  {
    const c = dashA?.counselling;
    check('totalSessions counts only this mentor\'s mentees (2)', c?.totalSessions === 2, JSON.stringify(c));
    check('sessionsLast30Days counts only the recent session (1)', c?.sessionsLast30Days === 1, JSON.stringify(c));
    check('studentsWithSessions / without reconcile to 1 / 3', c?.studentsWithSessions === 1 && c?.studentsWithoutSessions === 3, JSON.stringify(c));
    check('recent activity is newest-first and points back to the mentee', c?.recent?.[0]?.registerNumber === '731523301001' && c?.recent?.[0]?.date === recentA, JSON.stringify(c?.recent));
  }

  // ---------------------------------------------------------------------------
  console.log('\n7. Follow-up state: warning vs mentor follow-up are separate');
  // ---------------------------------------------------------------------------
  {
    const rowA = mentorRow(dashA, '731523301001');
    const primaryKey = rowA?.followUp?.alertKey;
    check('A exposes the most-urgent warning\'s follow-up, initially OPEN', !!primaryKey && rowA?.followUp?.status === 'OPEN', JSON.stringify(rowA?.followUp));

    // The mentor records the follow-up through the EXISTING Step-2 workflow.
    const followRes = await http('POST', '/api/early-warning/follow-ups', {
      token: mentorAToken,
      body: { alertKey: primaryKey, status: 'IN_PROGRESS', note: 'Spoke to the student about the IA2 drop.' },
    });
    check('the existing follow-up workflow accepts a mentor action', followRes.status === 200 || followRes.status === 201, `${followRes.status} ${JSON.stringify(followRes.body)}`);

    const after = data((await http('GET', DASH, { token: mentorAToken })).body);
    const rowAAfter = mentorRow(after, '731523301001');
    check('the follow-up note/status is reflected on the mentee row', rowAAfter?.followUp?.status === 'IN_PROGRESS' && rowAAfter?.followUp?.note?.includes('IA2 drop'), JSON.stringify(rowAAfter?.followUp));
    check('A\'s pendingFollowUps stay 3 while IN_PROGRESS is still pending', rowAAfter?.warnings?.pendingFollowUps === 3 && rowAAfter?.warnings?.byStatus?.IN_PROGRESS === 1, JSON.stringify(rowAAfter?.warnings));
    check('the warning itself is untouched by the follow-up (still 2 declines + 1 arrear)', rowAAfter?.warnings?.marksDecline === 2 && rowAAfter?.warnings?.activeArrear === 1, JSON.stringify(rowAAfter?.warnings));

    // Resolving it removes it from the pending set.
    const resolveRes = await http('POST', '/api/early-warning/follow-ups', {
      token: mentorAToken,
      body: { alertKey: primaryKey, status: 'RESOLVED', note: 'Student improved in the re-test.' },
    });
    check('the follow-up can be resolved', resolveRes.status === 200 || resolveRes.status === 201, `${resolveRes.status}`);

    const resolved = data((await http('GET', DASH, { token: mentorAToken })).body);
    const rowAResolved = mentorRow(resolved, '731523301001');
    check('A\'s pendingFollowUps drop to 2 after a RESOLVED follow-up', rowAResolved?.warnings?.pendingFollowUps === 2 && rowAResolved?.warnings?.byStatus?.RESOLVED === 1, JSON.stringify(rowAResolved?.warnings));
    check('the global pendingFollowUps drop to 4', resolved?.warnings?.pendingFollowUps === 4 && resolved?.warnings?.byStatus?.RESOLVED === 1, JSON.stringify(resolved?.warnings));
    check('the dashboard is read-only for marks/arrears (counts unchanged)', rowAResolved?.warnings?.marksDecline === 2 && rowAResolved?.activeArrears === 1, JSON.stringify({ w: rowAResolved?.warnings, a: rowAResolved?.activeArrears }));
  }

  // ---------------------------------------------------------------------------
  console.log('\n8. Isolation: each mentor sees exactly their own roster');
  // ---------------------------------------------------------------------------
  {
    const dashB = data((await http('GET', DASH, { token: mentorBToken })).body);
    check('mentor B sees exactly F and G', regs(dashB).join(',') === '731523301006,731523301007', JSON.stringify(regs(dashB)));
    check('mentor B: one declining, one markless mentee', dashB?.academic?.studentsWithMarks === 1 && dashB?.academic?.studentsWithoutMarks === 1 && dashB?.academic?.averageInternalPercentage === 70, JSON.stringify(dashB?.academic));
    check('mentor B: a single HIGH marks decline, no arrears', dashB?.warnings?.totalWarnings === 1 && dashB?.warnings?.byType?.MARKS_DECLINE === 1 && dashB?.warnings?.bySeverity?.HIGH === 1 && dashB?.warnings?.byType?.ACTIVE_ARREAR === 0, JSON.stringify(dashB?.warnings));
    check('mentor B: G has no marks (null averages, not zeros)', mentorRow(dashB, '731523301007')?.academic?.internalAveragePercentage === null && mentorRow(dashB, '731523301007')?.academic?.hasMarks === false, JSON.stringify(mentorRow(dashB, '731523301007')?.academic));
    check('mentor B: only their own counselling session is counted', dashB?.counselling?.totalSessions === 1 && dashB?.counselling?.recent?.[0]?.registerNumber === '731523301006', JSON.stringify(dashB?.counselling));

    const dashC = data((await http('GET', DASH, { token: mentorCToken })).body);
    check('mentor C sees exactly their ECE mentee (C)', regs(dashC).join(',') === '731523301003', JSON.stringify(regs(dashC)));
    check('mentor C: three active arrears, all HIGH, no marks declines', dashC?.warnings?.byType?.ACTIVE_ARREAR === 3 && dashC?.warnings?.bySeverity?.HIGH === 3 && dashC?.warnings?.byType?.MARKS_DECLINE === 0, JSON.stringify(dashC?.warnings));
    check('mentor C: C\'s active arrears = 3', mentorRow(dashC, '731523301003')?.activeArrears === 3, JSON.stringify(mentorRow(dashC, '731523301003')));
  }

  // ---------------------------------------------------------------------------
  console.log('\n9. Tamper resistance: the mentor identity cannot be widened');
  // ---------------------------------------------------------------------------
  {
    const tampered = data(
      (
        await http(
          'GET',
          `${DASH}?mentorId=${mentorBFaculty._id}&studentId=${studentF._id}&registerNumber=731523301006`,
          { token: mentorAToken }
        )
      ).body
    );
    check('a supplied mentorId/studentId cannot widen a mentor\'s scope', regs(tampered).join(',') === '731523301001,731523301004,731523301005,731523301008', JSON.stringify(regs(tampered)));
    check('every returned mentee is genuinely assigned to the caller', (tampered?.mentees || []).every((m: any) => ['731523301001', '731523301004', '731523301005', '731523301008'].includes(m.registerNumber)), JSON.stringify(regs(tampered)));

    // A mentor with no mentees still gets a well-formed, all-zero dashboard.
    const emptyUser: any = await User.create({
      username: 'mentor.empty',
      passwordHash: hash,
      role: 'FACULTY',
      email: 'mentor.empty@ksrce.test',
      fullName: 'Dr Empty Mentor',
      department: cse._id,
      isActive: true,
      mustChangePassword: false,
    });
    await Faculty.create({
      user: emptyUser._id,
      employeeId: 'FAC-MD9',
      designation: 'Assistant Professor',
      department: cse._id,
      isActive: true,
    });
    const emptyToken = await loginAs('mentor empty', 'mentor.empty', 'Mentor@123');
    const emptyDash = data((await http('GET', DASH, { token: emptyToken })).body);
    check('a mentor with no mentees gets a zeroed, well-formed dashboard', emptyDash?.totals?.mentees === 0 && (emptyDash?.mentees || []).length === 0 && emptyDash?.academic?.averageInternalPercentage === null && emptyDash?.warnings?.totalWarnings === 0, JSON.stringify({ t: emptyDash?.totals, a: emptyDash?.academic }));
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
