/**
 * DEPARTMENT COMPARISON ANALYTICS (STEP 14) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the EXISTING Step 5 analytics surface over HTTP exactly as
 * the dashboards do. Step 14 EXTENDS that surface; it does not add a dashboard.
 *
 * What is proven here:
 *   - The new GROWTH GOALS block reports stored StudentGoal rows by their
 *     RECORDED status only (Open / In progress / Completed / Cancelled, all
 *     four always present). No completion percentage exists anywhere, a
 *     Cancelled goal is never folded into another bucket, and zero goals is
 *     reported as UNAVAILABLE with an honest reason — never as a silent 0.
 *   - The new FOLLOW-UPS block reports stored EarlyWarningFollowUp rows by
 *     status (all five always present) with counts ONLY — the narrative note is
 *     never read into the summary — and is deliberately distinct from the
 *     warnings block's `pendingFollowUps`.
 *   - Both blocks are CURRENT STATE: an active date range narrows the dated
 *     metrics (counselling sessions really do drop to 0) while the goal and
 *     follow-up counts do not move.
 *   - Both blocks appear on the institution summary AND on every department
 *     comparison row, so the department table can compare them; the department
 *     filter narrows them; per-department rows reconcile with the totals.
 *   - Scope RBAC is unchanged: anonymous 401, STUDENT 403, HOD own department
 *     only (widening is a 403), FACULTY assigned mentees only, ADMIN
 *     institution-wide, PRINCIPAL institution-wide read-only.
 *   - Definitions: the surface now ships 11 metric definitions, the two new
 *     ones state the honesty rules in plain language, and the date note names
 *     growth-goal status as current state.
 *   - Privacy: goal notes, follow-up notes and counselling notes never appear
 *     anywhere in the JSON payload (deep scan).
 *   - Reading analytics creates no notifications, and no mutation route exists.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:analytics-comparison
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('analytics-comparison-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5136;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'analytics-comparison-secret-do-not-use-in-prod';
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

/** Statuses in the canonical order the service promises. */
const GOAL_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const FOLLOW_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED'];

// Unique narrative markers: if any of these appears in the payload, data leaked.
const GOAL_MARK = 'goal-note-marker-7f3a91b2';
const FOLLOW_MARK = 'followup-note-marker-4c8d20e5';
const COUNSEL_MARK = 'counselling-note-marker-91be77aa';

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
    StudentGoal,
    EarlyWarningFollowUp,
    CounsellingRecord,
    Notification,
  } = await import('../models/index.js');

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-AC', startYear: 2023, endYear: 2027 });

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
    const user: any = await mkUser(`ac.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`ac.${empId.toLowerCase()}`, 'Mentor@123');
    return { user, faculty, id: String(faculty._id), token };
  };

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string, year: number) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', dept);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section,
      year,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { user: u, student, id: String(student._id), token };
  };

  await mkUser('ac.hodcse', 'Dr AC HOD CSE', 'HOD', cse);
  const hodCseToken = await login('ac.hodcse', 'Mentor@123');
  await mkUser('ac.hodece', 'Dr AC HOD ECE', 'HOD', ece);

  const m1 = await mkFaculty(cse, 'ACM1', 'Dr AC Mentor One'); // mentor of sA + sB
  const me1 = await mkFaculty(ece, 'ACME1', 'Dr AC Mentor ECE'); // mentor of sD

  const sA = await mkStudent('751523311001', 'Anita AC', cse, 'A', 3);
  const sB = await mkStudent('751523311002', 'Bala AC', cse, 'B', 4);
  const sD = await mkStudent('751523311004', 'Deepa AC', ece, 'A', 3);

  await mkUser('ac.principal', 'Dr Principal AC', 'PRINCIPAL', null);
  const principalToken = await login('ac.principal', 'Mentor@123');
  const adminToken = await login('admin', 'Admin@12345');
  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);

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
  await assign(sD, me1, ece);

  // ── Goals: CSE has 4 (one of each status), ECE has 1 (Open) ───────────────
  const mkGoal = (student: any, status: string, title: string, author: any) =>
    StudentGoal.create({
      student: student.student._id,
      category: 'Academic Development',
      title,
      description: `${title} description`,
      targetDate: '2026-12-31',
      status,
      note: `${GOAL_MARK} ${title}`,
      createdBy: author.user._id,
      createdByName: author.user.fullName,
    } as any);

  await mkGoal(sA, 'OPEN', 'AC Goal Open', m1);
  await mkGoal(sA, 'IN_PROGRESS', 'AC Goal In Progress', m1);
  await mkGoal(sA, 'COMPLETED', 'AC Goal Completed', m1);
  await mkGoal(sA, 'CANCELLED', 'AC Goal Cancelled', m1);
  await mkGoal(sD, 'OPEN', 'AC Goal ECE Open', me1);

  // ── Follow-ups: CSE has 5, ECE has 1 ─────────────────────────────────────
  const mkFollow = (
    student: any,
    status: string,
    key: string,
    subjectCode: string,
    warningType = 'MARKS_DECLINE'
  ) =>
    EarlyWarningFollowUp.create({
      alertKey: key,
      student: student.student._id,
      warningType,
      subjectCode,
      assessmentPeriod: 'IA1-IA2',
      status,
      note: `${FOLLOW_MARK} ${key}`,
      updatedByName: 'Dr AC Mentor',
    } as any);

  await mkFollow(sA, 'OPEN', 'ac-f-a-open', 'AC101');
  await mkFollow(sA, 'ACKNOWLEDGED', 'ac-f-a-ack', 'AC102');
  await mkFollow(sA, 'RESOLVED', 'ac-f-a-res', 'AC103');
  await mkFollow(sB, 'IN_PROGRESS', 'ac-f-b-prog', 'AC201');
  await mkFollow(sB, 'DISMISSED', 'ac-f-b-dis', 'AC202');
  await mkFollow(sD, 'OPEN', 'ac-f-d-open', 'AC301');

  // ── A counselling record (owed only to prove its NOTE never leaks) ────────
  await CounsellingRecord.create({
    student: sA.student._id,
    mentor: m1.faculty._id,
    sessionDate: '2026-03-01',
    date: '2026-03-01',
    categories: ['Academic Development'],
    category: 'Academic Development',
    recordKind: 'INDIVIDUAL',
    challengeObserved: 'AC challenge',
    correctiveAction: 'AC corrective action',
    discussionObservation: `${COUNSEL_MARK} private`,
  } as any);

  const overview = (token: string, qs = '') => http('GET', `/api/analytics/overview${qs}`, { token });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Scope RBAC is unchanged by Step 14 ────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused the overview (401)', async () => {
    const r = await overview('');
    assert(r.status === 401, `overview returned ${r.status}`);
    return '401';
  });

  await check('A STUDENT is refused the analytics surface (403)', async () => {
    const r = await overview(sA.token);
    assert(r.status === 403, `student overview returned ${r.status}`);
    return '403 — analytics is a staff surface only';
  });

  await check('An HOD whose scope is one department cannot widen it (403)', async () => {
    const r = await overview(hodCseToken, `?departmentId=${String(ece._id)}`);
    assert(r.status === 403, `HOD ECE widening returned ${r.status}`);
    return '403 — the department filter can only narrow';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Growth goals block: recorded statuses, no invented percentage ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('ADMIN sees a growth-goals block with exact institution totals (200)', async () => {
    const r = await overview(adminToken);
    assert(r.status === 200, `overview returned ${r.status}`);
    const g = r.body?.data?.overview?.growthPlans;
    assert(g, 'overview.growthPlans is missing');
    assert(g.available === true, `growthPlans.available is ${g.available}`);
    assert(g.total === 5, `growthPlans.total ${g.total} != 5`);
    assert(g.active === 3, `growthPlans.active ${g.active} != 3 (OPEN 2 + IN_PROGRESS 1)`);
    assert(g.completed === 1, `growthPlans.completed ${g.completed} != 1`);
    assert(g.cancelled === 1, `growthPlans.cancelled ${g.cancelled} != 1`);
    return `total 5 = active 3 + completed 1 + cancelled 1`;
  });

  await check('The overall block reconciles: total = active + completed + cancelled', async () => {
    const g = (await overview(adminToken)).body?.data?.overview?.growthPlans;
    assert(g.total === g.active + g.completed + g.cancelled, `total ${g.total} != ${g.active}+${g.completed}+${g.cancelled}`);
    return `${g.total} = ${g.active} + ${g.completed} + ${g.cancelled} (Cancelled never folded away)`;
  });

  await check('Every one of the four statuses ships explicitly, zeros included', async () => {
    const g = (await overview(adminToken)).body?.data?.overview?.growthPlans;
    assert(Array.isArray(g.byStatus), 'byStatus is not an array');
    const keys = g.byStatus.map((s: any) => s.status);
    assert(JSON.stringify(keys) === JSON.stringify(GOAL_STATUSES), `byStatus order/keys were ${keys.join(',')}`);
    const map = Object.fromEntries(g.byStatus.map((s: any) => [s.status, s.count]));
    assert(map.OPEN === 2 && map.IN_PROGRESS === 1 && map.COMPLETED === 1 && map.CANCELLED === 1, `counts ${JSON.stringify(map)}`);
    return `byStatus = ${g.byStatus.map((s: any) => `${s.status}:${s.count}`).join(', ')}`;
  });

  await check('studentsWithGoals / studentsWithoutGoals are honest counts', async () => {
    const g = (await overview(adminToken)).body?.data?.overview?.growthPlans;
    assert(g.studentsWithGoals === 2, `studentsWithGoals ${g.studentsWithGoals} != 2 (sA, sD)`);
    assert(g.studentsWithoutGoals === 1, `studentsWithoutGoals ${g.studentsWithoutGoals} != 1 (sB)`);
    return `2 students have goals, 1 in scope does not`;
  });

  await check('The payload carries NO percentage, ratio or score field anywhere in the block', async () => {
    const g = (await overview(adminToken)).body?.data?.overview?.growthPlans;
    const flat = JSON.stringify(g).toLowerCase();
    for (const bad of ['percentage', 'percent', 'ratio', 'score', 'progresspercent', 'completionrate']) {
      assert(!flat.includes(bad), `growth block mentions "${bad}": ${flat.slice(0, 160)}`);
    }
    return 'no percentage/ratio/score key or word in the growth block';
  });

  await check('Department rows reconcile with the institution totals (CSE 4, ECE 1)', async () => {
    const data = (await overview(adminToken)).body?.data;
    const byCode = Object.fromEntries((data.departments || []).map((d: any) => [d.code, d]));
    const cseRow = byCode.CSE?.growthPlans;
    const eceRow = byCode.ECE?.growthPlans;
    assert(cseRow && eceRow, 'CSE/ECE rows are missing from the department comparison');
    assert(cseRow.total === 4 && cseRow.active === 2 && cseRow.completed === 1 && cseRow.cancelled === 1, `CSE ${JSON.stringify(cseRow)}`);
    assert(eceRow.total === 1 && eceRow.active === 1, `ECE ${JSON.stringify(eceRow)}`);
    const summed = (data.departments || []).reduce((n: number, d: any) => n + (d.growthPlans?.total || 0), 0);
    assert(summed === data.overview.growthPlans.total, `department goals sum ${summed} != overview ${data.overview.growthPlans.total}`);
    return `CSE 4 (active 2) + ECE 1 (active 1) = 5 = overview`;
  });

  await check('The department filter narrows the growth block to that department (400 -> CSE 4)', async () => {
    const r = await overview(adminToken, `?departmentId=${String(cse._id)}`);
    assert(r.status === 200, `filtered overview returned ${r.status}`);
    const g = r.body?.data?.overview?.growthPlans;
    assert(g.total === 4 && g.active === 2, `CSE-only growth block ${JSON.stringify(g)}`);
    assert((r.body?.data?.departments || []).length === 1, 'department rows were not narrowed');
    return `departmentId=CSE -> goals 4, active 2, one department row`;
  });

  await check('FACULTY scope buckets only assigned mentees\u2019 goals (m1 -> 4)', async () => {
    const r = await overview(m1.token);
    assert(r.status === 200, `faculty overview returned ${r.status}`);
    const g = r.body?.data?.overview?.growthPlans;
    assert(g.total === 4, `mentee-scoped goals ${g.total} != 4 (ECE goal must be out of scope)`);
    return `m1 (mentees sA, sB) sees 4 goals — the ECE goal is not in scope`;
  });

  await check('HOD scope buckets only own-department goals (HOD CSE -> 4)', async () => {
    const r = await overview(hodCseToken);
    assert(r.status === 200, `HOD overview returned ${r.status}`);
    assert(r.body?.data?.overview?.growthPlans?.total === 4, `HOD CSE goals ${r.body?.data?.overview?.growthPlans?.total} != 4`);
    return 'HOD CSE sees 4 goals — own department only';
  });

  await check('PRINCIPAL sees the same institution-wide growth totals (5, read-only)', async () => {
    const r = await overview(principalToken);
    assert(r.status === 200, `principal overview returned ${r.status}`);
    assert(r.body?.data?.overview?.growthPlans?.total === 5, `principal goals ${r.body?.data?.overview?.growthPlans?.total} != 5`);
    assert(r.body?.data?.scope?.readOnly === true, 'principal scope is not marked read-only');
    return '5 goals, scope.readOnly true';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Follow-ups block: counts by status, never the narrative note ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('ADMIN sees a follow-ups block with exact institution totals (200)', async () => {
    const r = await overview(adminToken);
    const f = r.body?.data?.overview?.followUps;
    assert(f, 'overview.followUps is missing');
    assert(f.available === true, `followUps.available is ${f.available}`);
    assert(f.total === 6, `followUps.total ${f.total} != 6`);
    assert(f.active === 4, `followUps.active ${f.active} != 4 (OPEN 2 + ACK 1 + IN_PROGRESS 1)`);
    assert(f.resolved === 1, `followUps.resolved ${f.resolved} != 1`);
    assert(f.dismissed === 1, `followUps.dismissed ${f.dismissed} != 1`);
    assert(f.studentsAffected === 3, `followUps.studentsAffected ${f.studentsAffected} != 3`);
    return `total 6 = active 4 + resolved 1 + dismissed 1 across 3 students`;
  });

  await check('Every one of the five statuses ships explicitly, zeros included', async () => {
    const f = (await overview(adminToken)).body?.data?.overview?.followUps;
    const keys = f.byStatus.map((s: any) => s.status);
    assert(JSON.stringify(keys) === JSON.stringify(FOLLOW_STATUSES), `byStatus keys were ${keys.join(',')}`);
    const map = Object.fromEntries(f.byStatus.map((s: any) => [s.status, s.count]));
    assert(
      map.OPEN === 2 && map.ACKNOWLEDGED === 1 && map.IN_PROGRESS === 1 && map.RESOLVED === 1 && map.DISMISSED === 1,
      `counts ${JSON.stringify(map)}`
    );
    return `byStatus = ${f.byStatus.map((s: any) => `${s.status}:${s.count}`).join(', ')}`;
  });

  await check('Department rows carry the follow-ups breakdown (CSE 5/active 3, ECE 1/active 1)', async () => {
    const data = (await overview(adminToken)).body?.data;
    const byCode = Object.fromEntries((data.departments || []).map((d: any) => [d.code, d]));
    assert(byCode.CSE?.followUps?.total === 5 && byCode.CSE?.followUps?.active === 3, `CSE ${JSON.stringify(byCode.CSE?.followUps)}`);
    assert(byCode.ECE?.followUps?.total === 1 && byCode.ECE?.followUps?.active === 1, `ECE ${JSON.stringify(byCode.ECE?.followUps)}`);
    return 'CSE 5 (active 3) + ECE 1 (active 1) = 6 = overview';
  });

  await check('The follow-ups block is distinct from warnings.pendingFollowUps', async () => {
    const o = (await overview(adminToken)).body?.data?.overview;
    assert(typeof o.followUps.total === 'number', 'followUps.total is not a number');
    assert(typeof o.warnings.pendingFollowUps === 'number', 'warnings.pendingFollowUps is not a number');
    const defs = (await overview(adminToken)).body?.data?.definitions as any[];
    const def = defs.find((d) => d.id === 'follow-ups');
    assert(/pending follow-ups/i.test(def.definition), 'the definition does not explain the difference from pending follow-ups');
    return `records on file = ${o.followUps.total}; current pending alerts = ${o.warnings.pendingFollowUps}; definition distinguishes them`;
  });

  await check('FACULTY scope buckets only assigned mentees\u2019 follow-ups (m1 -> 5)', async () => {
    const f = (await overview(m1.token)).body?.data?.overview?.followUps;
    assert(f.total === 5 && f.active === 3, `mentee-scoped follow-ups ${JSON.stringify(f)}`);
    return `m1 sees 5 follow-up records (active 3) — the ECE record is out of scope`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Zero vs unavailable, and current-state semantics ──────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A date range really narrows dated metrics but never moves the current-state blocks', async () => {
    const r = await overview(adminToken, '?from=2030-01-01&to=2030-12-31');
    assert(r.status === 200, `range overview returned ${r.status}`);
    const o = r.body?.data?.overview;
    assert(r.body?.data?.filters?.applied?.from === '2030-01-01', `filters.applied.from is ${r.body?.data?.filters?.applied?.from}`);
    assert(o.counselling.sessions === 0, `the range did not narrow counselling sessions (got ${o.counselling.sessions})`);
    assert(o.growthPlans.total === 5, `growth goals moved with the range (${o.growthPlans.total} != 5)`);
    assert(o.followUps.total === 6, `follow-ups moved with the range (${o.followUps.total} != 6)`);
    return `counselling 0 (range applied) while goals 5 and follow-ups 6 hold — CURRENT STATE`;
  });

  await check('A department with no goals reports UNAVAILABLE, not a silent zero', async () => {
    const emptyDept: any = await Department.create({ code: 'ACZ', name: 'Analytics Empty Department' } as any);
    await mkStudent('751523311077', 'Zara AC', emptyDept, 'A', 3);
    const r = await overview(adminToken, `?departmentId=${String(emptyDept._id)}`);
    assert(r.status === 200, `empty-dept overview returned ${r.status}`);
    const g = r.body?.data?.overview?.growthPlans;
    assert(g.available === false, `growthPlans.available is ${g.available} for a department with no goals`);
    assert(g.total === 0, `growthPlans.total is ${g.total} for a department with no goals`);
    assert(typeof g.unavailableReason === 'string' && /no growth goal is stored/i.test(g.unavailableReason), `reason: ${g.unavailableReason}`);
    const row = (r.body?.data?.departments || [])[0];
    assert(row?.dataAvailability?.growthPlans === false, 'the department dataAvailability flag did not follow');
    assert(row?.growthPlans?.total === 0, 'the zero count was not preserved on the department row');
    return `available=false, total=0, reason "${g.unavailableReason.slice(0, 80)}..."`;
  });

  await check('The same department reports UNAVAILABLE for follow-ups too', async () => {
    const emptyDept: any = await Department.findOne({ code: 'ACZ' } as any);
    const r = await overview(adminToken, `?departmentId=${String(emptyDept._id)}`);
    const f = r.body?.data?.overview?.followUps;
    assert(f.available === false, `followUps.available is ${f.available}`);
    assert(f.total === 0, `followUps.total is ${f.total}`);
    assert(typeof f.unavailableReason === 'string' && /no early-warning follow-up record/i.test(f.unavailableReason), `reason: ${f.unavailableReason}`);
    return `available=false, total=0, honest reason`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Definitions, date note and privacy ────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('The surface now ships 11 metric definitions, both new ones present', async () => {
    const defs = (await overview(adminToken)).body?.data?.definitions as any[];
    assert(Array.isArray(defs) && defs.length === 11, `definitions length ${defs?.length} != 11`);
    const ids = defs.map((d) => d.id);
    assert(ids.includes('growth-plans'), `growth-plans definition missing (ids: ${ids.join(',')})`);
    assert(ids.includes('follow-ups'), `follow-ups definition missing (ids: ${ids.join(',')})`);
    assert(defs.every((d) => typeof d.definition === 'string' && d.definition.length > 20), 'a definition ships empty');
    return `11 definitions incl. growth-plans + follow-ups`;
  });

  await check('The new definitions state the honesty rules in plain language', async () => {
    const defs = (await overview(adminToken)).body?.data?.definitions as any[];
    const growthDef = defs.find((d) => d.id === 'growth-plans').definition as string;
    const followDef = defs.find((d) => d.id === 'follow-ups').definition as string;
    assert(/no completion percentage/i.test(growthDef), `growth definition does not deny percentages: ${growthDef.slice(0, 120)}`);
    assert(/cancelled is never silently folded/i.test(growthDef), 'growth definition does not protect the Cancelled bucket');
    assert(/narrative note is never read/i.test(followDef), `follow-up definition does not protect the note: ${followDef.slice(0, 120)}`);
    assert(/current state/i.test(growthDef) && /current state/i.test(followDef), 'the definitions do not declare current-state semantics');
    return 'both definitions carry the no-percentage / no-note / current-state wording';
  });

  await check('The date note names growth-goal status as CURRENT STATE', async () => {
    const note = String((await overview(adminToken)).body?.data?.dateNote || '');
    assert(/CURRENT STATE/i.test(note), 'date note lost the CURRENT STATE sentence');
    assert(/growth-goal status/i.test(note), `date note does not mention growth-goal status: ${note.slice(0, 160)}`);
    return note.slice(0, 120) + '...';
  });

  await check('No goal, follow-up or counselling NOTE text appears anywhere in the payload', async () => {
    const r = await overview(adminToken);
    const flat = JSON.stringify(r.body);
    assert(!flat.includes(GOAL_MARK), 'a growth-goal note leaked into the analytics payload');
    assert(!flat.includes(FOLLOW_MARK), 'a follow-up note leaked into the analytics payload');
    assert(!flat.includes(COUNSEL_MARK), 'a counselling note leaked into the analytics payload');
    return 'deep scan: no narrative marker found in the whole response';
  });

  await check('Reading analytics creates NO notifications, and there is no mutation route', async () => {
    const before = await Notification.countDocuments({} as any);
    await overview(adminToken);
    await overview(hodCseToken);
    await overview(m1.token);
    const after = await Notification.countDocuments({} as any);
    assert(after === before, `notification count moved ${before} -> ${after}`);
    const post = await http('POST', '/api/analytics/overview', { token: adminToken, body: {} });
    assert(post.status === 404 || post.status === 405, `POST /api/analytics/overview returned ${post.status}`);
    return `notifications ${before} -> ${after}; POST -> ${post.status} (read-only surface)`;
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
  console.log(failed === 0 ? '\nALL ANALYTICS-COMPARISON TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
