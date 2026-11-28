/**
 * NOTIFICATION CENTRE (STEP 16) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the shared `/api/notifications` surface over HTTP exactly as
 * the dashboards do.
 *
 * What is proven here:
 *   - RECIPIENT AUTHORIZATION is structural, not cosmetic. Every read filters on
 *     the id from the verified token, so a caller only ever sees their OWN
 *     notifications; a `user`/`userId` query parameter is ignored (a client can
 *     never choose whose inbox it reads), and marking read can never touch
 *     another person's row — neither one-by-one nor via the "all" scope.
 *   - FILTERS + PAGINATION + SUMMARY are computed server-side over the caller's
 *     FULL set: `summary.total/unread/read`, per-type counts, the distinct type
 *     list, and a page envelope (`page/limit/total/pages/hasMore`) that clamps a
 *     out-of-range page instead of stranding the caller on a blank page.
 *     `unreadCount` is the full unread count, never just the page's.
 *   - NO DUPLICATE NOTIFICATIONS PER EVENT+RECIPIENT. Both automatic producers
 *     (the meeting sweep and the follow-up/counselling-action reminder sweep)
 *     stamp a stable `dedupeKey` `<user>|<type>|<entity>|<entityId>`; running
 *     each sweep repeatedly leaves exactly one row per event+recipient and no
 *     two rows in the whole store share a key.
 *   - NO ATTENDANCE ALERTS. No stored notification type/title/message mentions
 *     attendance, absence or shortage — the centre never introduces one.
 *   - HONEST EMPTY STATE. A user with no notifications gets an empty list with
 *     zeroed summary, an empty type filter and a single page — not an error and
 *     not a fabricated row.
 *   - CONFIDENTIALITY. A counselling action's reminder reaches the mentor's
 *     centre, and a deep scan proves the linked record's NARRATIVE never
 *     appears in the payload (no marker, no narrative key).
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:notification-centre
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('notification-centre-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5138;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'notification-centre-secret-do-not-use-in-prod';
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
const NARRATIVE_MARK = 'notification-narrative-marker-7d41b0e5';

/** The record narrative fields that must NEVER survive into a notification. */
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
    MentorActionItem,
    Meeting,
    CounsellingRecord,
    Notification,
  } = await import('../models/index.js');
  const { syncFollowUpNotifications } = await import('../modules/follow-ups/follow-up.service.js');
  const { syncMeetingNotifications } = await import('../modules/notifications/notification.service.js');

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  assert(cse, 'bootstrap did not create the expected CSE department');
  const batch: any = await Batch.create({ name: '2023-2027-NC', startYear: 2023, endYear: 2027 });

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

  const mentorUser: any = await mkUser('nc.mentor', 'Mentor One', 'FACULTY', cse);
  const mentor: any = await Faculty.create({
    user: mentorUser._id,
    employeeId: 'NCM1',
    department: cse._id,
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const mentorToken = await login('nc.mentor', 'Mentor@123');

  const mkStudent = async (reg: string, fullName: string) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', cse);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: cse._id,
      section: 'A',
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { user: u, student, id: String(student._id), token };
  };

  const s1 = await mkStudent('751524418001', 'Nila NC');
  const s2 = await mkStudent('751524418002', 'Ovi NC');

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  await MentorAssignment.create({
    student: s1.student._id,
    mentor: mentor._id,
    department: cse._id,
    status: 'ACTIVE',
    assignedBy: adminUser._id,
  } as any);

  // A user with no notifications at all (honest-empty-state check).
  await mkUser('nc.quiet', 'Quiet NC', 'FACULTY', cse);
  const quietToken = await login('nc.quiet', 'Mentor@123');

  const centre = (token: string, qs = '') => http('GET', `/api/notifications${qs}`, { token });

  const seedNotif = (user: any, type: string, isRead: boolean, title: string) =>
    Notification.create({
      user: user._id,
      title,
      message: `${title} body`,
      type,
      isRead,
    } as any);

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Recipient authorization (a caller only ever reads their own feed) ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused (401)', async () => {
    const r = await centre('');
    assert(r.status === 401, `returned ${r.status}`);
    return 'GET /api/notifications without a token → 401';
  });

  const s1Seeds = [
    await seedNotif(s1.user, 'FOLLOW_UP_DUE_SOON', false, 'S1 follow-up due'),
    await seedNotif(s1.user, 'GENERAL', true, 'S1 general note'),
  ];
  const s2Seeds = [
    await seedNotif(s2.user, 'FACULTY_NOTIFICATION', false, 'S2 department notice'),
    await seedNotif(s2.user, 'MEETING_TODAY_SATURDAY', false, 'S2 meeting today'),
  ];

  await check('Each caller sees ONLY their own notifications', async () => {
    const mine = await centre(s1.token);
    assert(mine.status === 200, `s1 returned ${mine.status}`);
    const ids = (mine.body?.data?.notifications || []).map((n: any) => n.id);
    assert(ids.length === 2, `s1 saw ${ids.length} rows, expected 2`);
    const s2Ids = s2Seeds.map((n: any) => String(n._id));
    for (const id of s2Ids) assert(!ids.includes(id), "another user's notification leaked into s1's feed");
    assert(
      (mine.body?.data?.notifications || []).every((n: any) => n.user_id === String(s1.user._id)),
      'a row did not belong to the caller'
    );
    return "2 own rows; the other user's 2 rows never appear";
  });

  await check('A client cannot choose whose inbox it reads (`user`/`userId` are ignored)', async () => {
    const spoofed = await centre(s1.token, `?user=${String(s2.user._id)}&userId=${String(s2.user._id)}`);
    assert(spoofed.status === 200, `returned ${spoofed.status}`);
    const rowsOut = spoofed.body?.data?.notifications || [];
    assert(rowsOut.length === 2, `saw ${rowsOut.length} rows`);
    assert(
      rowsOut.every((n: any) => n.user_id === String(s1.user._id)),
      'a spoofed user parameter changed the recipient'
    );
    return '`?user=<other>` ignored — the token is the only recipient source';
  });

  await check("Marking another user's notification read is a self-scoped no-op", async () => {
    const target = String(s2Seeds[0]._id);
    const r = await http('PATCH', `/api/notifications/${target}/read`, { token: s1.token });
    assert(r.status === 200, `returned ${r.status}`);
    const still = (await Notification.findById(target)) as any;
    assert(still && still.isRead === false, 'a cross-user mark-read flipped the other user\'s row');
    return "PATCH on another user's id returned 200 but left their row unread";
  });

  await check('"Mark all read" only clears the caller\'s own unread rows', async () => {
    const r = await http('PATCH', '/api/notifications/all/read', { token: s1.token });
    assert(r.status === 200, `returned ${r.status}`);
    const mine = await centre(s1.token);
    assert(mine.body?.data?.unreadCount === 0, `s1 unread ${mine.body?.data?.unreadCount}`);
    const theirs = await centre(s2.token);
    assert(theirs.body?.data?.unreadCount === 2, `s2 unread changed to ${theirs.body?.data?.unreadCount}`);
    return "s1 unread 0; s2 unread untouched at 2";
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Filters, pagination and the server-computed summary ──');
  // ══════════════════════════════════════════════════════════════════════════

  await Notification.deleteMany({ user: s1.user._id });
  for (let i = 0; i < 5; i++) {
    await seedNotif(s1.user, 'FOLLOW_UP_OVERDUE', false, `Overdue ${i + 1}`);
  }
  for (let i = 0; i < 2; i++) {
    await seedNotif(s1.user, 'GENERAL', true, `General ${i + 1}`);
  }
  await seedNotif(s1.user, 'MEETING_TODAY_SATURDAY', true, 'Meeting today');

  await check('The summary counts the FULL set (total/unread/read + per-type)', async () => {
    const r = await centre(s1.token);
    const s = r.body?.data?.summary;
    assert(s, 'no summary returned');
    assert(s.total === 8, `total ${s.total}, expected 8`);
    assert(s.unread === 5, `unread ${s.unread}, expected 5`);
    assert(s.read === 3, `read ${s.read}, expected 3`);
    const by = Object.fromEntries((s.byType || []).map((t: any) => [t.type, t.count]));
    assert(by.FOLLOW_UP_OVERDUE === 5, `FOLLOW_UP_OVERDUE count ${by.FOLLOW_UP_OVERDUE}`);
    assert(by.GENERAL === 2, `GENERAL count ${by.GENERAL}`);
    assert(by.MEETING_TODAY_SATURDAY === 1, `MEETING count ${by.MEETING_TODAY_SATURDAY}`);
    return 'total 8 / unread 5 / read 3; per-type counts correct';
  });

  await check('The type list is server-labelled and only contains real types', async () => {
    const r = await centre(s1.token);
    const types = r.body?.data?.filters?.types || [];
    assert(types.length === 3, `type list has ${types.length} entries`);
    for (const t of types) {
      assert(typeof t.label === 'string' && t.label.trim().length > 0, `type ${t.value} has no label`);
    }
    const overdue = types.find((t: any) => t.value === 'FOLLOW_UP_OVERDUE');
    assert(overdue && overdue.label === 'Follow-up overdue', `unexpected label ${overdue?.label}`);
    return `3 labelled types, e.g. FOLLOW_UP_OVERDUE → "${overdue.label}"`;
  });

  await check('Every returned row carries a server-computed typeLabel and ISO timestamp', async () => {
    const r = await centre(s1.token);
    const list = r.body?.data?.notifications || [];
    assert(list.length === 8, `returned ${list.length} rows`);
    for (const n of list) {
      assert(typeof n.typeLabel === 'string' && n.typeLabel.length > 0, `row ${n.id} has no typeLabel`);
      assert(!Number.isNaN(Date.parse(n.created_at)), `row ${n.id} has an unparseable created_at`);
    }
    assert(typeof r.body?.data?.generatedAt === 'string', 'no generatedAt');
    return '8 rows, each with typeLabel + parseable ISO created_at';
  });

  await check('`unread=1` filters the list but the summary still describes the whole set', async () => {
    const r = await centre(s1.token, '?unread=1');
    const list = r.body?.data?.notifications || [];
    assert(list.length === 5, `returned ${list.length} unread rows`);
    assert(list.every((n: any) => n.is_read === 0), 'a read row slipped into the unread filter');
    assert(r.body?.data?.pagination?.total === 5, `pagination.total ${r.body?.data?.pagination?.total}`);
    assert(r.body?.data?.summary?.total === 8, 'summary.total changed with the filter');
    assert(r.body?.data?.unreadCount === 5, 'unreadCount is not the full unread count');
    return '5 unread rows; summary.total stays 8 (full set)';
  });

  await check('`type=` filters to one stored category', async () => {
    const r = await centre(s1.token, '?type=FOLLOW_UP_OVERDUE');
    const list = r.body?.data?.notifications || [];
    assert(list.length === 5, `returned ${list.length} rows`);
    assert(list.every((n: any) => n.type === 'FOLLOW_UP_OVERDUE'), 'a foreign type slipped in');
    return '5 FOLLOW_UP_OVERDUE rows and nothing else';
  });

  await check('Pagination splits the set and reports total/pages/hasMore honestly', async () => {
    const p1 = await centre(s1.token, '?limit=3&page=1');
    const p3 = await centre(s1.token, '?limit=3&page=3');
    assert((p1.body?.data?.notifications || []).length === 3, 'page 1 not 3 rows');
    assert(p1.body?.data?.pagination?.pages === 3, `pages ${p1.body?.data?.pagination?.pages}`);
    assert(p1.body?.data?.pagination?.hasMore === true, 'page 1 should have more');
    assert((p3.body?.data?.notifications || []).length === 2, 'page 3 not 2 rows');
    assert(p3.body?.data?.pagination?.hasMore === false, 'page 3 should not have more');
    assert(p1.body?.data?.pagination?.total === 8, 'pagination.total wrong');
    return 'limit 3 → pages 1..3 (3,3,2), hasMore true/false as expected';
  });

  await check('An out-of-range page is clamped instead of returning a blank page', async () => {
    const r = await centre(s1.token, '?limit=3&page=999');
    assert(r.body?.data?.pagination?.page === 3, `clamped page is ${r.body?.data?.pagination?.page}`);
    assert((r.body?.data?.notifications || []).length === 2, 'clamped page returned no rows');
    return 'page=999 → page 3 (the last page), with its rows';
  });

  await check('An unknown type yields an honest empty page, not an error', async () => {
    const r = await centre(s1.token, '?type=NO_SUCH_TYPE');
    assert(r.status === 200, `returned ${r.status}`);
    assert((r.body?.data?.notifications || []).length === 0, 'rows returned for an unknown type');
    assert(r.body?.data?.pagination?.total === 0, 'total not 0');
    assert(r.body?.data?.summary?.total === 8, 'summary should still describe the full set');
    return '200 with 0 rows, pagination.total 0, summary intact';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── No duplicate notification per event+recipient ──');
  // ══════════════════════════════════════════════════════════════════════════

  const item: any = await MentorActionItem.create({
    source: 'FOLLOW_UP',
    student: s1.student._id,
    title: 'Submit the DBMS assignment',
    description: '',
    dueDate: dayStr(2),
    status: 'OPEN',
    note: '',
    createdBy: mentorUser._id,
    createdByName: 'Mentor One',
  } as any);
  const itemId = String(item._id);

  await check('The follow-up sweep stamps a stable dedupeKey and never stacks reminders', async () => {
    await syncFollowUpNotifications({ itemIds: [itemId] });
    await syncFollowUpNotifications({ itemIds: [itemId] });
    await syncFollowUpNotifications(); // the full-store sweep, twice more
    await syncFollowUpNotifications();
    const reminders = (await Notification.find({ relatedEntity: 'FOLLOW_UP', relatedEntityId: itemId }).lean()) as any[];
    assert(reminders.length === 1, `${reminders.length} reminders for one item+recipient (expected 1)`);
    const expected = `${String(mentorUser._id)}|${reminders[0].type}|FOLLOW_UP|${itemId}`;
    assert(reminders[0].dedupeKey === expected, `dedupeKey ${reminders[0].dedupeKey} !== ${expected}`);
    return `1 reminder after 4 sweeps, dedupeKey "${expected}"`;
  });

  await check('The meeting sweep stamps a dedupeKey and produces exactly one notice per person', async () => {
    await Meeting.create({
      student: s1.student._id,
      mentor: mentor._id,
      meetingDate: dayStr(3),
      meetingTime: '10:30 AM',
      location: 'Faculty Cabin',
      meetingStatus: 'SCHEDULED',
    } as any);
    await syncMeetingNotifications();
    await syncMeetingNotifications();
    const notices = (await Notification.find({ relatedEntity: 'MEETING' }).lean()) as any[];
    assert(notices.length === 2, `${notices.length} meeting notices (expected student + mentor = 2)`);
    assert(notices.every((n) => typeof n.dedupeKey === 'string' && n.dedupeKey.length > 0), 'a meeting notice has no dedupeKey');
    const users = new Set(notices.map((n) => String(n.user)));
    assert(users.size === 2, 'the two notices are not one per recipient');
    return '2 notices (one per recipient), both keyed, after 2 sweeps';
  });

  await check('No two notifications anywhere in the store share a dedupeKey', async () => {
    const all = (await Notification.find({}).lean()) as any[];
    const keys = all.map((n) => n.dedupeKey).filter((k) => typeof k === 'string' && k.length > 0);
    const seen = new Set<string>();
    const dupes: string[] = [];
    for (const k of keys) {
      if (seen.has(k)) dupes.push(k);
      seen.add(k);
    }
    assert(dupes.length === 0, `duplicate dedupeKey(s): ${dupes.slice(0, 3).join('; ')}`);
    return `${keys.length} keyed notifications, all unique`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── No attendance alerts · honest empty state ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('No notification type, title or message is an attendance alert', async () => {
    const all = (await Notification.find({}).lean()) as any[];
    const forbidden = /attendance|absent|shortage|defaulter/i;
    const offenders = all.filter(
      (n) => forbidden.test(String(n.type || '')) || forbidden.test(String(n.title || '')) || forbidden.test(String(n.message || ''))
    );
    assert(offenders.length === 0, `${offenders.length} attendance-flavoured notification(s) exist`);
    return `${all.length} notifications scanned; none mention attendance/absence/shortage`;
  });

  await check('A user with no notifications gets an honest, zeroed empty state', async () => {
    const r = await centre(quietToken);
    assert(r.status === 200, `returned ${r.status}`);
    const d = r.body?.data;
    assert(Array.isArray(d?.notifications) && d.notifications.length === 0, 'empty user has rows');
    assert(d?.summary?.total === 0 && d?.summary?.unread === 0 && d?.summary?.read === 0, 'summary not zeroed');
    assert(Array.isArray(d?.filters?.types) && d.filters.types.length === 0, 'empty user has type filters');
    assert(d?.pagination?.pages === 1 && d?.pagination?.hasMore === false, 'pagination not a single empty page');
    assert(d?.unreadCount === 0, 'unreadCount not 0');
    return '200 with [] / total 0 / no types / 1 page — no fabricated row';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Confidentiality: no counselling narrative in the centre ──');
  // ══════════════════════════════════════════════════════════════════════════

  const rec: any = await CounsellingRecord.create({
    student: s1.student._id,
    studentId: s1.student._id,
    mentor: mentor._id,
    mentorId: mentor._id,
    date: dayStr(-3),
    sessionDate: dayStr(-3),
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

  await check('A counselling action reminder reaches the mentor without the record narrative', async () => {
    const created = await http('POST', '/api/counselling/actions', {
      token: mentorToken,
      body: { counsellingRecordId: String(rec._id), title: 'Agree a study plan', dueDate: dayStr(2) },
    });
    assert(created.status === 201 || created.status === 200, `create returned ${created.status}`);

    const r = await centre(mentorToken);
    const raw = JSON.stringify(r.body);
    assert(!raw.includes(NARRATIVE_MARK), 'the narrative marker leaked into the notification centre payload');
    const list = r.body?.data?.notifications || [];
    assert(list.length >= 1, 'the mentor has no reminder in the centre');
    for (const n of list) {
      for (const key of NARRATIVE_KEYS) {
        assert(!(key in n), `narrative key "${key}" appeared on a notification row`);
      }
    }
    return `${list.length} mentor row(s); no marker, no narrative key`;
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
  console.log(failed === 0 ? '\nALL NOTIFICATION-CENTRE TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
