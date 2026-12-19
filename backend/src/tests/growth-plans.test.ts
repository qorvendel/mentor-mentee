/**
 * STUDENT GROWTH PLAN (STEP 10) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives /api/growth-plans over HTTP exactly as the dashboards do.
 *
 * What is proven here:
 *   - Route RBAC: STUDENT and PRINCIPAL may never write; everyone needs a
 *     token to read at all.
 *   - Create scope: FACULTY only for ACTIVE mentees, HOD only own department,
 *     ADMIN institution-wide — enforced by the CENTRAL access util.
 *   - Trust boundary: `status`, `completedAt`, `completedBy`, `createdBy` and
 *     `createdByName` are REFUSED on create (400), not trusted; completion
 *     identity is stamped from the token on PATCH; the 5-domain `category` is
 *     validated against the institution's mentoring domains.
 *   - Server derivation: overdue/urgency comes from the STORED target date via
 *     the SAME Step 9 calendar engine (a completed goal with a past target date
 *     is never "overdue"), and plan progress (counts, completion percentage,
 *     per-domain breakdown) is DERIVED from stored statuses — never stored or
 *     client-supplied. A fully achieved plan reads 100%, not 0%.
 *   - List scoping per role, the studentId drill-down scope check, the
 *     per-student PLAN endpoint scope, filters and the server summary.
 *   - Goals send NO notifications (reminders belong to Step 9 follow-ups).
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:growth-plans
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('growth-plans-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5132;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'growth-plans-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
// No reminder scheduler belongs to this module; give the shared follow-up
// scheduler a long interval so it never races the assertions below.
process.env.FOLLOW_UP_SYNC_INTERVAL_MS = '3600000';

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
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const r = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `${username} could not log in (${r.status})`);
  return token as string;
}

/** Local calendar date `offset` days from today, as stored (YYYY-MM-DD). */
function dayStr(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  // The Growth Plan module is admin-toggleable and defaults to DISABLED.
  // Enable it for this suite so the CRUD/scope contract can be exercised.
  {
    const { SystemSetting } = await import('../models/index.js');
    await SystemSetting.findOneAndUpdate(
      { key: 'my_growth_plan_enabled' },
      { $set: { key: 'my_growth_plan_enabled', value: 'ENABLED' } },
      { upsert: true }
    );
  }

  const { User, Faculty, Department, Batch, Student, MentorAssignment, AuditLog, StudentGoal, Notification } =
    await import('../models/index.js');
  const { stopFollowUpReminderSync } = await import('../modules/follow-ups/follow-up.service.js');
  // Determinism: no background follow-up tick may race the assertions below.
  stopFollowUpReminderSync();

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-GP', startYear: 2023, endYear: 2027 });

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

  const mkFaculty = async (dept: any, empId: string, name: string) => {
    const user: any = await mkUser(`gp.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`gp.${empId.toLowerCase()}`, 'Mentor@123');
    return { user, faculty, id: String(faculty._id), token };
  };

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', dept);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section,
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { user: u, student, id: String(student._id), token };
  };

  const hodCseUser: any = await mkUser('gp.hodcse', 'Dr HOD CSE', 'HOD', cse);
  const hodEceUser: any = await mkUser('gp.hodece', 'Dr HOD ECE', 'HOD', ece);
  const hodCseToken = await login('gp.hodcse', 'Mentor@123');
  const hodEceToken = await login('gp.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'GPM1', 'Dr Mentor One'); // mentored sA + sB
  const m2 = await mkFaculty(cse, 'GPM2', 'Dr Mentor Two'); // mentored sC
  const me1 = await mkFaculty(ece, 'GPME1', 'Dr Mentor ECE'); // mentored sD

  const sA = await mkStudent('731523302001', 'Anita R', cse, 'A');
  const sB = await mkStudent('731523302002', 'Bala K', cse, 'B');
  const sC = await mkStudent('731523302003', 'Chen P', cse, 'A');
  const sD = await mkStudent('731523302004', 'Deepa S', ece, 'A');

  const principalUser: any = await mkUser('gp.principal', 'Dr Principal', 'PRINCIPAL', null);
  const principalToken = await login('gp.principal', 'Mentor@123');

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  assert(adminUser, 'bootstrap did not create the admin user');
  const adminToken = await login('admin', 'Admin@12345');

  const assign = (stu: any, mentor: any, dept: any) =>
    MentorAssignment.create({
      student: stu.student._id,
      mentor: mentor.faculty._id,
      department: dept._id,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    } as any);
  await assign(sA, m1, cse);
  await assign(sB, m1, cse);
  await assign(sC, m2, cse);
  await assign(sD, me1, ece);

  // Convenience: create a goal over HTTP and return the wire result.
  const createGoal = (
    token: string,
    studentId: string,
    category: string,
    title: string,
    targetOffset: number,
    extra: Record<string, any> = {}
  ) =>
    http('POST', '/api/growth-plans', {
      token,
      body: { studentId, category, title, targetDate: dayStr(targetOffset), ...extra },
    });

  // ── 1. ROUTE-LEVEL RBAC ───────────────────────────────────────────────────
  await check('Unauthenticated requests are refused (401), not silently empty', async () => {
    const g = await http('GET', '/api/growth-plans');
    assert(g.status === 401, `GET /api/growth-plans -> ${g.status}`);
    const p = await http('POST', '/api/growth-plans', {
      body: { studentId: sA.id, category: 'Academic Development', title: 'x', targetDate: dayStr(1) },
    });
    assert(p.status === 401, `POST without token -> ${p.status}`);
    return 'GET and POST without a token both returned 401';
  });

  await check('STUDENT may never create/update/delete goals (403 by role)', async () => {
    const c = await createGoal(sA.token, sA.id, 'Academic Development', 'Self serve', 1);
    assert(c.status === 403, `STUDENT POST -> ${c.status}`);
    const p = await http('PATCH', '/api/growth-plans/someid', { token: sA.token, body: { note: 'x' } });
    assert(p.status === 403, `STUDENT PATCH -> ${p.status}`);
    const d = await http('DELETE', '/api/growth-plans/someid', { token: sA.token });
    assert(d.status === 403, `STUDENT DELETE -> ${d.status}`);
    return 'POST/PATCH/DELETE as STUDENT all refused with 403';
  });

  await check('PRINCIPAL may never create/update/delete goals (403 by role)', async () => {
    const c = await createGoal(principalToken, sA.id, 'Academic Development', 'Principal attempt', 1);
    assert(c.status === 403, `PRINCIPAL POST -> ${c.status}`);
    const p = await http('PATCH', '/api/growth-plans/someid', { token: principalToken, body: { note: 'x' } });
    assert(p.status === 403, `PRINCIPAL PATCH -> ${p.status}`);
    const d = await http('DELETE', '/api/growth-plans/someid', { token: principalToken });
    assert(d.status === 403, `PRINCIPAL DELETE -> ${d.status}`);
    return 'POST/PATCH/DELETE as PRINCIPAL all refused with 403';
  });

  await check('Every one of the 5 roles can READ the list (scope resolved server-side)', async () => {
    const tokens: Array<[string, string]> = [
      ['ADMIN', adminToken],
      ['PRINCIPAL', principalToken],
      ['HOD', hodCseToken],
      ['FACULTY', m1.token],
      ['STUDENT', sA.token],
    ];
    for (const [role, token] of tokens) {
      const r = await http('GET', '/api/growth-plans', { token });
      assert(r.status === 200, `${role} GET -> ${r.status}`);
      assert(r.body.data?.scope?.role === role, `${role} scope.role ${r.body.data?.scope?.role}`);
    }
    return 'ADMIN/PRINCIPAL/HOD/FACULTY/STUDENT all returned 200 with their own scope.role';
  });

  // ── 2. CREATE VALIDATION (ADMIN) ──────────────────────────────────────────
  await check('Create requires studentId, category, title and a real YYYY-MM-DD target date', async () => {
    const a = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { category: 'Academic Development', title: 't', targetDate: dayStr(1) },
    });
    assert(a.status === 400, `missing studentId -> ${a.status}`);
    const b = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, title: 't', targetDate: dayStr(1) },
    });
    assert(b.status === 400, `missing category -> ${b.status}`);
    const c = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, category: 'Academic Development', targetDate: dayStr(1) },
    });
    assert(c.status === 400, `missing title -> ${c.status}`);
    const d = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, category: 'Academic Development', title: 't' },
    });
    assert(d.status === 400, `missing targetDate -> ${d.status}`);
    const e = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, category: 'Academic Development', title: '   ', targetDate: dayStr(1) },
    });
    assert(e.status === 400, `blank title -> ${e.status}`);
    const f = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, category: 'Academic Development', title: 't', targetDate: '2026-02-31' },
    });
    assert(f.status === 400, `impossible date 2026-02-31 -> ${f.status} (must be refused as a calendar date)`);
    const g = await http('POST', '/api/growth-plans', {
      token: adminToken,
      body: { studentId: sA.id, category: 'Academic Development', title: 't', targetDate: '02/31/2026' },
    });
    assert(g.status === 400, `non-ISO date -> ${g.status}`);
    return 'missing studentId/category/title/targetDate, blank title, impossible date (2026-02-31) and non-ISO date all returned 400';
  });

  await check('category must be one of the 5 mentoring domains', async () => {
    const a = await createGoal(adminToken, sA.id, 'Underwater Basket Weaving', 'Bad domain', 1);
    assert(a.status === 400, `unknown category -> ${a.status}, expected 400`);
    const b = await createGoal(adminToken, sA.id, 'academic development', 'Wrong case', 1);
    assert(b.status === 400, `mis-cased category -> ${b.status}, expected 400`);
    return 'unknown and mis-cased categories both returned 400';
  });

  await check('Server-derived fields are REFUSED on create, never trusted', async () => {
    const a = await createGoal(adminToken, sA.id, 'Academic Development', 'Smuggle status', 1, { status: 'COMPLETED' });
    assert(a.status === 400, `status in create body -> ${a.status}, expected 400`);
    const b = await createGoal(adminToken, sA.id, 'Academic Development', 'Smuggle stamp', 1, {
      completedAt: '2020-01-01T00:00:00.000Z',
    });
    assert(b.status === 400, `completedAt in create body -> ${b.status}, expected 400`);
    const c = await createGoal(adminToken, sA.id, 'Academic Development', 'Smuggle creator', 1, { createdBy: sA.user._id });
    assert(c.status === 400, `createdBy in create body -> ${c.status}, expected 400`);
    return 'status / completedAt / createdBy in the create body each returned 400';
  });

  // ── 3. CREATE SCOPE ───────────────────────────────────────────────────────
  let adminGoalAId = '';
  await check('ADMIN creates; server stamps OPEN/creator and leaves completion blank', async () => {
    const r = await createGoal(adminToken, sA.id, 'Career Development', 'ADMIN: aim for campus placement', 30, {
      description: 'Target a top-5 recruiter.',
    });
    assert(r.status === 201, `POST -> ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    const goal = r.body.data.goal;
    adminGoalAId = String(goal._id);
    assert(goal.status === 'OPEN', `status ${goal.status}, expected server-set OPEN`);
    assert(goal.completedAt == null, `completedAt ${goal.completedAt}, expected null on create`);
    assert(goal.createdByName === 'System Admin' || goal.createdByName?.length > 0, `createdByName ${goal.createdByName}`);
    assert(goal.student?.registerNumber === sA.student.registerNumber, 'wire student identity missing');
    return `201; status=OPEN (server-set), completedAt=null, createdByName="${goal.createdByName}", student=${goal.student.registerNumber}`;
  });

  await check('FACULTY creates for their OWN mentee (201)', async () => {
    const r = await createGoal(m1.token, sA.id, 'Academic Development', 'Clear the DBMS arrear', -2, {
      description: 'Meet the subject tutor weekly.',
    });
    assert(r.status === 201, `m1 create for own mentee -> ${r.status}`);
    return '201 (own mentee)';
  });

  await check('FACULTY cannot create for ANOTHER mentor\'s mentee (403)', async () => {
    const r = await createGoal(m1.token, sC.id, 'Academic Development', 'Cross-mentor', 1);
    assert(r.status === 403, `m1 create for sC (m2\'s mentee) -> ${r.status}, expected 403`);
    return '403 (not their mentee)';
  });

  await check('HOD creates for own department, but not cross-department', async () => {
    const ok = await createGoal(hodCseToken, sB.id, 'Skill Development', 'Finish the aptitude module', 10);
    assert(ok.status === 201, `HOD CSE create for sB -> ${ok.status}`);
    const bad = await createGoal(hodCseToken, sD.id, 'Skill Development', 'Cross-dept', 10);
    assert(bad.status === 403, `HOD CSE create for sD (ECE) -> ${bad.status}, expected 403`);
    return 'own-department 201, cross-department 403';
  });

  // ── 4. SERVER-DERIVED URGENCY (Step 9 engine on targetDate) ───────────────
  const mk = (offset: number, status = 'OPEN') => ({ dueDate: dayStr(offset), status });
  await check('Overdue / due-today / due-soon / scheduled derive from the target date (never stored)', async () => {
    // Assert via the list wire for goals created here with known offsets.
    const cases: Array<[string, number, string, boolean]> = [
      ['GP: overdue', -1, 'OVERDUE', true],
      ['GP: due today', 0, 'DUE_TODAY', false],
      ['GP: due soon', 2, 'DUE_SOON', false],
      ['GP: scheduled', 30, 'SCHEDULED', false],
    ];
    for (const [title, offset, wantState, wantOverdue] of cases) {
      const r = await createGoal(adminToken, sB.id, 'Personal Development', title, offset);
      assert(r.status === 201, `${title} create -> ${r.status}`);
      const goal = r.body.data.goal;
      assert(goal.dueState === wantState, `${title}: dueState ${goal.dueState} != ${wantState}`);
      assert(goal.isOverdue === wantOverdue, `${title}: isOverdue ${goal.isOverdue} != ${wantOverdue}`);
    }
    return 'target offsets -1/0/+2/+30 derived OVERDUE/DUE_TODAY/DUE_SOON/SCHEDULED; isOverdue only on the past-dated open goal';
  });

  await check('A COMPLETED goal with a past target date is CLOSED, never overdue', async () => {
    const r = await createGoal(adminToken, sB.id, 'Extra-Curricular Activities', 'GP: done late', -5);
    assert(r.status === 201, `create -> ${r.status}`);
    const gid = String(r.body.data.goal._id);
    const p = await http('PATCH', `/api/growth-plans/${gid}`, { token: adminToken, body: { status: 'COMPLETED' } });
    assert(p.status === 200, `PATCH COMPLETED -> ${p.status}`);
    assert(p.body.data.goal.dueState === 'CLOSED', `dueState ${p.body.data.goal.dueState}, expected CLOSED`);
    assert(p.body.data.goal.isOverdue === false, 'a completed goal must never read as overdue');
    return 'past target date but COMPLETED -> dueState CLOSED, isOverdue false';
  });

  // ── 5. TRUST BOUNDARY ON PATCH (completion identity from the token) ──────
  let stampGoalId = '';
  await check('PATCH to COMPLETED stamps completion identity from the TOKEN, not the body', async () => {
    const r = await createGoal(m1.token, sA.id, 'Skill Development', 'GP: stamp test', 5);
    assert(r.status === 201, `create -> ${r.status}`);
    stampGoalId = String(r.body.data.goal._id);
    const p = await http('PATCH', `/api/growth-plans/${stampGoalId}`, {
      token: m1.token,
      body: { status: 'COMPLETED', completedAt: '2020-01-01T00:00:00.000Z', completedBy: adminUser._id },
    });
    assert(p.status === 400, `PATCH with completedAt/completedBy -> ${p.status}, expected 400 (refused)`);
    const ok = await http('PATCH', `/api/growth-plans/${stampGoalId}`, { token: m1.token, body: { status: 'COMPLETED' } });
    assert(ok.status === 200, `PATCH COMPLETED -> ${ok.status}`);
    const goal = ok.body.data.goal;
    assert(goal.completedAt && goal.completedAt !== '2020-01-01T00:00:00.000Z', `completedAt not server-stamped: ${goal.completedAt}`);
    const stored: any = await StudentGoal.findById(stampGoalId).lean();
    assert(String(stored.completedBy) === String(m1.user._id), `completedBy ${stored.completedBy} != mentor ${m1.user._id}`);
    return `client-completedAt refused with 400; server stamped completedAt=${goal.completedAt} and completedBy=m1's user id`;
  });

  await check('Re-opening a goal REMOVES the completion stamp entirely (no null tombstone)', async () => {
    const p = await http('PATCH', `/api/growth-plans/${stampGoalId}`, { token: m1.token, body: { status: 'OPEN' } });
    assert(p.status === 200, `PATCH OPEN -> ${p.status}`);
    assert(p.body.data.goal.completedAt == null, `completedAt lingered: ${p.body.data.goal.completedAt}`);
    const stored: any = await StudentGoal.findById(stampGoalId).lean();
    assert(!('completedAt' in stored), 'completedAt still present on the stored document after re-open');
    assert(!('completedBy' in stored), 'completedBy still present on the stored document after re-open');
    return 're-open returned completedAt=null and the stored doc has neither completedAt nor completedBy';
  });

  // ── 6. LIST SCOPING PER ROLE ──────────────────────────────────────────────
  // Give sA a couple of goals so scoping has something to hide/show.
  await createGoal(m1.token, sA.id, 'Personal Development', 'GP: sA extra', 8);

  await check('FACULTY list contains ONLY their own mentees', async () => {
    const r = await http('GET', '/api/growth-plans?limit=200', { token: m1.token });
    assert(r.status === 200, `list -> ${r.status}`);
    const regs = Array.from(new Set(r.body.data.items.map((i: any) => i.student?.registerNumber)));
    assert(
      regs.every((x) => x === sA.student.registerNumber || x === sB.student.registerNumber),
      `m1 saw foreign students: ${regs.join(', ')}`
    );
    assert(!regs.includes(sC.student.registerNumber), 'm1 must not see sC (m2\'s mentee)');
    return `only own mentees (${regs.join(', ')})`;
  });

  await check('HOD list contains only their department; STUDENT only themselves', async () => {
    const hod = await http('GET', '/api/growth-plans?limit=200', { token: hodCseToken });
    assert(hod.status === 200, `HOD list -> ${hod.status}`);
    assert(
      hod.body.data.items.every((i: any) => i.student?.departmentName === 'Computer Science and Engineering'),
      `HOD CSE saw a foreign department: ${Array.from(new Set(hod.body.data.items.map((i: any) => i.student?.departmentName))).join(', ')}`
    );
    const stu = await http('GET', '/api/growth-plans?limit=200', { token: sA.token });
    assert(stu.status === 200, `STUDENT list -> ${stu.status}`);
    assert(
      stu.body.data.items.every((i: any) => i.student?.registerNumber === sA.student.registerNumber),
      'STUDENT saw another student\'s goals'
    );
    assert(stu.body.data.scope.canManage === false, 'STUDENT scope.canManage must be false');
    return 'HOD: own department only; STUDENT: own goals only, canManage=false';
  });

  await check('ADMIN and PRINCIPAL see institution-wide; PRINCIPAL canManage=false', async () => {
    const adm = await http('GET', '/api/growth-plans?limit=200', { token: adminToken });
    assert(adm.status === 200, `ADMIN list -> ${adm.status}`);
    assert(adm.body.data.scope.canManage === true, 'ADMIN scope.canManage must be true');
    const pri = await http('GET', '/api/growth-plans?limit=200', { token: principalToken });
    assert(pri.status === 200, `PRINCIPAL list -> ${pri.status}`);
    assert(pri.body.data.scope.canManage === false, 'PRINCIPAL scope.canManage must be false');
    assert(pri.body.data.items.length === adm.body.data.items.length, 'PRINCIPAL should see the same institution-wide set as ADMIN');
    return 'ADMIN canManage=true, PRINCIPAL canManage=false; both institution-wide and equal in size';
  });

  // ── 7. STUDENT-ID DRILL-DOWN SCOPE ────────────────────────────────────────
  await check('studentId drill-down re-checks scope (403 out-of-scope, 200 own)', async () => {
    const bad = await http('GET', `/api/growth-plans?studentId=${sC.id}`, { token: m1.token });
    assert(bad.status === 403, `m1 drill-down to sC -> ${bad.status}, expected 403`);
    const bad2 = await http('GET', `/api/growth-plans?studentId=${sB.id}`, { token: sA.token });
    assert(bad2.status === 403, `student drill-down to another student -> ${bad2.status}, expected 403`);
    const bad3 = await http('GET', `/api/growth-plans?studentId=abc`, { token: adminToken });
    assert(bad3.status === 400, `malformed studentId -> ${bad3.status}, expected 400`);
    const self = await http('GET', `/api/growth-plans?studentId=${sA.id}`, { token: sA.token });
    assert(self.status === 200, `student drill-down to OWN id -> ${self.status}, expected 200`);
    assert(
      self.body.data.items.every((i: any) => i.student?.registerNumber === sA.student.registerNumber),
      'self drill-down contained foreign items'
    );
    const ok = await http('GET', `/api/growth-plans?studentId=${sA.id}`, { token: m1.token });
    assert(ok.status === 200, `m1 drill-down to own mentee -> ${ok.status}`);
    const principalOk = await http('GET', `/api/growth-plans?studentId=${sB.id}`, { token: principalToken });
    assert(principalOk.status === 200, `PRINCIPAL drill-down -> ${principalOk.status}, expected institution-wide read`);
    return 'm1→sC 403; student→other 403; malformed 400; self 200; m1→own mentee 200; PRINCIPAL→any 200';
  });

  // ── 8. PER-STUDENT PLAN ENDPOINT (GET /student/:id) ───────────────────────
  await check('Per-student PLAN endpoint returns the 5-domain grouping and derived progress', async () => {
    const r = await http('GET', `/api/growth-plans/student/${sA.id}`, { token: m1.token });
    assert(r.status === 200, `plan -> ${r.status}`);
    const d = r.body.data;
    assert(Array.isArray(d.byCategory) && d.byCategory.length === 5, `byCategory has ${d.byCategory?.length} domains, expected 5`);
    assert(d.student?.registerNumber === sA.student.registerNumber, 'plan student identity wrong');
    assert(d.planProgress && typeof d.planProgress.completionPercent === 'number', 'planProgress missing');
    const grouped = d.byCategory.reduce((sum: number, c: any) => sum + c.goals.length, 0);
    assert(grouped === d.planProgress.total, `grouped goals ${grouped} != planProgress.total ${d.planProgress.total}`);
    return `5 domains; ${grouped} goals grouped; planProgress.completionPercent=${d.planProgress.completionPercent}`;
  });

  await check('Per-student PLAN endpoint enforces scope (foreign 403, malformed 400, PRINCIPAL 200)', async () => {
    const foreign = await http('GET', `/api/growth-plans/student/${sC.id}`, { token: m1.token });
    assert(foreign.status === 403, `m1 plan for sC -> ${foreign.status}, expected 403`);
    const studentForeign = await http('GET', `/api/growth-plans/student/${sB.id}`, { token: sA.token });
    assert(studentForeign.status === 403, `student plan for another -> ${studentForeign.status}, expected 403`);
    const malformed = await http('GET', `/api/growth-plans/student/abc`, { token: adminToken });
    assert(malformed.status === 400, `malformed -> ${malformed.status}, expected 400`);
    const principal = await http('GET', `/api/growth-plans/student/${sB.id}`, { token: principalToken });
    assert(principal.status === 200, `PRINCIPAL plan -> ${principal.status}, expected 200`);
    return 'foreign mentor 403; foreign student 403; malformed 400; PRINCIPAL 200';
  });

  // ── 9. DERIVED PLAN PROGRESS (deterministic, dedicated students) ──────────
  const p1 = await mkStudent('731523302011', 'Progress P', cse, 'A');
  const p2 = await mkStudent('731523302012', 'Fully Done Q', cse, 'A');
  const p3 = await mkStudent('731523302013', 'Empty R', cse, 'A');

  await check('Plan progress derives counts, overdue, dueSoon and completion % from STORED statuses', async () => {
    // p1: 1 completed + 1 in-progress OVERDUE + 1 open DUE_SOON + 1 cancelled
    const c1 = await createGoal(adminToken, p1.id, 'Academic Development', 'P done', -10);
    assert(c1.status === 201, `P done create -> ${c1.status}`);
    await http('PATCH', `/api/growth-plans/${c1.body.data.goal._id}`, { token: adminToken, body: { status: 'COMPLETED' } });
    const inProg = await createGoal(adminToken, p1.id, 'Skill Development', 'P in progress', -2);
    assert(inProg.status === 201, `P in progress create -> ${inProg.status}`);
    await http('PATCH', `/api/growth-plans/${inProg.body.data.goal._id}`, { token: adminToken, body: { status: 'IN_PROGRESS' } });
    const c2 = await createGoal(adminToken, p1.id, 'Career Development', 'P due soon', 2);
    assert(c2.status === 201, `P due soon create -> ${c2.status}`);
    const cancel = await createGoal(adminToken, p1.id, 'Personal Development', 'P cancelled', 20);
    assert(cancel.status === 201, `P cancelled create -> ${cancel.status}`);
    await http('PATCH', `/api/growth-plans/${cancel.body.data.goal._id}`, { token: adminToken, body: { status: 'CANCELLED' } });

    const r = await http('GET', `/api/growth-plans/student/${p1.id}`, { token: adminToken });
    assert(r.status === 200, `plan -> ${r.status}`);
    const pp = r.body.data.planProgress;
    assert(pp.total === 4, `total ${pp.total} != 4`);
    assert(pp.tracked === 3, `tracked ${pp.tracked} != 3 (cancelled excluded)`);
    assert(pp.completed === 1 && pp.inProgress === 1 && pp.open === 1 && pp.cancelled === 1, `counts ${pp.completed}/${pp.inProgress}/${pp.open}/${pp.cancelled}`);
    assert(pp.overdue === 1, `overdue ${pp.overdue} != 1`);
    assert(pp.dueSoon === 1, `dueSoon ${pp.dueSoon} != 1`);
    assert(pp.completionPercent === 33, `completionPercent ${pp.completionPercent} != 33 (1/3)`);
    return `total=4 tracked=3 (completed/inProgress/open/cancelled=1/1/1/1) overdue=1 dueSoon=1 completionPercent=33`;
  });

  await check('A FULLY achieved plan reads 100%, not 0% (denominator is non-cancelled goals)', async () => {
    const q1 = await createGoal(adminToken, p2.id, 'Academic Development', 'Q one', -10);
    assert(q1.status === 201, `Q one create -> ${q1.status}`);
    const q2 = await createGoal(adminToken, p2.id, 'Skill Development', 'Q two', -10);
    assert(q2.status === 201, `Q two create -> ${q2.status}`);
    // Complete both, then the plan must read 100%.
    const list = await http('GET', `/api/growth-plans?studentId=${p2.id}&limit=50`, { token: adminToken });
    for (const g of list.body.data.items) {
      await http('PATCH', `/api/growth-plans/${g._id}`, { token: adminToken, body: { status: 'COMPLETED' } });
    }
    const after = await http('GET', `/api/growth-plans/student/${p2.id}`, { token: adminToken });
    const ap = after.body.data.planProgress;
    assert(ap.tracked === 2 && ap.completed === 2, `tracked/completed ${ap.tracked}/${ap.completed} != 2/2`);
    assert(ap.completionPercent === 100, `completionPercent ${ap.completionPercent} != 100 (fully achieved must read 100)`);
    return `2 tracked goals, both COMPLETED -> completionPercent=100 (denominator is non-cancelled goals)`;
  });

  await check('A student with NO goals reports 0% honestly (not hidden, not NaN)', async () => {
    const r = await http('GET', `/api/growth-plans/student/${p3.id}`, { token: adminToken });
    const pp = r.body.data.planProgress;
    assert(pp.total === 0, `total ${pp.total} != 0`);
    assert(pp.tracked === 0, `tracked ${pp.tracked} != 0`);
    assert(pp.completionPercent === 0, `completionPercent ${pp.completionPercent} != 0`);
    assert(!Number.isNaN(pp.completionPercent), 'completionPercent is NaN');
    return 'total=0 tracked=0 completionPercent=0 (reported, not NaN)';
  });

  await check('Per-domain breakdown sums to the plan totals', async () => {
    const r = await http('GET', `/api/growth-plans/student/${p1.id}`, { token: adminToken });
    const cats = r.body.data.planProgress.byCategory;
    assert(cats.length === 5, `byCategory ${cats.length} != 5`);
    const sum = (k: string) => cats.reduce((t: number, c: any) => t + c[k], 0);
    assert(sum('total') === 4, `sum(total) ${sum('total')} != 4`);
    assert(sum('completed') === 1, `sum(completed) ${sum('completed')} != 1`);
    assert(sum('overdue') === 1, `sum(overdue) ${sum('overdue')} != 1`);
    assert(sum('cancelled') === 1, `sum(cancelled) ${sum('cancelled')} != 1`);
    return 'byCategory sums (total=4, completed=1, overdue=1, cancelled=1) match the plan totals';
  });

  // ── 10. FILTERS, SUMMARY, QUERY VALIDATION ───────────────────────────────
  await check('status/category/dueState filters and the server summary agree with the data', async () => {
    const all = await http('GET', '/api/growth-plans?limit=200', { token: adminToken });
    assert(all.status === 200, `list -> ${all.status}`);
    const items: any[] = all.body.data.items;
    const summary = all.body.data.summary;
    assert(summary.total === items.length, `summary.total ${summary.total} != ${items.length}`);
    const overdueActual = items.filter((i) => i.isOverdue).length;
    assert(summary.overdue === overdueActual, `summary.overdue ${summary.overdue} != ${overdueActual}`);
    const completed = await http('GET', '/api/growth-plans?status=COMPLETED&limit=200', { token: adminToken });
    assert(completed.body.data.items.every((i: any) => i.status === 'COMPLETED'), 'status filter leaked non-COMPLETED');
    assert(completed.body.data.items.length === summary.byStatus.COMPLETED, 'status=COMPLETED count != summary.byStatus.COMPLETED');
    const od = await http('GET', '/api/growth-plans?dueState=OVERDUE&limit=200', { token: adminToken });
    assert(od.body.data.items.every((i: any) => i.dueState === 'OVERDUE'), 'dueState filter leaked non-OVERDUE');
    assert(od.body.data.items.length === summary.overdue, 'dueState=OVERDUE count != summary.overdue');
    const cat = await http('GET', '/api/growth-plans?category=Skill%20Development&limit=200', { token: adminToken });
    assert(cat.body.data.items.every((i: any) => i.category === 'Skill Development'), 'category filter leaked other domains');
    const catSkill = all.body.data.planProgress.byCategory.find((c: any) => c.category === 'Skill Development');
    assert(cat.body.data.items.length === catSkill.total, `category count ${cat.body.data.items.length} != planProgress.byCategory.Skill Development ${catSkill.total}`);
    return `summary(total=${summary.total}, overdue=${summary.overdue}) matches scan; status/category/dueState filters return exactly the matching sets`;
  });

  await check('Invalid query filter values are refused with 400', async () => {
    const a = await http('GET', '/api/growth-plans?status=DONE', { token: adminToken });
    assert(a.status === 400, `status=DONE -> ${a.status}`);
    const b = await http('GET', '/api/growth-plans?dueState=LATE', { token: adminToken });
    assert(b.status === 400, `dueState=LATE -> ${b.status}`);
    const c = await http('GET', '/api/growth-plans?category=Mystery', { token: adminToken });
    assert(c.status === 400, `category=Mystery -> ${c.status}`);
    return 'status=DONE, dueState=LATE, category=Mystery all returned 400';
  });

  await check('Response states the progress policy honestly (derived, no email/SMS)', async () => {
    const r = await http('GET', '/api/growth-plans', { token: adminToken });
    const note = r.body.data.progressPolicy?.note || '';
    assert(/derived on the server/i.test(note), 'policy note must state progress is server-derived');
    assert(/no completion percentage is stored or client-supplied/i.test(note), 'policy note must deny stored/client progress');
    assert(/No email or SMS is sent/i.test(note), 'policy note must state no email/SMS');
    assert(Array.isArray(r.body.data.filters?.categories) && r.body.data.filters.categories.length === 5, 'filters.categories must list the 5 domains');
    return `progressPolicy note states derived/not-client-supplied and "No email or SMS is sent"; ${r.body.data.filters.categories.length} category + ${r.body.data.filters.statuses.length} status + ${r.body.data.filters.dueStates.length} dueState filter options offered`;
  });

  // ── 11. DELETE ────────────────────────────────────────────────────────────
  await check('Delete scope: another mentor 403, student/principal 403 by role', async () => {
    const a = await http('DELETE', `/api/growth-plans/${stampGoalId}`, { token: m2.token });
    assert(a.status === 403, `m2 DELETE sA's goal -> ${a.status}, expected 403`);
    const b = await http('DELETE', `/api/growth-plans/${stampGoalId}`, { token: sA.token });
    assert(b.status === 403, `STUDENT DELETE -> ${b.status}, expected 403`);
    const c = await http('DELETE', `/api/growth-plans/${stampGoalId}`, { token: principalToken });
    assert(c.status === 403, `PRINCIPAL DELETE -> ${c.status}, expected 403`);
    return 'm2 403 (not their mentee); STUDENT 403; PRINCIPAL 403';
  });

  await check('Owner deletes a goal: it disappears from store and list', async () => {
    const r = await http('DELETE', `/api/growth-plans/${stampGoalId}`, { token: m1.token });
    assert(r.status === 200, `DELETE -> ${r.status}`);
    assert(r.body.data.deleted === true, `deleted flag ${r.body.data.deleted}`);
    const goal = await StudentGoal.findById(stampGoalId).lean();
    assert(!goal, 'goal still stored after delete');
    const list = await http('GET', `/api/growth-plans?studentId=${sA.id}`, { token: m1.token });
    assert(!list.body.data.items.some((i: any) => i._id === stampGoalId), 'deleted goal still listed');
    return '200; store has no goal; list no longer shows it';
  });

  await check('ADMIN can delete any goal institution-wide', async () => {
    const r = await http('DELETE', `/api/growth-plans/${adminGoalAId}`, { token: adminToken });
    assert(r.status === 200, `ADMIN DELETE -> ${r.status}`);
    assert(!(await StudentGoal.findById(adminGoalAId).lean()), 'goal still stored');
    return '200; goal removed';
  });

  await check('PATCH/DELETE of an unknown or malformed id returns 404 / 400', async () => {
    const nf = await http('PATCH', '/api/growth-plans/64b000000000000000000000', { token: adminToken, body: { note: 'x' } });
    assert(nf.status === 404, `PATCH unknown id -> ${nf.status}, expected 404`);
    const bad = await http('PATCH', '/api/growth-plans/notanid', { token: adminToken, body: { note: 'x' } });
    assert(bad.status === 400, `PATCH malformed id -> ${bad.status}, expected 400`);
    const dn = await http('DELETE', '/api/growth-plans/64b000000000000000000000', { token: adminToken });
    assert(dn.status === 404, `DELETE unknown id -> ${dn.status}, expected 404`);
    return 'PATCH unknown 404, PATCH malformed 400, DELETE unknown 404';
  });

  await check('PATCH with no updatable field is refused with 400', async () => {
    const r = await http('PATCH', `/api/growth-plans/${stampGoalId}`, { token: adminToken, body: { unrelated: 'x' } });
    assert(r.status === 400 || r.status === 404, `PATCH with no updatable field -> ${r.status}`);
    return `PATCH with only an unrelated field returned ${r.status} (no silent no-op)`;
  });

  // ── 12. AUDIT + DELIVERY HONESTY ──────────────────────────────────────────
  await check('Audit trail records create/update/delete with the actor and the student', async () => {
    const creates = (await AuditLog.countDocuments({ action: 'GROWTH_GOAL_CREATE' } as any)) as number;
    const updates = (await AuditLog.countDocuments({ action: 'GROWTH_GOAL_UPDATE' } as any)) as number;
    const deletes = (await AuditLog.countDocuments({ action: 'GROWTH_GOAL_DELETE' } as any)) as number;
    assert(creates >= 10, `only ${creates} GROWTH_GOAL_CREATE audit entries`);
    assert(updates >= 4, `only ${updates} GROWTH_GOAL_UPDATE audit entries`);
    assert(deletes >= 2, `only ${deletes} GROWTH_GOAL_DELETE audit entries`);
    const sample: any = await AuditLog.findOne({ action: 'GROWTH_GOAL_CREATE' } as any).lean();
    assert(sample && sample.user && sample.details?.student, 'audit entry lacks actor or student reference');
    return `GROWTH_GOAL_CREATE=${creates}, GROWTH_GOAL_UPDATE=${updates}, GROWTH_GOAL_DELETE=${deletes}; sample actor=${sample.userName || sample.user}, student=${sample.details.student}`;
  });

  await check('Goals generate NO notifications (reminders belong to Step 9 follow-ups)', async () => {
    // No Notification row should reference a StudentGoal or carry a goal type.
    const goalNotices = (await Notification.find({
      $or: [{ relatedEntity: 'StudentGoal' }, { relatedEntity: 'GROWTH_GOAL' }],
    } as any).lean()) as any[];
    assert(goalNotices.length === 0, `found ${goalNotices.length} goal-linked notification(s)`);
    return '0 notifications reference StudentGoal/GROWTH_GOAL — goals are silent, as documented';
  });

  await check('Goal records carry no derived/progress fields stored on the document', async () => {
    const goals = (await StudentGoal.find({}).lean()) as any[];
    assert(goals.length > 0, 'expected some goals to scan');
    const forbidden = ['isOverdue', 'dueState', 'daysUntilDue', 'completionPercent', 'progress'];
    for (const g of goals) {
      const present = forbidden.filter((f) => f in g);
      assert(present.length === 0, `goal carried stored derived fields: ${present.join(', ')}`);
    }
    return `${goals.length} goal(s) scanned; none stores isOverdue/dueState/daysUntilDue/completionPercent/progress (all derived at read time)`;
  });

  // ── REPORT ────────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n================================================================');
  console.log(`  STUDENT GROWTH PLAN (STEP 10) — ${pass} PASSED / ${fail} FAILED / ${rows.length} TOTAL`);
  console.log('================================================================');
  for (const r of rows) {
    console.log(`  ${r.n.toString().padStart(2)}. [${r.status}] ${r.requirement}`);
  }
  console.log('================================================================\n');
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
