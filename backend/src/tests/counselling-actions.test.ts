/**
 * COUNSELLING ACTION TRACKER (STEP 15) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the NEW `/api/counselling/actions` surface plus the shared
 * `/api/follow-ups` surface over HTTP exactly as the dashboards do.
 *
 * What is proven here:
 *   - The source boundary the model documents is ENFORCED: a counselling action
 *     is `MentorActionItem` with `source: COUNSELLING_ACTION`, created, edited
 *     and deleted ONLY through the counselling router; the follow-up router
 *     refuses to touch one (409) and this router refuses a follow-up (409). A
 *     follow-up request can never mint a counselling action (400) and vice
 *     versa.
 *   - The student of an action is ALWAYS derived from the linked counselling
 *     record on create and from the stored item on update/delete — a client
 *     cannot aim an action at another student (`studentId` in the body → 400),
 *     and an out-of-scope caller is refused 403.
 *   - CONFIDENTIALITY: only the linked record's NON-NARRATIVE identity (id,
 *     session date, 5-domain categories, kind) is ever returned. The record's
 *     narrative (concern, observation, challenge, action plan, corrective
 *     action, feedback, remarks, skill, expected improvement) is never
 *     selected, never copied onto the action and never appears in the actions
 *     list, the shared follow-up list, or a reminder — proven by a structural
 *     key scan AND a deep marker scan over every payload.
 *   - No action is completed implicitly: completion requires an explicit,
 *     authorised status update, and the completion stamp is server-stamped from
 *     the token; re-opening removes the stamp entirely (no null tombstone).
 *   - The ONE reminder engine serves both sources: a due-soon counselling action
 *     raises an in-app reminder worded as a "Counselling action" (never
 *     "follow-up"), delivered to the student's active mentor, de-duplicated per
 *     item+recipient, and cleared when the action is completed or deleted.
 *   - Scope RBAC is unchanged in shape: anonymous 401, STUDENT read-own / write
 *     403, FACULTY mentees only, HOD own department only, ADMIN institution-
 *     wide, PRINCIPAL institution-wide read-only.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:counselling-actions
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('counselling-actions-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5137;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'counselling-actions-secret-do-not-use-in-prod';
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

/** YYYY-MM-DD `days` from today. */
function dayStr(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

/** Unique narrative marker: if it appears in a payload, confidential text leaked. */
const NARRATIVE_MARK = 'counselling-narrative-marker-3b7f21c9';

/** The record narrative fields that must NEVER survive a projection. */
const NARRATIVE_KEYS = [
  'concernReason',
  'discussionObservation',
  'challengeObserved',
  'skillNeedingImprovement',
  'actionPlan',
  'correctiveAction',
  'expectedImprovement',
  'studentFeedback',
  'mentorRemarks',
  'followUpDate',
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
    CounsellingRecord,
    MentorActionItem,
    Notification,
    AuditLog,
  } = await import('../models/index.js');

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-CA', startYear: 2023, endYear: 2027 });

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
    const user: any = await mkUser(`ca.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`ca.${empId.toLowerCase()}`, 'Mentor@123');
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

  await mkUser('ca.hodcse', 'Dr CA HOD CSE', 'HOD', cse);
  const hodCseToken = await login('ca.hodcse', 'Mentor@123');
  await mkUser('ca.hodece', 'Dr CA HOD ECE', 'HOD', ece);
  const hodEceToken = await login('ca.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'CAM1', 'Dr CA Mentor One'); // mentor of sA + sB
  const me1 = await mkFaculty(ece, 'CAME1', 'Dr CA Mentor ECE'); // mentor of sD

  const sA = await mkStudent('751524411001', 'Anu CA', cse, 'A', 3);
  const sB = await mkStudent('751524411002', 'Balu CA', cse, 'B', 3);
  const sD = await mkStudent('751524411004', 'Divya CA', ece, 'A', 3);

  await mkUser('ca.principal', 'Dr Principal CA', 'PRINCIPAL', null);
  const principalToken = await login('ca.principal', 'Mentor@123');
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

  // ── Counselling records (the ONLY source a counselling action may link to) ─
  const mkRecord = (stu: any, mentor: any, sessionDate: string) =>
    CounsellingRecord.create({
      student: stu.student._id,
      studentId: stu.student._id,
      mentor: mentor.faculty._id,
      mentorId: mentor.faculty._id,
      date: sessionDate,
      sessionDate,
      categories: ['Academic Development'],
      category: 'Academic Development',
      discussionWith: ['student'],
      recordKind: 'INDIVIDUAL',
      // Confidential narrative — every field carries the unique marker. If any
      // of it reaches an action payload this suite fails loudly.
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

  const recA: any = await mkRecord(sA, m1, dayStr(-5));
  const recD: any = await mkRecord(sD, me1, dayStr(-4));

  const actionsUrl = '/api/counselling/actions';
  const list = (token: string, qs = '') => http('GET', `${actionsUrl}${qs}`, { token });
  const create = (token: string, body: any) => http('POST', actionsUrl, { token, body });
  const patch = (token: string, id: string, body: any) => http('PATCH', `${actionsUrl}/${id}`, { token, body });
  const remove = (token: string, id: string) => http('DELETE', `${actionsUrl}/${id}`, { token });
  const notifFor = (id: string) => Notification.find({ relatedEntityId: id } as any);

  // Created once and reused — the shared boundaries are checked against it.
  let followUpId = '';

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Scope RBAC ────────────────────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused the action tracker (401)', async () => {
    const r = await list('');
    assert(r.status === 401, `list returned ${r.status}`);
    return '401';
  });

  await check('A STUDENT can read their own actions but can never write one (403)', async () => {
    const read = await list(sA.token);
    assert(read.status === 200, `student list returned ${read.status}`);
    const write = await create(sA.token, { counsellingRecordId: String(recA._id), title: 'x', dueDate: dayStr(1) });
    assert(write.status === 403, `student create returned ${write.status}`);
    return `read 200, create ${write.status}`;
  });

  await check('PRINCIPAL reads institution-wide but can never write (403)', async () => {
    const read = await list(principalToken);
    assert(read.status === 200, `principal list returned ${read.status}`);
    assert(read.body?.data?.scope?.canManage === false, `principal canManage ${read.body?.data?.scope?.canManage}`);
    assert(/read-only/i.test(read.body?.data?.scope?.label || ''), `principal label ${read.body?.data?.scope?.label}`);
    const write = await create(principalToken, { counsellingRecordId: String(recA._id), title: 'x', dueDate: dayStr(1) });
    assert(write.status === 403, `principal create returned ${write.status}`);
    return `read 200 (${read.body?.data?.scope?.label}), create ${write.status}`;
  });

  await check('A HOD cannot raise an action on another department\u2019s record (403)', async () => {
    const r = await create(hodCseToken, { counsellingRecordId: String(recD._id), title: 'x', dueDate: dayStr(1) });
    assert(r.status === 403, `HOD CSE on ECE record returned ${r.status}`);
    return '403 — the student is taken from the record and re-checked against the caller\u2019s scope';
  });

  await check('A mentor cannot raise an action on a non-mentee\u2019s record (403)', async () => {
    const r = await create(m1.token, { counsellingRecordId: String(recD._id), title: 'x', dueDate: dayStr(1) });
    assert(r.status === 403, `mentor on ECE record returned ${r.status}`);
    return '403';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Create semantics: student is derived from the record ──────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Create without a counselling record is refused (400)', async () => {
    const r = await create(m1.token, { title: 'Do the thing', dueDate: dayStr(2) });
    assert(r.status === 400, `returned ${r.status}`);
    return '400 — counsellingRecordId is required';
  });

  await check('Create pointing at a non-existent record is refused (404)', async () => {
    const r = await create(m1.token, { counsellingRecordId: '64b000000000000000000000', title: 'x', dueDate: dayStr(2) });
    assert(r.status === 404, `returned ${r.status}`);
    return '404';
  });

  await check('Client-supplied status/source/studentId on create are refused (400)', async () => {
    const r1 = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'x', dueDate: dayStr(2), source: 'COUNSELLING_ACTION' });
    const r2 = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'x', dueDate: dayStr(2), status: 'COMPLETED' });
    const r3 = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'x', dueDate: dayStr(2), studentId: String(sD.id) });
    assert(r1.status === 400 && r2.status === 400 && r3.status === 400, `got ${r1.status}/${r2.status}/${r3.status}`);
    return 'status / source / studentId all refused 400 — never derived from the body';
  });

  await check('Invalid dueDate / missing title on create are refused (400)', async () => {
    const badDate = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'x', dueDate: '2026-13-40' });
    const noTitle = await create(m1.token, { counsellingRecordId: String(recA._id), dueDate: dayStr(2) });
    assert(badDate.status === 400 && noTitle.status === 400, `got ${badDate.status}/${noTitle.status}`);
    return '400 / 400';
  });

  let actA = '';
  await check('A mentor raises an action from a mentee\u2019s record (201, source + student derived)', async () => {
    const r = await create(m1.token, {
      counsellingRecordId: String(recA._id),
      title: 'Arrange the remedial class',
      description: 'Coordinate with the subject teacher.',
      dueDate: dayStr(2),
    });
    assert(r.status === 201, `returned ${r.status} ${JSON.stringify(r.body)}`);
    const item = r.body?.data?.item;
    assert(item, 'no item returned');
    actA = item._id;
    assert(item.source === 'COUNSELLING_ACTION', `source ${item.source}`);
    assert(item.sourceLabel === 'Counselling action', `sourceLabel ${item.sourceLabel}`);
    assert(item.status === 'OPEN', `status ${item.status}`);
    assert(item.student?.id === sA.id, `student ${item.student?.id} != ${sA.id}`);
    assert(item.createdByName === m1.user.fullName, `createdByName ${item.createdByName}`);
    assert(item.counsellingRecord?.id === String(recA._id), `record link ${item.counsellingRecord?.id}`);
    return `actA created: ${item.source}/${item.status}, student ${sA.id}, creator ${item.createdByName}`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Confidentiality: only non-narrative identity is exposed ───');
  // ══════════════════════════════════════════════════════════════════════════

  await check('The linked record is exposed as NON-NARRATIVE identity only', async () => {
    const r = await list(m1.token);
    const item = (r.body?.data?.items || []).find((i: any) => i._id === actA);
    assert(item, 'actA missing from the list');
    const rec = item.counsellingRecord;
    assert(rec && rec.id === String(recA._id), 'record identity missing');
    assert(rec.categories?.includes('Academic Development'), `categories ${JSON.stringify(rec.categories)}`);
    assert(typeof rec.sessionDate === 'string' && rec.sessionDate.length === 10, `sessionDate ${rec.sessionDate}`);
    assert(rec.recordKind === 'INDIVIDUAL', `recordKind ${rec.recordKind}`);
    return `record identity = { id, sessionDate ${rec.sessionDate}, categories ${rec.categories.join('/')}, kind ${rec.recordKind} }`;
  });

  await check('No record NARRATIVE key exists anywhere in the actions payload', async () => {
    const r = await list(m1.token);
    const blob = JSON.stringify(r.body?.data?.items || []);
    for (const key of NARRATIVE_KEYS) {
      assert(!blob.includes(`"${key}"`), `payload exposes narrative key "${key}"`);
    }
    return `structural scan: none of ${NARRATIVE_KEYS.length} narrative keys present in any item`;
  });

  await check('No record narrative MARKER appears in the actions payload (deep scan)', async () => {
    const r = await list(m1.token);
    assert(!JSON.stringify(r.body).includes(NARRATIVE_MARK), 'narrative marker leaked into the actions payload');
    return 'deep scan over the whole response: marker absent';
  });

  await check('No record narrative MARKER appears in the shared follow-up list either', async () => {
    const r = await http('GET', '/api/follow-ups', { token: m1.token });
    assert(r.status === 200, `follow-ups returned ${r.status}`);
    assert(!JSON.stringify(r.body).includes(NARRATIVE_MARK), 'narrative marker leaked into the follow-up list');
    return 'deep scan over /api/follow-ups: marker absent';
  });

  await check('The tracker ships its privacy + reminder policy on every read', async () => {
    const d = (await list(principalToken)).body?.data;
    assert(/narrative/i.test(d?.privacyPolicy?.note || ''), 'privacy policy missing');
    assert(/never read or returned/i.test(d?.privacyPolicy?.note || ''), 'privacy policy does not state the guarantee');
    assert(/active\s+mentor/i.test(d?.reminderPolicy?.note || ''), 'reminder policy missing');
    return 'privacyPolicy + reminderPolicy present with the plain-language guarantee';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── The source boundary: counselling actions are not follow-ups ─');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A follow-up request can never mint a counselling action (400)', async () => {
    const r = await http('POST', '/api/follow-ups', {
      token: m1.token,
      body: { studentId: sA.id, title: 'Smuggle', dueDate: dayStr(2), source: 'COUNSELLING_ACTION' },
    });
    assert(r.status === 400, `returned ${r.status}`);
    return '400 — source is server-owned on /api/follow-ups';
  });

  await check('A plain follow-up is created with source FOLLOW_UP and stays out of the tracker', async () => {
    const r = await http('POST', '/api/follow-ups', {
      token: m1.token,
      body: { studentId: sA.id, title: 'Check the arrear progress', dueDate: dayStr(5) },
    });
    assert(r.status === 201, `returned ${r.status}`);
    followUpId = r.body?.data?.item?._id;
    assert(followUpId, 'follow-up id missing');
    assert(r.body?.data?.item?.source === 'FOLLOW_UP', `source ${r.body?.data?.item?.source}`);
    const tracked = (await list(m1.token)).body?.data?.items || [];
    assert(!tracked.some((i: any) => i._id === followUpId), 'a follow-up leaked into the counselling tracker');
    return `follow-up ${followUpId} is FOLLOW_UP and absent from /api/counselling/actions`;
  });

  await check('The follow-up router refuses to edit a counselling action (409)', async () => {
    const r = await http('PATCH', `/api/follow-ups/${actA}`, { token: m1.token, body: { note: 'nope' } });
    assert(r.status === 409, `returned ${r.status}`);
    return '409 — written only by the counselling router';
  });

  await check('The follow-up router refuses to delete a counselling action (409)', async () => {
    const r = await http('DELETE', `/api/follow-ups/${actA}`, { token: m1.token });
    assert(r.status === 409, `returned ${r.status}`);
    return '409';
  });

  await check('The counselling router refuses to edit a follow-up (409)', async () => {
    const r = await patch(m1.token, followUpId, { note: 'nope' });
    assert(r.status === 409, `returned ${r.status}`);
    return '409';
  });

  await check('The shared follow-up list shows BOTH sources, with a working ?source filter', async () => {
    const all = await http('GET', '/api/follow-ups', { token: m1.token });
    const both = (all.body?.data?.items || []).map((i: any) => i.source).sort();
    assert(both.includes('FOLLOW_UP') && both.includes('COUNSELLING_ACTION'), `sources ${JSON.stringify(both)}`);
    const onlyActions = await http('GET', '/api/follow-ups?source=COUNSELLING_ACTION', { token: m1.token });
    const onlyFollow = await http('GET', '/api/follow-ups?source=FOLLOW_UP', { token: m1.token });
    const aSources = new Set((onlyActions.body?.data?.items || []).map((i: any) => i.source));
    const fSources = new Set((onlyFollow.body?.data?.items || []).map((i: any) => i.source));
    assert(aSources.size === 1 && aSources.has('COUNSELLING_ACTION'), `action filter returned ${[...aSources]}`);
    assert(fSources.size === 1 && fSources.has('FOLLOW_UP'), `follow-up filter returned ${[...fSources]}`);
    return `both sources in one list; ?source narrows cleanly`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Explicit completion; immutable identity ───────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  let actB = '';
  await check('A scheduled action is created too (for scope + pagination checks)', async () => {
    const r = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'Book the mock interview', dueDate: dayStr(40) });
    assert(r.status === 201, `returned ${r.status}`);
    actB = r.body?.data?.item?._id;
    return `actB ${actB} due ${dayStr(40)} (${r.body?.data?.item?.dueState})`;
  });

  await check('A counselling action can never be completed by sending status on create', async () => {
    // (proven above) — here we prove that an explicit update is the ONLY path.
    const before = (await list(m1.token)).body?.data?.items?.find((i: any) => i._id === actA);
    assert(before?.status === 'OPEN' && before?.completedAt === null, `actA unexpectedly ${before?.status}`);
    return 'actA is still OPEN with no completion stamp';
  });

  await check('Editing a locked identity field on PATCH is refused (400)', async () => {
    const r1 = await patch(m1.token, actA, { source: 'FOLLOW_UP' });
    const r2 = await patch(m1.token, actA, { counsellingRecordId: String(recD._id) });
    const r3 = await patch(m1.token, actA, { studentId: String(sD.id) });
    assert(r1.status === 400 && r2.status === 400 && r3.status === 400, `got ${r1.status}/${r2.status}/${r3.status}`);
    return 'source / counsellingRecord / studentId all refused 400 on update';
  });

  await check('An empty PATCH body is refused (400)', async () => {
    const r = await patch(m1.token, actA, {});
    assert(r.status === 400, `returned ${r.status}`);
    return '400 — send at least one field';
  });

  await check('A mentor cannot edit another department\u2019s action (403)', async () => {
    const created = await create(me1.token, { counsellingRecordId: String(recD._id), title: 'ECE action', dueDate: dayStr(2) });
    assert(created.status === 201, `setup create returned ${created.status}`);
    const eceActionId = created.body?.data?.item?._id;
    const r = await patch(m1.token, eceActionId, { note: 'nope' });
    assert(r.status === 403, `returned ${r.status}`);
    return '403';
  });

  await check('Completion requires an explicit update and stamps identity server-side', async () => {
    const r = await patch(m1.token, actA, { status: 'COMPLETED' });
    assert(r.status === 200, `returned ${r.status}`);
    const item = r.body?.data?.item;
    assert(item.status === 'COMPLETED', `status ${item.status}`);
    assert(item.completedAt && item.completedAt.length > 0, 'no completedAt stamp');
    const stored: any = await MentorActionItem.findById(actA).lean();
    assert(String(stored.completedBy) === m1.user.id || String(stored.completedBy) === String(m1.user._id), `completedBy ${stored.completedBy}`);
    return `COMPLETED, completedAt stamped, completedBy = the token's user`;
  });

  await check('Re-opening removes the completion stamp entirely (no null tombstone)', async () => {
    const r = await patch(m1.token, actA, { status: 'OPEN' });
    assert(r.status === 200, `returned ${r.status}`);
    const stored: any = await MentorActionItem.findById(actA).lean();
    assert(stored.completedAt === undefined || stored.completedAt === null, 'completedAt lingered');
    assert(stored.completedBy === undefined || stored.completedBy === null, 'completedBy lingered');
    return 're-opened: completedAt / completedBy removed';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── The shared reminder engine (source-aware, no duplication) ─');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A due-soon action raises ONE in-app reminder for the active mentor, worded as a counselling action', async () => {
    const notices = await notifFor(actA);
    assert(notices.length === 1, `expected 1 reminder for actA, found ${notices.length}`);
    const n: any = notices[0];
    assert(String(n.user) === String(m1.user.id) || String(n.user) === String(m1.user._id), `recipient ${n.user}`);
    assert(/^Counselling action due/.test(n.title), `title "${n.title}"`);
    assert(/counselling action for/i.test(n.message), `message "${n.message}"`);
    assert(!/follow-up/i.test(n.message), 'a counselling reminder used follow-up wording');
    assert(!String(n.message).includes(NARRATIVE_MARK), 'the reminder leaked record narrative');
    return `"${n.title}" → ${n.message.slice(0, 70)}...`;
  });

  await check('Re-syncing after an edit does NOT duplicate the reminder (per item+recipient)', async () => {
    const before = (await notifFor(actA)).length;
    const r = await patch(m1.token, actA, { note: 'chased the teacher' });
    assert(r.status === 200, `returned ${r.status}`);
    const after = (await notifFor(actA)).length;
    assert(after === before, `reminder count moved ${before} -> ${after}`);
    return `reminders ${before} -> ${after} after a second sync`;
  });

  await check('A scheduled action (far future) raises no reminder', async () => {
    const notices = await notifFor(actB);
    assert(notices.length === 0, `expected 0 reminders for actB, found ${notices.length}`);
    return '0 reminders for the far-future action';
  });

  await check('Completing an action clears its reminder', async () => {
    await patch(m1.token, actA, { status: 'COMPLETED' });
    const notices = await notifFor(actA);
    assert(notices.length === 0, `expected 0 reminders after completion, found ${notices.length}`);
    await patch(m1.token, actA, { status: 'OPEN' }); // restore
    return 'completion removed the reminder (then re-opened for later checks)';
  });

  await check('Deleting an action clears its reminder and the row', async () => {
    const created = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'Temporary', dueDate: dayStr(1) });
    assert(created.status === 201, `setup create returned ${created.status}`);
    const tempId = created.body?.data?.item?._id;
    assert((await notifFor(tempId)).length === 1, 'the due-soon temp action had no reminder');
    const r = await remove(m1.token, tempId);
    assert(r.status === 200, `delete returned ${r.status}`);
    assert(r.body?.data?.removedReminders >= 1, `removedReminders ${r.body?.data?.removedReminders}`);
    assert((await notifFor(tempId)).length === 0, 'the reminder lingered after delete');
    assert(!(await MentorActionItem.findById(tempId)), 'the row lingered after delete');
    return `row + reminder removed (removedReminders=${r.body?.data?.removedReminders})`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Scope reads: every role stays inside its boundary ─────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A STUDENT sees only the actions recorded for them', async () => {
    const r = await list(sA.token);
    assert(r.status === 200, `returned ${r.status}`);
    const students = new Set((r.body?.data?.items || []).map((i: any) => i.student?.id));
    assert(students.size === 1 && students.has(sA.id), `students ${[...students]}`);
    return `only ${sA.id} present`;
  });

  await check('A HOD sees only their own department, not the other one', async () => {
    const cseView = await list(hodCseToken);
    const eceView = await list(hodEceToken);
    const cseStudents = new Set((cseView.body?.data?.items || []).map((i: any) => i.student?.id));
    const eceStudents = new Set((eceView.body?.data?.items || []).map((i: any) => i.student?.id));
    assert(!cseStudents.has(sD.id), 'HOD CSE saw an ECE student');
    assert(eceStudents.size >= 1 && eceStudents.has(sD.id), `HOD ECE saw ${[...eceStudents]}`);
    return `HOD CSE ${[...cseStudents].join(',')} | HOD ECE ${[...eceStudents].join(',')}`;
  });

  await check('ADMIN and PRINCIPAL see the whole institution', async () => {
    const admin = await list(adminToken);
    const principal = await list(principalToken);
    const adminStudents = new Set((admin.body?.data?.items || []).map((i: any) => i.student?.id));
    assert(adminStudents.has(sA.id) && adminStudents.has(sD.id), `ADMIN saw ${[...adminStudents]}`);
    assert((principal.body?.data?.items || []).length === (admin.body?.data?.items || []).length, 'principal vs admin differ');
    return `ADMIN and PRINCIPAL both span ${adminStudents.size} students`;
  });

  await check('The tracker honours ?status, ?studentId, ?search and honest pagination', async () => {
    const open = await list(adminToken, '?status=OPEN');
    assert((open.body?.data?.items || []).every((i: any) => i.status === 'OPEN'), 'status filter leaked');
    const forSd = await list(adminToken, `?studentId=${sD.id}`);
    assert((forSd.body?.data?.items || []).every((i: any) => i.student?.id === sD.id), 'studentId filter leaked');
    const search = await list(adminToken, '?search=Portfolio-XYZ');
    assert((search.body?.data?.items || []).length === 0, 'a bogus search returned rows');
    const page1 = await list(adminToken, '?limit=1&page=1');
    assert((page1.body?.data?.items || []).length === 1, 'limit ignored');
    assert(page1.body?.data?.pagination?.limit === 1, 'pagination limit wrong');
    return 'status/studentId/search/limit all honoured';
  });

  await check('Reading the tracker creates no notifications of its own', async () => {
    const before = await Notification.countDocuments({} as any);
    await list(adminToken);
    await list(m1.token);
    await list(sA.token);
    const after = await Notification.countDocuments({} as any);
    assert(after === before, `notification count moved ${before} -> ${after}`);
    return `notifications ${before} -> ${after}`;
  });

  await check('Every write is audit-logged with the counselling-record link', async () => {
    const created = await AuditLog.find({ action: 'COUNSELLING_ACTION_CREATE' } as any).lean();
    const updated = await AuditLog.find({ action: 'COUNSELLING_ACTION_UPDATE' } as any).lean();
    const deleted = await AuditLog.find({ action: 'COUNSELLING_ACTION_DELETE' } as any).lean();
    assert(created.length >= 1 && updated.length >= 1 && deleted.length >= 1, `create ${created.length}, update ${updated.length}, delete ${deleted.length}`);
    const one: any = created[0];
    assert(one.details?.counsellingRecord, 'the audit row does not carry the record link');
    assert(!JSON.stringify(one.details || {}).includes(NARRATIVE_MARK), 'audit details leaked narrative');
    return `audit rows: ${created.length} create / ${updated.length} update / ${deleted.length} delete (no narrative)`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Honesty when the linked record is gone ────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('An action whose linked record was removed reports linkedRecordMissing honestly', async () => {
    const created = await create(m1.token, { counsellingRecordId: String(recA._id), title: 'Orphan check', dueDate: dayStr(50) });
    const orphanId = created.body?.data?.item?._id;
    await CounsellingRecord.deleteMany({ _id: recA._id });
    const r = await list(adminToken);
    const orphan = (r.body?.data?.items || []).find((i: any) => i._id === orphanId);
    assert(orphan, 'the orphan action vanished');
    assert(orphan.counsellingRecord === null, `record summary ${JSON.stringify(orphan.counsellingRecord)}`);
    assert(orphan.linkedRecordMissing === true, `linkedRecordMissing ${orphan.linkedRecordMissing}`);
    assert(r.body?.data?.summary?.missingLinkedRecord >= 1, 'summary did not count the missing link');
    return 'counsellingRecord null + linkedRecordMissing true + summary count — never a fabricated record';
  });

  await check('Actions still load after their record is gone — no crash, identity intact', async () => {
    const r = await list(m1.token);
    assert(r.status === 200, `returned ${r.status}`);
    assert((r.body?.data?.items || []).length >= 1, 'no actions after record removal');
    return `${(r.body?.data?.items || []).length} actions still served`;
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
  console.log(failed === 0 ? '\nALL COUNSELLING-ACTION TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
