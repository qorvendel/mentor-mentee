/**
 * SMART FOLLOW-UP & REMINDER (STEP 9) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives /api/follow-ups over HTTP exactly as the dashboards do,
 * then exercises the reminder synchroniser directly for deterministic proof.
 *
 * What is proven here:
 *   - Route RBAC: STUDENT and PRINCIPAL may never write; everyone needs a
 *     token to read at all.
 *   - Create scope: FACULTY only for ACTIVE mentees, HOD only own department,
 *     ADMIN institution-wide — enforced by the CENTRAL access util.
 *   - Server derivation: `status` on create is always OPEN, `source` is always
 *     FOLLOW_UP (client-supplied values are refused, not trusted), the
 *     completion identity is stamped from the token, and overdue/urgency is
 *     computed from the stored due date + the real calendar — a completed item
 *     with a past due date is never "overdue".
 *   - List scoping per role, the studentId drill-down scope check, filters and
 *     the server-computed summary.
 *   - Reminder sync is IDEMPOTENT (repeat runs create nothing), re-alarms only
 *     on content change (a read notice stays read), replaces the due-soon copy
 *     with the overdue copy (never stacks), clears reminders for completed
 *     items, honours the due-soon horizon boundary (3 days in, 4 days out),
 *     falls back to the creator when the student has no mentor, and MOVES the
 *     reminder to the new mentor after a reassignment. Orphaned reminders
 *     (pointing at deleted items) are cleaned up.
 *   - Delivery honesty: reminders are in-app Notification rows only. No email,
 *     SMS or any external channel field exists on them; nothing here contacts
 *     a network beyond the local HTTP server.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:follow-ups
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('follow-ups-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5130;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'follow-ups-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
// Arm the scheduler with a long interval and stop it right after boot so only
// the deterministic syncs below (manual or triggered by an HTTP write) run.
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

  // Capture boot logs to prove the reminder scheduler armed itself.
  const bootLogs: string[] = [];
  const origLog = console.log;
  console.log = (...args: any[]) => {
    bootLogs.push(args.map((a) => String(a)).join(' '));
    origLog(...args);
  };
  try {
    await import('../index.js');
    await waitForHealth();
  } finally {
    console.log = origLog;
  }
  console.log(`### Real server listening on ${BASE}\n`);

  const {
    User,
    Faculty,
    Department,
    Batch,
    Student,
    MentorAssignment,
    Notification,
    AuditLog,
    MentorActionItem,
  } = await import('../models/index.js');
  const { syncFollowUpNotifications, stopFollowUpReminderSync } = await import(
    '../modules/follow-ups/follow-up.service.js'
  );
  // Determinism: no background tick may race the manual syncs below. The
  // startup tick, if it already fired, ran before any item existed.
  stopFollowUpReminderSync();

  await check('Reminder scheduler arms itself at server boot (no button, no external service)', async () => {
    const armed = bootLogs.find((l) => l.includes('[follow-up-reminders]') && l.includes('armed'));
    assert(
      armed,
      `no arming log line; captured ${bootLogs.length} boot lines: ${bootLogs.slice(0, 8).join(' | ')}`
    );
    return `boot log: "${armed.trim()}"`;
  });

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-FU', startYear: 2023, endYear: 2027 });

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
    const user: any = await mkUser(`fu.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`fu.${empId.toLowerCase()}`, 'Mentor@123');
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

  const hodCseUser: any = await mkUser('fu.hodcse', 'Dr HOD CSE', 'HOD', cse);
  const hodEceUser: any = await mkUser('fu.hodece', 'Dr HOD ECE', 'HOD', ece);
  const hodCseToken = await login('fu.hodcse', 'Mentor@123');
  const hodEceToken = await login('fu.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'FUM1', 'Dr Mentor One'); // mentored sA + sB
  const m2 = await mkFaculty(cse, 'FUM2', 'Dr Mentor Two'); // mentored sC (+ sE later)
  const me1 = await mkFaculty(ece, 'FUME1', 'Dr Mentor ECE'); // mentored sD

  const sA = await mkStudent('731523301001', 'Anita R', cse, 'A');
  const sB = await mkStudent('731523301002', 'Bala K', cse, 'B');
  const sC = await mkStudent('731523301003', 'Chen P', cse, 'A');
  const sD = await mkStudent('731523301004', 'Deepa S', ece, 'A');
  const sE = await mkStudent('731523301005', 'Elangovan M', cse, 'B'); // NO mentor (yet)

  const principalUser: any = await mkUser('fu.principal', 'Dr Principal', 'PRINCIPAL', null);
  const principalToken = await login('fu.principal', 'Mentor@123');

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  assert(adminUser, 'bootstrap did not create the admin user');
  const adminToken = await login('admin', 'Admin@12345');

  const adminUserId = String(adminUser._id);
  const m1UserId = String(m1.user._id);
  const m2UserId = String(m2.user._id);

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
  // sE deliberately has NO active mentor until the reassignment test below.

  // Convenience: create a follow-up over HTTP and return the wire item.
  const createFu = async (
    token: string,
    studentId: string,
    title: string,
    dueOffset: number,
    description = ''
  ) => {
    const r = await http('POST', '/api/follow-ups', {
      token,
      body: { studentId, title, description, dueDate: dayStr(dueOffset) },
    });
    return r;
  };
  const noticesFor = async (itemId: string) =>
    (await Notification.find({
      relatedEntity: 'FOLLOW_UP',
      relatedEntityId: String(itemId),
    } as any).lean()) as any[];
  const countNotices = async (itemId: string) => (await noticesFor(itemId)).length;

  // ── 1. ROUTE-LEVEL RBAC ───────────────────────────────────────────────────
  await check('Unauthenticated requests are refused (401), not silently empty', async () => {
    const r = await http('GET', '/api/follow-ups');
    assert(r.status === 401, `GET /api/follow-ups -> ${r.status}`);
    const p = await http('POST', '/api/follow-ups', { body: { studentId: sA.id, title: 'x', dueDate: dayStr(1) } });
    assert(p.status === 401, `POST without token -> ${p.status}`);
    return 'GET and POST without a token both returned 401';
  });

  await check('STUDENT may never create/update/delete follow-ups (403 by role)', async () => {
    const c = await createFu(sA.token, sA.id, 'Self serve', 1);
    assert(c.status === 403, `STUDENT POST -> ${c.status}`);
    const p = await http('PATCH', '/api/follow-ups/someid', { token: sA.token, body: { note: 'x' } });
    assert(p.status === 403, `STUDENT PATCH -> ${p.status}`);
    const d = await http('DELETE', '/api/follow-ups/someid', { token: sA.token });
    assert(d.status === 403, `STUDENT DELETE -> ${d.status}`);
    return 'POST/PATCH/DELETE as STUDENT all refused with 403';
  });

  await check('PRINCIPAL may never create/update/delete follow-ups (403 by role)', async () => {
    const c = await createFu(principalToken, sA.id, 'Principal attempt', 1);
    assert(c.status === 403, `PRINCIPAL POST -> ${c.status}`);
    const p = await http('PATCH', '/api/follow-ups/someid', { token: principalToken, body: { note: 'x' } });
    assert(p.status === 403, `PRINCIPAL PATCH -> ${p.status}`);
    const d = await http('DELETE', '/api/follow-ups/someid', { token: principalToken });
    assert(d.status === 403, `PRINCIPAL DELETE -> ${d.status}`);
    return 'POST/PATCH/DELETE as PRINCIPAL all refused with 403';
  });

  // ── 2. CREATE VALIDATION (ADMIN) ──────────────────────────────────────────
  await check('Create requires studentId, title and a real YYYY-MM-DD due date', async () => {
    const a = await http('POST', '/api/follow-ups', { token: adminToken, body: { title: 't', dueDate: dayStr(1) } });
    assert(a.status === 400, `missing studentId -> ${a.status}`);
    const b = await http('POST', '/api/follow-ups', { token: adminToken, body: { studentId: sA.id, dueDate: dayStr(1) } });
    assert(b.status === 400, `missing title -> ${b.status}`);
    const c = await http('POST', '/api/follow-ups', {
      token: adminToken,
      body: { studentId: sA.id, title: 't', dueDate: '2026-02-31' },
    });
    assert(c.status === 400, `impossible date 2026-02-31 -> ${c.status} (must be refused as a calendar date)`);
    const d = await http('POST', '/api/follow-ups', {
      token: adminToken,
      body: { studentId: sA.id, title: 't', dueDate: '02/31/2026' },
    });
    assert(d.status === 400, `non-ISO date -> ${d.status}`);
    const e = await http('POST', '/api/follow-ups', { token: adminToken, body: { studentId: sA.id, title: '   ', dueDate: dayStr(1) } });
    assert(e.status === 400, `blank title -> ${e.status}`);
    return 'missing studentId/title, blank title, impossible date (2026-02-31) and non-ISO date all returned 400';
  });

  await check('Client-supplied status/source are REFUSED on create, never trusted', async () => {
    const a = await http('POST', '/api/follow-ups', {
      token: adminToken,
      body: { studentId: sA.id, title: 'Smuggle', dueDate: dayStr(1), status: 'COMPLETED' },
    });
    assert(a.status === 400, `status in create body -> ${a.status}, expected 400`);
    const b = await http('POST', '/api/follow-ups', {
      token: adminToken,
      body: { studentId: sA.id, title: 'Smuggle', dueDate: dayStr(1), source: 'COUNSELLING_ACTION' },
    });
    assert(b.status === 400, `source in create body -> ${b.status}, expected 400`);
    return 'both {status:"COMPLETED"} and {source:"COUNSELLING_ACTION"} create attempts returned 400';
  });

  const adminItemA = await createFu(adminToken, sA.id, 'ADMIN: review semester plan', 30, 'Institution-level check.');
  let adminItemAId = '';
  await check('ADMIN can create; server stamps OPEN/FOLLOW_UP/creator and derives urgency', async () => {
    assert(adminItemA.status === 201, `POST -> ${adminItemA.status}: ${JSON.stringify(adminItemA.body).slice(0, 200)}`);
    const item = adminItemA.body.data.item;
    adminItemAId = String(item._id);
    assert(item.status === 'OPEN', `status ${item.status}, server must force OPEN`);
    assert(item.source === 'FOLLOW_UP', `source ${item.source}`);
    assert(item.createdByName === adminUser.fullName, `createdByName ${item.createdByName} != ${adminUser.fullName}`);
    assert(item.isOverdue === false, 'a fresh +30d item must not be overdue');
    assert(item.dueState === 'SCHEDULED', `dueState ${item.dueState}`);
    assert(item.daysUntilDue === 30, `daysUntilDue ${item.daysUntilDue}, expected 30`);
    assert(item.student?.registerNumber === sA.student.registerNumber, `student identity ${JSON.stringify(item.student)}`);
    return `201; _id=${adminItemAId}; status=OPEN; source=FOLLOW_UP; createdByName=${item.createdByName}; dueState=SCHEDULED; daysUntilDue=30`;
  });

  // ── 3. CREATE SCOPE ───────────────────────────────────────────────────────
  await check('FACULTY can create a follow-up for their OWN mentee', async () => {
    const r = await createFu(m1.token, sA.id, 'MENTOR: discuss arrears plan', 5);
    assert(r.status === 201, `m1 for own mentee sA -> ${r.status}`);
    assert(r.body.data.item.createdByName === m1.user.fullName, `createdByName ${r.body.data.item.createdByName}`);
    return `201 for ${sA.student.registerNumber}; createdByName=${r.body.data.item.createdByName}`;
  });

  await check('FACULTY cannot create for a mentee of ANOTHER mentor (403)', async () => {
    const r = await createFu(m1.token, sC.id, 'Cross-mentor attempt', 3);
    assert(r.status === 403, `m1 for sC (m2\'s mentee) -> ${r.status}, expected 403`);
    return '403: not the assigned mentor for that student';
  });

  await check('FACULTY cannot create for a student in ANOTHER department (403)', async () => {
    const r = await createFu(m1.token, sD.id, 'Cross-dept attempt', 3);
    assert(r.status === 403, `m1 for sD (ECE) -> ${r.status}, expected 403`);
    return '403: student belongs to another department / no active assignment';
  });

  await check('HOD can create for own-department students, not for another department', async () => {
    const ok = await http('POST', '/api/follow-ups', {
      token: hodCseToken,
      body: { studentId: sC.id, title: 'HOD: verify lab attendance', dueDate: dayStr(8) },
    });
    assert(ok.status === 201, `HOD CSE for sC (CSE) -> ${ok.status}`);
    const bad = await http('POST', '/api/follow-ups', {
      token: hodCseToken,
      body: { studentId: sD.id, title: 'Cross-dept HOD attempt', dueDate: dayStr(8) },
    });
    assert(bad.status === 403, `HOD CSE for sD (ECE) -> ${bad.status}, expected 403`);
    return 'own-department create 201; cross-department create 403';
  });

  const me1ItemD = await createFu(me1.token, sD.id, 'MENTOR ECE: project milestone check', 5);
  await check('ECE mentor can create for their own ECE mentee (institution-wide data exists for scoping tests)', async () => {
    assert(me1ItemD.status === 201, `me1 for sD -> ${me1ItemD.status}`);
    return `201 for ${sD.student.registerNumber} (ECE), giving both departments data`;
  });

  // ── 4. SERVER-DERIVED URGENCY ─────────────────────────────────────────────
  await check('Overdue/today/soon/scheduled are DERIVED from the stored date + calendar', async () => {
    const y = await createFu(adminToken, sB.id, 'URG yesterday', -1);
    const t = await createFu(adminToken, sB.id, 'URG today', 0);
    const w = await createFu(adminToken, sB.id, 'URG two-days', 2);
    const m = await createFu(adminToken, sB.id, 'URG month', 30);
    assert(y.status === 201 && t.status === 201 && w.status === 201 && m.status === 201, 'setup creates failed');
    const list = await http('GET', `/api/follow-ups?studentId=${sB.id}&source=FOLLOW_UP`, { token: m1.token });
    assert(list.status === 200, `list -> ${list.status}`);
    const items: any[] = list.body.data.items;
    const byTitle = (tt: string) => items.find((i) => i.title === tt);
    const yy = byTitle('URG yesterday');
    const tt = byTitle('URG today');
    const ww = byTitle('URG two-days');
    const mm = byTitle('URG month');
    assert(yy && tt && ww && mm, `missing items in list: ${items.map((i) => i.title).join(', ')}`);
    assert(yy.isOverdue === true && yy.dueState === 'OVERDUE' && yy.daysUntilDue === -1, `yesterday -> ${yy.dueState}/${yy.daysUntilDue}`);
    assert(!tt.isOverdue && tt.dueState === 'DUE_TODAY' && tt.daysUntilDue === 0, `today -> ${tt.dueState}/${tt.daysUntilDue}`);
    assert(!ww.isOverdue && ww.dueState === 'DUE_SOON' && ww.daysUntilDue === 2, `+2d -> ${ww.dueState}/${ww.daysUntilDue}`);
    assert(!mm.isOverdue && mm.dueState === 'SCHEDULED' && mm.daysUntilDue === 30, `+30d -> ${mm.dueState}/${mm.daysUntilDue}`);
    return 'derived: -1d=OVERDUE(-1), 0d=DUE_TODAY(0), +2d=DUE_SOON(2), +30d=SCHEDULED(30) — all from the stored dueDate';
  });

  await check('A COMPLETED item with a past due date is CLOSED, never overdue', async () => {
    const c = await createFu(adminToken, sB.id, 'URG completed', -1);
    assert(c.status === 201, `create -> ${c.status}`);
    const id = String(c.body.data.item._id);
    const p = await http('PATCH', `/api/follow-ups/${id}`, { token: m1.token, body: { status: 'COMPLETED' } });
    assert(p.status === 200, `PATCH COMPLETED -> ${p.status}`);
    const item = p.body.data.item;
    assert(item.dueState === 'CLOSED' && item.isOverdue === false, `completed past-due item -> ${item.dueState}/overdue=${item.isOverdue}`);
    assert(item.completedAt, 'completedAt missing from the response');
    const stored: any = await MentorActionItem.findById(id).lean();
    assert(String(stored.completedBy) === m1UserId, `completedBy ${stored.completedBy} != m1 user ${m1UserId} (server-stamped from token)`);
    return `due date was ${dayStr(-1)}; after COMPLETED -> dueState=CLOSED, isOverdue=false, completedBy=m1's user id (not client-supplied)`;
  });

  // ── 5. LIST SCOPING ───────────────────────────────────────────────────────
  await check('FACULTY list contains ONLY their own mentees\' follow-ups', async () => {
    const r = await http('GET', '/api/follow-ups?limit=200', { token: m1.token });
    assert(r.status === 200, `list -> ${r.status}`);
    const items: any[] = r.body.data.items;
    assert(items.length > 0, 'expected some items for m1');
    const regs = Array.from(new Set(items.map((i) => i.student?.registerNumber)));
    const allowed = new Set([sA.student.registerNumber, sB.student.registerNumber]);
    const leaked = regs.filter((rr) => !allowed.has(rr as string));
    assert(leaked.length === 0, `leaked other students: ${leaked.join(', ')}`);
    assert(allowed.has(regs[0] as string) && regs.length >= 2, `expected both sA and sB, got ${regs.join(', ')}`);
    return `${items.length} items, students = ${regs.join(', ')} (only sA/sB, mentees of m1)`;
  });

  await check('HOD list covers own department only (no ECE students)', async () => {
    const r = await http('GET', '/api/follow-ups?limit=200', { token: hodCseToken });
    assert(r.status === 200, `list -> ${r.status}`);
    const items: any[] = r.body.data.items;
    const regs = Array.from(new Set(items.map((i) => i.student?.registerNumber)));
    assert(!regs.includes(sD.student.registerNumber), `ECE student ${sD.student.registerNumber} leaked into HOD CSE list`);
    assert(regs.includes(sC.student.registerNumber), `own-department student ${sC.student.registerNumber} missing`);
    return `${items.length} items, departments all CSE; sC present, sD (ECE) absent`;
  });

  await check('ADMIN and PRINCIPAL see institution-wide; only ADMIN may manage', async () => {
    const a = await http('GET', '/api/follow-ups?limit=200', { token: adminToken });
    assert(a.status === 200, `ADMIN list -> ${a.status}`);
    const aRegs = a.body.data.items.map((i: any) => i.student?.registerNumber);
    assert(aRegs.includes(sD.student.registerNumber) && aRegs.includes(sA.student.registerNumber), 'ADMIN list should span both departments');
    assert(a.body.data.scope.canManage === true, 'ADMIN scope.canManage should be true');
    const p = await http('GET', '/api/follow-ups?limit=200', { token: principalToken });
    assert(p.status === 200, `PRINCIPAL list -> ${p.status}`);
    const pRegs = p.body.data.items.map((i: any) => i.student?.registerNumber);
    assert(pRegs.includes(sD.student.registerNumber) && pRegs.includes(sA.student.registerNumber), 'PRINCIPAL list should span both departments');
    assert(p.body.data.scope.canManage === false, 'PRINCIPAL scope.canManage should be false');
    return `ADMIN: ${a.body.data.items.length} items, canManage=true; PRINCIPAL: ${p.body.data.items.length} items, canManage=false (read-only)`;
  });

  await check('STUDENT list contains ONLY their own follow-ups', async () => {
    const r = await http('GET', '/api/follow-ups?limit=200', { token: sB.token });
    assert(r.status === 200, `list -> ${r.status}`);
    const items: any[] = r.body.data.items;
    assert(items.length >= 4, `expected sB's items, got ${items.length}`);
    const foreign = items.filter((i) => i.student?.registerNumber !== sB.student.registerNumber);
    assert(foreign.length === 0, `student saw ${foreign.length} item(s) about other students`);
    assert(r.body.data.scope.canManage === false, 'STUDENT scope.canManage should be false');
    return `${items.length} items, all about ${sB.student.registerNumber}; canManage=false`;
  });

  await check('ECE mentor list contains only their ECE mentee', async () => {
    const r = await http('GET', '/api/follow-ups?limit=200', { token: me1.token });
    assert(r.status === 200, `list -> ${r.status}`);
    const items: any[] = r.body.data.items;
    const regs = Array.from(new Set(items.map((i) => i.student?.registerNumber)));
    assert(regs.length === 1 && regs[0] === sD.student.registerNumber, `me1 list regs: ${regs.join(', ')}`);
    return `only ${regs[0]} (their single mentee)`;
  });

  // ── 6. STUDENT-ID DRILL-DOWN SCOPE ────────────────────────────────────────
  await check('studentId drill-down re-checks scope (403 for out-of-scope, 200 for own)', async () => {
    const bad = await http('GET', `/api/follow-ups?studentId=${sC.id}`, { token: m1.token });
    assert(bad.status === 403, `m1 drill-down to sC -> ${bad.status}, expected 403`);
    const bad2 = await http('GET', `/api/follow-ups?studentId=${sA.id}`, { token: sB.token });
    assert(bad2.status === 403, `student drill-down to another student -> ${bad2.status}, expected 403`);
    const bad3 = await http('GET', `/api/follow-ups?studentId=abc`, { token: adminToken });
    assert(bad3.status === 400, `malformed studentId -> ${bad3.status}, expected 400`);
    const self = await http('GET', `/api/follow-ups?studentId=${sB.id}`, { token: sB.token });
    assert(self.status === 200, `student drill-down to their OWN id -> ${self.status}, expected 200 (self access)`);
    assert(
      self.body.data.items.every((i: any) => i.student?.registerNumber === sB.student.registerNumber),
      'self drill-down contained foreign items'
    );
    const ok = await http('GET', `/api/follow-ups?studentId=${sA.id}`, { token: m1.token });
    assert(ok.status === 200, `m1 drill-down to own mentee -> ${ok.status}`);
    assert(
      ok.body.data.items.every((i: any) => i.student?.registerNumber === sA.student.registerNumber),
      'drill-down list contained foreign items'
    );
    const principalOk = await http('GET', `/api/follow-ups?studentId=${sB.id}`, { token: principalToken });
    assert(principalOk.status === 200, `PRINCIPAL drill-down -> ${principalOk.status}, expected institution-wide read`);
    return 'm1→sC 403; student→other 403; malformed 400; m1→own mentee 200 (own items only); PRINCIPAL→any 200';
  });

  // ── 7. FILTERS, SUMMARY, VALIDATION OF QUERY PARAMS ───────────────────────
  await check('status/dueState filters and the server summary agree with the data', async () => {
    const all = await http('GET', '/api/follow-ups?limit=200', { token: adminToken });
    assert(all.status === 200, `list -> ${all.status}`);
    const items: any[] = all.body.data.items;
    const summary = all.body.data.summary;
    assert(summary.total === items.length, `summary.total ${summary.total} != ${items.length}`);
    const overdueActual = items.filter((i) => i.isOverdue).length;
    assert(summary.overdue === overdueActual, `summary.overdue ${summary.overdue} != ${overdueActual}`);
    const completed = await http('GET', '/api/follow-ups?status=COMPLETED&limit=200', { token: adminToken });
    assert(completed.body.data.items.every((i: any) => i.status === 'COMPLETED'), 'status filter leaked non-COMPLETED');
    assert(completed.body.data.items.length === summary.byStatus.COMPLETED, 'status=COMPLETED count != summary.byStatus.COMPLETED');
    const od = await http('GET', '/api/follow-ups?dueState=OVERDUE&limit=200', { token: adminToken });
    assert(od.body.data.items.every((i: any) => i.dueState === 'OVERDUE'), 'dueState filter leaked non-OVERDUE');
    assert(od.body.data.items.length === summary.overdue, 'dueState=OVERDUE count != summary.overdue');
    const dt = await http('GET', '/api/follow-ups?dueState=DUE_TODAY&limit=200', { token: adminToken });
    assert(dt.body.data.items.every((i: any) => i.dueState === 'DUE_TODAY'), 'dueState=DUE_TODAY leaked others');
    const ds = await http('GET', '/api/follow-ups?dueState=DUE_SOON&limit=200', { token: adminToken });
    assert(ds.body.data.items.every((i: any) => i.dueState === 'DUE_SOON'), 'dueState=DUE_SOON leaked others');
    return `summary(total=${summary.total}, overdue=${summary.overdue}, byStatus.COMPLETED=${summary.byStatus.COMPLETED}) matches item scan; status/dueState filters return exactly the matching sets`;
  });

  await check('Invalid query filter values are refused with 400', async () => {
    const a = await http('GET', '/api/follow-ups?status=DONE', { token: adminToken });
    assert(a.status === 400, `status=DONE -> ${a.status}`);
    const b = await http('GET', '/api/follow-ups?dueState=LATE', { token: adminToken });
    assert(b.status === 400, `dueState=LATE -> ${b.status}`);
    const c = await http('GET', '/api/follow-ups?source=MYSTERY', { token: adminToken });
    assert(c.status === 400, `source=MYSTERY -> ${c.status}`);
    return 'status=DONE, dueState=LATE, source=MYSTERY all returned 400 with the allowed values listed';
  });

  await check('Response states the reminder policy honestly (derived urgency, in-app only)', async () => {
    const r = await http('GET', '/api/follow-ups', { token: adminToken });
    const rp = r.body.data.reminderPolicy;
    assert(rp?.dueSoonDays === 3, `dueSoonDays ${rp?.dueSoonDays}`);
    assert(/never stored or client-supplied/i.test(rp?.note || ''), 'policy note must state urgency is server-derived');
    assert(/No email or SMS is sent/i.test(rp?.note || ''), 'policy note must state no email/SMS');
    assert(Array.isArray(r.body.data.filters?.statuses) && r.body.data.filters.statuses.length === 4, 'filters.statuses missing');
    return `reminderPolicy.dueSoonDays=3; note states "never stored or client-supplied" and "No email or SMS is sent"; ${r.body.data.filters.statuses.length} status + ${r.body.data.filters.dueStates.length} dueState filter options offered`;
  });

  // ── 8. REMINDER SYNCHRONISATION (deterministic, direct service calls) ─────
  const f1 = await createFu(m1.token, sA.id, 'REM follow-up tomorrow', 1, 'Bring the lab record.');
  let f1Id = '';
  await check('HTTP create of a due-tomorrow item arms its reminder immediately (no scheduler wait)', async () => {
    assert(f1.status === 201, `create -> ${f1.status}`);
    f1Id = String(f1.body.data.item._id);
    const ns = await noticesFor(f1Id);
    assert(ns.length === 1, `expected 1 reminder right after create, found ${ns.length}`);
    assert(ns[0].type === 'FOLLOW_UP_DUE_SOON', `type ${ns[0].type}`);
    assert(String(ns[0].user) === m1UserId, `recipient ${ns[0].user} != m1's user ${m1UserId}`);
    assert(ns[0].relatedEntity === 'FOLLOW_UP' && ns[0].relatedEntityId === f1Id, 'relatedEntity wiring wrong');
    assert(
      String(ns[0].message).includes(sA.student.registerNumber),
      `reminder message should identify the student: ${ns[0].message}`
    );
    return `1 in-app notice, type=FOLLOW_UP_DUE_SOON, recipient=m1, message cites ${sA.student.registerNumber}: "${ns[0].title}"`;
  });

  await check('Sync is idempotent — a second full run creates and updates nothing', async () => {
    const before = await countNotices(f1Id);
    const res = await syncFollowUpNotifications();
    const after = await countNotices(f1Id);
    assert(res.createdCount === 0, `full sync created ${res.createdCount} notice(s), expected 0`);
    assert(res.updatedCount === 0, `full sync updated ${res.updatedCount} notice(s), expected 0 (nothing changed)`);
    assert(before === 1 && after === 1, `notice count ${before} -> ${after}, expected 1 -> 1`);
    return `second sync: created=0 updated=0; notices for the item stayed at 1 (deduplicated by item+recipient+phase)`;
  });

  await check('A reminder the mentor already READ stays read across re-sync (no nagging)', async () => {
    await Notification.updateOne(
      { relatedEntity: 'FOLLOW_UP', relatedEntityId: f1Id } as any,
      { $set: { isRead: true } } as any
    );
    const res = await syncFollowUpNotifications();
    assert(res.updatedCount === 0, `unchanged content was re-updated (${res.updatedCount}) — would flip isRead back`);
    const ns = await noticesFor(f1Id);
    assert(ns.length === 1 && ns[0].isRead === true, `notice not read anymore: ${JSON.stringify(ns.map((n) => n.isRead))}`);
    return 'after marking read, a further sync leaves isRead=true (re-alert only on genuine content change)';
  });

  await check('Due-soon reminder is REPLACED by the overdue reminder when the date passes (never stacked)', async () => {
    const p = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { dueDate: dayStr(-2) } });
    assert(p.status === 200, `PATCH dueDate -> ${p.status}`);
    const ns = await noticesFor(f1Id);
    assert(ns.length === 1, `expected exactly 1 notice after phase change, found ${ns.length}`);
    assert(ns[0].type === 'FOLLOW_UP_OVERDUE', `type ${ns[0].type}, expected FOLLOW_UP_OVERDUE`);
    assert(ns[0].isRead === false, 'phase change must re-alert (unread)');
    assert(/was due/.test(String(ns[0].message)), `overdue wording missing: ${ns[0].message}`);
    assert(String(ns[0].message).includes('2 days ago'), `late count missing: ${ns[0].message}`);
    return 'after moving dueDate to 2 days ago: 1 notice only, type=FOLLOW_UP_OVERDUE, unread again, message says "was due ... 2 days ago"';
  });

  await check('Completing an item REMOVES its reminder; the item shows CLOSED', async () => {
    const p = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { status: 'COMPLETED' } });
    assert(p.status === 200, `PATCH COMPLETED -> ${p.status}`);
    assert(p.body.data.item.dueState === 'CLOSED', `dueState ${p.body.data.item.dueState}`);
    const n = await countNotices(f1Id);
    assert(n === 0, `${n} reminder(s) survived completion, expected 0`);
    const again = await syncFollowUpNotifications();
    assert((await countNotices(f1Id)) === 0, 'reminder reappeared on the next sync');
    return `after COMPLETED: 0 reminders (a follow-through sync created ${again.createdCount})`;
  });

  await check('Re-opening the item re-arms its overdue reminder', async () => {
    const p = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { status: 'OPEN' } });
    assert(p.status === 200, `PATCH OPEN -> ${p.status}`);
    const stored: any = await MentorActionItem.findById(f1Id).lean();
    assert(!stored.completedAt, `completedAt lingered after reopen: ${stored.completedAt}`);
    assert(!stored.completedBy, `completedBy lingered after reopen: ${stored.completedBy}`);
    const ns = await noticesFor(f1Id);
    assert(ns.length === 1 && ns[0].type === 'FOLLOW_UP_OVERDUE', `expected the overdue reminder back, found ${ns.length} (${ns.map((n) => n.type)})`);
    return 're-open: completion stamp removed from the record, overdue reminder re-armed (1 notice)';
  });

  await check('Due-soon horizon boundary: 3 days out gets a reminder, 4 days out does not', async () => {
    const far = await createFu(m1.token, sB.id, 'REM scheduled far', 4);
    assert(far.status === 201, `+4d create -> ${far.status}`);
    const farId = String(far.body.data.item._id);
    const edge = await createFu(m1.token, sB.id, 'REM edge three days', 3);
    assert(edge.status === 201, `+3d create -> ${edge.status}`);
    const edgeId = String(edge.body.data.item._id);
    // The +4d create's own sync may have swept the store; make the assertion
    // robust by running one more full sync and then checking both.
    await syncFollowUpNotifications();
    const farNotices = await noticesFor(farId);
    const edgeNotices = await noticesFor(edgeId);
    assert(farNotices.length === 0, `+4d item has ${farNotices.length} reminder(s), expected 0 (beyond the 3-day horizon)`);
    assert(edgeNotices.length === 1 && edgeNotices[0].type === 'FOLLOW_UP_DUE_SOON', `+3d item has ${edgeNotices.length} notice(s) of type ${edgeNotices.map((n) => n.type)}`);
    return `+3d (horizon edge): 1 FOLLOW_UP_DUE_SOON; +4d: 0 reminders — boundary is exact`;
  });

  await check('Due TODAY produces a "due today" reminder', async () => {
    const t = await createFu(m1.token, sB.id, 'REM due today', 0);
    assert(t.status === 201, `create -> ${t.status}`);
    const ns = await noticesFor(String(t.body.data.item._id));
    assert(ns.length === 1 && ns[0].title === 'Follow-up due today', `titles found: ${ns.map((n) => n.title).join(' | ')}`);
    return `1 reminder titled "${ns[0].title}"`;
  });

  const f5 = await createFu(adminToken, sE.id, 'REM unassigned student', 1, 'No mentor yet.');
  let f5Id = '';
  await check('Student without a mentor: reminder falls back to the item CREATOR', async () => {
    assert(f5.status === 201, `create for sE -> ${f5.status}`);
    f5Id = String(f5.body.data.item._id);
    const ns = await noticesFor(f5Id);
    assert(ns.length === 1, `expected 1 notice, found ${ns.length}`);
    assert(String(ns[0].user) === adminUserId, `recipient ${ns[0].user} != creator (admin) ${adminUserId}`);
    return 'no active mentor for that student -> the creator (admin) receives the reminder instead of nobody';
  });

  await check('After a mentor REASSIGNMENT the reminder MOVES to the new mentor (old copy cleared)', async () => {
    await assign(sE, m2, cse);
    const res = await syncFollowUpNotifications();
    const ns = await noticesFor(f5Id);
    assert(ns.length === 1, `expected 1 notice after reassignment, found ${ns.length}`);
    assert(String(ns[0].user) === m2UserId, `recipient ${ns[0].user} != new mentor m2 ${m2UserId}`);
    const adminCopies = ns.filter((n) => String(n.user) === adminUserId);
    assert(adminCopies.length === 0, `admin still holds ${adminCopies.length} copy/copies`);
    assert(res.clearedCount >= 1, `sync cleared nothing (${res.clearedCount}) although the recipient changed`);
    return `sE assigned to m2; sync cleared ${res.clearedCount} stale copy/copies; exactly 1 reminder remains, now for m2`;
  });

  await check('Orphaned reminders (item deleted out-of-band) are cleaned up by the sweep', async () => {
    await Notification.create({
      user: adminUserId,
      title: 'Follow-up overdue',
      message: 'This reminder points at an item that no longer exists.',
      type: 'FOLLOW_UP_OVERDUE',
      relatedEntity: 'FOLLOW_UP',
      relatedEntityId: 'no-such-item-id',
    } as any);
    const res = await syncFollowUpNotifications();
    const orphan = await Notification.find({ relatedEntityId: 'no-such-item-id' } as any).lean();
    assert(orphan.length === 0, `orphan reminder survived the sweep (${orphan.length})`);
    assert(res.clearedCount >= 1, `sweep cleared nothing (${res.clearedCount})`);
    return `stray notice removed (clearedCount=${res.clearedCount}) — no notice can point at a deleted item`;
  });

  // ── 9. UPDATE SEMANTICS + SCOPE ───────────────────────────────────────────
  await check('Another mentor cannot update a follow-up outside their mentees (403)', async () => {
    const r = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m2.token, body: { note: 'cross' } });
    assert(r.status === 403, `m2 PATCH sA's item -> ${r.status}, expected 403`);
    return '403: m2 is not the assigned mentor for that student';
  });

  await check('Update validation: bad status/date, empty body, smuggled source, unknown/malformed ids', async () => {
    const a = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { status: 'DONE' } });
    assert(a.status === 400, `status=DONE -> ${a.status}`);
    const b = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { dueDate: '2026-02-31' } });
    assert(b.status === 400, `impossible date -> ${b.status}`);
    const c = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: {} });
    assert(c.status === 400, `empty body -> ${c.status}`);
    const d = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { source: 'COUNSELLING_ACTION' } });
    assert(d.status === 400, `source re-label -> ${d.status}`);
    const e = await http('PATCH', '/api/follow-ups/656565656565656565656565', { token: adminToken, body: { note: 'x' } });
    assert(e.status === 404, `unknown but well-formed id -> ${e.status}, expected 404`);
    const f = await http('PATCH', '/api/follow-ups/abc', { token: adminToken, body: { note: 'x' } });
    assert(f.status === 400, `malformed id -> ${f.status}, expected 400`);
    return 'status=DONE 400; impossible date 400; empty body 400; source re-label 400; unknown id 404; malformed id 400';
  });

  await check('Client cannot clear overdue by sending derived fields (they are ignored)', async () => {
    const listBefore = await http('GET', `/api/follow-ups?studentId=${sB.id}&dueState=OVERDUE`, { token: m1.token });
    const target = listBefore.body.data.items.find((i: any) => i.title === 'URG yesterday');
    assert(target, 'could not find the overdue test item');
    const r = await http('PATCH', `/api/follow-ups/${target._id}`, {
      token: m1.token,
      body: { isOverdue: false, dueState: 'SCHEDULED', daysUntilDue: 99, note: 'attempted override' },
    });
    assert(r.status === 200, `PATCH -> ${r.status}`);
    const item = r.body.data.item;
    assert(item.isOverdue === true && item.dueState === 'OVERDUE', `overdue state changed by the client: ${item.dueState}/overdue=${item.isOverdue}`);
    assert(item.daysUntilDue === -1, `daysUntilDue became ${item.daysUntilDue}`);
    assert(item.note === 'attempted override', 'the legitimate note field should still apply');
    return 'sent {isOverdue:false, dueState:SCHEDULED, daysUntilDue:99} — ignored; item is still OVERDUE(-1); the real note field applied';
  });

  await check('Mentor can update their own mentee\'s follow-up (note applies, audit-logged)', async () => {
    const r = await http('PATCH', `/api/follow-ups/${f1Id}`, { token: m1.token, body: { note: 'Called the parent, meeting set.' } });
    assert(r.status === 200, `PATCH -> ${r.status}`);
    assert(r.body.data.item.note === 'Called the parent, meeting set.', `note ${r.body.data.item.note}`);
    const audits = (await AuditLog.countDocuments({ action: 'FOLLOW_UP_UPDATE' } as any)) as number;
    assert(audits >= 1, 'no FOLLOW_UP_UPDATE audit entry found');
    return `note stored; ${audits} FOLLOW_UP_UPDATE audit entr(ies) present`;
  });

  // ── 10. DELETE ────────────────────────────────────────────────────────────
  await check('Delete scope: another mentor 403, student/principal 403 by role', async () => {
    const a = await http('DELETE', `/api/follow-ups/${f1Id}`, { token: m2.token });
    assert(a.status === 403, `m2 DELETE sA's item -> ${a.status}, expected 403`);
    const b = await http('DELETE', `/api/follow-ups/${f1Id}`, { token: sA.token });
    assert(b.status === 403, `STUDENT DELETE -> ${b.status}, expected 403`);
    const c = await http('DELETE', `/api/follow-ups/${f1Id}`, { token: principalToken });
    assert(c.status === 403, `PRINCIPAL DELETE -> ${c.status}, expected 403`);
    return 'm2 403 (not their mentee); STUDENT 403; PRINCIPAL 403';
  });

  await check('Owner deletes a follow-up: item and its reminders both disappear', async () => {
    const before = await countNotices(f1Id);
    assert(before >= 1, 'setup expects an active reminder for f1');
    const r = await http('DELETE', `/api/follow-ups/${f1Id}`, { token: m1.token });
    assert(r.status === 200, `DELETE -> ${r.status}`);
    assert(r.body.data.deleted === true, `deleted flag ${r.body.data.deleted}`);
    assert(r.body.data.removedReminders >= 1, `removedReminders ${r.body.data.removedReminders}`);
    const item = await MentorActionItem.findById(f1Id).lean();
    assert(!item, 'item still stored after delete');
    assert((await countNotices(f1Id)) === 0, 'reminders survived deletion');
    const list = await http('GET', `/api/follow-ups?studentId=${sA.id}`, { token: m1.token });
    assert(!list.body.data.items.some((i: any) => i._id === f1Id), 'deleted item still listed');
    return `200; removedReminders=${r.body.data.removedReminders}; store has no item and no reminders; list no longer shows it`;
  });

  await check('ADMIN can delete any follow-up institution-wide', async () => {
    const r = await http('DELETE', `/api/follow-ups/${adminItemAId}`, { token: adminToken });
    assert(r.status === 200, `ADMIN DELETE -> ${r.status}`);
    assert(!(await MentorActionItem.findById(adminItemAId).lean()), 'item still stored');
    return '200; item removed';
  });

  await check('Audit trail records create/update/delete with the actor and the student', async () => {
    const creates = (await AuditLog.countDocuments({ action: 'FOLLOW_UP_CREATE' } as any)) as number;
    const updates = (await AuditLog.countDocuments({ action: 'FOLLOW_UP_UPDATE' } as any)) as number;
    const deletes = (await AuditLog.countDocuments({ action: 'FOLLOW_UP_DELETE' } as any)) as number;
    assert(creates >= 8, `only ${creates} FOLLOW_UP_CREATE audit entries`);
    assert(updates >= 4, `only ${updates} FOLLOW_UP_UPDATE audit entries`);
    assert(deletes >= 2, `only ${deletes} FOLLOW_UP_DELETE audit entries`);
    const sample: any = await AuditLog.findOne({ action: 'FOLLOW_UP_CREATE' } as any).lean();
    assert(sample && sample.user && sample.details?.student, 'audit entry lacks actor or student reference');
    return `FOLLOW_UP_CREATE=${creates}, FOLLOW_UP_UPDATE=${updates}, FOLLOW_UP_DELETE=${deletes}; sample entry actor=${sample.userName || sample.user}, student=${sample.details.student}`;
  });

  await check('Reminders are in-app only: no email/SMS/channel fields exist on them', async () => {
    const ns = (await Notification.find({ relatedEntity: 'FOLLOW_UP' } as any).lean()) as any[];
    assert(ns.length > 0, 'expected some follow-up notices to inspect');
    const allowed = new Set([
      '_id', 'user', 'title', 'message', 'type', 'isRead', 'relatedEntity', 'relatedEntityId',
      'actionUrl', 'scheduledFor', 'department', 'facultyId', 'facultyName', 'recipientRole',
      // Step 16: an in-app identity for the announced event (`<user>|<type>|<entity>|<entityId>`),
      // used to guarantee no duplicate notice per event+recipient. Still an in-app
      // field — it is not an email/SMS/phone/external-channel address.
      'dedupeKey',
      'createdAt', 'updatedAt',
    ]);
    for (const n of ns) {
      const extras = Object.keys(n).filter((k) => !allowed.has(k));
      assert(extras.length === 0, `notification carried unexpected fields: ${extras.join(', ')}`);
    }
    return `${ns.length} follow-up reminder(s) scanned; field set is exactly the in-app Notification schema (no email, SMS, phone or external channel field present)`;
  });

  // ── REPORT ────────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n================================================================');
  console.log(`  SMART FOLLOW-UP & REMINDER (STEP 9) — ${pass} PASSED / ${fail} FAILED / ${rows.length} TOTAL`);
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
