/**
 * INSTITUTION ANALYTICS (STEP 5) — full-stack runtime verification
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against a real local file
 * store, seeds genuine stored records (departments, mentors, assignments,
 * InternalMark rows, AcademicRecord arrear declarations, counselling records,
 * meetings, achievements, certificate documents and one mentor follow-up),
 * then exercises the new `/api/analytics` surface over HTTP as Admin,
 * Principal, HOD (own + foreign department), mentor (assigned mentees) and
 * student.
 *
 * THE SYSTEM UNDER TEST is the analytics surface: the nine-block overview, the
 * per-department rows with data-availability honesty, the filter set
 * (department / semester / date range / academic-year preset), the metric
 * definitions shipped with every payload, the clickable drill-down list
 * (search + pagination + per-page percentage enrichment) and the role scoping
 * (institution-wide / own department / assigned mentees / refused).
 *
 * Every number asserted below was produced by the running server from the
 * seeded records — no value is stubbed and no arithmetic is duplicated here
 * beyond the independent reconciliation against the stored rows.
 *
 * COVERAGE
 *   1.  Authentication + RBAC (anonymous, student, all staff roles)
 *   2.  Admin overview — all nine blocks reconcile with the stored records
 *   3.  Metric definitions / ranking note / privacy note / date note
 *   4.  Per-department rows + data-availability honesty (empty department)
 *   5.  Filters: department, semester, date range, academic-year preset
 *   6.  Validation: every bad parameter is a 4xx, never silently ignored
 *   7.  Principal — institution-wide and structurally read-only
 *   8.  HOD — own department only; a foreign department id is a 403
 *   9.  Mentor (FACULTY) — assigned mentees only
 *   10. Drill-down — every key reconciles with its overview block
 *   11. Drill-down — search, pagination, clamping, percentage enrichment
 *   12. Counselling narrative privacy + no mutation route anywhere
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/analytics.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('analytics');

const PORT = 5124;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'analytics-secret-do-not-use-in-prod';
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

/** An inclusive day offset from today, as YYYY-MM-DD. */
function dayOffset(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const {
    Faculty,
    Department,
    Batch,
    Student,
    User,
    MentorAssignment,
    InternalMark,
    AcademicRecord,
    CounsellingRecord,
    Meeting,
    Achievement,
    StudentDocument,
    EarlyWarningFollowUp,
  } = await import('../models/index.js');
  const { buildAlertKey } = await import('../modules/early-warning/early-warning.service.js');

  // ---- SEED (setup only; not part of the system under test) ----------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  // A third department with a HOD but deliberately NO students and NO records,
  // so the "unavailable, never a fabricated zero" rule is provable.
  const mech: any = await Department.create({ name: 'Mechanical', code: 'MECH' });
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

  const mentorAUser: any = await mkFacultyUser('mentor.analytics', 'Dr Priya Analytics', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-AN1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  // Mentor B: same department, assigned to nobody (scope probe).
  const mentorBUser: any = await mkFacultyUser('mentor.bystander', 'Dr Rahul Bystander', cse);
  await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-AN2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorCUser: any = await mkFacultyUser('mentor.ece.analytics', 'Dr Lakshmi ECE', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-AN3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkFacultyUser('hod.cse.analytics', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-AN1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkFacultyUser('hod.ece.analytics', 'Dr Nandha HOD', ece, 'HOD');
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-AN2',
    designation: 'Head of Department',
    department: ece._id,
    isActive: true,
  });
  const hodMechUser: any = await mkFacultyUser('hod.mech.analytics', 'Dr Mani HOD', mech, 'HOD');
  await Faculty.create({
    user: hodMechUser._id,
    employeeId: 'HOD-AN3',
    designation: 'Head of Department',
    department: mech._id,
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

  const studentA: any = await mkStudent('731523302001', 'Aruna K', cse, 'A');
  const studentB: any = await mkStudent('731523302002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731523302003', 'Chitra R', ece, 'A');
  const studentD: any = await mkStudent('731523302004', 'Divya M', cse, 'A');
  const studentE: any = await mkStudent('731523302005', 'Ezhil R', cse, 'B');

  // PRINCIPAL: provisioned directly (not via bootstrap) so the first-login
  // password-change gate is not in scope for this read-permission check.
  await User.create({
    username: 'principal.analytics',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.analytics@ksrce.test',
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
      assignedBy: adminUser?._id || mentorAFaculty._id,
    });
  await assign(studentA, mentorAFaculty, cse);
  await assign(studentC, mentorCFaculty, ece);
  await assign(studentD, mentorAFaculty, cse);
  await assign(studentE, mentorAFaculty, cse);
  // studentB deliberately has NO mentor.

  // ---- Stored marks (Step 1 input) ----------------------------------------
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
      updatedByName: 'Dr Priya Analytics',
    });

  // A — 2 HIGH declines (-24pp, -20pp).
  await mark(studentA, 3, 'CS101', 'Programming in C', 42, 30); // 84% -> 60% = -24pp
  await mark(studentA, 3, 'CS105', 'Engineering Maths', 50, 40); // 100% -> 80% = -20pp
  // D — MEDIUM decline (-10pp), LOW decline (-2pp), improvement (+2pp), missing IA2.
  await mark(studentD, 3, 'CS101', 'Programming in C', 40, 35); // 80% -> 70% = -10pp
  await mark(studentD, 3, 'CS102', 'Discrete Maths', 40, 39); // 80% -> 78% = -2pp
  await mark(studentD, 3, 'CS103', 'Digital Logic', 40, 41); // 80% -> 82% = +2pp
  await mark(studentD, 3, 'CS104', 'Physics', 40, null); // missing IA2 — never a zero
  // C — unchanged marks, but 3 active arrears.
  await mark(studentC, 2, 'EC201', 'Signals', 40, 40); // unchanged
  // E — clear marks, improvement only.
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
  // C: three ACTIVE arrears (semesters 2, 3, 4).
  await record(studentC, 2, [{ subjectCode: 'EC210', subjectName: 'Network Theory' }]);
  await record(studentC, 3, [{ subjectCode: 'EC220', subjectName: 'Control Systems' }]);
  await record(studentC, 4, [{ subjectCode: 'EC230', subjectName: 'VLSI Design' }]);
  // E: an arrear that has been CLEARED — never an active arrear or warning.
  await record(
    studentE,
    3,
    [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }],
    [{ subjectCode: 'CS160', clearedInSemester: 4 }]
  );
  await Student.findByIdAndUpdate(studentE._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS160', clearedInSemester: 4 }] },
  });

  // ---- Counselling + meeting (mentoring activity) -------------------------
  // The narrative strings below are HONEYPOTS: if any analytics payload ever
  // carries them, counselling privacy is broken.
  await CounsellingRecord.create({
    student: studentA._id,
    mentor: mentorAFaculty._id,
    sessionDate: dayOffset(-2),
    date: dayOffset(-2),
    categories: ['Academic Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-ALPHA',
    correctiveAction: 'CONFIDENTIAL-ACTION-ALPHA',
  } as any);
  await CounsellingRecord.create({
    student: studentA._id,
    mentor: mentorAFaculty._id,
    sessionDate: dayOffset(-1),
    date: dayOffset(-1),
    categories: ['Skill Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-BRAVO',
    correctiveAction: 'CONFIDENTIAL-ACTION-BRAVO',
  } as any);
  await CounsellingRecord.create({
    student: studentC._id,
    mentor: mentorCFaculty._id,
    sessionDate: dayOffset(-4),
    date: dayOffset(-4),
    categories: ['Career Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-CHARLIE',
    correctiveAction: 'CONFIDENTIAL-ACTION-CHARLIE',
  } as any);
  await Meeting.create({
    student: studentD._id,
    mentor: mentorAFaculty._id,
    meetingDate: dayOffset(-3),
    meetingTime: '10:30 AM',
    location: 'Cabin',
    attendanceStatus: 'PRESENT',
    meetingStatus: 'COMPLETED',
    challengesDiscussed: 'CONFIDENTIAL-MEETING-DELTA',
    correctiveAction: 'CONFIDENTIAL-MEETING-ACTION-DELTA',
  } as any);

  // ---- Achievements + certificate documents -------------------------------
  await Achievement.create({
    student: studentA._id,
    department: cse._id,
    registerNumber: studentA.registerNumber,
    title: 'Hackathon Winner',
    category: 'Hackathon',
    eventName: 'SIH',
    eventDate: dayOffset(-5),
    hackathonResult: 'Winner',
    verified: true,
    verificationStatus: 'Approved',
    verifiedAt: new Date(),
    points: 10,
    pointsAwarded: 10,
  } as any);
  await Achievement.create({
    student: studentB._id,
    department: cse._id,
    registerNumber: studentB.registerNumber,
    title: 'Poster Presentation',
    category: 'Symposium / Paper Presentation',
    eventName: 'Symposium',
    eventDate: dayOffset(-6),
    verified: false,
    verificationStatus: 'Pending',
    points: 5,
    pointsAwarded: 0,
  } as any);

  await StudentDocument.create({
    studentId: studentA._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'nptel.pdf',
    fileUrl: '/uploads/documents/nptel.pdf',
    title: 'NPTEL Certificate',
    category: 'NPTEL Certificate',
    fileType: 'application/pdf',
    fileSize: 1024,
    verificationStatus: 'Verified',
    uploadedAt: new Date(),
  } as any);
  await StudentDocument.create({
    studentId: studentC._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'sih.pdf',
    fileUrl: '/uploads/documents/sih.pdf',
    title: 'SIH Certificate',
    category: 'SIH Certificate',
    fileType: 'application/pdf',
    fileSize: 2048,
    verificationStatus: 'Pending',
    uploadedAt: new Date(),
  } as any);
  // The auto-generated student details form is NEVER a certificate.
  await StudentDocument.create({
    studentId: studentA._id,
    documentType: 'student_details_form',
    isPrimary: true,
    fileName: 'form.pdf',
    fileUrl: '/uploads/documents/form.pdf',
    title: 'Student Details Form',
    fileType: 'application/pdf',
    fileSize: 512,
    verificationStatus: 'Verified',
    uploadedAt: new Date(),
  } as any);

  // ---- One mentor follow-up (Step 2 state consumed by Step 5) -------------
  // OPEN on A's CS101 decline: still pending. RESOLVED on D's CS102 decline:
  // must NOT be counted as pending (the Step 2/3 rule: an alert defaults to
  // OPEN when no follow-up row exists, so every unresolved alert is pending).
  await EarlyWarningFollowUp.create({
    alertKey: buildAlertKey(String(studentA._id), 'MARKS_DECLINE', 'CS101', 'IA1-IA2'),
    student: studentA._id,
    warningType: 'MARKS_DECLINE',
    subjectCode: 'CS101',
    assessmentPeriod: 'IA1-IA2',
    status: 'OPEN',
    note: 'Discussed with the student.',
    updatedByName: 'Dr Priya Analytics',
  } as any);
  await EarlyWarningFollowUp.create({
    alertKey: buildAlertKey(String(studentD._id), 'MARKS_DECLINE', 'CS102', 'IA1-IA2'),
    student: studentD._id,
    warningType: 'MARKS_DECLINE',
    subjectCode: 'CS102',
    assessmentPeriod: 'IA1-IA2',
    status: 'RESOLVED',
    note: 'Improved in the re-test.',
    updatedByName: 'Dr Priya Analytics',
  } as any);

  console.log('\n=== Institution Analytics (Step 5): full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('admin', 'admin', 'Admin@12345');
  const principalToken = await loginAs('principal', 'principal.analytics', 'Mentor@123');
  const hodCseToken = await loginAs('HOD CSE', 'hod.cse.analytics', 'Mentor@123');
  const hodMechToken = await loginAs('HOD MECH', 'hod.mech.analytics', 'Mentor@123');
  const mentorAToken = await loginAs('mentor A', 'mentor.analytics', 'Mentor@123');
  const studentAToken = await loginAs('student A', '731523302001', 'Mentor@123');
  check('admin, Principal, 2 HODs, a mentor and a student all authenticate', true);

  const OVERVIEW = '/api/analytics/overview';
  const STUDENTS = '/api/analytics/students';

  // ---------------------------------------------------------------------------
  console.log('\n1. Authentication + RBAC (anonymous and student are refused)');
  // ---------------------------------------------------------------------------
  {
    const anon = await http('GET', OVERVIEW);
    check('anonymous GET /overview is 401', anon.status === 401, `status=${anon.status}`);
    const anonDetail = await http('GET', STUDENTS);
    check('anonymous GET /students is 401', anonDetail.status === 401, `status=${anonDetail.status}`);

    const student = await http('GET', OVERVIEW, { token: studentAToken });
    check('a STUDENT never reaches the aggregation code (403)', student.status === 403, `status=${student.status}`);
    const studentDetail = await http('GET', STUDENTS, { token: studentAToken });
    check('a STUDENT is refused the drill-down list too (403)', studentDetail.status === 403, `status=${studentDetail.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n2. Admin overview — all nine blocks reconcile with stored records');
  // ---------------------------------------------------------------------------
  let adminOverview: any = null;
  {
    const res = await http('GET', OVERVIEW, { token: adminToken });
    check('Admin GET /overview returns 200', res.status === 200, `status=${res.status} ${JSON.stringify(res.body)}`);
    const d = data(res.body);
    adminOverview = d;

    check('scope is institution-wide and read-only', d?.scope?.kind === 'INSTITUTION' && d?.scope?.readOnly === true, JSON.stringify(d?.scope));
    check('an Admin may open a student profile from a card', d?.scope?.canOpenStudentProfile === true);
    check('the institution-wide summary never ships a student list', d?.studentRows === undefined, Object.keys(d || {}).join(','));

    // students / faculty / coverage
    check('5 active students are in scope', d?.overview?.students?.totalStudents === 5, `got ${d?.overview?.students?.totalStudents}`);
    check('0 inactive students are reported separately', d?.overview?.students?.inactiveStudents === 0);
    check('2 departments hold students (CSE, ECE); the empty MECH has no student to cover', d?.overview?.students?.departmentsCovered === 2, `got ${d?.overview?.students?.departmentsCovered}`);
    check('6 faculty rows are counted (3 mentors + 3 HODs)', d?.overview?.faculty?.totalFaculty === 6, `got ${d?.overview?.faculty?.totalFaculty}`);
    check('2 distinct mentors hold assignments', d?.overview?.faculty?.distinctMentors === 2, `got ${d?.overview?.faculty?.distinctMentors}`);
    check('4 faculty hold no mentees', d?.overview?.faculty?.mentorsWithoutMentees === 4, `got ${d?.overview?.faculty?.mentorsWithoutMentees}`);
    check('4 assigned + 1 unassigned = 5, coverage 80%',
      d?.overview?.mentorCoverage?.assignedMentees === 4 &&
      d?.overview?.mentorCoverage?.unassignedStudents === 1 &&
      d?.overview?.mentorCoverage?.coveragePercent === 80,
      JSON.stringify(d?.overview?.mentorCoverage));

    // academic
    const academic = d?.overview?.academic;
    check('the academic block is available (marks exist)', academic?.available === true, academic?.unavailableReason || '');
    check('4 students have marks, 1 has none (B)', academic?.studentsWithMarks === 4 && academic?.studentsWithoutMarks === 1, `${academic?.studentsWithMarks}/${academic?.studentsWithoutMarks}`);
    check('8 distinct subject rows were analysed', academic?.subjectsAnalyzed === 8, `got ${academic?.subjectsAnalyzed}`);
    // 8 mark rows each carry IA1 + IA2 = 16 component slots; D/CS104's IA2 is
    // null, so 15 are genuinely recorded. Missing = 1 unrecorded IA2 + 8
    // unrecorded end-semester columns (endSem is null on every seeded row).
    // A missing component is counted as missing — never as a zero mark.
    check('15 components recorded, 9 genuinely unrecorded (1 IA2 + 8 end-sems)', academic?.recordedComponents === 15 && academic?.missingComponents === 9, `${academic?.recordedComponents}/${academic?.missingComponents}`);
    check('the internal average is a real computed percentage', typeof academic?.averageInternalPercentage === 'number' && academic.averageInternalPercentage > 0 && academic.averageInternalPercentage <= 100, String(academic?.averageInternalPercentage));
    check('2 improvers and 2 decliners are counted', academic?.studentsWithImprovement === 2 && academic?.studentsWithDecline === 2, `${academic?.studentsWithImprovement}/${academic?.studentsWithDecline}`);
    check('the IA1→IA2 direction tally matches the seeded rows (4 declined, 2 improved)',
      academic?.comparisons?.declined === 4 && academic?.comparisons?.improved === 2, JSON.stringify(academic?.comparisons));
    check('the semester trend carries real points', Array.isArray(academic?.trend) && academic.trend.length > 0, JSON.stringify(academic?.trend));
    // Contract shape: the UI renders these points directly, so the field names
    // are part of the surface. (The browser harness caught a `semester` vs
    // `semesterNumber` mismatch the length-only check above could not.)
    check('every trend point carries the real Step-1 shape (semesterNumber 1..8 + internalPercentage)',
      Array.isArray(academic?.trend) && academic.trend.length > 0 &&
      academic.trend.every((t: any) =>
        Number.isInteger(t?.semesterNumber) && t.semesterNumber >= 1 && t.semesterNumber <= 8 &&
        (t.internalPercentage === null || typeof t.internalPercentage === 'number')),
      JSON.stringify(academic?.trend));

    // arrears
    const arrears = d?.overview?.arrears;
    check('4 active arrears (A:1 + C:3), 1 cleared (E)', arrears?.activeArrears === 4 && arrears?.clearedArrears === 1, `${arrears?.activeArrears}/${arrears?.clearedArrears}`);
    check('2 students hold active arrears, 1 cleared one, 3 are clear',
      arrears?.studentsWithActiveArrears === 2 && arrears?.studentsWithClearedArrears === 1 && arrears?.studentsClearOfArrears === 3,
      `${arrears?.studentsWithActiveArrears}/${arrears?.studentsWithClearedArrears}/${arrears?.studentsClearOfArrears}`);
    check('5 stored academic records back the arrear rule', arrears?.academicRecords === 5, `got ${arrears?.academicRecords}`);
    check('the unfiltered arrear block is not semester-scoped', arrears?.semesterScoped === false);

    // warnings (Step 2 conditions only)
    const warnings = d?.overview?.warnings;
    check('4 marks-decline alerts across 2 students', warnings?.marksDecline?.alerts === 4 && warnings?.marksDecline?.studentsAffected === 2, `${warnings?.marksDecline?.alerts}/${warnings?.marksDecline?.studentsAffected}`);
    check('4 active-arrear alerts across 2 students', warnings?.activeArrear?.alerts === 4 && warnings?.activeArrear?.studentsAffected === 2, `${warnings?.activeArrear?.alerts}/${warnings?.activeArrear?.studentsAffected}`);
    check('8 warnings total, 3 students at risk', warnings?.totalWarnings === 8 && warnings?.studentsAtRisk === 3, `${warnings?.totalWarnings}/${warnings?.studentsAtRisk}`);
    check('severity bands are 5 HIGH / 1 MEDIUM / 2 LOW',
      warnings?.marksDecline?.bySeverity?.HIGH === 2 && warnings?.marksDecline?.bySeverity?.MEDIUM === 1 && warnings?.marksDecline?.bySeverity?.LOW === 1 &&
      warnings?.activeArrear?.bySeverity?.HIGH === 3 && warnings?.activeArrear?.bySeverity?.LOW === 1,
      JSON.stringify({ decline: warnings?.marksDecline?.bySeverity, arrear: warnings?.activeArrear?.bySeverity }));
    // Step 2/3 semantics (reused, not re-invented): an alert with no follow-up
    // row defaults to OPEN, so every unresolved alert counts as pending. One
    // seeded follow-up is RESOLVED (D/CS102 decline) and must be excluded:
    // 8 alerts - 1 resolved = 7 pending; 4 declines - 1 resolved = 3 pending.
    check('7 of 8 alerts are pending; the RESOLVED follow-up is excluded',
      warnings?.pendingFollowUps === 7 && warnings?.marksDecline?.pendingFollowUps === 3,
      `${warnings?.pendingFollowUps}/${warnings?.marksDecline?.pendingFollowUps}`);

    // counselling
    const counselling = d?.overview?.counselling;
    check('3 counselling records + 1 meeting = 4 sessions', counselling?.counsellingSessions === 3 && counselling?.meetings === 1 && counselling?.sessions === 4, JSON.stringify({ c: counselling?.counsellingSessions, m: counselling?.meetings }));
    check('3 students have sessions, 2 do not', counselling?.studentsWithSessions === 3 && counselling?.studentsWithoutSessions === 2, `${counselling?.studentsWithSessions}/${counselling?.studentsWithoutSessions}`);
    const categoryTotal = (counselling?.byCategory || []).reduce((sum: number, row: any) => sum + row.count, 0);
    check('the five recorded categories sum to the 3 counselling records', categoryTotal === 3, JSON.stringify(counselling?.byCategory));
    check('lastActivity is a real recorded day', typeof counselling?.lastActivity === 'string' && counselling.lastActivity.length === 10, String(counselling?.lastActivity));

    // achievements / certificates
    const achievements = d?.overview?.achievements;
    check('2 achievements: 1 verified, 1 pending, 2 students', achievements?.total === 2 && achievements?.verified === 1 && achievements?.pending === 1 && achievements?.studentsWith === 2, JSON.stringify(achievements));
    const certificates = d?.overview?.certificates;
    check('2 certificates counted; the student-details form is NOT one', certificates?.total === 2 && certificates?.studentsWith === 2, JSON.stringify(certificates));
    check('certificate split: 1 verified (A), 1 pending (C)', certificates?.verified === 1 && certificates?.pending === 1, JSON.stringify(certificates));
  }

  // ---------------------------------------------------------------------------
  console.log('\n3. Every payload ships its own definitions and honesty notes');
  // ---------------------------------------------------------------------------
  {
    const d = adminOverview;
    check('11 metric definitions ship with the payload', Array.isArray(d?.definitions) && d.definitions.length === 11, `got ${d?.definitions?.length}`);
    check('every definition carries a label and a plain-language definition',
      (d?.definitions || []).every((m: any) => typeof m?.label === 'string' && m.label.length > 0 && typeof m?.definition === 'string' && m.definition.length > 20));
    check('every definition states its unit and its drill keys', (d?.definitions || []).every((m: any) => ['count', 'percent', 'average', 'list'].includes(m?.unit) && Array.isArray(m?.drills)));
    check('the ranking note refuses a composite ranking', /No composite department ranking/i.test(d?.rankingNote || ''), d?.rankingNote);
    check('the privacy note promises no narratives', /never\s+included/i.test(d?.privacyNote || ''), d?.privacyNote);
    check('the date note explains current state is not date-filtered', /CURRENT STATE/i.test(d?.dateNote || ''), d?.dateNote);
    // The local store seeds 12 reference departments at bootstrap plus the 3
    // this suite creates, so the filter list honestly offers all 15 — every
    // department the caller may filter by, whether or not it holds students.
    const deptFilters: any[] = d?.filters?.available?.departments || [];
    check('filters list every reference department (15) including the seeded three',
      deptFilters.length === 15 && ['CSE', 'ECE', 'MECH'].every((code) => deptFilters.some((x) => x.code === code)),
      JSON.stringify({ count: deptFilters.length }));
    check('filters also report semesters, date bounds and academic years',
      Array.isArray(d?.filters?.available?.semesters) && d.filters.available.semesters.length > 0 &&
      typeof d?.filters?.available?.minDate === 'string' && Array.isArray(d?.filters?.available?.academicYears),
      JSON.stringify(d?.filters?.available));
    check('the academic-year preset is documented as July–June derived', d?.filters?.available?.academicYear?.convention === 'July-June');
    check('with no filters applied, every filter is null',
      d?.filters?.applied?.departmentId === null && d?.filters?.applied?.semester === null &&
      d?.filters?.applied?.from === null && d?.filters?.applied?.to === null && d?.filters?.applied?.academicYearApplied === null,
      JSON.stringify(d?.filters?.applied));
  }

  // ---------------------------------------------------------------------------
  console.log('\n4. Per-department rows + data-availability honesty');
  // ---------------------------------------------------------------------------
  {
    const d = adminOverview;
    const rows: any[] = d?.departments || [];
    // 3 seeded departments + 12 reference departments the bootstrap seeds =
    // 15 rows. Every department is listed with honest availability flags,
    // whether or not it holds students.
    check('every department is listed institution-wide (15 rows)', rows.length === 15, `${rows.length}`);
    const cseRow = rows.find((r) => r.code === 'CSE');
    const eceRow = rows.find((r) => r.code === 'ECE');
    const mechRow = rows.find((r) => r.code === 'MECH');
    check('the CSE row carries 4 students and its 3 faculty', cseRow?.studentCount === 4 && cseRow?.facultyCount === 3, JSON.stringify({ s: cseRow?.studentCount, f: cseRow?.facultyCount }));
    check('the ECE row carries 1 student and its 2 faculty', eceRow?.studentCount === 1 && eceRow?.facultyCount === 2, JSON.stringify({ s: eceRow?.studentCount, f: eceRow?.facultyCount }));
    check('shares of the scope are computed (80 / 20 / 0)', cseRow?.sharePercent === 80 && eceRow?.sharePercent === 20 && mechRow?.sharePercent === 0, JSON.stringify(rows.map((r) => r.sharePercent)));
    // DepartmentAnalytics spreads the nine overview blocks at the top level
    // (interface extends AnalyticsOverview) — there is no nested "overview".
    check('the CSE row reconciles with the overview (4 students, 5 warnings)',
      (cseRow as any)?.students?.totalStudents === 4 && (cseRow as any)?.warnings?.totalWarnings === 5,
      JSON.stringify({ s: (cseRow as any)?.students?.totalStudents, w: (cseRow as any)?.warnings?.totalWarnings }));

    check('the empty MECH department reports 0 students honestly', mechRow?.studentCount === 0, `got ${mechRow?.studentCount}`);
    check('MECH academic metrics are UNAVAILABLE, not a fabricated zero',
      mechRow?.dataAvailability?.marks === false && (mechRow as any)?.academic?.available === false &&
      (mechRow as any)?.academic?.averageInternalPercentage === null,
      JSON.stringify((mechRow as any)?.academic));
    check('MECH states WHY nothing could be measured', /No internal assessment marks/i.test((mechRow as any)?.academic?.unavailableReason || ''), (mechRow as any)?.academic?.unavailableReason);
    check('MECH counselling is unavailable with a reason, not zero-as-available',
      (mechRow as any)?.counselling?.available === false && /No counselling or meeting record/i.test((mechRow as any)?.counselling?.unavailableReason || ''),
      (mechRow as any)?.counselling?.unavailableReason);
    check('every department row carries its data-availability flags',
      rows.every((r) => r?.dataAvailability && typeof r.dataAvailability.marks === 'boolean' && typeof r.dataAvailability.counselling === 'boolean'));
  }

  // ---------------------------------------------------------------------------
  console.log('\n5. Filters: department, semester, date range, academic-year preset');
  // ---------------------------------------------------------------------------
  {
    // department
    const cseId = adminOverview?.filters?.available?.departments?.find((d: any) => d.code === 'CSE')?.id;
    const res = await http('GET', `${OVERVIEW}?departmentId=${cseId}`, { token: adminToken });
    const d = data(res.body);
    check('a department filter narrows the scope to CSE (4 students)', d?.overview?.students?.totalStudents === 4, `got ${d?.overview?.students?.totalStudents}`);
    check('only the CSE department row remains', d?.departments?.length === 1 && d?.departments?.[0]?.code === 'CSE', JSON.stringify(d?.departments?.map((r: any) => r.code)));
    check('the applied filter echoes the department name', d?.filters?.applied?.departmentId === cseId && d?.filters?.applied?.departmentName === 'Computer Science', JSON.stringify(d?.filters?.applied));

    // semester
    const sem = await http('GET', `${OVERVIEW}?semester=2`, { token: adminToken });
    const sd = data(sem.body);
    check('the semester filter narrows marks to semester 2 (C only)', sd?.overview?.academic?.studentsWithMarks === 1, `got ${sd?.overview?.academic?.studentsWithMarks}`);
    check('semester-2 arrears are only that semester (C/EC210)', sd?.overview?.arrears?.activeArrears === 1 && sd?.overview?.arrears?.studentsWithActiveArrears === 1, JSON.stringify(sd?.overview?.arrears));
    check('the arrear block marks itself semester-scoped', sd?.overview?.arrears?.semesterScoped === true);
    check('no marks decline is verifiable in semester 2 (unchanged marks)', sd?.overview?.warnings?.marksDecline?.alerts === 0, `got ${sd?.overview?.warnings?.marksDecline?.alerts}`);
    check('one semester-2 arrear warning remains', sd?.overview?.warnings?.totalWarnings === 1, `got ${sd?.overview?.warnings?.totalWarnings}`);

    // date range — everything recent stays
    const recent = await http('GET', `${OVERVIEW}?from=${dayOffset(-10)}&to=${dayOffset(1)}`, { token: adminToken });
    const rd = data(recent.body);
    check('a range covering all seeded days keeps every session', rd?.overview?.counselling?.sessions === 4, `got ${rd?.overview?.counselling?.sessions}`);

    // date range — a future window excludes every dated record honestly
    const future = await http('GET', `${OVERVIEW}?from=2099-01-01&to=2099-12-31`, { token: adminToken });
    const fd = data(future.body);
    check('a future range empties the session count', fd?.overview?.counselling?.sessions === 0, `got ${fd?.overview?.counselling?.sessions}`);
    check('the excluded records are REPORTED, not silently dropped',
      fd?.overview?.counselling?.inScopeRecords === 4 && fd?.overview?.counselling?.outOfRangeRecords === 4,
      JSON.stringify({ inScope: fd?.overview?.counselling?.inScopeRecords, out: fd?.overview?.counselling?.outOfRangeRecords }));

    // academic-year preset
    const year = await http('GET', `${OVERVIEW}?academicYear=2026-2027`, { token: adminToken });
    const yd = data(year.body);
    check('the academic-year preset applies the July–June window',
      yd?.filters?.applied?.academicYearApplied === '2026-2027' && yd?.filters?.applied?.from === '2026-07-01' && yd?.filters?.applied?.to === '2027-06-30',
      JSON.stringify(yd?.filters?.applied));
    check('every seeded October record is inside the 2026-2027 window', yd?.overview?.counselling?.sessions === 4, `got ${yd?.overview?.counselling?.sessions}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n6. Validation — a bad parameter is a 4xx, never silently ignored');
  // ---------------------------------------------------------------------------
  {
    const cases: Array<[string, string]> = [
      ['semester=abc', '?semester=abc'],
      ['semester=0', '?semester=0'],
      ['semester=9', '?semester=9'],
      ['from=not-a-date', '?from=not-a-date'],
      ['to=not-a-date', '?to=not-a-date'],
      ['from after to', `?from=${dayOffset(10)}&to=${dayOffset(-10)}`],
      ['academicYear in a bad format', '?academicYear=2026'],
      ['academicYear that is not a consecutive pair', '?academicYear=2026-2028'],
      ['academicYear combined with from/to', '?academicYear=2026-2027&from=2026-07-01'],
      ['a malformed departmentId', '?departmentId=not-an-id'],
    ];
    for (const [label, query] of cases) {
      const res = await http('GET', `${OVERVIEW}${query}`, { token: adminToken });
      check(`${label} -> 400`, res.status === 400, `status=${res.status} ${JSON.stringify(res.body)}`);
    }
    const unknownDept = await http('GET', `${OVERVIEW}?departmentId=0123456789abcdef01234567`, { token: adminToken });
    check('a well-formed but unknown department id -> 400 (never an empty success)', unknownDept.status === 400, `status=${unknownDept.status}`);

    const badMetric = await http('GET', `${STUDENTS}?metric=bogus`, { token: adminToken });
    check('an unknown drill key -> 400', badMetric.status === 400, `status=${badMetric.status}`);
    check('the 400 lists the accepted drill keys', /students/.test(String(badMetric.body?.message || badMetric.body?.error || '')), JSON.stringify(badMetric.body));
    const badPaging: Array<[string, string]> = [
      ['page=0', '?metric=students&page=0'],
      ['page=abc', '?metric=students&page=abc'],
      ['limit=0', '?metric=students&limit=0'],
      ['limit=101', '?metric=students&limit=101'],
      ['limit=abc', '?metric=students&limit=abc'],
    ];
    for (const [label, query] of badPaging) {
      const res = await http('GET', `${STUDENTS}${query}`, { token: adminToken });
      check(`${label} -> 400`, res.status === 400, `status=${res.status} ${JSON.stringify(res.body)}`);
    }
  }

  // ---------------------------------------------------------------------------
  console.log('\n7. Principal — institution-wide and structurally read-only');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', OVERVIEW, { token: principalToken });
    check('Principal GET /overview returns 200', res.status === 200, `status=${res.status}`);
    const d = data(res.body);
    check('the Principal scope is labelled institution-wide read-only', d?.scope?.kind === 'INSTITUTION' && d?.scope?.label === 'Institution-wide (read-only)', JSON.stringify(d?.scope));
    check('the Principal may NOT open a student profile from a card', d?.scope?.canOpenStudentProfile === false);
    check('the Principal sees the same students as the Admin (5)', d?.overview?.students?.totalStudents === 5, `got ${d?.overview?.students?.totalStudents}`);
    check('the same warnings reconcile (8 total, 3 at risk)', d?.overview?.warnings?.totalWarnings === 8 && d?.overview?.warnings?.studentsAtRisk === 3, JSON.stringify(d?.overview?.warnings?.totalWarnings));

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const r1 = await http(method, OVERVIEW, { token: principalToken, body: {} });
      const r2 = await http(method, STUDENTS, { token: principalToken, body: {} });
      check(`${method} on /overview and /students is refused (no mutation route exists)`, r1.status === 404 && r2.status === 404, `${r1.status}/${r2.status}`);
    }
    const detail = await http('GET', `${STUDENTS}?metric=students`, { token: principalToken });
    check('the Principal can read the drill-down list', detail.status === 200 && data(detail.body)?.total === 5, `status=${detail.status} total=${data(detail.body)?.total}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n8. HOD — own department only; a foreign department id is a 403');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', OVERVIEW, { token: hodCseToken });
    check('HOD CSE GET /overview returns 200', res.status === 200, `status=${res.status}`);
    const d = data(res.body);
    check('the HOD scope is their own department', d?.scope?.kind === 'DEPARTMENT' && d?.scope?.departmentName === 'Computer Science', JSON.stringify(d?.scope));
    check('the HOD sees only CSE students (4)', d?.overview?.students?.totalStudents === 4, `got ${d?.overview?.students?.totalStudents}`);
    check('the HOD sees only CSE warnings (5 total: 4 declines + 1 arrear)', d?.overview?.warnings?.totalWarnings === 5, `got ${d?.overview?.warnings?.totalWarnings}`);
    check('only one department row is listed for the HOD', d?.departments?.length === 1 && d?.departments?.[0]?.code === 'CSE', JSON.stringify(d?.departments?.map((r: any) => r.code)));

    const eceId = adminOverview?.filters?.available?.departments?.find((x: any) => x.code === 'ECE')?.id;
    const tamper = await http('GET', `${OVERVIEW}?departmentId=${eceId}`, { token: hodCseToken });
    check('filtering to a FOREIGN department is a 403, not an empty result', tamper.status === 403, `status=${tamper.status} ${JSON.stringify(tamper.body)}`);
    check('the 403 names the department boundary', /restricted to your own department/i.test(String(tamper.body?.message || '')), JSON.stringify(tamper.body));
    const detailTamper = await http('GET', `${STUDENTS}?metric=students&departmentId=${eceId}`, { token: hodCseToken });
    check('the drill-down refuses the same tamper (403)', detailTamper.status === 403, `status=${detailTamper.status}`);

    const mech = await http('GET', OVERVIEW, { token: hodMechToken });
    const md = data(mech.body);
    check('the empty-department HOD gets an honest, unavailable overview (200)', mech.status === 200 && md?.overview?.students?.totalStudents === 0, `status=${mech.status} students=${md?.overview?.students?.totalStudents}`);
    check('mentor coverage is UNAVAILABLE for them, never 0%', md?.overview?.mentorCoverage?.available === false && md?.overview?.mentorCoverage?.coveragePercent === null, JSON.stringify(md?.overview?.mentorCoverage));
  }

  // ---------------------------------------------------------------------------
  console.log('\n9. Mentor (FACULTY) — assigned mentees only');
  // ---------------------------------------------------------------------------
  {
    const res = await http('GET', OVERVIEW, { token: mentorAToken });
    check('mentor A GET /overview returns 200', res.status === 200, `status=${res.status}`);
    const d = data(res.body);
    check('the mentor scope is their assigned mentees', d?.scope?.kind === 'MENTEES' && d?.scope?.readOnly === true, JSON.stringify(d?.scope));
    check('mentor A sees exactly their 3 mentees (A, D, E)', d?.overview?.students?.totalStudents === 3, `got ${d?.overview?.students?.totalStudents}`);
    check('their warnings exclude every other mentee (4 declines + 1 arrear = 5)', d?.overview?.warnings?.totalWarnings === 5, `got ${d?.overview?.warnings?.totalWarnings}`);
    check('their mentoring activity is only their own sessions (3)', d?.overview?.counselling?.sessions === 3, `got ${d?.overview?.counselling?.sessions}`);
    check('coverage for their roster is 100%', d?.overview?.mentorCoverage?.coveragePercent === 100, `got ${d?.overview?.mentorCoverage?.coveragePercent}`);

    const detail = await http('GET', `${STUDENTS}?metric=students`, { token: mentorAToken });
    const rows = data(detail.body)?.students || [];
    const regs = rows.map((r: any) => r.registerNumber).sort();
    check('the mentor drill-down lists exactly their mentee register numbers',
      JSON.stringify(regs) === JSON.stringify(['731523302001', '731523302004', '731523302005']), JSON.stringify(regs));
  }

  // ---------------------------------------------------------------------------
  console.log('\n10. Drill-down — every key reconciles with its overview block');
  // ---------------------------------------------------------------------------
  {
    const drill = async (metric: string, extra = '') => {
      const res = await http('GET', `${STUDENTS}?metric=${metric}${extra}`, { token: adminToken });
      check(`drill "${metric}" returns 200`, res.status === 200, `status=${res.status} ${JSON.stringify(res.body)}`);
      return data(res.body);
    };

    const students = await drill('students');
    check('the students drill lists all 5 and ships its title + definition',
      students?.total === 5 && typeof students?.drill?.title === 'string' && students.drill.title.length > 0 && typeof students?.drill?.definition === 'string',
      JSON.stringify({ total: students?.total, drill: students?.drill }));

    const unassigned = await drill('unassigned');
    check('unassigned total == the overview coverage block (1)', unassigned?.total === 1 && unassigned?.students?.[0]?.registerNumber === '731523302002', JSON.stringify({ total: unassigned?.total }));

    const arrears = await drill('active-arrears');
    check('active-arrears total == studentsWithActiveArrears (2)', arrears?.total === 2, `got ${arrears?.total}`);
    check('rows are sorted by arrear count (C with 3 before A with 1)',
      arrears?.students?.[0]?.registerNumber === '731523302003' && arrears?.students?.[0]?.activeArrears === 3 &&
      arrears?.students?.[1]?.registerNumber === '731523302001' && arrears?.students?.[1]?.activeArrears === 1,
      JSON.stringify(arrears?.students?.map((r: any) => [r.registerNumber, r.activeArrears])));

    const decline = await drill('marks-decline');
    check('marks-decline total == studentsAffected (2)', decline?.total === 2, `got ${decline?.total}`);
    check('rows carry the per-student decline count (A:2, D:2)',
      decline?.students?.every((r: any) => r.marksDecline === 2), JSON.stringify(decline?.students?.map((r: any) => r.marksDecline)));

    const noMarks = await drill('no-marks');
    check('no-marks total == studentsWithoutMarks (1, and it is missing data not a zero)', noMarks?.total === 1 && noMarks?.students?.[0]?.hasMarks === false, JSON.stringify({ total: noMarks?.total }));

    const counselling = await drill('counselling');
    check('counselling total == studentsWithSessions (3)', counselling?.total === 3, `got ${counselling?.total}`);
    const noCounselling = await drill('no-counselling');
    check('no-counselling total == studentsWithoutSessions (2)', noCounselling?.total === 2, `got ${noCounselling?.total}`);

    const achievements = await drill('achievements');
    check('the achievements drill lists only students with a VERIFIED record (A only)', achievements?.total === 1 && achievements?.students?.[0]?.registerNumber === '731523302001', JSON.stringify({ total: achievements?.total }));
    check('rows carry the real per-student achievement/certificate counts',
      achievements?.students?.[0]?.verifiedAchievements === 1 && achievements?.students?.[0]?.verifiedCertificates === 1,
      JSON.stringify(achievements?.students?.[0]));
  }

  // ---------------------------------------------------------------------------
  console.log('\n11. Drill-down — search, pagination, clamping, enrichment');
  // ---------------------------------------------------------------------------
  {
    const search = await http('GET', `${STUDENTS}?metric=students&q=731523302002`, { token: adminToken });
    check('search by register number narrows to 1 row', data(search.body)?.total === 1 && data(search.body)?.students?.[0]?.fullName === 'Bharath S', JSON.stringify(data(search.body)?.total));
    const byName = await http('GET', `${STUDENTS}?metric=students&q=aruna`, { token: adminToken });
    check('search by name is case-insensitive and partial', data(byName.body)?.total === 1 && data(byName.body)?.students?.[0]?.registerNumber === '731523302001', JSON.stringify(data(byName.body)?.total));
    const empty = await http('GET', `${STUDENTS}?metric=students&q=nobody-here`, { token: adminToken });
    check('an unmatched search is an honest empty list, not an error', empty.status === 200 && data(empty.body)?.total === 0 && Array.isArray(data(empty.body)?.students) && data(empty.body).students.length === 0, JSON.stringify(data(empty.body)));

    const p1 = await http('GET', `${STUDENTS}?metric=students&limit=2&page=1`, { token: adminToken });
    const d1 = data(p1.body);
    check('pagination reports honest totals (5 total, 3 pages, hasMore)',
      d1?.total === 5 && d1?.pages === 3 && d1?.page === 1 && d1?.hasMore === true && d1?.students?.length === 2,
      JSON.stringify({ total: d1?.total, pages: d1?.pages, page: d1?.page, len: d1?.students?.length }));
    const p3 = await http('GET', `${STUDENTS}?metric=students&limit=2&page=3`, { token: adminToken });
    check('the last page holds the remaining row and hasMore=false', data(p3.body)?.students?.length === 1 && data(p3.body)?.hasMore === false, JSON.stringify(data(p3.body)?.students?.length));
    const p99 = await http('GET', `${STUDENTS}?metric=students&limit=2&page=99`, { token: adminToken });
    check('an out-of-range page is clamped to the last page, never stranded empty', data(p99.body)?.page === 3 && data(p99.body)?.students?.length === 1, JSON.stringify({ page: data(p99.body)?.page, len: data(p99.body)?.students?.length }));

    const aruna = (await http('GET', `${STUDENTS}?metric=students&q=731523302001`, { token: adminToken }));
    const a = data(aruna.body)?.students?.[0];
    check('rows carry real identity + context (name, department, batch, mentor)',
      a?.fullName === 'Aruna K' && a?.departmentName === 'Computer Science' && a?.batchName === '2023-2027' && a?.mentorName === 'Dr Priya Analytics',
      JSON.stringify({ name: a?.fullName, dept: a?.departmentName, batch: a?.batchName, mentor: a?.mentorName }));
    check('the visible page is enriched with the internal percentage (A: 81%)', a?.internalPercentage === 81, `got ${a?.internalPercentage}`);
    check('an end-sem average stays null when no end-sem mark exists', a?.endSemPercentage === null, `got ${a?.endSemPercentage}`);
    const bRes = await http('GET', `${STUDENTS}?metric=students&q=731523302002`, { token: adminToken });
    const b = data(bRes.body)?.students?.[0];
    check('a student with no marks gets null percentages, never a fabricated 0', b?.internalPercentage === null && b?.endSemPercentage === null, JSON.stringify({ i: b?.internalPercentage, e: b?.endSemPercentage }));

    const filtered = await http('GET', `${STUDENTS}?metric=students&semester=2`, { token: adminToken });
    check('the drill-down honours the semester filter (only C has semester-2 marks)',
      data(filtered.body)?.total === 5 && data(filtered.body)?.students?.find((r: any) => r.registerNumber === '731523302003')?.internalPercentage !== null,
      JSON.stringify(data(filtered.body)?.students?.map((r: any) => [r.registerNumber, r.internalPercentage])));

    check('the drill response carries the privacy note too', typeof data(p1.body)?.privacyNote === 'string' && data(p1.body).privacyNote.length > 0);
    const all = await http('GET', `${STUDENTS}?metric=students&limit=100`, { token: adminToken });
    const allRows = data(all.body)?.students || [];
    check('the full list is exactly the 5 seeded students, each once',
      allRows.length === 5 && new Set(allRows.map((r: any) => r.id)).size === 5,
      JSON.stringify(allRows.map((r: any) => r.registerNumber)));
  }

  // ---------------------------------------------------------------------------
  console.log('\n12. Counselling narrative privacy + read-only guarantee');
  // ---------------------------------------------------------------------------
  {
    const overviewRaw = await http('GET', OVERVIEW, { token: adminToken });
    const overviewText = JSON.stringify(overviewRaw.body);
    check('no counselling narrative leaks into the institution overview', !/CONFIDENTIAL/.test(overviewText), overviewText.match(/CONFIDENTIAL-[A-Z-]+/g)?.join(', ') || '');
    const detailRaw = await http('GET', `${STUDENTS}?metric=students&limit=100`, { token: adminToken });
    const detailText = JSON.stringify(detailRaw.body);
    check('no counselling narrative leaks into the drill-down list', !/CONFIDENTIAL/.test(detailText), detailText.match(/CONFIDENTIAL-[A-Z-]+/g)?.join(', ') || '');
    const hodRaw = await http('GET', OVERVIEW, { token: hodCseToken });
    check('no counselling narrative leaks into the HOD view either', !/CONFIDENTIAL/.test(JSON.stringify(hodRaw.body)));

    // Reading analytics must never mutate the underlying records.
    const before = JSON.stringify(data((await http('GET', OVERVIEW, { token: adminToken })).body)?.overview);
    await http('GET', OVERVIEW, { token: adminToken });
    await http('GET', `${STUDENTS}?metric=active-arrears`, { token: adminToken });
    const after = JSON.stringify(data((await http('GET', OVERVIEW, { token: adminToken })).body)?.overview);
    check('reading the analytics twice never mutates a single number', before === after);
  }

  // ---- RESULT --------------------------------------------------------------
  console.log('\n=== SUMMARY ===');
  console.log(`  passed: ${pass}`);
  console.log(`  failed: ${fail}`);
  if (failures.length) {
    console.log('\n  FAILED REQUIREMENTS:');
    for (const f of failures) console.log(`   - ${f}`);
  }
  console.log(`  store: ${store.dataDir}`);
  process.exit(fail === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('FATAL:', error);
  process.exit(1);
});
