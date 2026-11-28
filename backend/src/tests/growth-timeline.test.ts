/**
 * STUDENT GROWTH TIMELINE (Step 4) — verification suite
 * ---------------------------------------------------------------------------
 * PART 1 exercises the PURE aggregation engine (`buildGrowthTimeline`) directly
 * with hand-built records. It proves chronological sorting, deterministic
 * same-date ordering, explicit missing-date handling, duplicate prevention,
 * empty timelines, every supported event type, unverified/missing source
 * records, filters and counselling privacy — all without a database.
 *
 * PART 2 boots the REAL production entrypoint (src/index.ts) against a real
 * isolated local file store, seeds genuine stored records, and exercises
 * `GET /api/growth-timeline/student/:studentId` over HTTP. It proves backend
 * role authorisation (Student / Mentor / HOD / Admin / Principal), cross-mentor
 * and cross-department isolation, student-id tampering resistance, counselling
 * note privacy and read-only behaviour.
 *
 * No assertion value is stubbed: every HTTP value was produced by the running
 * server from the seeded records.
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/growth-timeline.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('growth-timeline');

import {
  buildGrowthTimeline,
  compareGrowthEvents,
  dedupeEvents,
  GROWTH_EVENT_TYPES,
  type GrowthTimelineEvent,
} from '../modules/growth-timeline/growth-timeline.service.js';

const PORT = 5123;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'growth-timeline-secret-do-not-use-in-prod';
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

const data = (body: any): any => body?.data ?? body;

function daysAgo(offsetDays: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offsetDays);
  return d.toISOString().slice(0, 10);
}

const TL = (studentId: string, query = '') =>
  `/api/growth-timeline/student/${studentId}${query}`;

const byType = (events: GrowthTimelineEvent[], type: string) => events.filter((e) => e.type === type);
const firstOf = (events: GrowthTimelineEvent[], type: string) => byType(events, type)[0] || null;

/* ==========================================================================
 * PART 1 — pure engine
 * ========================================================================== */

/** A rich, hand-built fixture that yields every supported event type. */
function pureFixture() {
  const student = {
    _id: 'stu-1',
    registerNumber: '731524401001',
    fullName: 'Aruna K',
    section: 'A',
    year: 3,
    department: { name: 'Computer Science', code: 'CSE' },
    batch: { name: '2023-2027' },
    // CS150 cleared WITH a date, CS160 cleared WITHOUT one (undated milestone).
    clearedSubjects: [
      { subjectCode: 'CS150', clearedInSemester: 4, clearedDate: '2025-06-15' },
      { subjectCode: 'CS160', clearedInSemester: 3 },
    ],
    arrearHistory: [],
  };

  const marks = [
    { _id: 'm1', semesterNumber: 3, subjectCode: 'CS101', subjectName: 'Programming in C', ia1: 30, ia2: 45, endSem: null, updatedByName: 'Dr M', updatedAt: '2026-01-05T10:00:00.000Z' },
    { _id: 'm2', semesterNumber: 3, subjectCode: 'CS102', subjectName: 'Discrete Maths', ia1: 40, ia2: 30, endSem: null, updatedAt: '2026-01-05T10:00:00.000Z' },
    // No recorded component at all -> no event whatsoever.
    { _id: 'm3', semesterNumber: 3, subjectCode: 'CS103', subjectName: 'Digital Logic', ia1: null, ia2: null, endSem: null, updatedAt: '2026-01-05T10:00:00.000Z' },
  ];

  const records = [
    // CS160 incurred in sem 2 and cleared (no date).
    { _id: 'r-sem2', semesterNumber: 2, sgpa: 6.1, cgpa: 6.4, arrearsCount: 1, arrearsSubjects: 'CS160', arrearSubjectDetails: [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }], clearedSubjects: [], updatedAt: '2025-12-30T00:00:00.000Z' },
    // CS150 incurred in sem 3 and cleared on a known date.
    { _id: 'r-sem3', semesterNumber: 3, sgpa: 7.5, cgpa: 7.8, arrearsCount: 1, arrearsSubjects: 'CS150', arrearSubjectDetails: [{ subjectCode: 'CS150', subjectName: 'Data Structures' }], clearedSubjects: [], updatedAt: '2026-01-06T09:00:00.000Z' },
  ];

  const counselling = [
    { _id: 'c1', sessionDate: '2026-01-04', categories: ['Academic Development'], recordKind: 'INDIVIDUAL', discussionWith: ['student'], mentor: { user: { fullName: 'Dr M' } }, challengeObserved: 'Low IA2', correctiveAction: 'Extra classes', mentorRemarks: 'Confidential remark' },
    { _id: 'c2', sessionDate: '2026-01-04', categories: ['Career Development'], recordKind: 'INDIVIDUAL', discussionWith: ['parent'], challengeObserved: 'Career indecision' },
  ];

  const achievements = [
    { _id: 'a1', title: 'Hackathon Winner', category: 'Hackathon', eventName: 'SIH', eventDate: '2025-12-20', verified: true, verificationStatus: 'Approved', verifiedAt: '2025-12-25T00:00:00.000Z', documentId: 'd1', pointsAwarded: 10 },
    { _id: 'a2', title: 'Workshop attendee', category: 'Workshop', verified: false, verificationStatus: 'Pending', pointsAwarded: 0 },
    { _id: 'a3', title: 'Rejected claim', category: 'Other', eventDate: '2025-12-01', verified: false, verificationStatus: 'Rejected', pointsAwarded: 0 },
  ];

  const documents = [
    // d1 is the linked document of a1 -> must NOT become a separate certificate event.
    { _id: 'd1', documentType: 'certificate', category: 'Event Certificate', title: 'Linked cert', eventDate: '2025-12-20', verificationStatus: 'Approved', uploadedAt: '2025-12-21T00:00:00.000Z' },
    { _id: 'd2', documentType: 'certificate', category: 'NPTEL Certificate', title: 'NPTEL DBMS', eventDate: '2025-11-10', verificationStatus: 'Pending', uploadedAt: '2025-11-11T00:00:00.000Z' },
    // A student-details form is never a certificate.
    { _id: 'd3', documentType: 'student_details_form', category: 'Other', title: 'Form', uploadedAt: '2025-11-01T00:00:00.000Z' },
  ];

  const progress = [
    { _id: 'p1', activityName: 'NPTEL Python', category: 'NPTEL Certificate', organization: 'NPTEL', date: '2025-10-05', level: 'National', status: 'Verified', reviewedAt: '2025-10-10T00:00:00.000Z' },
    { _id: 'p2', activityName: 'Campus hack', category: 'Extra Curricular', status: 'Pending' },
  ];

  const monthlyProgress = [
    { _id: 'mp1', monthName: 'August', academicYear: '2025-2026', academicRating: 4, placementRating: 3, ecRating: 3, innovationRating: 4, skillRating: 4, skillNotes: 'Improved coding', createdAt: '2025-09-01T00:00:00.000Z' },
  ];

  const followUps = [
    { _id: 'f1', alertKey: 'stu-1::MARKS_DECLINE::CS102::IA1-IA2', warningType: 'MARKS_DECLINE', subjectCode: 'CS102', assessmentPeriod: 'IA1-IA2', status: 'IN_PROGRESS', note: 'Spoke to the student', updatedByName: 'Dr M', createdAt: '2026-01-07T00:00:00.000Z' },
  ];

  return { student, marks, records, counselling, achievements, documents, progress, monthlyProgress, followUps };
}

function runPureTests() {
  console.log('\n=== PART 1 — pure growth-timeline engine ===\n');

  const fx = pureFixture();
  const built = buildGrowthTimeline({
    ...fx,
    role: 'ADMIN',
    canViewCounsellingNotes: true,
    canManageFollowUp: true,
    generatedAt: '2026-02-01T00:00:00.000Z',
  });
  const events = built.events;

  // ---- every supported event type -----------------------------------------
  console.log('1a. Every supported event type is produced from real records');
  {
    const present = new Set(events.map((e) => e.type));
    const missing = GROWTH_EVENT_TYPES.filter((t) => !present.has(t));
    check('all nine event types are present', missing.length === 0, `missing: ${missing.join(', ')}`);
    check('event type tally matches the source records', byType(events, 'ACADEMIC_MARK').length === 2
      && byType(events, 'ACADEMIC_RESULT').length === 2
      && byType(events, 'ACADEMIC_IMPROVEMENT').length === 1
      && byType(events, 'COUNSELLING').length === 2
      && byType(events, 'ACHIEVEMENT').length === 3
      && byType(events, 'CERTIFICATE').length === 1
      && byType(events, 'SKILL').length === 3
      && byType(events, 'FOLLOW_UP').length === 1
      && byType(events, 'MILESTONE').length === 2, JSON.stringify(built.summary.byType));
    check('only the IA1→IA2 improvement is flagged as an improvement', byType(events, 'ACADEMIC_IMPROVEMENT')[0]?.title.includes('CS101'));
    check('a row with no recorded component produces no academic event', !events.some((e) => e.title.includes('CS103')));
  }

  // ---- newest-first chronological ordering --------------------------------
  console.log('\n1b. Chronological sorting (newest first) and undated handling');
  {
    const dated = events.filter((e) => e.hasDate);
    let monotonic = true;
    for (let i = 1; i < dated.length; i++) {
      if (Date.parse(dated[i - 1].date as string) < Date.parse(dated[i].date as string)) monotonic = false;
    }
    check('dated events are sorted newest-first', monotonic);
    check('the newest event is 2026-01-07 (the follow-up)', dated[0]?.date?.startsWith('2026-01-07') === true, JSON.stringify(dated[0]?.date));
    check('the oldest dated event is the 2025-06-15 arrear clearance', dated[dated.length - 1]?.date?.startsWith('2025-06-15') === true, JSON.stringify(dated[dated.length - 1]?.date));

    const undated = events.filter((e) => !e.hasDate);
    check('undated events are exactly the three dateless records', undated.length === 3, JSON.stringify(undated.map((e) => e.id)));
    check('every undated event sorts AFTER every dated event', events.slice(-undated.length).every((e) => !e.hasDate));
    check('an undated event reports date=null and an explicit label', undated.every((e) => e.date === null && e.dateLabel.toLowerCase().includes('not recorded')));
  }

  // ---- no fabricated dates -------------------------------------------------
  console.log('\n1c. No fabricated dates');
  {
    const allowed = new Set([
      '2026-01-05T10:00:00.000Z', // marks updatedAt
      '2026-01-06T09:00:00.000Z', // sem-3 record updatedAt
      '2025-12-30T00:00:00.000Z', // sem-2 record updatedAt
      '2026-01-04T12:00:00.000Z', // counselling sessionDate (midday-anchored)
      '2025-12-20T12:00:00.000Z', // achievement eventDate
      '2025-12-01T12:00:00.000Z', // rejected achievement eventDate
      '2025-11-10T12:00:00.000Z', // certificate eventDate
      '2025-10-05T12:00:00.000Z', // skill record date
      '2025-09-01T00:00:00.000Z', // monthly progress createdAt
      '2026-01-07T00:00:00.000Z', // follow-up createdAt
      '2025-06-15T12:00:00.000Z', // arrear clearedDate
    ]);
    const strays = events.filter((e) => e.hasDate && !allowed.has(e.date as string)).map((e) => `${e.id}=${e.date}`);
    check('every dated event uses only the dates present in the source records', strays.length === 0, strays.join(', '));
    const milestone = firstOf(byType(events, 'MILESTONE'), 'MILESTONE');
    check('the cleared-arrear milestone carries the recorded clearance date', milestone?.date === '2025-06-15T12:00:00.000Z', JSON.stringify(milestone?.date));
  }

  // ---- multiple events on the same date, deterministic ---------------------
  console.log('\n1d. Multiple events on the same date, ordered deterministically');
  {
    const sameDay = events.filter((e) => e.dateOnly === '2026-01-04');
    check('both 2026-01-04 counselling events are present', sameDay.length === 2, JSON.stringify(sameDay.map((e) => e.id)));

    const rebuilt = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true });
    check('same-date ordering is stable across rebuilds', events.map((e) => e.id).join('|') === rebuilt.events.map((e) => e.id).join('|'));
    const c = byType(events, 'COUNSELLING').map((e) => e.title);
    check('same-date events fall back to a deterministic (title) tie-break', c[0] < c[1], JSON.stringify(c));
  }

  // ---- duplicate prevention -----------------------------------------------
  console.log('\n1e. Duplicate prevention across APIs');
  {
    check('a certificate already represented by an achievement is not duplicated', byType(events, 'CERTIFICATE').length === 1 && byType(events, 'CERTIFICATE')[0].id === 'CERTIFICATE:d2', JSON.stringify(byType(events, 'CERTIFICATE').map((e) => e.id)));
    check('an unlinked certificate is still shown', events.some((e) => e.id === 'CERTIFICATE:d2'));
    check('a student-details form never becomes a certificate', !events.some((e) => e.id === 'CERTIFICATE:d3'));

    const dup = dedupeEvents([events[0], events[1], events[0], events[1]]);
    check('dedupeEvents collapses identical ids', dup.length === 2, `${dup.length}`);
  }

  // ---- verified vs unverified ---------------------------------------------
  console.log('\n1f. Verified / pending / rejected source records are distinguished');
  {
    const a1 = events.find((e) => e.id === 'ACHIEVEMENT:a1');
    const a2 = events.find((e) => e.id === 'ACHIEVEMENT:a2');
    const a3 = events.find((e) => e.id === 'ACHIEVEMENT:a3');
    const d2 = events.find((e) => e.id === 'CERTIFICATE:d2');
    const p2 = events.find((e) => e.id === 'SKILL:p2');
    check('a verified achievement is marked verified', a1?.verified === true && a1?.verificationLabel === 'Verified');
    check('an unverified achievement is marked pending, never verified', a2?.verified === false && a2?.verificationLabel === 'Pending verification');
    check('a rejected achievement is labelled rejected', a3?.verified === false && a3?.verificationLabel === 'Rejected');
    check('a pending certificate is marked unverified', d2?.verified === false);
    check('a pending skill record is marked unverified', p2?.verified === false);
    check('summary counts verified and pending separately', built.summary.verified + built.summary.pending === events.length);
  }

  // ---- counselling privacy (pure) -----------------------------------------
  console.log('\n1g. Counselling narrative follows the role flag');
  {
    const cAdmin = firstOf(byType(events, 'COUNSELLING'), 'COUNSELLING')!;
    check('a full-access role sees the narrative and the mentor remark', cAdmin.restricted === false && cAdmin.details.some((d) => d.label === 'Mentor remarks' && d.value === 'Confidential remark'));

    const restricted = buildGrowthTimeline({ ...fx, role: 'STUDENT', canViewCounsellingNotes: false });
    const cStudent = (restricted.events.find((e) => e.type === 'COUNSELLING'))!;
    check('a restricted role gets an explanation instead of the narrative', cStudent.restricted === true && cStudent.summary === 'Detailed mentoring notes are restricted for your role.');
    check('a restricted role receives no mentor-remark detail', !cStudent.details.some((d) => d.label === 'Mentor remarks'));
    check('a restricted role still sees the session date and categories', cStudent.hasDate && cStudent.details.some((d) => d.label === 'Categories'));
    check('the withheld remark never appears anywhere in the restricted payload', !JSON.stringify(restricted.events).includes('Confidential remark'));
  }

  // ---- empty timeline ------------------------------------------------------
  console.log('\n1h. Empty timeline');
  {
    const empty = buildGrowthTimeline({ student: { _id: 'nobody', registerNumber: '731524409999', fullName: 'No Records' }, role: 'STUDENT', canViewCounsellingNotes: false });
    check('a student with no records yields an empty event list', empty.events.length === 0);
    check('an empty timeline reports zeroed counts (never an error)', empty.summary.total === 0 && empty.summary.dated === 0 && empty.summary.undated === 0 && Object.keys(empty.summary.byType).length === 0);
  }

  // ---- filters -------------------------------------------------------------
  console.log('\n1i. Filters (group / type / date range / search / verified)');
  {
    const onlyCounselling = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true, filterGroups: ['counselling'] });
    check('a group filter returns only that group', onlyCounselling.events.length === 2 && onlyCounselling.events.every((e) => e.group === 'counselling'));
    check('the summary still reflects the full set while the list is filtered', onlyCounselling.summary.total === events.length && onlyCounselling.filters.returned === 2);

    const onlyMilestones = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true, filterTypes: ['MILESTONE'] });
    check('a type filter returns only that type', onlyMilestones.events.length === 2 && onlyMilestones.events.every((e) => e.type === 'MILESTONE'));

    const ranged = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true, filterFrom: '2025-12-01', filterTo: '2026-01-31' });
    check('a date range excludes out-of-range events', ranged.events.every((e) => e.hasDate && e.dateOnly! >= '2025-12-01' && e.dateOnly! <= '2026-01-31'));
    check('a date range excludes undated events (they cannot match)', !ranged.events.some((e) => !e.hasDate));

    const searched = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true, filterQuery: 'nptel' });
    check('search matches title, summary and detail text (case-insensitive)', searched.events.length === 2 && searched.events.every((e) => JSON.stringify(e).toLowerCase().includes('nptel')), JSON.stringify(searched.events.map((e) => e.id)));

    const pendingOnly = buildGrowthTimeline({ ...fx, role: 'ADMIN', canViewCounsellingNotes: true, filterVerified: 'false' });
    check('a verified=false filter returns only unverified events', pendingOnly.events.length === 4 && pendingOnly.events.every((e) => !e.verified), JSON.stringify(pendingOnly.events.map((e) => e.id)));
  }

  // ---- comparator ----------------------------------------------------------
  console.log('\n1j. Comparator is a total, stable order');
  {
    const a = { ...events[0], id: 'x', type: 'FOLLOW_UP' as const, date: '2026-01-01T00:00:00.000Z', hasDate: true, title: 'a' };
    const b = { ...events[0], id: 'y', type: 'MILESTONE' as const, date: '2026-01-01T00:00:00.000Z', hasDate: true, title: 'a' };
    check('same date -> milestone precedes follow-up (stable type order)', compareGrowthEvents(a, b) > 0 && compareGrowthEvents(b, a) < 0);
  }
}

/* ==========================================================================
 * PART 2 — full-stack HTTP
 * ========================================================================== */

async function runHttpTests() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const {
    Faculty, Department, Batch, Student, User, MentorAssignment, InternalMark,
    AcademicRecord, CounsellingRecord, Achievement, StudentDocument,
    StudentProgress, MonthlyProgress, EarlyWarningFollowUp,
  } = await import('../models/index.js');

  // ---- SEED (setup only; not part of the system under test) ---------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  const batch: any = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  const mkFacultyUser = async (username: string, fullName: string, dept: any, role = 'FACULTY') =>
    User.create({ username, passwordHash: hash, role, email: `${username.replace(/[^a-z0-9]/gi, '.')}@ksrce.test`, fullName, department: dept._id, isActive: true, mustChangePassword: false });

  const mentorAUser: any = await mkFacultyUser('mentor.gt', 'Dr Priya Mentor', cse);
  const mentorAFaculty: any = await Faculty.create({ user: mentorAUser._id, employeeId: 'FAC-GT1', designation: 'Assistant Professor', department: cse._id, isActive: true });
  const mentorBUser: any = await mkFacultyUser('mentor.other', 'Dr Rahul Mentor', cse);
  const mentorBFaculty: any = await Faculty.create({ user: mentorBUser._id, employeeId: 'FAC-GT2', designation: 'Assistant Professor', department: cse._id, isActive: true });

  const hodCseUser: any = await mkFacultyUser('hod.gt', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({ user: hodCseUser._id, employeeId: 'HOD-GT1', designation: 'Head of Department', department: cse._id, isActive: true });
  const hodEceUser: any = await mkFacultyUser('hod.ece', 'Dr Meena HOD', ece, 'HOD');
  await Faculty.create({ user: hodEceUser._id, employeeId: 'HOD-GT2', designation: 'Head of Department', department: ece._id, isActive: true });

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string) => {
    const u: any = await User.create({ username: reg, passwordHash: hash, role: 'STUDENT', email: `${reg}@ksrce.test`, fullName, department: dept._id, isActive: true, mustChangePassword: false });
    return Student.create({ user: u._id, fullName, registerNumber: reg, email: `${reg}@ksrce.test`, mobileNumber: '9876500000', department: dept._id, section, year: 3, batch: batch._id, profileCompleted: true, isActive: true });
  };

  const studentA: any = await mkStudent('731524401001', 'Aruna K', cse, 'A');
  const studentB: any = await mkStudent('731524401002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731524401003', 'Chitra R', cse, 'A');
  const studentD: any = await mkStudent('731524401004', 'Divya M', ece, 'A');

  await User.create({ username: 'principal.gt', passwordHash: hash, role: 'PRINCIPAL', email: 'principal.gt@ksrce.test', fullName: 'Dr Principal', isActive: true, mustChangePassword: false });

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const assign = (student: any, mentor: any) =>
    MentorAssignment.create({ student: student._id, mentor: mentor._id, department: cse._id, status: 'ACTIVE', assignedBy: adminUser?._id || mentorAUser._id });
  await assign(studentA, mentorAFaculty);
  await assign(studentB, mentorAFaculty);
  await assign(studentC, mentorBFaculty);
  // studentD (ECE) deliberately has no mentor assignment.

  const MARK_DATE = daysAgo(2);
  const COUNSEL_DATE = daysAgo(5);
  const ACHIEVE_DATE = daysAgo(20);
  const CERT_DATE = daysAgo(30);
  const SKILL_DATE = daysAgo(15);

  // ---- Student A: the rich timeline ---------------------------------------
  await InternalMark.create({ student: studentA._id, registerNumber: studentA.registerNumber, semesterNumber: 3, subjectCode: 'CS101', subjectName: 'Programming in C', ia1: 30, ia2: 45, endSem: null, updatedByName: 'Dr Priya Mentor' });
  await InternalMark.create({ student: studentA._id, registerNumber: studentA.registerNumber, semesterNumber: 3, subjectCode: 'CS102', subjectName: 'Discrete Maths', ia1: 40, ia2: 30, endSem: null, updatedByName: 'Dr Priya Mentor' });

  await AcademicRecord.create({
    student: studentA._id, semesterNumber: 3, cgpa: 7.8, sgpa: 7.5, arrearsCount: 1,
    arrearsSubjects: 'CS150', arrearSubjectDetails: [{ subjectCode: 'CS150', subjectName: 'Data Structures' }],
    clearedSubjects: [{ subjectCode: 'CS150', clearedInSemester: 4, clearedDate: '2025-06-15' }],
  });
  await Student.findByIdAndUpdate(studentA._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS150', clearedInSemester: 4, clearedDate: '2025-06-15' }] },
  });

  await CounsellingRecord.create({
    student: studentA._id, studentId: studentA._id, mentor: mentorAFaculty._id, mentorId: mentorAFaculty._id,
    date: COUNSEL_DATE, sessionDate: COUNSEL_DATE, categories: ['Academic Development'], recordKind: 'INDIVIDUAL',
    discussionWith: ['student'], challengeObserved: 'Low IA2', correctiveAction: 'Extra classes',
    mentorRemarks: 'A confidential mentor remark',
  });

  const linkedDoc: any = await StudentDocument.create({
    studentId: studentA._id, documentType: 'certificate', isPrimary: false, fileName: 'hack.pdf', fileUrl: '/files/hack.pdf',
    title: 'Hackathon certificate', category: 'Event Certificate', eventName: 'SIH', eventDate: ACHIEVE_DATE,
    fileType: 'application/pdf', fileSize: 1024, verificationStatus: 'Approved',
  });
  await StudentDocument.create({
    studentId: studentA._id, documentType: 'certificate', isPrimary: false, fileName: 'nptel.pdf', fileUrl: '/files/nptel.pdf',
    title: 'NPTEL DBMS', category: 'NPTEL Certificate', eventDate: CERT_DATE,
    fileType: 'application/pdf', fileSize: 2048, verificationStatus: 'Pending',
  });
  await Achievement.create({
    student: studentA._id, department: cse._id, registerNumber: studentA.registerNumber,
    title: 'Hackathon Winner', category: 'Hackathon', eventName: 'SIH', eventDate: ACHIEVE_DATE,
    hackathonResult: 'Winner', verified: true, verificationStatus: 'Approved', verifiedAt: new Date(),
    points: 10, pointsAwarded: 10, documentId: linkedDoc._id,
  });

  await StudentProgress.create({
    studentId: studentA._id, registerNumber: studentA.registerNumber, studentName: studentA.fullName,
    category: 'NPTEL Certificate', activityName: 'NPTEL Python', organization: 'NPTEL', date: SKILL_DATE,
    level: 'National', status: 'Pending',
  });

  await MonthlyProgress.create({
    student: studentA._id, mentor: mentorAFaculty._id, academicYear: '2025-2026', monthName: 'August',
    academicRating: 4, placementRating: 3, ecRating: 3, innovationRating: 4, skillRating: 4, skillNotes: 'Improved coding',
  });

  await EarlyWarningFollowUp.create({
    alertKey: `${String(studentA._id)}::MARKS_DECLINE::CS102::IA1-IA2`, student: studentA._id,
    warningType: 'MARKS_DECLINE', subjectCode: 'CS102', assessmentPeriod: 'IA1-IA2', status: 'IN_PROGRESS',
    note: 'Spoke to the student', updatedByName: 'Dr Priya Mentor',
  });

  // ---- Student B: deliberately EMPTY (no records at all) -------------------
  // ---- Student C: one counselling record (isolation probe for mentor B) ----
  await CounsellingRecord.create({
    student: studentC._id, studentId: studentC._id, mentor: mentorBFaculty._id, mentorId: mentorBFaculty._id,
    date: daysAgo(7), sessionDate: daysAgo(7), categories: ['Personal Development'], recordKind: 'INDIVIDUAL',
    discussionWith: ['student'], challengeObserved: 'Personal challenge', correctiveAction: 'Counselling',
  });
  // ---- Student D (ECE): one mark, visible only to ECE scope ---------------
  await InternalMark.create({ student: studentD._id, registerNumber: studentD.registerNumber, semesterNumber: 2, subjectCode: 'EC201', subjectName: 'Signals', ia1: 40, ia2: 30, endSem: null });

  const A_ID = String(studentA._id);
  const B_ID = String(studentB._id);
  const C_ID = String(studentC._id);
  const D_ID = String(studentD._id);

  console.log('\n  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('admin', 'admin', 'Admin@12345');
  const mentorAToken = await loginAs('mentor A', 'mentor.gt', 'Mentor@123');
  const mentorBToken = await loginAs('mentor B', 'mentor.other', 'Mentor@123');
  const hodCseToken = await loginAs('HOD CSE', 'hod.gt', 'Mentor@123');
  const hodEceToken = await loginAs('HOD ECE', 'hod.ece', 'Mentor@123');
  const studentAToken = await loginAs('student A', '731524401001', 'Mentor@123');
  const principalToken = await loginAs('principal', 'principal.gt', 'Mentor@123');
  check('all roles authenticate', true);

  // ---------------------------------------------------------------------------
  console.log('\n2a. Backend authorisation: every role, on the server');
  // ---------------------------------------------------------------------------
  {
    const anon = await http('GET', TL(A_ID));
    check('an unauthenticated request is refused', anon.status === 401 || anon.status === 403, `${anon.status}`);

    const studentOwn = await http('GET', TL(A_ID), { token: studentAToken });
    check('STUDENT may read their OWN timeline', studentOwn.status === 200 && data(studentOwn.body)?.scope?.role === 'STUDENT', `${studentOwn.status}`);

    const studentOther = await http('GET', TL(B_ID), { token: studentAToken });
    check('STUDENT is refused another student by id', studentOther.status === 403, `${studentOther.status}`);

    const studentOtherReg = await http('GET', TL('731524401002'), { token: studentAToken });
    check('STUDENT is refused another student by register number', studentOtherReg.status === 403, `${studentOtherReg.status}`);

    const mentorOwn = await http('GET', TL(A_ID), { token: mentorAToken });
    const mentorOwnB = await http('GET', TL(B_ID), { token: mentorAToken });
    check('FACULTY may read their assigned mentees', mentorOwn.status === 200 && mentorOwnB.status === 200, `${mentorOwn.status}/${mentorOwnB.status}`);

    const mentorOther = await http('GET', TL(C_ID), { token: mentorAToken });
    check('FACULTY is refused a student they are not the mentor for', mentorOther.status === 403, `${mentorOther.status}`);

    const mentorOtherDept = await http('GET', TL(D_ID), { token: mentorAToken });
    check('FACULTY is refused an out-of-roster student', mentorOtherDept.status === 403, `${mentorOtherDept.status}`);

    const hodOwn = await http('GET', TL(C_ID), { token: hodCseToken });
    check('HOD may read a student inside their department', hodOwn.status === 200, `${hodOwn.status}`);
    const hodCrossDept = await http('GET', TL(D_ID), { token: hodCseToken });
    check('HOD is refused a student from another department', hodCrossDept.status === 403, `${hodCrossDept.status}`);
    const hodEceOwn = await http('GET', TL(D_ID), { token: hodEceToken });
    check('the other department HOD may read their own student', hodEceOwn.status === 200, `${hodEceOwn.status}`);

    const adminAny = await http('GET', TL(D_ID), { token: adminToken });
    check('ADMIN may read any student institution-wide', adminAny.status === 200, `${adminAny.status}`);

    const principalAny = await http('GET', TL(A_ID), { token: principalToken });
    check('PRINCIPAL retains institution-wide read access', principalAny.status === 200 && data(principalAny.body)?.scope?.role === 'PRINCIPAL', `${principalAny.status}`);

    const notFound = await http('GET', TL('731524409999'), { token: adminToken });
    check('an unknown student id is a clean 404', notFound.status === 404, `${notFound.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n2b. Student A timeline: real, chronological, complete');
  // ---------------------------------------------------------------------------
  let adminA: any;
  {
    const res = await http('GET', TL(A_ID), { token: adminToken });
    adminA = data(res.body);
    const events: GrowthTimelineEvent[] = adminA.events;

    check('the timeline is non-empty', events.length > 0, `${events.length}`);
    check('the identity header is populated from the record', adminA?.scope?.registerNumber === '731524401001' && adminA?.scope?.fullName === 'Aruna K' && adminA?.scope?.departmentName === 'Computer Science' && adminA?.scope?.batchName === '2023-2027' && adminA?.scope?.mentorName === 'Dr Priya Mentor', JSON.stringify(adminA?.scope));

    const present = new Set(events.map((e) => e.type));
    const missing = GROWTH_EVENT_TYPES.filter((t) => !present.has(t));
    check('all nine event types appear over HTTP too', missing.length === 0, `missing: ${missing.join(', ')}`);

    const dated = events.filter((e) => e.hasDate);
    let monotonic = true;
    for (let i = 1; i < dated.length; i++) if (Date.parse(dated[i - 1].date as string) < Date.parse(dated[i].date as string)) monotonic = false;
    check('the server returns events newest-first', monotonic);

    const milestone = events.find((e) => e.type === 'MILESTONE');
    check('the cleared arrear milestone carries the recorded clearance date', milestone?.date?.startsWith('2025-06-15') === true, JSON.stringify(milestone?.date));
    const ach = events.find((e) => e.type === 'ACHIEVEMENT');
    check('the achievement carries its recorded event date', ach?.date?.startsWith(ACHIEVE_DATE) === true, `${ach?.date} vs ${ACHIEVE_DATE}`);
    const cert = events.find((e) => e.type === 'CERTIFICATE');
    check('the linked certificate is de-duplicated (only the standalone one remains)', cert?.title === 'NPTEL DBMS' && events.filter((e) => e.type === 'CERTIFICATE').length === 1, JSON.stringify(events.filter((e) => e.type === 'CERTIFICATE').map((e) => e.title)));

    check('the summary reconciles with the returned list', adminA?.summary?.total === events.length, `${adminA?.summary?.total} vs ${events.length}`);
    check('every event carries an id, type label, title and summary', events.every((e) => e.id && e.typeLabel && e.title && typeof e.summary === 'string'));
    check('every event links back to an original record/tab', events.every((e) => e.link === null || (e.link.kind && e.link.tab)));
  }

  // ---------------------------------------------------------------------------
  console.log('\n2c. Counselling privacy: sensitive notes are role-gated');
  // ---------------------------------------------------------------------------
  {
    const asAdmin = data((await http('GET', TL(A_ID), { token: adminToken })).body);
    const adminCounselling = asAdmin.events.find((e: any) => e.type === 'COUNSELLING');
    check('ADMIN sees the mentoring narrative', adminCounselling?.restricted === false && JSON.stringify(adminCounselling?.details).includes('A confidential mentor remark'));

    const asMentor = data((await http('GET', TL(A_ID), { token: mentorAToken })).body);
    check('the assigned MENTOR sees the mentoring narrative', asMentor?.scope?.canViewCounsellingNotes === true && JSON.stringify(asMentor.events).includes('A confidential mentor remark'));

    const asHod = data((await http('GET', TL(A_ID), { token: hodCseToken })).body);
    check('the department HOD sees the mentoring narrative', JSON.stringify(asHod.events).includes('A confidential mentor remark'));

    const asStudent = data((await http('GET', TL(A_ID), { token: studentAToken })).body);
    const studentCounselling = asStudent.events.find((e: any) => e.type === 'COUNSELLING');
    check('the STUDENT does NOT receive the confidential mentor remark', !JSON.stringify(asStudent.events).includes('A confidential mentor remark'));
    check('the STUDENT counselling event is flagged restricted with an explanation', studentCounselling?.restricted === true && String(studentCounselling?.summary).includes('restricted'));
    check('the STUDENT still sees the session date and its categories', studentCounselling?.hasDate === true && studentCounselling.details.some((d: any) => d.label === 'Categories'));

    const asPrincipal = data((await http('GET', TL(A_ID), { token: principalToken })).body);
    check('the PRINCIPAL does NOT receive confidential counselling narrative', !JSON.stringify(asPrincipal.events).includes('A confidential mentor remark'));
    check('the PRINCIPAL timeline is flagged restricted-only for counselling', asPrincipal?.scope?.canViewCounsellingNotes === false);
  }

  // ---------------------------------------------------------------------------
  console.log('\n2d. Privacy cannot be bypassed by search / filters');
  // ---------------------------------------------------------------------------
  {
    const searchRes = await http('GET', TL(A_ID, '?q=confidential'), { token: studentAToken });
    check('searching a restricted term as a student returns nothing (not the record)', data(searchRes.body)?.events?.length === 0, JSON.stringify(data(searchRes.body)?.events?.map((e: any) => e.title)));
    check('the restricted search response never leaks the remark text', !JSON.stringify(searchRes.body).includes('A confidential mentor remark'));

    const allRes = await http('GET', TL(A_ID, '?groups=counselling'), { token: studentAToken });
    check('filtering by the counselling group still withholds the narrative', !JSON.stringify(allRes.body).includes('A confidential mentor remark') && data(allRes.body)?.events?.every((e: any) => e.restricted === true));
  }

  // ---------------------------------------------------------------------------
  console.log('\n2e. Filters over HTTP');
  // ---------------------------------------------------------------------------
  {
    const groups = data((await http('GET', TL(A_ID, '?groups=counselling,academic'), { token: adminToken })).body);
    check('the group filter restricts the returned events', groups.events.every((e: any) => ['counselling', 'academic'].includes(e.group)));
    check('the group filter does not shrink the summary totals', groups.summary.total === adminA.summary.total, `${groups.summary.total} vs ${adminA.summary.total}`);

    const types = data((await http('GET', TL(A_ID, '?types=MILESTONE'), { token: adminToken })).body);
    check('the type filter returns only milestones', types.events.length >= 1 && types.events.every((e: any) => e.type === 'MILESTONE'));

    const ranged = data((await http('GET', TL(A_ID, `?from=${daysAgo(40)}`), { token: adminToken })).body);
    check('a from-date filter excludes older events', ranged.events.every((e: any) => e.hasDate && e.dateOnly >= daysAgo(40)));
    check('a from-date filter excludes undated events', ranged.events.every((e: any) => e.hasDate));
  }

  // ---------------------------------------------------------------------------
  console.log('\n2f. Empty timeline over HTTP');
  // ---------------------------------------------------------------------------
  {
    const asMentorB = data((await http('GET', TL(B_ID), { token: mentorAToken })).body);
    check('a mentee with no records returns an empty timeline (not an error)', Array.isArray(asMentorB.events) && asMentorB.events.length === 0, `${asMentorB.events?.length}`);
    check('an empty timeline reports zero counts and a valid identity', asMentorB.summary.total === 0 && asMentorB.scope.registerNumber === '731524401002');
  }

  // ---------------------------------------------------------------------------
  console.log('\n2g. Tampering + read-only guarantees');
  // ---------------------------------------------------------------------------
  {
    // A student cannot widen scope via query parameters or a mismatched path id.
    const tampered = await http('GET', TL(B_ID, '?studentId=' + A_ID + '&registerNumber=731524401001'), { token: studentAToken });
    check('a student cannot read another student by tampering with the path', tampered.status === 403, `${tampered.status}`);

    const ownWithJunk = data((await http('GET', TL(A_ID, '?studentId=' + C_ID), { token: studentAToken })).body);
    check('query parameters cannot redirect a student to another record', ownWithJunk.scope.registerNumber === '731524401001', JSON.stringify(ownWithJunk.scope));

    // The endpoint is read-only: a write verb is not routed.
    const postAttempt = await http('POST', TL(A_ID), { token: adminToken, body: { hacked: true } });
    check('the timeline exposes no write verb', postAttempt.status === 404, `${postAttempt.status}`);

    // Fetching does not create or mutate any source records.
    const { CounsellingRecord: CR, InternalMark: IM } = await import('../models/index.js');
    const counselBefore = await CR.countDocuments({ student: studentA._id });
    const marksBefore = await IM.countDocuments({ student: studentA._id });
    await http('GET', TL(A_ID), { token: mentorAToken });
    await http('GET', TL(A_ID), { token: adminToken });
    const counselAfter = await CR.countDocuments({ student: studentA._id });
    const marksAfter = await IM.countDocuments({ student: studentA._id });
    check('reading the timeline never creates or mutates counselling records', counselBefore === counselAfter && counselBefore === 1, `${counselBefore} -> ${counselAfter}`);
    check('reading the timeline never creates or mutates mark records', marksBefore === marksAfter && marksBefore === 2, `${marksBefore} -> ${marksAfter}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\n2h. Follow-up status is surfaced but does not alter the warning');
  // ---------------------------------------------------------------------------
  {
    const a = data((await http('GET', TL(A_ID), { token: mentorAToken })).body);
    const follow = a.events.find((e: any) => e.type === 'FOLLOW_UP');
    check('the mentor follow-up appears with its status', follow?.details.some((d: any) => d.label === 'Status' && d.value === 'In progress'), JSON.stringify(follow?.details));
    check('the follow-up exposes no invented due/completion date', follow?.details.every((d: any) => !/due date|completed/i.test(d.label)));
  }
}

/* ==========================================================================
 * Runner
 * ========================================================================== */

async function main() {
  runPureTests();
  await runHttpTests();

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
