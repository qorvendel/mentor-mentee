/**
 * SYSTEM-WIDE NOTIFICATION AUDIT VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint against an isolated local file store
 * and drives the notification surface over HTTP as all five roles do.
 *
 * Proven here (all roles, not Admin alone):
 *   - ADMIN / PRINCIPAL / HOD / FACULTY (mentor) / STUDENT (mentee) each have a
 *     real, self-scoped inbox: own rows, unread counts, read state, mark-one,
 *     mark-all, full-set summary, server labels, timestamps and pagination.
 *   - Structural recipient boundary: token id only; a forged `user` query or a
 *     foreign notification id cannot read or clear someone else's feed.
 *   - Department / mentor boundaries for faculty notices and HOD reads.
 *   - Automatic producers remain idempotent per event+recipient, the identity
 *     is now enforced by storage, legacy unkeyed rows are backfilled, and
 *     stale meeting copies (including a previous mentor's) are cleared.
 *   - Stored navigation metadata is returned; delete/dismiss is honestly absent.
 *
 * Test-data safety: the scratch store is mounted as the FIRST statement; the
 * checked-in backend/data is never touched.
 *
 * Run: npm run test:system-notifications
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('system-notifications-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5143;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'system-notifications-secret-do-not-use-in-prod';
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
  rows.push({ n: rows.length + 1, requirement, status, evidence });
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

function dayStr(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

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
    Meeting,
    Notification,
  } = await import('../models/index.js');
  const { syncMeetingNotifications } = await import('../modules/notifications/notification.service.js');
  const { syncFollowUpNotifications } = await import('../modules/follow-ups/follow-up.service.js');
  const { executeBulkAssignment } = await import('../modules/mentorship/bulk-assignment.service.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create CSE and ECE departments');
  const batch: any = await Batch.create({ name: '2023-2027-SN', startYear: 2023, endYear: 2027 });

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

  const mkFaculty = async (username: string, name: string, employeeId: string, dept: any) => {
    const u: any = await mkUser(username, name, 'FACULTY', dept);
    const f: any = await Faculty.create({
      user: u._id,
      employeeId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    return { user: u, faculty: f, token: await login(username, 'Mentor@123') };
  };

  const mkStudent = async (reg: string, name: string, dept: any) => {
    const u: any = await mkUser(reg, name, 'STUDENT', dept);
    const s: any = await Student.create({
      user: u._id,
      fullName: name,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section: 'A',
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    return { user: u, student: s, id: String(s._id), token: await login(reg, 'Mentor@123') };
  };

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  const adminToken = await login('admin', 'Admin@12345');

  const principalUser: any = await mkUser('sn.principal', 'Principal Audit', 'PRINCIPAL', null);
  const hodCseUser: any = await mkUser('sn.hod.cse', 'HOD CSE', 'HOD', cse);
  const hodEceUser: any = await mkUser('sn.hod.ece', 'HOD ECE', 'HOD', ece);
  const facultyCse = await mkFaculty('sn.fac.cse', 'Mentor CSE', 'SNEMP001', cse);
  const facultyCse2 = await mkFaculty('sn.fac2.cse', 'Mentor Two CSE', 'SNEMP002', cse);
  const facultyEce = await mkFaculty('sn.fac.ece', 'Mentor ECE', 'SNEMP003', ece);
  const studentCse = await mkStudent('751524419001', 'Student CSE', cse);
  const studentEce = await mkStudent('751524419002', 'Student ECE', ece);

  const principalToken = await login('sn.principal', 'Mentor@123');
  const hodCseToken = await login('sn.hod.cse', 'Mentor@123');
  const hodEceToken = await login('sn.hod.ece', 'Mentor@123');

  const roles = [
    { name: 'ADMIN', user: adminUser, token: adminToken },
    { name: 'PRINCIPAL', user: principalUser, token: principalToken },
    { name: 'HOD', user: hodCseUser, token: hodCseToken },
    { name: 'FACULTY/MENTOR', user: facultyCse.user, token: facultyCse.token },
    { name: 'STUDENT/MENTEE', user: studentCse.user, token: studentCse.token },
  ];

  const centre = (token: string, qs = '') => http('GET', `/api/notifications${qs}`, { token });
  const seed = (user: any, type: string, isRead: boolean, title: string, extra: any = {}) =>
    Notification.create({
      user: user._id,
      title,
      message: `${title} body`,
      type,
      isRead,
      ...extra,
    } as any);

  for (const r of roles) {
    await seed(r.user, 'GENERAL', false, `${r.name} unread notice`);
    await seed(r.user, 'SYSTEM_ANNOUNCEMENT', true, `${r.name} read notice`);
  }

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── The five role inboxes ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('All five roles can read their own inbox with an unread count and full-set summary', async () => {
    const evidence: string[] = [];
    for (const r of roles) {
      const res = await centre(r.token);
      assert(res.status === 200, `${r.name} GET -> ${res.status}`);
      const d = res.body?.data;
      assert(d?.summary?.total === 2, `${r.name} summary.total ${d?.summary?.total}, expected 2`);
      assert(d?.unreadCount === 1, `${r.name} unreadCount ${d?.unreadCount}, expected 1`);
      assert(d?.summary?.read === 1, `${r.name} summary.read ${d?.summary?.read}, expected 1`);
      assert(d?.notifications?.length === 2, `${r.name} list length ${d?.notifications?.length}`);
      assert(
        d.notifications.every((n: any) => n.user_id === String(r.user._id)),
        `${r.name} saw a row owned by someone else`
      );
      evidence.push(`${r.name}:${d.unreadCount}/${d.summary.total}`);
    }
    return evidence.join(' ');
  });

  await check('A forged user/userId query cannot switch any role to another feed', async () => {
    let checked = 0;
    for (const r of roles) {
      const other = roles.find((x) => x.name !== r.name)!;
      const res = await centre(r.token, `?user=${other.user._id}&userId=${other.user._id}`);
      const d = res.body?.data;
      assert(d?.notifications?.length === 2, `${r.name} list changed with a spoofed user param`);
      assert(
        d.notifications.every((n: any) => n.user_id === String(r.user._id)),
        `${r.name} leaked ${other.name}'s rows`
      );
      checked++;
    }
    return `${checked} roles re-read with a forged recipient parameter; all stayed self-scoped`;
  });

  await check('Every notification row carries a label, an ISO timestamp and pagination metadata', async () => {
    for (const r of roles) {
      const d = (await centre(r.token)).body?.data;
      for (const n of d.notifications) {
        assert(typeof n.typeLabel === 'string' && n.typeLabel.length > 0, `${r.name} row missing typeLabel`);
        assert(typeof n.created_at === 'string' && !Number.isNaN(Date.parse(n.created_at)), `${r.name} bad created_at`);
      }
      assert(d.pagination.page === 1 && d.pagination.pages >= 1, `${r.name} bad pagination`);
      assert(typeof d.generatedAt === 'string', `${r.name} missing generatedAt`);
    }
    return '5 inboxes: typeLabel + parseable ISO created_at + pagination + generatedAt';
  });

  await check('A limit above the documented maximum is clamped to 100', async () => {
    const d = (await centre(adminToken, '?limit=500')).body?.data;
    assert(d?.pagination?.limit === 100, `limit ${d?.pagination?.limit}, expected 100`);
    return 'GET ?limit=500 -> pagination.limit 100';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Read / unread management is self-scoped ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Cross-user mark-read is a no-op for all five roles', async () => {
    let checked = 0;
    for (const r of roles) {
      const other = roles.find((x) => x.name !== r.name)!;
      const foreign = (await centre(other.token)).body?.data.notifications.find(
        (n: any) => n.is_read === 0
      );
      assert(foreign, `${other.name} has no unread row to protect`);
      const res = await http('PATCH', `/api/notifications/${foreign.id}/read`, { token: r.token });
      assert(res.status === 200, `${r.name} cross-user PATCH -> ${res.status}`);
      assert(res.body?.data?.marked === 0, `${r.name} reported marked ${res.body?.data?.marked}`);
      const after = (await centre(other.token)).body?.data.notifications.find(
        (n: any) => n.id === foreign.id
      );
      assert(after.is_read === 0, `${r.name} flipped ${other.name}'s row to read`);
      checked++;
    }
    return `${checked} foreign PATCH attempts blocked; every victim row still unread`;
  });

  await check('Marking one notification read persists and reports the affected count', async () => {
    const before = (await centre(studentCse.token)).body?.data;
    const target = before.notifications.find((n: any) => n.is_read === 0);
    assert(target, 'student has no unread notice');
    const res = await http('PATCH', `/api/notifications/${target.id}/read`, { token: studentCse.token });
    assert(res.status === 200 && res.body?.data?.marked === 1, `PATCH response ${JSON.stringify(res.body)}`);
    const after = (await centre(studentCse.token)).body?.data;
    const row = after.notifications.find((n: any) => n.id === target.id);
    assert(row.is_read === 1, 'mark-read did not persist');
    assert(after.unreadCount === before.unreadCount - 1, `unreadCount ${before.unreadCount} -> ${after.unreadCount}`);
    return `id ${target.id} now read; unread ${before.unreadCount} -> ${after.unreadCount}`;
  });

  await check('Mark-all clears only the caller\'s unread rows', async () => {
    const othersBefore = await Promise.all(
      roles.filter((r) => r.name !== 'PRINCIPAL').map((r) => centre(r.token))
    );
    const res = await http('PATCH', '/api/notifications/all/read', { token: principalToken });
    assert(res.status === 200, `mark-all -> ${res.status}`);
    assert(res.body?.data?.marked === 1, `mark-all marked ${res.body?.data?.marked}`);
    const principalAfter = (await centre(principalToken)).body?.data;
    assert(principalAfter.unreadCount === 0 && principalAfter.summary.read === 2, 'principal inbox not fully read');
    const othersAfter = await Promise.all(
      roles.filter((r) => r.name !== 'PRINCIPAL').map((r) => centre(r.token))
    );
    othersAfter.forEach((d, i) => {
      assert(
        d.body?.data?.unreadCount === othersBefore[i].body?.data?.unreadCount,
        `${roles.filter((r) => r.name !== 'PRINCIPAL')[i].name} unread changed by another role's mark-all`
      );
    });
    return 'principal 1 -> 0 unread; the other four inboxes unchanged';
  });

  await check('A legacy row with an embedded User recipient is still delivered to its owner', async () => {
    const embedded: any = await seed(facultyCse.user, 'GENERAL', false, 'Legacy embedded recipient');
    const raw: any = await Notification.findOne({ title: 'Legacy embedded recipient' } as any);
    raw.user = {
      _id: facultyCse.user._id,
      username: facultyCse.user.username,
      role: 'FACULTY',
    };
    await raw.save();
    const d = (await centre(facultyCse.token)).body?.data;
    const row = d.notifications.find((n: any) => n.id === String(embedded._id));
    assert(row, 'the embedded-recipient notice was invisible to its owner');
    assert(row.user_id === String(facultyCse.user._id), `user_id ${row.user_id}`);
    const other = (await centre(hodCseToken)).body?.data;
    assert(!other.notifications.some((n: any) => n.id === String(embedded._id)), 'the legacy row leaked to another user');
    void embedded;
    return 'embedded user row visible only to the matching token id';
  });

  await check('A stored actionUrl is returned as action_url instead of being dropped', async () => {
    await seed(adminUser, 'SYSTEM_ANNOUNCEMENT', false, 'Navigable notice', {
      actionUrl: '/admin/identity-requests',
      relatedEntity: 'ACADEMIC_EDIT_REQUEST',
      relatedEntityId: 'sn-request-1',
    });
    const d = (await centre(adminToken)).body?.data;
    const row = d.notifications.find((n: any) => n.title === 'Navigable notice');
    assert(row?.action_url === '/admin/identity-requests', `action_url ${row?.action_url}`);
    return 'actionUrl survived the read mapper as action_url';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Department and mentoring boundaries ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Faculty notice reaches its own HOD and Admin, not another department or the Principal', async () => {
    const title = 'CSE department notice for the system audit';
    const res = await http('POST', '/api/notifications/faculty', {
      token: facultyCse.token,
      body: { title, message: 'Department-only operational notice.' },
    });
    assert(res.status === 201, `POST -> ${res.status}: ${JSON.stringify(res.body).slice(0, 160)}`);
    const hod = (await http('GET', '/api/hod/notifications', { token: hodCseToken })).body?.data;
    const hodRow = hod.notifications.find((n: any) => n.title === title);
    assert(hodRow, 'own-department HOD did not receive the notice');
    assert(hodRow.department_name === cse.name, `department_name ${hodRow.department_name}`);
    const otherHod = (await http('GET', '/api/hod/notifications', { token: hodEceToken })).body?.data;
    assert(!otherHod.notifications.some((n: any) => n.title === title), 'another department HOD received it');
    const admin = (await centre(adminToken)).body?.data;
    assert(admin.notifications.some((n: any) => n.title === title), 'Admin activity feed did not receive its copy');
    const principal = (await centre(principalToken)).body?.data;
    assert(!principal.notifications.some((n: any) => n.title === title), 'Principal received a department notice');
    return `own HOD + Admin only; department=${cse.name}`;
  });

  await check('A faculty member cannot address another department through the request body', async () => {
    const before = (await Notification.countDocuments({ type: 'FACULTY_NOTIFICATION' } as any)) as number;
    const res = await http('POST', '/api/notifications/faculty', {
      token: facultyEce.token,
      body: { title: 'Illegal cross-department notice', message: 'Should be refused.', departmentId: String(cse._id) },
    });
    assert(res.status === 400, `cross-department POST -> ${res.status}`);
    const after = (await Notification.countDocuments({ type: 'FACULTY_NOTIFICATION' } as any)) as number;
    assert(after === before, `store grew by ${after - before} on a refused request`);
    return '400 and zero rows stored';
  });

  await check('The HOD faculty-notice read stays inside the token department', async () => {
    const d = (await http('GET', '/api/hod/notifications', { token: hodCseToken })).body?.data;
    assert(d?.department?.code === 'CSE', `department ${d?.department?.code}`);
    assert(
      d.notifications.every((n: any) => n.department_name === cse.name || !n.department_name),
      'a foreign-department notice appeared in the CSE HOD list'
    );
    assert(typeof d.totalCount === 'number' && typeof d.unreadCount === 'number', 'totals missing');
    return `CSE scope with unread ${d.unreadCount} / total ${d.totalCount}`;
  });

  await check('Faculty sent-list total reflects every stored copy, not just the displayed page', async () => {
    const d = (await http('GET', '/api/notifications/sent', { token: facultyCse.token })).body?.data;
    const stored = (await Notification.countDocuments({
      type: 'FACULTY_NOTIFICATION',
      facultyId: String(facultyCse.faculty._id),
      recipientRole: 'HOD',
    } as any)) as number;
    assert(d?.totalCount === stored, `totalCount ${d?.totalCount} vs stored ${stored}`);
    assert(d.notifications.length <= 50, 'sent list exceeded its documented cap');
    return `totalCount ${d.totalCount} matches ${stored} stored HOD copies`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Producer correctness, dedupe and cleanup ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Storage refuses a second notification with the same dedupeKey', async () => {
    const key = `sn-user|FOLLOW_UP_OVERDUE|FOLLOW_UP|sn-fixed-item`;
    await seed(studentCse.user, 'FOLLOW_UP_OVERDUE', false, 'Dedupe guard one', { dedupeKey: key });
    let rejected = false;
    try {
      await seed(studentCse.user, 'FOLLOW_UP_OVERDUE', false, 'Dedupe guard two', { dedupeKey: key });
    } catch (err: any) {
      rejected = Boolean(err?.errors?.dedupeKey || /unique/i.test(err?.message || ''));
    }
    assert(rejected, 'a duplicate dedupeKey was accepted by the store');
    const rows = await Notification.find({ dedupeKey: key } as any).lean();
    assert(rows.length === 1, `${rows.length} rows share the key`);
    return 'second create rejected; exactly one row for the event+recipient key';
  });

  await check('A former mentor receives the reassignment notice addressed to their user id', async () => {
    const old: any = await MentorAssignment.create({
      student: studentCse.student._id,
      mentor: facultyCse.faculty._id,
      department: cse._id,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    } as any);

    const result: any = await executeBulkAssignment({
      rows: [{ registerNumber: studentCse.student.registerNumber, employeeId: facultyCse2.faculty.employeeId }],
      user: { id: String(adminUser._id), role: 'ADMIN', username: 'admin' } as any,
      req: { headers: { 'user-agent': 'system-notifications-test' } },
      authorizeReassignments: true,
      reason: 'System notification audit',
    });
    assert(result?.summary?.reassigned === 1, `bulk result ${JSON.stringify(result).slice(0, 200)}`);

    const mentorNotices: any[] = (await Notification.find({ user: String(facultyCse.user._id) } as any).lean()) as any[];
    const notice = mentorNotices.find((n) => n.title === 'Mentee Reassignment Completed');
    assert(
      notice,
      `the previous mentor user holds no reassignment notice (rows: ${mentorNotices
        .map((n) => `${n.title}|${n.relatedEntityId}`)
        .join(', ')})`
    );
    assert(
      String(notice.relatedEntityId) === String(old._id),
      `relatedEntityId ${notice.relatedEntityId} is not the concluded assignment ${old._id}`
    );
    const wrong: any = await Notification.findOne({ user: String(facultyCse.faculty._id) } as any);
    assert(!wrong, 'a notice was addressed to a Faculty record id');
    return 'previous mentor user id + concluded assignment id; no Faculty-id recipient';
  });

  await check('Repeated meeting sweeps create one keyed notice per recipient and count mentor updates', async () => {
    await Meeting.create({
      student: studentCse.student._id,
      mentor: facultyCse2.faculty._id,
      meetingDate: dayStr(3),
      meetingTime: '10:30 AM',
      location: 'Faculty Cabin',
      meetingStatus: 'SCHEDULED',
    } as any);
    const first: any = await syncMeetingNotifications();
    const second: any = await syncMeetingNotifications();
    const notices: any[] = (await Notification.find({
      relatedEntity: 'MEETING',
      relatedEntityId: { $exists: true },
    } as any).lean()) as any[];
    const relevant = notices.filter(
      (n) =>
        String(n.user) === String(studentCse.user._id) ||
        String(n.user) === String(facultyCse2.user._id) ||
        String(n.user) === String(facultyCse.user._id)
    );
    assert(relevant.length === 2, `${relevant.length} meeting notices, expected student + current mentor`);
    assert(relevant.every((n) => typeof n.dedupeKey === 'string' && n.dedupeKey.length > 0), 'unkeyed meeting notice');
    assert(second.updatedCount >= 2, `second sweep updatedCount ${second.updatedCount}, expected >= 2`);
    return `${first.createdCount} created, ${second.updatedCount} updated on the idempotent second sweep`;
  });

  await check('Superseded meeting notices are removed for the student and the former mentor', async () => {
    const student: any = studentCse.student;
    const old: any = await Meeting.create({
      student: student._id,
      mentor: facultyCse2.faculty._id,
      meetingDate: dayStr(4),
      meetingStatus: 'SCHEDULED',
    } as any);
    const fresh: any = await Meeting.create({
      student: student._id,
      mentor: facultyCse2.faculty._id,
      meetingDate: dayStr(5),
      meetingStatus: 'SCHEDULED',
    } as any);
    await seed(studentCse.user, 'MEETING_REMINDER', false, 'Old student reminder', {
      relatedEntity: 'MEETING',
      relatedEntityId: String(old._id),
    });
    await seed(facultyCse.user, 'MEETING_REMINDER', false, 'Old mentor reminder', {
      relatedEntity: 'MEETING',
      relatedEntityId: String(old._id),
    });
    await syncMeetingNotifications();
    const oldRows = await Notification.find({
      relatedEntity: 'MEETING',
      relatedEntityId: String(old._id),
    } as any).lean();
    assert(oldRows.length === 0, `${oldRows.length} stale notices survived for the superseded meeting`);
    const freshRows = await Notification.find({
      relatedEntity: 'MEETING',
      relatedEntityId: String(fresh._id),
    } as any).lean();
    assert(freshRows.length >= 2, `only ${freshRows.length} notices for the current meeting`);
    return 'old student + old mentor copies cleared; current meeting re-armed';
  });

  await check('Regression: a former-mentor stale meeting notice is removed even without a current assignment recipient link', async () => {
    const student: any = studentCse.student;
    const oldMeeting: any = await Meeting.create({
      student: student._id,
      mentor: facultyCse.faculty._id,
      meetingDate: dayStr(6),
      meetingStatus: 'SCHEDULED',
    } as any);
    const newest: any = await Meeting.create({
      student: student._id,
      mentor: facultyCse2.faculty._id,
      meetingDate: dayStr(7),
      meetingStatus: 'SCHEDULED',
    } as any);
    // Simulate an orphaned/stale copy for a mentor who is no longer the active recipient.
    await seed(facultyCse.user, 'MEETING_TODAY_SATURDAY', false, 'Stale former mentor copy', {
      relatedEntity: 'MEETING',
      relatedEntityId: String(oldMeeting._id),
    });
    await syncMeetingNotifications();
    const stale = await Notification.find({ relatedEntity: 'MEETING', relatedEntityId: String(oldMeeting._id) } as any).lean();
    assert(stale.length === 0, `stale former-mentor meeting notice survived (${stale.length})`);
    const current = await Notification.find({ relatedEntity: 'MEETING', relatedEntityId: String(newest._id) } as any).lean();
    assert(current.length >= 2, `current meeting notices missing after cleanup (${current.length})`);
    return 'orphaned former-mentor stale notice removed; latest meeting notices remain';
  });

  await check('An unchanged legacy follow-up reminder gets its dedupeKey backfilled', async () => {
    const created = await http('POST', '/api/follow-ups', {
      token: facultyCse2.token,
      body: { studentId: studentCse.id, title: 'Backfill audit reminder', dueDate: dayStr(2) },
    });
    assert(created.status === 201 || created.status === 200, `follow-up create -> ${created.status}`);
    const itemId = String(created.body?.data?.item?._id || created.body?.data?._id || '');
    assert(itemId && itemId !== 'undefined', 'follow-up create returned no id');
    const before: any[] = (await Notification.find({ relatedEntityId: itemId } as any).lean()) as any[];
    assert(before.length > 0, 'no reminder was generated for the follow-up');
    await Notification.updateMany({ relatedEntityId: itemId }, { $unset: { dedupeKey: '' } } as any);
    await syncFollowUpNotifications();
    const after: any[] = (await Notification.find({ relatedEntityId: itemId } as any).lean()) as any[];
    assert(after.length > 0, 'the reminder disappeared after re-sync');
    assert(after.every((n) => typeof n.dedupeKey === 'string' && n.dedupeKey.length > 0), 'legacy row stayed unkeyed');
    return `${after.length} reminder(s) backfilled without duplicating`;
  });

  await check('Navbar declares and uses the typed onOpenNotifications callback', async () => {
    const frontendRoot = path.resolve(process.cwd(), '..', 'frontend', 'src');
    const read = (relative: string) => fs.readFileSync(path.join(frontendRoot, relative), 'utf8');
    const navbar = read('components/common/Navbar.tsx');
    const app = read('App.tsx');
    assert(
      /onOpenNotifications\?: \(\) => void;/.test(navbar),
      'NavbarProps does not declare onOpenNotifications: () => void'
    );
    assert(
      /export const Navbar[\s\S]*?\bonOpenNotifications,\s*\}\)/.test(navbar),
      'Navbar does not destructure the onOpenNotifications prop'
    );
    assert(navbar.includes('onOpenNotifications();'), 'the notification action does not invoke the callback');
    assert(!/onOpenNotifications\??:\s*any/.test(navbar), 'onOpenNotifications must not be typed any');
    assert(
      app.includes("onOpenNotifications={() => setCurrentTab('notifications')}"),
      'App does not pass the callback that opens the existing inbox'
    );
    return 'typed prop, destructured, invoked by the notification action, passed by App';
  });

  await check('Frontend source wires the same inbox into all five role surfaces', async () => {
    const frontendRoot = path.resolve(process.cwd(), '..', 'frontend', 'src');
    const read = (relative: string) => fs.readFileSync(path.join(frontendRoot, relative), 'utf8');
    const sidebar = read('components/common/Sidebar.tsx');
    const app = read('App.tsx');
    const navbar = read('components/common/Navbar.tsx');
    const centre = read('components/notifications/NotificationCentre.tsx');
    const centreCss = read('components/notifications/NotificationCentre.css');
    const principal = read('pages/principal/PrincipalDashboard.tsx');
    const student = read('pages/student/StudentDashboard.tsx');
    const context = read('context/NotificationContext.tsx');

    const sidebarKeys = sidebar.match(/key: 'notifications'/g) || [];
    assert(sidebarKeys.length >= 5, `only ${sidebarKeys.length} role sidebar entries for notifications`);
    assert(/PRINCIPAL:[\s\S]*key: 'notifications'/.test(sidebar), 'Principal has no notification sidebar entry');
    assert(/STUDENT:[\s\S]*key: 'notifications'/.test(sidebar), 'Student has no notification sidebar entry');
    assert(
      app.includes("currentTab !== 'notifications'") &&
        app.includes("onOpenNotifications={() => setCurrentTab('notifications')}"),
      'App does not normalise/route the notification tab'
    );
    assert(
      navbar.includes('onOpenNotifications') &&
        navbar.includes("unreadCount > 99 ? '99+'") &&
        navbar.includes('formatNotificationTime'),
      'bell badge cap, timestamp or inbox navigation is missing'
    );
    assert(
      centre.includes('safeActionHref') && centre.includes('if (!wasUnread) return'),
      'shared centre lacks safe action links or the already-read guard'
    );
    assert(
      centreCss.includes('.notif-centre') &&
        centreCss.includes('var(--surface') &&
        /@media \(max-width: (640|480)px\)/.test(centreCss),
      'shared centre CSS is missing token-based/responsive rules'
    );
    assert(
      principal.includes('<NotificationCentre') && principal.includes("activeTab === 'notifications'"),
      'Principal dashboard does not render the shared inbox'
    );
    assert(
      student.includes('<NotificationCentre') && student.includes("currentTab === 'notifications'"),
      'Student dashboard does not render the shared inbox'
    );
    assert(
      context.includes('useCallback') && context.includes('void fetchNotifications()'),
      'notification context does not refetch after a read mutation'
    );
    return 'sidebar keys, App tab guard, bell, shared centre/CSS, Principal/Student render and context refetch present';
  });

  await check('There is still no user-facing delete/dismiss route', async () => {
    const all = (await centre(adminToken)).body?.data.notifications;
    const res = await http('DELETE', `/api/notifications/${all[0].id}`, { token: adminToken });
    assert(res.status === 404, `DELETE -> ${res.status}, expected 404`);
    const still = (await centre(adminToken)).body?.data.notifications;
    assert(still.some((n: any) => n.id === all[0].id), 'a notification was deleted without a supported route');
    return '404; the single store remains mark-read-only by design';
  });

  await check('No notification in any of the five inboxes is an attendance alert', async () => {
    const forbidden = /attendance|absent|shortage|defaulter/i;
    let scanned = 0;
    for (const r of roles) {
      const d = (await centre(r.token, '?limit=100')).body?.data;
      for (const n of d.notifications) {
        scanned++;
        assert(!forbidden.test(`${n.type} ${n.title} ${n.message}`), `${r.name} has an attendance alert`);
      }
    }
    return `${scanned} rows across 5 roles; no attendance alert`;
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
  console.log(failed === 0 ? '\nALL SYSTEM NOTIFICATION TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
