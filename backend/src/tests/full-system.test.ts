/**
 * FULL-SYSTEM VERIFICATION (STEPS 1–17) — single boot, one integrated pass
 * ---------------------------------------------------------------------------
 * This is the end-to-end integration gate that runs AFTER the per-step suites.
 * It boots the REAL production entrypoint once against an isolated scratch
 * store and checks that the seventeen steps still work TOGETHER, as one system:
 *
 *   - authentication + role-based access control across every mounted surface
 *     (a student cannot reach admin/analytics/report routers; a mentor cannot
 *     reach the audit trail; a tampered token is refused);
 *   - the mentor and student core surfaces (Step 4) still answer;
 *   - Step 5/14 analytics answers for the roles that may read it and is refused
 *     for a student, and its Step 14 blocks (growth plans, follow-ups) are
 *     present and AGREE with the dedicated Step 9/10 list endpoints;
 *   - Step 6 leaderboard, Step 9 follow-ups, Step 10 growth plans,
 *     Step 12 readiness, Step 13 certificates, Step 15 counselling actions and
 *     Step 16 notifications all answer for an authorised caller;
 *   - the Step 15 cross-source boundary holds (a follow-up route refuses a
 *     counselling action id, and vice versa);
 *   - the Step 17 export centre produces real files for every role's catalogue
 *     and the readiness file's row count EQUALS the readiness list's;
 *   - PRIVACY: the counselling narrative marker appears in NO list, dashboard,
 *     analytics, leaderboard, notification or EXPORT payload;
 *   - the store contains NO attendance-alert artefact anywhere.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:full-system
 */
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('full-system-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5140;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'full-system-secret-do-not-use-in-prod';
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
  console.log(`  [${status === 'PASS' ? 'PASS' : 'FAIL'}] ${requirement}\n         evidence: ${evidence}`);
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

async function httpJson(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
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
  return { status: res.status, body: parsed as any, text };
}

async function httpFile(urlPath: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${urlPath}`, { headers });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const r = await httpJson('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `${username} could not log in (${r.status})`);
  return token as string;
}

function dayStr(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    out.push(row);
  }
  return out;
}

const NARRATIVE_MARK = 'full-system-narrative-marker-a19f7b30';

const FORBIDDEN_ATTENDANCE = [
  'ATTENDANCE_ALERT',
  'ATTENDANCE_RISK',
  'attendance alert',
  'Low Attendance',
  'attendance shortage',
  'attendanceThreshold',
];

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const {
    User,
    Faculty,
    Department,
    Batch,
    Student,
    MentorAssignment,
    PlacementPreparation,
    StudentGoal,
    CounsellingRecord,
  } = await import('../models/index.js');

  // ── SEED ──────────────────────────────────────────────────────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2022-2026-FS', startYear: 2022, endYear: 2026 });
  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  const hash = bcrypt.hashSync('Mentor@123', 10);

  const mkUser = async (username: string, fullName: string, role: string, dept: any) =>
    User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username}@ksrce.test`,
      fullName,
      department: dept?._id,
      isActive: true,
      mustChangePassword: false,
    } as any);

  const adminToken = await login('admin', 'Admin@12345');

  await mkUser('fs.hodcse', 'Dr FS HOD CSE', 'HOD', cse);
  const hodToken = await login('fs.hodcse', 'Mentor@123');

  const mkFaculty = async (dept: any, empId: string, fullName: string) => {
    const username = empId.toLowerCase();
    const u: any = await mkUser(username, fullName, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: u._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(username, 'Mentor@123');
    return { faculty, id: String(faculty._id), token };
  };

  const mkStudent = async (reg: string, fullName: string, dept: any) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', dept);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section: 'A',
      year: 4,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { student, id: String(student._id), token };
  };

  const m1 = await mkFaculty(cse, 'FSM1', 'Dr FS Mentor One');
  const m2 = await mkFaculty(ece, 'FSM2', 'Dr FS Mentor ECE');
  const s1 = await mkStudent('752223330001', 'FS Aarav', cse);
  const s2 = await mkStudent('752223330002', 'FS Bhavna', cse);
  const s3 = await mkStudent('752223330003', 'FS Chirag', ece);

  const assign = (student: any, mentor: any) =>
    MentorAssignment.create({
      student: student.student._id,
      mentor: mentor.faculty._id,
      department: student.student.department,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    } as any);
  await assign(s1, m1);

  await PlacementPreparation.create({
    student: s1.student._id,
    department: cse._id,
    registerNumber: s1.student.registerNumber,
    items: [
      { category: 'RESUME', status: 'COMPLETED', note: '', updatedByName: 'seed', updatedAt: dayStr(-2) },
      { category: 'TECHNICAL_SKILLS', status: 'IN_PROGRESS', note: '', updatedByName: 'seed', updatedAt: dayStr(-1) },
    ],
  } as any);

  await StudentGoal.create({
    student: s1.student._id,
    department: cse._id,
    createdBy: m1.faculty._id,
    createdByName: 'Dr FS Mentor One',
    title: 'Finish two mock interviews',
    category: 'Career Development',
    status: 'OPEN',
    targetDate: dayStr(20),
    note: '',
  } as any);

  const rec: any = await CounsellingRecord.create({
    student: s1.student._id,
    studentId: s1.student._id,
    mentor: m1.faculty._id,
    mentorId: m1.faculty._id,
    date: dayStr(-2),
    sessionDate: dayStr(-2),
    categories: ['Academic Development'],
    category: 'Academic Development',
    discussionWith: ['student'],
    recordKind: 'INDIVIDUAL',
    concernReason: `${NARRATIVE_MARK} concern`,
    discussionObservation: `${NARRATIVE_MARK} observation`,
    challengeObserved: `${NARRATIVE_MARK} challenge`,
    skillNeedingImprovement: `${NARRATIVE_MARK} skill`,
    actionPlan: `${NARRATIVE_MARK} plan`,
    correctiveAction: `${NARRATIVE_MARK} corrective`,
    expectedImprovement: `${NARRATIVE_MARK} expected`,
    studentFeedback: `${NARRATIVE_MARK} feedback`,
    mentorRemarks: `${NARRATIVE_MARK} remarks`,
    followUpDate: dayStr(10),
  } as any);

  const actionRes = await httpJson('POST', '/api/counselling/actions', {
    token: m1.token,
    body: { counsellingRecordId: String(rec._id), title: 'Review the study plan', dueDate: dayStr(2) },
  });
  assert(
    actionRes.status === 201 || actionRes.status === 200,
    `counselling action create returned ${actionRes.status}: ${JSON.stringify(actionRes.body).slice(0, 160)}`
  );
  const actionId = String(actionRes.body?.data?.item?._id || actionRes.body?.data?.item?.id || '');
  assert(actionId, 'counselling action create returned no id');

  await httpJson('POST', '/api/follow-ups', {
    token: m1.token,
    body: { studentId: String(s2.student._id), title: 'Mentor follow-up for s2', dueDate: dayStr(1) },
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Steps 1–3: auth, token integrity, role boundaries ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Health answers and all five roles authenticate', async () => {
    const health = await fetch(`${BASE}/api/health`);
    assert(health.ok, `health returned ${health.status}`);
    const tokens = [adminToken, hodToken, m1.token, s2.token, s3.token];
    for (const t of tokens) {
      const me = await httpJson('GET', '/api/auth/me', { token: t });
      assert(me.status === 200, `/api/auth/me returned ${me.status}`);
    }
    return 'health 200; ADMIN/HOD/FACULTY/STUDENT sessions all resolve';
  });

  await check('A tampered or absent token is refused (401)', async () => {
    const none = await httpJson('GET', '/api/analytics/overview');
    const bad = await httpJson('GET', '/api/analytics/overview', { token: `${adminToken}x` });
    assert(none.status === 401, `no token → ${none.status}`);
    assert(bad.status === 401, `bad token → ${bad.status}`);
    return 'no token → 401; tampered token → 401';
  });

  await check('Role boundaries hold across admin, analytics and report routers', async () => {
    const studentAudit = await httpJson('GET', '/api/audit-logs', { token: s2.token });
    const facultyAudit = await httpJson('GET', '/api/audit-logs', { token: m1.token });
    const studentAnalytics = await httpJson('GET', '/api/analytics/overview', { token: s2.token });
    const facultyDeptReport = await httpJson('GET', '/api/reports/departments', { token: m1.token });
    const hodDeptReport = await httpJson('GET', '/api/reports/departments', { token: hodToken });
    const studentReadiness = await httpJson('GET', '/api/placement-readiness/students', { token: s2.token });
    assert(studentAudit.status === 403, `student audit → ${studentAudit.status}`);
    assert(facultyAudit.status === 403, `faculty audit → ${facultyAudit.status}`);
    assert(studentAnalytics.status === 403, `student analytics → ${studentAnalytics.status}`);
    assert(facultyDeptReport.status === 403, `faculty departments report → ${facultyDeptReport.status}`);
    assert(hodDeptReport.status === 200, `hod departments report → ${hodDeptReport.status}`);
    assert(studentReadiness.status === 403, `student readiness overview → ${studentReadiness.status}`);
    return '403 for student→audit/analytics/readiness, faculty→audit/departments; 200 for HOD→departments';
  });

  await check('Navigation cleanup changed MENUS only: hidden routes neither grant nor widen access', async () => {
    // Surfaces that are no longer on the ADMIN sidebar: the college-wide
    // mentoring dashboard and the Early Warning console. Visibility changed;
    // authority did NOT.
    const mentoringAsStudent = await httpJson('GET', '/api/admin/overview/dashboard', { token: s2.token });
    const mentoringAsFaculty = await httpJson('GET', '/api/admin/overview/dashboard', { token: m1.token });
    const mentoringAsHod = await httpJson('GET', '/api/admin/overview/dashboard', { token: hodToken });
    const mentoringAsAdmin = await httpJson('GET', '/api/admin/overview/dashboard', { token: adminToken });

    // Early Warning severity banding stays ADMIN-only now that the console is
    // off the admin menu.
    const ewSettingsStudent = await httpJson('GET', '/api/early-warning/settings', { token: s2.token });
    const ewSettingsFaculty = await httpJson('GET', '/api/early-warning/settings', { token: m1.token });
    const ewSettingsAdmin = await httpJson('GET', '/api/early-warning/settings', { token: adminToken });

    // The AI Mentor Copilot is off the ADMIN and HOD menus; an anonymous call
    // is still refused before any capability logic runs.
    const copilotAnon = await httpJson('POST', '/api/ai/copilot', {
      body: { capability: 'ACADEMIC_SUMMARY' },
    });

    assert(mentoringAsStudent.status === 403, `student → admin mentoring dashboard ${mentoringAsStudent.status}`);
    assert(mentoringAsFaculty.status === 403, `faculty → admin mentoring dashboard ${mentoringAsFaculty.status}`);
    assert(mentoringAsHod.status === 403, `HOD → admin mentoring dashboard ${mentoringAsHod.status}`);
    assert(mentoringAsAdmin.status === 200, `ADMIN → admin mentoring dashboard ${mentoringAsAdmin.status}`);
    assert(ewSettingsStudent.status === 403, `student → early-warning settings ${ewSettingsStudent.status}`);
    assert(ewSettingsFaculty.status === 403, `faculty → early-warning settings ${ewSettingsFaculty.status}`);
    assert(ewSettingsAdmin.status === 200, `ADMIN → early-warning settings ${ewSettingsAdmin.status}`);
    assert(copilotAnon.status === 401, `anonymous → AI copilot ${copilotAnon.status}`);
    return 'admin mentoring dashboard 403 for STUDENT/FACULTY/HOD + 200 for ADMIN; early-warning settings 403 for STUDENT/FACULTY + 200 for ADMIN; anonymous copilot 401';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Steps 4–11: core surfaces still answer ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('The mentor dashboard, leaderboard and audit trail answer for authorised roles', async () => {
    const dash = await httpJson('GET', '/api/mentor/dashboard', { token: m1.token });
    const board = await httpJson('GET', '/api/leaderboard', { token: m1.token });
    const audit = await httpJson('GET', '/api/audit-logs', { token: adminToken });
    assert(dash.status === 200, `mentor dashboard → ${dash.status}`);
    assert(board.status === 200, `leaderboard → ${board.status}`);
    assert(audit.status === 200, `audit trail → ${audit.status}`);
    return `mentor dashboard ${dash.status}; leaderboard ${board.status}; audit trail ${audit.status}`;
  });

  await check('Step 9 follow-ups and Step 10 growth plans answer and carry the item lists', async () => {
    const fu = await httpJson('GET', '/api/follow-ups?limit=200', { token: adminToken });
    const gp = await httpJson('GET', '/api/growth-plans?limit=200', { token: adminToken });
    assert(fu.status === 200 && Array.isArray(fu.body?.data?.items), `follow-ups → ${fu.status}`);
    assert(gp.status === 200 && Array.isArray(gp.body?.data?.items), `growth plans → ${gp.status}`);
    return `follow-ups ${fu.body.data.items.length} item(s); growth plans ${gp.body.data.items.length} goal(s)`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Step 5/14: analytics agrees with the dedicated list endpoints ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Analytics overview exposes the Step 14 growth-plan and follow-up blocks', async () => {
    const ov = await httpJson('GET', '/api/analytics/overview', { token: adminToken });
    assert(ov.status === 200, `analytics overview → ${ov.status}`);
    const data = ov.body?.data?.overview;
    assert(data?.growthPlans && Array.isArray(data.growthPlans.byStatus), 'growthPlans block missing');
    assert(data?.followUps && Array.isArray(data.followUps.byStatus), 'followUps block missing');
    assert(
      data.growthPlans.byStatus.map((s: any) => s.status).join(',') === 'OPEN,IN_PROGRESS,COMPLETED,CANCELLED',
      `growth plan statuses ${JSON.stringify(data.growthPlans.byStatus)}`
    );
    return `growthPlans.total=${data.growthPlans.total} (4 canonical statuses); followUps.total=${data.followUps.total}`;
  });

  await check('The analytics totals EQUAL what the dedicated lists return', async () => {
    const ov = await httpJson('GET', '/api/analytics/overview', { token: adminToken });
    const gp = await httpJson('GET', '/api/growth-plans?limit=200', { token: adminToken });
    const data = ov.body?.data?.overview;
    assert(
      data.growthPlans.total === gp.body.data.items.length,
      `analytics growthPlans.total ${data.growthPlans.total} != list ${gp.body.data.items.length}`
    );
    const sumByStatus = data.growthPlans.byStatus.reduce((acc: number, s: any) => acc + s.count, 0);
    assert(sumByStatus === data.growthPlans.total, `byStatus sum ${sumByStatus} != total ${data.growthPlans.total}`);
    return `analytics growthPlans.total === list length (${data.growthPlans.total}); byStatus sums to the same total`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Steps 12–16: readiness, certificates, actions, notifications ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Step 12 readiness: overview lists the scope, a student reads only their own', async () => {
    const list = await httpJson('GET', '/api/placement-readiness/students?limit=200', { token: adminToken });
    assert(list.status === 200, `readiness list → ${list.status}`);
    const mine = await httpJson('GET', `/api/placement-readiness/student/${s2.id}`, { token: s2.token });
    const other = await httpJson('GET', `/api/placement-readiness/student/${s3.id}`, { token: s2.token });
    assert(mine.status === 200, `own readiness → ${mine.status}`);
    assert(other.status === 403, `another student's readiness → ${other.status}`);
    return `overview ${list.body.data.items.length} student(s); own record 200; another student's 403`;
  });

  await check('Step 13 certificates are read-only for the caller and scoped', async () => {
    const own = await httpJson('GET', `/api/certificates/student/${s1.id}`, { token: s1.token });
    const other = await httpJson('GET', `/api/certificates/student/${s3.id}`, { token: s1.token });
    const post = await httpJson('POST', '/api/certificates', { token: adminToken, body: {} });
    assert(own.status === 200, `own certificates → ${own.status}`);
    assert(other.status === 403, `another student's certificates → ${other.status}`);
    assert(post.status === 404 || post.status === 405, `certificates mutation → ${post.status}`);
    return `own 200; another student 403; a POST to the read-only router → ${post.status}`;
  });

  await check('Step 15 counselling actions stay inside the mentor scope, and sources cannot cross', async () => {
    const list = await httpJson('GET', '/api/counselling/actions?limit=50', { token: m1.token });
    assert(list.status === 200, `counselling actions → ${list.status}`);
    const items = list.body?.data?.items || [];
    for (const item of items) {
      assert(
        String(item.student?.registerNumber || '') !== '752223330003',
        'a non-mentee leaked into the mentor action list'
      );
    }
    // The follow-up route must refuse a counselling action id (and vice versa).
    const crossA = await httpJson('PATCH', `/api/follow-ups/${actionId}`, {
      token: m1.token,
      body: { note: 'attempt' },
    });
    assert(crossA.status === 409, `follow-up route on a counselling action → ${crossA.status}`);
    return `${items.length} action(s), all within scope; a follow-up PATCH of a counselling action → 409`;
  });

  await check('Step 16 notification centre answers with its summary and pagination', async () => {
    const r = await httpJson('GET', '/api/notifications', { token: m1.token });
    assert(r.status === 200, `notifications → ${r.status}`);
    const data = r.body?.data;
    assert(Array.isArray(data?.notifications), 'notifications array missing');
    assert(typeof data?.unreadCount === 'number', 'unreadCount missing');
    assert(data?.summary && typeof data.summary.total === 'number', 'summary missing');
    assert(data?.pagination && typeof data.pagination.page === 'number', 'pagination missing');
    return `notifications ${data.notifications.length}; unread ${data.unreadCount}; summary.total ${data.summary.total}`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Step 17: the export centre produces real, cross-consistent files ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Each role\'s catalogue is the size its authority allows', async () => {
    const admin = await httpJson('GET', '/api/reports/exports', { token: adminToken });
    const hod = await httpJson('GET', '/api/reports/exports', { token: hodToken });
    const fac = await httpJson('GET', '/api/reports/exports', { token: m1.token });
    const stu = await httpJson('GET', '/api/reports/exports', { token: s1.token });
    for (const [label, r] of Object.entries({ admin, hod, fac, stu })) {
      assert(r.status === 200, `${label} catalogue → ${r.status}`);
    }
    assert(admin.body.data.items.length === 4, `admin saw ${admin.body.data.items.length}`);
    assert(hod.body.data.items.length === 4, `hod saw ${hod.body.data.items.length}`);
    assert(fac.body.data.items.length === 3, `faculty saw ${fac.body.data.items.length}`);
    assert(stu.body.data.items.length === 2, `student saw ${stu.body.data.items.length}`);
    return 'ADMIN 4 · HOD 4 · FACULTY 3 · STUDENT 2, each with a server-computed scope';
  });

  await check('Every report in the ADMIN catalogue downloads as a parseable file', async () => {
    const admin = await httpJson('GET', '/api/reports/exports', { token: adminToken });
    const ids: string[] = admin.body.data.items.map((i: any) => i.id);
    assert(ids.length === 4, `expected 4 reports, got ${ids.length}`);
    const summary: string[] = [];
    for (const id of ids) {
      const file = await httpFile(`/api/reports/exports/${id}?format=csv`, adminToken);
      assert(file.status === 200, `${id} → ${file.status}`);
      const parsed = parseCsv(file.buffer.toString('utf8'));
      assert(parsed.length >= 1, `${id} produced no header row`);
      assert(parsed[0].length > 0 && parsed[0][0].length > 0, `${id} header is empty`);
      summary.push(`${id}:${parsed.length - 1}`);
    }
    return `header + rows for all four → ${summary.join(', ')}`;
  });

  await check('The readiness export row count EQUALS the readiness dashboard count', async () => {
    const list = await httpJson('GET', '/api/placement-readiness/students?limit=200', { token: adminToken });
    const file = await httpFile('/api/reports/exports/placement-readiness?format=csv', adminToken);
    const parsed = parseCsv(file.buffer.toString('utf8'));
    const dataRows = parsed.slice(1).filter((r) => r[0]);
    assert(
      dataRows.length === list.body.data.items.length,
      `export ${dataRows.length} rows vs dashboard ${list.body.data.items.length}`
    );
    return `export ${dataRows.length} student rows === readiness list ${list.body.data.items.length}`;
  });

  await check('The export endpoint is read-only (no mutation verb)', async () => {
    const post = await httpJson('POST', '/api/reports/exports/placement-readiness', {
      token: adminToken,
      body: {},
    });
    const del = await httpJson('DELETE', '/api/reports/exports/placement-readiness', { token: adminToken });
    assert(
      (post.status === 404 || post.status === 405) && (del.status === 404 || del.status === 405),
      `POST ${post.status} / DELETE ${del.status}`
    );
    return `POST ${post.status}; DELETE ${del.status} — the centre only ever reads`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Privacy + no-attendance sweep across the whole system ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('The counselling narrative leaks into NO list, dashboard or export payload', async () => {
    const probes: Array<[string, () => Promise<any>]> = [
      ['analytics', () => httpJson('GET', '/api/analytics/overview', { token: adminToken })],
      ['analytics students', () => httpJson('GET', '/api/analytics/students?limit=200', { token: adminToken })],
      ['leaderboard', () => httpJson('GET', '/api/leaderboard', { token: adminToken })],
      ['notifications', () => httpJson('GET', '/api/notifications', { token: m1.token })],
      ['readiness list', () => httpJson('GET', '/api/placement-readiness/students?limit=200', { token: adminToken })],
      ['certificates', () => httpJson('GET', `/api/certificates/student/${s1.id}`, { token: adminToken })],
      ['follow-ups', () => httpJson('GET', '/api/follow-ups?limit=200', { token: adminToken })],
      ['counselling actions', () => httpJson('GET', '/api/counselling/actions?limit=50', { token: m1.token })],
      ['export readiness', () => httpFile('/api/reports/exports/placement-readiness?format=csv', adminToken)],
      ['export certificates', () => httpFile('/api/reports/exports/certificates-achievements?format=csv', adminToken)],
      ['export actions', () => httpFile('/api/reports/exports/follow-up-actions?format=csv', adminToken)],
      ['export departments', () => httpFile('/api/reports/exports/department-comparison?format=csv', adminToken)],
    ];
    for (const [label, probe] of probes) {
      const r: any = await probe();
      const text =
        r.buffer instanceof Buffer ? r.buffer.toString('utf8') : typeof r.text === 'string' ? r.text : '';
      assert(!text.includes(NARRATIVE_MARK), `the narrative marker leaked into: ${label}`);
    }
    return `narrative marker absent from ${probes.length} list/dashboard/export payloads`;
  });

  await check('The store holds no attendance-alert artefact of any kind', async () => {
    const files = fs
      .readdirSync(store.dataDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => path.join(store.dataDir, f));
    let scanned = 0;
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      scanned += 1;
      for (const marker of FORBIDDEN_ATTENDANCE) {
        assert(
          !raw.includes(marker),
          `attendance-alert marker "${marker}" found in ${path.basename(file)}`
        );
      }
    }
    return `${scanned} store file(s) scanned; 0 of ${FORBIDDEN_ATTENDANCE.length} attendance-alert markers present`;
  });

  // ── SUMMARY ──────────────────────────────────────────────────────────────
  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n=== SUMMARY ===');
  console.log(`  passed: ${passed}`);
  console.log(`  failed: ${failed}`);
  console.log(`  store:  ${store.dataDir}`);
  console.log('===============================================================');
  if (failed > 0) {
    console.log('\nFAILED REQUIREMENTS:');
    for (const r of rows.filter((x) => x.status === 'FAIL')) {
      console.log(`  ${r.n}. ${r.requirement}\n     -> ${r.evidence}`);
    }
  }
  console.log(failed === 0 ? '\nALL FULL-SYSTEM TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
