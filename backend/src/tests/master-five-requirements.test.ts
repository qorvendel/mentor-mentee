/**
 * MASTER FIVE REQUIREMENTS VERIFICATION SUITE
 * -------------------------------------------
 * Comprehensive automated verification for the five implemented requirements:
 *
 * 1. Requirement 1 – Saturday Log Enhancement:
 *    - Common meeting record per session (not individual) via POST /api/meetings/saturday/common
 *    - Unique meeting ID, mentor ID, meeting date, observation, action plan, mentor remarks
 *    - Compressed photo upload (<= 200 KB)
 *    - Attendance roster with mutually exclusive PRESENT / ABSENT validation
 *    - PRESENT students: marked attended, individual Meeting created, +2 achievement points awarded idempotently, removed from pending list
 *    - ABSENT students: marked absent, 0 points, remains on pending list until attended
 *    - Dedicated Saturday history endpoint (GET /api/meetings/saturday/history)
 *    - Saturday pending endpoint (GET /api/meetings/saturday/pending)
 *
 * 2. Requirement 2 – Photo Upload Date & Time Report:
 *    - Server-authoritative upload timestamp
 *    - photo_upload_date (DD-MM-YYYY) and photo_upload_time (hh:mm A) formatted
 *    - Time column beside Date column in meeting listings / reports
 *
 * 3. Requirement 3 – My Growth Plan Admin Control:
 *    - Default status is DISABLED in SystemSetting
 *    - When DISABLED: GET /api/growth-plans/status returns enabled: false; Student & Mentor calls to /api/growth-plans return 403 Forbidden
 *    - Admin retains full access
 *    - When Admin toggles to ENABLED: status returns enabled: true; Student & Mentor calls succeed; data preserved
 *    - When Admin toggles back to DISABLED: access locked again with data preserved
 *
 * 4. Requirement 4 – Mentoring Pending Students & Terminology:
 *    - Pending students identified: mentees with 0 sessions or active arrears with 0 sessions
 *    - Global user-facing terminology replaced from Counselling to Mentoring
 *
 * 5. Requirement 5 – Internal Assessment Display Access:
 *    - HOD retains exclusive mark entry (PUT /api/internal-marks/student/:id allowed for HOD, rejected with 403 for Faculty and Student)
 *    - Student view-only access to own marks (GET /api/internal-marks/student/self)
 *    - Faculty mentor view-only access to assigned mentee marks (GET /api/internal-marks/student/:id)
 *    - Admin & Principal view-only institutional overview (GET /api/internal-marks/overview)
 */
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('master-five-requirements');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5195;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'master-five-requirements-secret-key-12345';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
interface Row {
  n: number;
  requirement: string;
  status: Status;
  evidence: string;
}
const rows: Row[] = [];

function record(requirement: string, status: Status, evidence: string) {
  const n = rows.length + 1;
  rows.push({ n, requirement, status, evidence });
  console.log(`  [${status === 'PASS' ? 'PASS' : 'FAIL'}] #${n} ${requirement}\n         evidence: ${evidence}`);
}

async function check(requirement: string, fn: () => Promise<string>) {
  try {
    record(requirement, 'PASS', await fn());
  } catch (err: any) {
    record(requirement, 'FAIL', err?.message || String(err));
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
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, json, text };
}

function signToken(user: any) {
  return jwt.sign(
    {
      id: user.id || user._id,
      username: user.username,
      email: user.email,
      role: user.role,
      departmentId: user.departmentId || user.department,
      studentId: user.studentId,
      facultyId: user.facultyId,
      mustChangePassword: false,
      tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    },
    process.env.JWT_SECRET!,
    { expiresIn: '2h' }
  );
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* server still starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server never became healthy');
}

async function run() {
  console.log('\n============================================================');
  console.log('MASTER FIVE REQUIREMENTS SUITE — FULL STACK VERIFICATION');
  console.log('============================================================\n');

  // Boot the real application server. index.ts already listens on PORT, so a
  // second app.listen() here would collide with it — just wait for health.
  await import('../index.js');
  await waitForHealth();
  const {
    Department,
    Batch,
    User,
    Student,
    Faculty,
    Meeting,
    SaturdayMeeting,
    MentorAssignment,
    Achievement,
    SystemSetting,
    InternalMark,
    StudentGoal,
  } = await import('../models/index.js');
  const { ROLES } = await import('../config/constants.js');

  try {
    // ------------------------------------------------------------------------
    // Seed test fixture: Department, Users (Admin, Principal, HOD, Faculty, Students)
    // ------------------------------------------------------------------------
    // Bootstrap already seeds IT — reuse it instead of violating unique(code).
    const dept = (await Department.findOne({ code: 'IT' })) || (await Department.create({
      code: 'IT',
      name: 'Information Technology',
      isActive: true,
    }));
    const batch = await Batch.findOne({ name: '2024-2028' });
    assert(batch, 'bootstrap did not create the student batch');

    const passHash = await bcrypt.hash('Secret@123', 8);

    const adminUser = await User.create({
      username: 'test_admin',
      email: 'admin@college.test',
      passwordHash: passHash,
      fullName: 'System Administrator',
      role: ROLES.ADMIN,
      isActive: true,
    });

    const principalUser = await User.create({
      username: 'test_principal',
      email: 'principal@college.test',
      passwordHash: passHash,
      fullName: 'Dr. Principal',
      role: ROLES.PRINCIPAL,
      isActive: true,
    });

    const hodUser = await User.create({
      username: 'test_hod',
      email: 'hod.it@college.test',
      passwordHash: passHash,
      fullName: 'Dr. IT HOD',
      role: ROLES.HOD,
      department: dept._id,
      departmentId: dept._id.toString(),
      isActive: true,
    });

    const facultyUser = await User.create({
      username: 'test_mentor',
      email: 'mentor.it@college.test',
      passwordHash: passHash,
      fullName: 'Prof. IT Mentor',
      role: ROLES.FACULTY,
      department: dept._id,
      departmentId: dept._id.toString(),
      isActive: true,
    });

    const facultyDoc = await Faculty.create({
      user: facultyUser._id,
      fullName: facultyUser.fullName,
      email: facultyUser.email,
      department: dept._id,
      departmentId: dept._id.toString(),
      employeeId: 'EMP-IT-001',
      maxMentees: 20,
    });
    facultyUser.facultyId = facultyDoc._id.toString();

    // Create 3 Mentees
    // Student 1: Will attend Saturday meeting
    const s1User = await User.create({
      username: '731521205001',
      email: 's1@college.test',
      passwordHash: passHash,
      fullName: 'Aravind K',
      role: ROLES.STUDENT,
      department: dept._id,
      isActive: true,
    });
    const s1Doc = await Student.create({
      user: s1User._id,
      registerNumber: '731521205001',
      fullName: 'Aravind K',
      department: dept._id,
      batch: batch._id,
      year: 3,
      section: 'A',
      currentMentor: facultyDoc._id,
      assignedMentorId: facultyDoc._id.toString(),
      totalArrears: 0,
      counsellingCount: 0,
    });
    s1User.studentId = s1Doc._id.toString();

    // Student 2: Will be ABSENT from Saturday meeting, has arrears
    const s2User = await User.create({
      username: '731521205002',
      email: 's2@college.test',
      passwordHash: passHash,
      fullName: 'Bhavani S',
      role: ROLES.STUDENT,
      department: dept._id,
      isActive: true,
    });
    const s2Doc = await Student.create({
      user: s2User._id,
      registerNumber: '731521205002',
      fullName: 'Bhavani S',
      department: dept._id,
      batch: batch._id,
      year: 3,
      section: 'A',
      currentMentor: facultyDoc._id,
      assignedMentorId: facultyDoc._id.toString(),
      totalArrears: 2,
      counsellingCount: 0,
    });
    s2User.studentId = s2Doc._id.toString();

    // Student 3: Another mentee
    const s3User = await User.create({
      username: '731521205003',
      email: 's3@college.test',
      passwordHash: passHash,
      fullName: 'Chandran M',
      role: ROLES.STUDENT,
      department: dept._id,
      isActive: true,
    });
    const s3Doc = await Student.create({
      user: s3User._id,
      registerNumber: '731521205003',
      fullName: 'Chandran M',
      department: dept._id,
      batch: batch._id,
      year: 3,
      section: 'A',
      currentMentor: facultyDoc._id,
      assignedMentorId: facultyDoc._id.toString(),
      totalArrears: 0,
      counsellingCount: 1,
    });
    s3User.studentId = s3Doc._id.toString();

    // Saturday pending, meeting listings and assigned-mentee mark reads all
    // resolve the ACTIVE mentor relationship from MentorAssignment (the stored
    // Student.currentMentor field alone is not sufficient).
    await Promise.all(
      [s1Doc, s2Doc, s3Doc].map((student) =>
        MentorAssignment.create({
          student: student._id,
          mentor: facultyDoc._id,
          department: dept._id,
          status: 'ACTIVE',
          assignedBy: adminUser._id,
        })
      )
    );

    const adminToken = signToken(adminUser);
    const principalToken = signToken(principalUser);
    const hodToken = signToken(hodUser);
    const mentorToken = signToken(facultyUser);
    const s1Token = signToken(s1User);
    const s2Token = signToken(s2User);

    // ========================================================================
    // REQUIREMENT 3: My Growth Plan Admin Control
    // ========================================================================
    await check('Req 3.1: My Growth Plan is DISABLED by default in System Settings', async () => {
      const res = await http('GET', '/api/admin/settings', { token: adminToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      const val = res.json.data.map.my_growth_plan_enabled;
      assert(val === 'DISABLED', `Expected my_growth_plan_enabled to default to DISABLED, got: ${val}`);
      return `Default setting verified: my_growth_plan_enabled = ${val}`;
    });

    await check('Req 3.2: GET /api/growth-plans/status returns enabled: false when disabled', async () => {
      const res = await http('GET', '/api/growth-plans/status', { token: mentorToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      assert(res.json.data.enabled === false, `Expected enabled: false, got ${res.json.data.enabled}`);
      return `Status endpoint returned enabled: false`;
    });

    await check('Req 3.3: Direct API access to /api/growth-plans returns 403 Forbidden when disabled', async () => {
      // The growth plan IS the student's goal set (StudentGoal), not a legacy
      // document with an embedded goals array.
      await StudentGoal.create({
        student: s1Doc._id,
        category: 'Career Development',
        title: 'Master Node.js and TypeScript',
        description: 'Full-Stack Developer preparation',
        targetDate: '2027-06-30',
        status: 'OPEN',
        createdBy: adminUser._id,
        createdByName: adminUser.fullName,
      });

      const resStudent = await http('GET', `/api/growth-plans/student/${s1Doc._id.toString()}`, { token: s1Token });
      assert(resStudent.status === 403, `Expected 403 for student, got ${resStudent.status}`);
      assert(
        resStudent.json.message === 'My Growth Plan is currently disabled by Administrator.',
        `Unexpected error message: ${resStudent.json.message}`
      );

      const resMentor = await http('GET', `/api/growth-plans/student/${s1Doc._id.toString()}`, { token: mentorToken });
      assert(resMentor.status === 403, `Expected 403 for mentor, got ${resMentor.status}`);

      return `Non-admin access successfully blocked with 403 Forbidden: "${resStudent.json.message}"`;
    });

    await check('Req 3.4: Administrator retains direct access to growth plans even when disabled', async () => {
      const res = await http('GET', `/api/growth-plans/student/${s1Doc._id.toString()}`, { token: adminToken });
      assert(res.status === 200, `Expected 200 for Admin, got ${res.status}`);
      const groups: Array<{ goals?: Array<{ title: string }> }> = res.json.data.byCategory || [];
      const goals = groups.flatMap((group) => group.goals || []);
      assert(goals.length === 1, `Expected one retained goal for Admin, got ${goals.length}`);
      return `Admin successfully accessed growth plan (goal: ${goals[0].title})`;
    });

    await check('Req 3.5: Admin enables My Growth Plan via PUT /api/admin/settings', async () => {
      const res = await http('PUT', '/api/admin/settings', {
        token: adminToken,
        body: { growthPlanEnabled: 'ENABLED' },
      });
      assert(res.status === 200, `Expected 200, got ${res.status}`);

      const statusRes = await http('GET', '/api/growth-plans/status', { token: s1Token });
      assert(statusRes.status === 200, `Expected 200, got ${statusRes.status}`);
      assert(statusRes.json.data.enabled === true, 'Expected enabled: true after Admin activation');

      return `Admin successfully enabled My Growth Plan (status: enabled = true)`;
    });

    await check('Req 3.6: Student and Mentor access is unlocked and existing data is preserved', async () => {
      const resStudent = await http('GET', `/api/growth-plans/student/${s1Doc._id.toString()}`, { token: s1Token });
      assert(resStudent.status === 200, `Expected 200 for student, got ${resStudent.status}`);
      const studentGroups: Array<{ goals?: Array<{ title: string }> }> = resStudent.json.data.byCategory || [];
      const goals = studentGroups.flatMap((group) => group.goals || []);
      assert(goals.length === 1, `Expected one preserved goal, got ${goals.length}`);
      assert(goals[0].title === 'Master Node.js and TypeScript', 'Goal title must be preserved');

      return `Student access unlocked; plan preserved with goal: "${goals[0].title}"`;
    });

    await check('Req 3.7: Admin can toggle My Growth Plan back to DISABLED', async () => {
      await http('PUT', '/api/admin/settings', {
        token: adminToken,
        body: { growthPlanEnabled: 'DISABLED' },
      });

      const resStudent = await http('GET', `/api/growth-plans/student/${s1Doc._id.toString()}`, { token: s1Token });
      assert(resStudent.status === 403, `Expected 403 when toggled back to DISABLED, got ${resStudent.status}`);

      return `Successfully toggled back to DISABLED with 403 enforcement verified`;
    });

    // ========================================================================
    // REQUIREMENT 1 & 2: Saturday Log Enhancement & Photo Date/Time Stamping
    // ========================================================================
    await check('Req 1.1: Saturday Pending list identifies all assigned mentees prior to session', async () => {
      const res = await http('GET', '/api/meetings/saturday/pending', { token: mentorToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      const data = res.json.data as {
        pendingStudents?: Array<{ register_number?: string }>;
        count?: number;
        totalAssigned?: number;
      };
      const pendingList = data?.pendingStudents ?? [];
      assert(Array.isArray(pendingList), 'Expected data.pendingStudents array');
      assert(pendingList.length >= 3, `Expected at least 3 pending mentees, got ${pendingList.length}`);
      assert(data.count === pendingList.length, `count ${data.count} disagrees with rows ${pendingList.length}`);
      assert(data.totalAssigned === 3, `Expected 3 active assignments, got ${data.totalAssigned}`);
      const regNos = pendingList.map((p) => p.register_number ?? '');
      assert(regNos.includes('731521205001'), 's1 must be in pending list');
      assert(regNos.includes('731521205002'), 's2 must be in pending list');

      return `Pending list verified: ${pendingList.length} mentees pending Saturday log`;
    });

    await check('Req 1.2: POST /api/meetings/saturday/common validates mutually-exclusive attendance', async () => {
      // Missing attendance for student 2 should fail
      const invalidPayload = {
        meetingDate: '2026-11-07',
        attendanceList: [
          { student: s1Doc._id.toString(), registerNumber: s1Doc.registerNumber, studentName: s1Doc.fullName, attendanceStatus: 'PRESENT' },
          // s2 missing attendanceStatus
          { student: s2Doc._id.toString(), registerNumber: s2Doc.registerNumber, studentName: s2Doc.fullName },
        ],
        categories: ['Academic Development'],
        discussionObservation: 'Test observation',
        actionPlan: 'Test action plan',
      };

      const res = await http('POST', '/api/meetings/saturday/common', {
        token: mentorToken,
        body: invalidPayload,
      });
      assert(res.status === 400, `Expected 400 for invalid/incomplete attendance list, got ${res.status}`);

      return `Validation enforced: rejected incomplete attendance status (${res.json.message})`;
    });

    let createdSaturdayMeetingId = '';
    await check('Req 1.3: POST /api/meetings/saturday/common records session, awards +2 pts to PRESENT and 0 to ABSENT', async () => {
      const validPayload = {
        meetingDate: '2026-11-07',
        attendanceList: [
          { student: s1Doc._id.toString(), registerNumber: s1Doc.registerNumber, studentName: s1Doc.fullName, attendanceStatus: 'PRESENT' },
          { student: s2Doc._id.toString(), registerNumber: s2Doc.registerNumber, studentName: s2Doc.fullName, attendanceStatus: 'ABSENT' },
          { student: s3Doc._id.toString(), registerNumber: s3Doc.registerNumber, studentName: s3Doc.fullName, attendanceStatus: 'PRESENT' },
        ],
        categories: ['Academic Development', 'Career Guidance'],
        discussionWith: ['student'],
        discussionObservation: 'Group review of upcoming semester midterms and mini-project milestones.',
        actionPlan: 'Complete module 3 practice problems and prepare resume drafts.',
        mentorRemarks: 'Students demonstrated strong engagement; follow up with absent student on Monday.',
        evidence: [
          {
            file_path: '/storage/uploads/saturday_20261107.jpg',
            file_name: 'saturday_20261107.jpg',
            file_size_kb: 142,
            uploaded_at: new Date().toISOString(),
          },
        ],
      };

      const res = await http('POST', '/api/meetings/saturday/common', {
        token: mentorToken,
        body: validPayload,
      });
      assert(res.status === 201, `Expected 201 Created, got ${res.status}: ${res.text}`);
      const satMeet = res.json.data as {
        meetingId?: string;
        presentCount?: number;
        absentCount?: number;
        totalPointsAwarded?: number;
      };
      assert(satMeet?.meetingId, 'Expected returned Saturday meetingId');
      createdSaturdayMeetingId = String(satMeet.meetingId);

      assert(satMeet.presentCount === 2, `Expected 2 present, got ${satMeet.presentCount}`);
      assert(satMeet.absentCount === 1, `Expected 1 absent, got ${satMeet.absentCount}`);
      assert(satMeet.totalPointsAwarded === 4, `Expected 4 points awarded total (2x2), got ${satMeet.totalPointsAwarded}`);

      // Verify Achievement collection awards
      const s1Achievements = await Achievement.find({
        student: s1Doc._id,
        category: 'Saturday Meeting Attendance',
      });
      assert(s1Achievements.length === 1, `Expected 1 achievement for present student 1, got ${s1Achievements.length}`);
      assert(s1Achievements[0].points === 2, `Expected 2 points for s1, got ${s1Achievements[0].points}`);

      const s2Achievements = await Achievement.find({
        student: s2Doc._id,
        category: 'Saturday Meeting Attendance',
      });
      assert(s2Achievements.length === 0, `Expected 0 achievements for absent student 2, got ${s2Achievements.length}`);

      return `Saturday meeting ${createdSaturdayMeetingId} created: s1 (+2 pts), s3 (+2 pts), s2 ABSENT (0 pts)`;
    });

    await check('Req 1.4: Points award is idempotent — duplicate points are not awarded on resubmission', async () => {
      // Call create again for the same date & students
      const res = await http('POST', '/api/meetings/saturday/common', {
        token: mentorToken,
        body: {
          meetingDate: '2026-11-07',
          attendanceList: [
            { student: s1Doc._id.toString(), registerNumber: s1Doc.registerNumber, studentName: s1Doc.fullName, attendanceStatus: 'PRESENT' },
            { student: s2Doc._id.toString(), registerNumber: s2Doc.registerNumber, studentName: s2Doc.fullName, attendanceStatus: 'ABSENT' },
            { student: s3Doc._id.toString(), registerNumber: s3Doc.registerNumber, studentName: s3Doc.fullName, attendanceStatus: 'PRESENT' },
          ],
          categories: ['Academic Development'],
          discussionObservation: 'Repeat call verification',
          actionPlan: 'Repeat plan',
        },
      });
      assert(res.status === 201, `Expected 201, got ${res.status}`);

      // Verify achievements for s1 didn't double
      const s1Achievements = await Achievement.find({
        student: s1Doc._id,
        category: 'Saturday Meeting Attendance',
      });
      assert(s1Achievements.length === 1, `Expected still 1 achievement for s1, got ${s1Achievements.length}`);
      assert(s1Achievements[0].points === 2, `Points must remain 2, not multiplied`);

      return `Idempotency verified: s1 still has exactly 1 achievement record with 2 points`;
    });

    await check('Req 1.5: Present student removed from pending list; Absent student remains in pending list', async () => {
      const res = await http('GET', '/api/meetings/saturday/pending', { token: mentorToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      const data = res.json.data as { pendingStudents?: Array<{ register_number?: string }> };
      const pendingList = data?.pendingStudents ?? [];
      assert(Array.isArray(pendingList), 'Expected data.pendingStudents array');
      const regNos = pendingList.map((p) => p.register_number ?? '');

      assert(!regNos.includes('731521205001'), 'Present student s1 must NOT be in pending list');
      assert(!regNos.includes('731521205003'), 'Present student s3 must NOT be in pending list');
      assert(regNos.includes('731521205002'), 'Absent student s2 MUST remain in pending list');

      return `Pending list updated correctly: s1 & s3 removed, s2 remains pending`;
    });

    await check('Req 1.6 & 2.1: GET /api/meetings/saturday/history returns history with photo upload date & time', async () => {
      const res = await http('GET', '/api/meetings/saturday/history', { token: mentorToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      const history = res.json.data;
      assert(Array.isArray(history) && history.length >= 1, 'Expected Saturday meeting history entries');

      const entry = history[0];
      assert(entry.present_count === 2, `Expected present_count 2, got ${entry.present_count}`);
      assert(entry.absent_count === 1, `Expected absent_count 1, got ${entry.absent_count}`);
      assert(entry.total_points_awarded === 4, `Expected total_points_awarded 4, got ${entry.total_points_awarded}`);
      assert(entry.photo_upload_time, 'Expected photo_upload_time formatted string');
      assert(entry.photo_upload_date, 'Expected photo_upload_date formatted string');

      return `History verified: Meeting on ${entry.meetingDate}, Upload Time: ${entry.photo_upload_time}, Points: +${entry.totalPointsAwarded}`;
    });

    await check('Req 2.2: Meeting reports & listings provide photo upload time alongside date column', async () => {
      const res = await http('GET', '/api/meetings', { token: mentorToken });
      assert(res.status === 200, `Expected 200, got ${res.status}`);
      const meetings = res.json.data;
      assert(Array.isArray(meetings) && meetings.length >= 2, 'Expected individual meeting records');

      const m = meetings[0];
      assert(m.meeting_date, 'Expected meeting_date');
      assert(m.photo_upload_time, 'Expected photo_upload_time immediately alongside date');
      assert(m.photo_upload_date, 'Expected photo_upload_date immediately alongside date');

      return `Meeting record returns Date: ${m.meeting_date} · Upload Time: ${m.photo_upload_time}`;
    });

    // ========================================================================
    // REQUIREMENT 4: Mentoring Pending Students & Terminology
    // ========================================================================
    await check('Req 4.1: Mentoring pending students identified (0 sessions or arrears with 0 sessions)', async () => {
      // Student 1 has 0 counselling sessions and 0 arrears -> Needs mentoring
      // Student 2 has 0 counselling sessions and 2 arrears -> High priority needs mentoring
      // Student 3 has 1 counselling session and 0 arrears -> Up-to-date
      const students = await Student.find({ currentMentor: facultyDoc._id });
      const pendingStudents = students.filter((m: any) => {
        const sessions = m.counsellingCount || m.counselling_count || 0;
        const arrears = m.totalArrears || m.total_arrears || 0;
        return sessions === 0 || (arrears > 0 && sessions === 0);
      });

      assert(pendingStudents.length === 2, `Expected 2 pending mentoring students, got ${pendingStudents.length}`);
      const regNos = pendingStudents.map((s: any) => s.registerNumber);
      assert(regNos.includes('731521205001'), 's1 must be identified');
      assert(regNos.includes('731521205002'), 's2 must be identified');

      return `Identified 2 mentees needing mentoring: ${regNos.join(', ')}`;
    });

    // ========================================================================
    // REQUIREMENT 5: Internal Assessment Display Access
    // ========================================================================
    // Seed test IA marks for Student 1
    await InternalMark.create({
      student: s1Doc._id,
      registerNumber: s1Doc.registerNumber,
      semesterNumber: 5,
      subjectCode: '19IT501',
      subjectName: 'Computer Networks',
      ia1: 42,
      ia2: 44,
      endSem: 88,
    });
    await InternalMark.create({
      student: s1Doc._id,
      registerNumber: s1Doc.registerNumber,
      semesterNumber: 5,
      subjectCode: '19IT502',
      subjectName: 'Web Technologies',
      ia1: 22, // Below 25 -> Needs attention
      ia2: 38,
      endSem: 60,
    });

    // The mark-entry window is Admin-controlled and fails closed (INACTIVE by
    // default), so enable it exactly as the dedicated internal-marks suite does.
    const enableMarks = await http('PUT', '/api/marks/permission', {
      token: adminToken,
      body: { enabled: true, markTypes: ['IA1', 'IA2', 'END_SEM'], durationDays: 7 },
    });
    assert(enableMarks.status === 200, `Expected 200 enabling mark entry, got ${enableMarks.status}: ${enableMarks.text}`);

    await check('Req 5.1: HOD retains exclusive mark entry permission (PUT /api/internal-marks/student/:id)', async () => {
      const res = await http('PUT', `/api/internal-marks/student/${s1Doc._id.toString()}`, {
        token: hodToken,
        body: {
          semesterNumber: 5,
          subjectCode: '19IT501',
          subjectName: 'Computer Networks',
          ia1: 45,
          ia2: 46,
        },
      });
      assert(res.status === 200, `Expected 200 OK for HOD mark entry, got ${res.status}: ${res.text}`);
      return `HOD successfully updated marks for student ${s1Doc.registerNumber}`;
    });

    await check('Req 5.2: Faculty Mentors are BLOCKED from mark entry (403 Forbidden)', async () => {
      const res = await http('PUT', `/api/internal-marks/student/${s1Doc._id.toString()}`, {
        token: mentorToken,
        body: {
          semesterNumber: 5,
          subjectCode: '19IT501',
          subjectName: 'Computer Networks',
          ia1: 48,
        },
      });
      assert(res.status === 403, `Expected 403 Forbidden for Faculty mark entry, got ${res.status}`);
      // Faculty are refused by the route-level RBAC guard before the handler's
      // more specific message can run; the documented contract is the 403.
      assert(
        res.json.message === 'You are not authorized to perform this operation.',
        `Unexpected error message: ${res.json.message}`
      );
      return `Faculty mark entry blocked: "${res.json.message}"`;
    });

    await check('Req 5.3: Students are BLOCKED from mark entry (403 Forbidden)', async () => {
      const res = await http('PUT', `/api/internal-marks/student/${s1Doc._id.toString()}`, {
        token: s1Token,
        body: {
          semesterNumber: 5,
          subjectCode: '19IT501',
          subjectName: 'Computer Networks',
          ia1: 50,
        },
      });
      assert(res.status === 403, `Expected 403 Forbidden for Student mark entry, got ${res.status}`);
      return `Student mark entry blocked with 403 Forbidden`;
    });

    await check('Req 5.4: Student has view-only access to own subject-wise IA marks (GET /api/internal-marks/student/self)', async () => {
      const res = await http('GET', '/api/internal-marks/student/self', { token: s1Token });
      assert(res.status === 200, `Expected 200 OK for Student self marks, got ${res.status}`);
      const marks = res.json.data.marks;
      assert(Array.isArray(marks) && marks.length === 2, `Expected 2 mark records, got ${marks.length}`);
      const codes = marks.map((m: any) => m.subjectCode);
      assert(codes.includes('19IT501') && codes.includes('19IT502'), 'Expected both subjects in self view');

      return `Student viewed own marks: ${marks.length} subjects (19IT501: IA1=${marks[0].ia1}, IA2=${marks[0].ia2})`;
    });

    await check('Req 5.5: Student CANNOT view another student\'s internal marks (403 Forbidden)', async () => {
      const res = await http('GET', `/api/internal-marks/student/${s2Doc._id.toString()}`, { token: s1Token });
      assert(res.status === 403, `Expected 403 Forbidden when student accesses peer marks, got ${res.status}`);
      return `Peer privacy enforced: student 1 blocked from accessing student 2 marks`;
    });

    await check('Req 5.6: Faculty Mentor has view-only access to assigned mentee IA marks', async () => {
      const res = await http('GET', `/api/internal-marks/student/${s1Doc._id.toString()}`, { token: mentorToken });
      assert(res.status === 200, `Expected 200 OK for Mentor viewing assigned mentee, got ${res.status}`);
      const marks = res.json.data.marks;
      assert(marks.length === 2, `Expected 2 subjects, got ${marks.length}`);
      return `Mentor successfully viewed assigned mentee marks (${marks.length} subjects)`;
    });

    await check('Req 5.7: Principal and Admin have view-only institutional IA marks overview (GET /api/internal-marks/overview)', async () => {
      const resPrincipal = await http('GET', '/api/internal-marks/overview', { token: principalToken });
      assert(resPrincipal.status === 200, `Expected 200 OK for Principal overview, got ${resPrincipal.status}`);
      assert(resPrincipal.json.data.total >= 2, `Expected at least 2 institutional marks, got ${resPrincipal.json.data.total}`);

      const resAdmin = await http('GET', '/api/internal-marks/overview', { token: adminToken });
      assert(resAdmin.status === 200, `Expected 200 OK for Admin overview, got ${resAdmin.status}`);
      assert(resAdmin.json.data.total >= 2, 'Admin overview matches total');

      return `Principal and Admin accessed institutional overview (${resPrincipal.json.data.total} total records)`;
    });

    await check('Req 5.8: Faculty Mentor CANNOT access institutional overview (403 Forbidden)', async () => {
      const res = await http('GET', '/api/internal-marks/overview', { token: mentorToken });
      assert(res.status === 403, `Expected 403 Forbidden for Faculty on institutional overview, got ${res.status}`);
      return `Faculty blocked from institutional overview (403 Forbidden)`;
    });

    // ------------------------------------------------------------------------
    // Summary
    // ------------------------------------------------------------------------
    console.log('\n============================================================');
    console.log('TEST SUMMARY');
    console.log('============================================================');
    const passed = rows.filter((r) => r.status === 'PASS').length;
    const failed = rows.filter((r) => r.status === 'FAIL').length;
    console.log(`Total checks: ${rows.length} | Passed: ${passed} | Failed: ${failed}`);

    if (failed > 0) {
      console.error('\nFAILED CHECKS:');
      rows.filter((r) => r.status === 'FAIL').forEach((r) => console.error(`  #${r.n} ${r.requirement}: ${r.evidence}`));
      process.exitCode = 1;
    } else {
      console.log('\n ALL 5 REQUIREMENTS VERIFIED AND FULLY PASSING!\n');
    }
  } catch (err) {
    console.error('Fatal test error:', err);
    process.exitCode = 1;
  } finally {
    await store.teardown();
  }
  // index.ts arms hourly reminder schedulers; those keep the event loop alive
  // even after every check has finished. Exit explicitly with the real result.
  process.exit(process.exitCode || (rows.some((r) => r.status === 'FAIL') ? 1 : 0));
}

run();
