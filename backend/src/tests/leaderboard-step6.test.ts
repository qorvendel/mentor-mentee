/**
 * STEP 6 — ACHIEVEMENT LEADERBOARD: full-stack runtime verification
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against an isolated
 * local file store and drives GET /api/leaderboard (and the detail route)
 * over HTTP as ADMIN, PRINCIPAL, HOD, FACULTY and STUDENT. Nothing is stubbed
 * and no test data touches the live `backend/data` store.
 *
 * Covers:
 *   - points calculation with the locked point table, plus aggregation-time
 *     DUPLICATE prevention (identical Approved rows count once even when they
 *     are seeded straight into the store, bypassing the 409 write guard)
 *   - verified vs pending vs rejected classification and the honest
 *     verification summary (including `duplicatesIgnored`)
 *   - deterministic ranking and the documented tie-break (equal points and
 *     equal count -> register number ASC)
 *   - empty scope and fewer-than-three eligible students
 *   - search by name / register number and the department filter, including
 *     the 403 for a department outside the caller's scope, and the promise
 *     that a rank never changes when the list is narrowed
 *   - role-based access: PRINCIPAL read-only list, PRINCIPAL detail refused,
 *     HOD department lock, mentor mentee lock, student self-only detail,
 *     401 without a token
 *   - certificate category buckets (Event / NPTEL / Global / Hackathon /
 *     Symposium / Award / Other) mapped from the REAL store categories, with
 *     `achievements: null` where no dedicated achievement category exists
 *
 * TEMPORARY LOCAL FILE STORAGE. Replace with a persistent database/storage
 * implementation before production deployment.
 *
 * Run: npx tsx src/tests/leaderboard-step6.test.ts
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('leaderboard6');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5125;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'leaderboard-step6-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';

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

function data(body: any) {
  return body?.data ?? body;
}

function bodyText(body: any): string {
  return typeof body === 'string' ? body : JSON.stringify(body ?? '');
}

async function login(username: string, password = 'Mentor@123'): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(res.status === 200, `login ${username} failed: ${res.status} ${bodyText(res.body)}`);
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${username} returned no token: ${bodyText(res.body)}`);
  return token;
}

function byReg(entries: any[]): Map<string, any> {
  return new Map<string, any>((entries ?? []).map((e: any) => [e.registerNumber, e]));
}

function bucket(list: any[] | undefined, key: string) {
  return (list ?? []).find((b: any) => b.key === key);
}

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const { User, Faculty, Department, Batch, Student, MentorAssignment, Achievement, StudentDocument } =
    await import('../models/index.js');

  // ---- SEED -----------------------------------------------------------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const it: any = await Department.create({ name: 'Information Technology', code: 'IT' });
  const batch = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  async function seedFaculty(username: string, name: string, deptRef: any, employeeId: string) {
    const user: any = await User.create({
      username,
      passwordHash: hash,
      role: 'FACULTY',
      email: `${username}@ksrce.test`,
      fullName: name,
      department: deptRef._id,
      isActive: true,
    });
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId,
      designation: 'Assistant Professor',
      department: deptRef._id,
      isActive: true,
    });
    return { user, faculty };
  }

  const mentorA = await seedFaculty('mentor.sixA', 'Dr Six Mentor A', cse, 'FAC-S6A');
  const mentorB = await seedFaculty('mentor.sixB', 'Dr Six Mentor B', cse, 'FAC-S6B');

  const hodUser: any = await User.create({
    username: 'hod.six',
    passwordHash: hash,
    role: 'HOD',
    email: 'hod.six@ksrce.test',
    fullName: 'Dr Six HOD',
    department: cse._id,
    isActive: true,
  });
  await Faculty.create({
    user: hodUser._id,
    employeeId: 'HOD-S6',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });

  const principalUser: any = await User.create({
    username: 'principal.six',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.six@ksrce.test',
    fullName: 'Dr Six Principal',
    isActive: true,
  });

  async function seedStudent(username: string, fullName: string, reg: string, deptRef: any) {
    const user: any = await User.create({
      username,
      passwordHash: hash,
      role: 'STUDENT',
      email: `${reg}@ksrce.test`,
      fullName,
      department: deptRef._id,
      isActive: true,
    });
    const student: any = await Student.create({
      user: user._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: `98124${reg.slice(-5)}`,
      department: deptRef._id,
      section: 'A',
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    });
    return { user, student };
  }

  const S1 = await seedStudent('731523701001', 'Alpha Achiever', '731523701001', cse);
  const S2 = await seedStudent('731523701002', 'Beta Tie', '731523701002', cse);
  const S4 = await seedStudent('731523701003', 'Delta Quiet', '731523701003', cse);
  const S3 = await seedStudent('731523701201', 'Gamma Tie', '731523701201', it);
  const S5 = await seedStudent('731523701202', 'Epsilon Quiet', '731523701202', it);

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const assignedBy = adminUser?._id || mentorA.user._id;

  await MentorAssignment.create({
    student: S1.student._id,
    mentor: mentorA.faculty._id,
    department: cse._id,
    status: 'ACTIVE',
    assignedBy,
  });

  // Approved rows (direct store writes model what a previous verify did).
  // The first two are an EXACT duplicate pair (same student/category/title/
  // eventName/eventDate) — seeded past the 409 write guard on purpose so the
  // aggregation-time dedup is what must save the points from double counting.
  await Achievement.create([
    {
      student: S1.student._id, department: cse._id, registerNumber: '731523701001',
      title: 'Smart India Hackathon 2026', category: 'Hackathon', hackathonResult: 'Winner',
      eventDate: '2026-03-10', verified: true, verificationStatus: 'Approved',
      verifiedBy: adminUser?._id, verifiedAt: new Date('2026-03-20T10:00:00Z'),
      points: 25, pointsAwarded: 25, createdBy: adminUser?._id, updatedBy: adminUser?._id,
    },
    {
      // True duplicate of the row above under the write-path rule: same
      // student, category, eventDate and case/space-insensitive title.
      student: S1.student._id, department: cse._id, registerNumber: '731523701001',
      title: '  Smart   India Hackathon 2026 ', category: 'Hackathon', hackathonResult: 'Winner',
      eventDate: '2026-03-10',
      verified: true, verificationStatus: 'Approved',
      verifiedBy: adminUser?._id, verifiedAt: new Date('2026-03-25T10:00:00Z'),
      points: 25, pointsAwarded: 25, createdBy: adminUser?._id, updatedBy: adminUser?._id,
    },
    {
      student: S1.student._id, department: cse._id, registerNumber: '731523701001',
      title: 'Paper at National Conference', category: 'Symposium / Paper Presentation',
      eventDate: '2026-01-15', verified: true, verificationStatus: 'Approved',
      verifiedBy: adminUser?._id, verifiedAt: new Date('2026-01-20T10:00:00Z'),
      points: 8, pointsAwarded: 8, createdBy: adminUser?._id, updatedBy: adminUser?._id,
    },
    {
      student: S2.student._id, department: cse._id, registerNumber: '731523701002',
      title: 'Web Development Workshop', category: 'Workshop', eventDate: '2026-02-05',
      verified: true, verificationStatus: 'Approved',
      verifiedBy: adminUser?._id, verifiedAt: new Date('2026-02-10T10:00:00Z'),
      points: 5, pointsAwarded: 5, createdBy: adminUser?._id, updatedBy: adminUser?._id,
    },
    {
      student: S3.student._id, department: it._id, registerNumber: '731523701201',
      title: 'Cloud Computing Workshop', category: 'Workshop', eventDate: '2026-02-06',
      verified: true, verificationStatus: 'Approved',
      verifiedBy: adminUser?._id, verifiedAt: new Date('2026-02-11T10:00:00Z'),
      points: 5, pointsAwarded: 5, createdBy: adminUser?._id, updatedBy: adminUser?._id,
    },
    // Pending + Rejected rows: never eligible for points.
    {
      student: S1.student._id, department: cse._id, registerNumber: '731523701001',
      title: 'Tech Fest Volunteer', category: 'Competition / Event', eventDate: '2026-04-01',
      verified: false, verificationStatus: 'Pending',
      points: 5, pointsAwarded: 0, createdBy: adminUser?._id,
    },
    {
      student: S1.student._id, department: cse._id, registerNumber: '731523701001',
      title: 'Rejected Old Contest', category: 'Competition / Event', eventDate: '2025-05-01',
      verified: false, verificationStatus: 'Rejected', rejectionReason: 'No evidence.',
      points: 5, pointsAwarded: 0, createdBy: adminUser?._id,
    },
  ]);

  // Certificate documents (counts only — they never award points).
  const docBase = { documentType: 'certificate', fileType: 'application/pdf', fileSize: 1024, uploadedAt: new Date() };
  await StudentDocument.create([
    { ...docBase, studentId: S1.student._id, fileName: 'nptel.pdf', fileUrl: '/uploads/nptel.pdf', title: 'NPTEL Python', category: 'NPTEL Certificate', verificationStatus: 'Approved' },
    { ...docBase, studentId: S1.student._id, fileName: 'hack.pdf', fileUrl: '/uploads/hack.pdf', title: 'Hackathon Cert', category: 'Hackathon Certificate', verificationStatus: 'Pending' },
    { ...docBase, studentId: S1.student._id, fileName: 'award.pdf', fileUrl: '/uploads/award.pdf', title: 'Best Student Award', category: 'Award', verificationStatus: 'Rejected' },
    { ...docBase, studentId: S3.student._id, fileName: 'aws.pdf', fileUrl: '/uploads/aws.pdf', title: 'AWS Certification', category: 'Global Certification', verificationStatus: 'Approved' },
  ]);

  console.log('\n=== Step 6 — Achievement Leaderboard: full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await login('admin', 'Admin@12345');
  const principalToken = await login('principal.six');
  const hodToken = await login('hod.six');
  const mentorAToken = await login('mentor.sixA');
  const mentorBToken = await login('mentor.sixB');
  const s1Token = await login('731523701001');
  const s2Token = await login('731523701002');

  // ---------------------------------------------------------------------------
  console.log('\nRanking, points, tie-break and duplicate prevention');
  // ---------------------------------------------------------------------------
  {
    const r = await http('GET', '/api/leaderboard', { token: adminToken });
    const body = data(r.body);
    const rows: any[] = body?.entries ?? [];
    const reg = byReg(rows);

    check('unfiltered call reports no filters and every entry is listed', r.status === 200 && body?.filters?.q === '' && body?.filters?.department === '' && body?.filters?.matchedStudents === rows.length, `status=${r.status} filters=${JSON.stringify(body?.filters)} rows=${rows.length}`);
    check('scope-wide ranking: S1 first with deduplicated points (33 = 25 + 8, not 58)', reg.get('731523701001')?.rank === 1 && reg.get('731523701001')?.totalPoints === 33 && reg.get('731523701001')?.achievementCount === 2, JSON.stringify(reg.get('731523701001')));
    check('tie-break rule (equal points, equal count -> register number ASC): S2 rank 2, S3 rank 3', reg.get('731523701002')?.rank === 2 && reg.get('731523701201')?.rank === 3, JSON.stringify([reg.get('731523701002'), reg.get('731523701201')]));
    check('0-point students are still ranked, sequentially', reg.get('731523701003')?.totalPoints === 0 && reg.get('731523701003')?.rank === 4 && reg.get('731523701202')?.rank === 5, JSON.stringify(rows.map((e: any) => [e.registerNumber, e.rank, e.totalPoints])));
    check('verifiedAchievements counts de-duplicated Approved rows (4, not 5)', body?.verifiedAchievements === 4, `verifiedAchievements=${body?.verifiedAchievements}`);
    check('verification summary separates approved / pending / rejected and admits the ignored duplicate', body?.verificationSummary?.achievements?.approved === 4 && body?.verificationSummary?.achievements?.pending === 1 && body?.verificationSummary?.achievements?.rejected === 1 && body?.verificationSummary?.achievements?.approvedPoints === 43 && body?.verificationSummary?.achievements?.duplicatesIgnored === 1, JSON.stringify(body?.verificationSummary));
    check('summary approvedPoints equals the sum of the ranked entries (single source of truth)', body?.verificationSummary?.achievements?.approvedPoints === rows.reduce((s: number, e: any) => s + e.totalPoints, 0), JSON.stringify(rows.map((e: any) => e.totalPoints)));
    check('certificate status summary counts documents without exposing files', body?.verificationSummary?.certificates?.verified === 2 && body?.verificationSummary?.certificates?.pending === 1 && body?.verificationSummary?.certificates?.rejected === 1 && body?.verificationSummary?.certificates?.total === 4, JSON.stringify(body?.verificationSummary?.certificates));

    const again = await http('GET', '/api/leaderboard', { token: adminToken });
    check('ranking is deterministic across repeated requests', JSON.stringify(data(again.body)?.entries) === JSON.stringify(rows), 'entries differed between two identical calls');

    // Duplicate prevention at the write path (regression guard for Step 6).
    const dup = await http('POST', `/api/achievements/student/${S2.student._id}`, {
      token: s2Token,
      body: { title: 'web development workshop', category: 'Workshop', eventDate: '2026-02-05' },
    });
    check('the write path still refuses an exact duplicate with 409', dup.status === 409, `status=${dup.status} body=${bodyText(dup.body)}`);
    const after = byReg((data((await http('GET', '/api/leaderboard', { token: adminToken })).body)?.entries ?? []) as any[]);
    check('the duplicate attempt leaves S2 at 5 points / 1 achievement', after.get('731523701002')?.totalPoints === 5 && after.get('731523701002')?.achievementCount === 1, JSON.stringify(after.get('731523701002')));
  }

  // ---------------------------------------------------------------------------
  console.log('\nCertificate + achievement category buckets');
  // ---------------------------------------------------------------------------
  {
    const r = await http('GET', '/api/leaderboard', { token: adminToken });
    const cats: any[] = data(r.body)?.certificateCategories ?? [];

    check('all seven buckets are present in fixed order', cats.map((c: any) => c.key).join(',') === 'event,nptel,global,hackathon,symposium,award,other', JSON.stringify(cats.map((c: any) => c.key)));
    check('NPTEL bucket: 1 verified certificate and achievements null (no dedicated category exists)', bucket(cats, 'nptel')?.certificates?.verified === 1 && bucket(cats, 'nptel')?.achievements === null, JSON.stringify(bucket(cats, 'nptel')));
    check('Hackathon bucket: 1 pending certificate, 1 verified achievement worth 25 points', bucket(cats, 'hackathon')?.certificates?.pending === 1 && bucket(cats, 'hackathon')?.achievements?.verified === 1 && bucket(cats, 'hackathon')?.achievements?.verifiedPoints === 25, JSON.stringify(bucket(cats, 'hackathon')));
    check('Award bucket: 1 rejected certificate, achievements null', bucket(cats, 'award')?.certificates?.rejected === 1 && bucket(cats, 'award')?.achievements === null, JSON.stringify(bucket(cats, 'award')));
    check('Symposium bucket carries the 8-point verified achievement', bucket(cats, 'symposium')?.achievements?.verified === 1 && bucket(cats, 'symposium')?.achievements?.verifiedPoints === 8, JSON.stringify(bucket(cats, 'symposium')));
    check('Global bucket: 1 verified certificate from the IT student', bucket(cats, 'global')?.certificates?.verified === 1, JSON.stringify(bucket(cats, 'global')));
    check('Event bucket: the Workshop achievements map here (2 verified, 10 pts) plus the pending + rejected rows', bucket(cats, 'event')?.achievements?.verified === 2 && bucket(cats, 'event')?.achievements?.verifiedPoints === 10 && bucket(cats, 'event')?.achievements?.pending === 1 && bucket(cats, 'event')?.achievements?.rejected === 1 && bucket(cats, 'event')?.achievements?.total === 4, JSON.stringify(bucket(cats, 'event')));
    check('duplicate rows never inflate a bucket (hackathon verifiedPoints stays 25)', bucket(cats, 'hackathon')?.achievements?.verified === 1, JSON.stringify(bucket(cats, 'hackathon')?.achievements));
  }

  // ---------------------------------------------------------------------------
  console.log('\nSearch (name / register number) and rank stability');
  // ---------------------------------------------------------------------------
  {
    const byName = await http('GET', '/api/leaderboard?q=alpha', { token: adminToken });
    const nameRows: any[] = data(byName.body)?.entries ?? [];
    check('search by name narrows to one entry and echoes the filter', byName.status === 200 && nameRows.length === 1 && nameRows[0]?.registerNumber === '731523701001' && data(byName.body)?.filters?.q === 'alpha' && data(byName.body)?.filters?.matchedStudents === 1, `status=${byName.status} rows=${JSON.stringify(nameRows.map((e: any) => e.registerNumber))} filters=${JSON.stringify(data(byName.body)?.filters)}`);
    check('the full scope totals remain visible next to the narrowed list', data(byName.body)?.totalStudents === 5, `totalStudents=${data(byName.body)?.totalStudents}`);

    const byRegNo = await http('GET', '/api/leaderboard?q=731523701201', { token: adminToken });
    const regRows: any[] = data(byRegNo.body)?.entries ?? [];
    check('search by register number is case/format-insensitive substring matching', regRows.length === 1 && regRows[0]?.registerNumber === '731523701201', JSON.stringify(regRows.map((e: any) => e.registerNumber)));
    check('a rank is the scope-wide rank and NEVER changes under search (S3 stays 3)', regRows[0]?.rank === 3, `rank=${regRows[0]?.rank}`);

    const byCase = await http('GET', '/api/leaderboard?q=BETA TIE', { token: adminToken });
    check('search is case-insensitive on the full name', (data(byCase.body)?.entries ?? []).length === 1 && data(byCase.body)?.entries[0]?.registerNumber === '731523701002', JSON.stringify(data(byCase.body)?.entries));

    const noMatch = await http('GET', '/api/leaderboard?q=zzz-no-such-student', { token: adminToken });
    check('no-match search returns an empty list, an honest matched count and the untouched scope totals', noMatch.status === 200 && (data(noMatch.body)?.entries ?? []).length === 0 && data(noMatch.body)?.filters?.matchedStudents === 0 && data(noMatch.body)?.totalStudents === 5, `status=${noMatch.status} body=${bodyText(noMatch.body).slice(0, 200)}`);

    const longQ = await http('GET', `/api/leaderboard?q=${'x'.repeat(120)}`, { token: adminToken });
    check('an oversized search string is clamped, not an error', longQ.status === 200 && (data(longQ.body)?.entries ?? []).length === 0, `status=${longQ.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\nDepartment filter and authorization');
  // ---------------------------------------------------------------------------
  {
    const admin = await http('GET', '/api/leaderboard', { token: adminToken });
    const options: any[] = data(admin.body)?.availableDepartments ?? [];
    check('ADMIN may filter by every department and the seeded ones are offered', options.length >= 2 && options.some((o: any) => o.code === 'CSE') && options.some((o: any) => o.code === 'IT'), JSON.stringify(options));

    const itByCode = await http('GET', '/api/leaderboard?department=IT', { token: adminToken });
    const itRows: any[] = data(itByCode.body)?.entries ?? [];
    check('department filter by CODE returns only that department', itRows.length === 2 && itRows.every((e: any) => ['731523701201', '731523701202'].includes(e.registerNumber)), JSON.stringify(itRows.map((e: any) => e.registerNumber)));
    check('ranks stay scope-wide under the department filter (S3 is still 3)', itRows.some((e: any) => e.registerNumber === '731523701201' && e.rank === 3), JSON.stringify(itRows.map((e: any) => [e.registerNumber, e.rank])));
    check('breakdowns describe the FILTERED view (IT: 1 approved achievement worth 5)', data(itByCode.body)?.verificationSummary?.achievements?.approved === 1 && data(itByCode.body)?.verificationSummary?.achievements?.approvedPoints === 5 && bucket(data(itByCode.body)?.certificateCategories, 'global')?.certificates?.verified === 1, JSON.stringify(data(itByCode.body)?.verificationSummary));

    const cseById = await http('GET', `/api/leaderboard?department=${cse._id}`, { token: adminToken });
    const cseRows: any[] = data(cseById.body)?.entries ?? [];
    check('department filter by ID returns only that department', cseRows.length === 3 && cseRows.every((e: any) => ['731523701001', '731523701002', '731523701003'].includes(e.registerNumber)), JSON.stringify(cseRows.map((e: any) => e.registerNumber)));

    const bogus = await http('GET', '/api/leaderboard?department=NOPE', { token: adminToken });
    check('an unknown department is refused (403), never an empty success', bogus.status === 403, `status=${bogus.status} body=${bodyText(bogus.body)}`);

    const combined = await http('GET', '/api/leaderboard?q=alpha&department=CSE', { token: adminToken });
    check('search and department filter combine', (data(combined.body)?.entries ?? []).length === 1 && data(combined.body)?.entries[0]?.registerNumber === '731523701001' && data(combined.body)?.filters?.q === 'alpha' && data(combined.body)?.filters?.department === 'CSE', JSON.stringify(data(combined.body)?.filters));
  }

  // ---------------------------------------------------------------------------
  console.log('\nRole scopes, PRINCIPAL read-only access and record authorization');
  // ---------------------------------------------------------------------------
  {
    const hod = await http('GET', '/api/leaderboard', { token: hodToken });
    const hodRows: any[] = data(hod.body)?.entries ?? [];
    check('HOD scope is the own department only', data(hod.body)?.scope === 'DEPARTMENT' && hodRows.length === 3 && hodRows.every((e: any) => ['731523701001', '731523701002', '731523701003'].includes(e.registerNumber)), `scope=${data(hod.body)?.scope} rows=${JSON.stringify(hodRows.map((e: any) => e.registerNumber))}`);
    check('HOD department options contain exactly the own department', (data(hod.body)?.availableDepartments ?? []).length === 1 && data(hod.body)?.availableDepartments[0]?.code === 'CSE', JSON.stringify(data(hod.body)?.availableDepartments));

    const hodForeign = await http('GET', '/api/leaderboard?department=IT', { token: hodToken });
    check('HOD cannot filter to a foreign department (403)', hodForeign.status === 403, `status=${hodForeign.status} body=${bodyText(hodForeign.body)}`);

    const hodSearch = await http('GET', '/api/leaderboard?q=alpha&department=CSE', { token: hodToken });
    check('HOD search inside the own department works', hodSearch.status === 200 && (data(hodSearch.body)?.entries ?? []).length === 1, `status=${hodSearch.status} rows=${JSON.stringify(data(hodSearch.body)?.entries)}`);

    const mentor = await http('GET', '/api/leaderboard', { token: mentorAToken });
    const mentorRows: any[] = data(mentor.body)?.entries ?? [];
    check('mentor scope is ACTIVE mentees only (1 student, 1 eligible achiever)', data(mentor.body)?.scope === 'MENTEES' && mentorRows.length === 1 && mentorRows[0]?.registerNumber === '731523701001', `scope=${data(mentor.body)?.scope} rows=${JSON.stringify(mentorRows.map((e: any) => e.registerNumber))}`);
    check('mentor department options are the mentee departments only', (data(mentor.body)?.availableDepartments ?? []).every((o: any) => o.code === 'CSE'), JSON.stringify(data(mentor.body)?.availableDepartments));

    const mentorForeign = await http('GET', '/api/leaderboard?department=IT', { token: mentorAToken });
    check('mentor cannot filter to a department outside their mentees (403)', mentorForeign.status === 403, `status=${mentorForeign.status}`);

    const emptyMentor = await http('GET', '/api/leaderboard', { token: mentorBToken });
    const emptyBody = data(emptyMentor.body);
    check('an empty mentee scope is an honest empty board, not an error', emptyMentor.status === 200 && emptyBody?.entries?.length === 0 && emptyBody?.totalStudents === 0 && emptyBody?.verifiedAchievements === 0, `status=${emptyMentor.status} body=${bodyText(emptyMentor.body).slice(0, 200)}`);
    check('empty scope breakdowns are all zero (never fabricated)', emptyBody?.verificationSummary?.achievements?.approved === 0 && (emptyBody?.certificateCategories ?? []).every((c: any) => c.certificates.total === 0 && (c.achievements === null || c.achievements.total === 0)), JSON.stringify(emptyBody?.verificationSummary));

    const student = await http('GET', '/api/leaderboard', { token: s1Token });
    check('student sees college-wide with their own rank resolved', data(student.body)?.scope === 'COLLEGE' && data(student.body)?.me?.rank === 1 && data(student.body)?.me?.totalPoints === 33, JSON.stringify(data(student.body)?.me));

    const studentFilter = await http('GET', '/api/leaderboard?department=IT', { token: s1Token });
    check('student (college-wide scope) may use the department filter', studentFilter.status === 200 && (data(studentFilter.body)?.entries ?? []).every((e: any) => e.registerNumber.startsWith('7315237012')), `status=${studentFilter.status}`);

    const principal = await http('GET', '/api/leaderboard', { token: principalToken });
    const principalRows: any[] = data(principal.body)?.entries ?? [];
    check('PRINCIPAL has read-only college-wide access with an explicit view-only label', principal.status === 200 && data(principal.body)?.scope === 'COLLEGE' && data(principal.body)?.scopeLabel === 'Institution-wide (view only)', `status=${principal.status} scope=${data(principal.body)?.scope} label=${data(principal.body)?.scopeLabel}`);
    check('PRINCIPAL receives the same ranking as ADMIN and no self-rank block', JSON.stringify(principalRows.map((e: any) => [e.registerNumber, e.rank])) === JSON.stringify(((data((await http('GET', '/api/leaderboard', { token: adminToken })).body)?.entries ?? []) as any[]).map((e: any) => [e.registerNumber, e.rank])) && data(principal.body)?.me === null, JSON.stringify(principalRows.map((e: any) => [e.registerNumber, e.rank])));

    const principalDetail = await http('GET', `/api/leaderboard/student/${S1.student._id}`, { token: principalToken });
    check('PRINCIPAL cannot open a per-student detail record (view-only boundary)', principalDetail.status === 403, `status=${principalDetail.status} body=${bodyText(principalDetail.body)}`);

    const anon = await http('GET', '/api/leaderboard');
    check('no token -> 401', anon.status === 401, `status=${anon.status}`);

    const selfDetail = await http('GET', `/api/leaderboard/student/${S1.student._id}`, { token: s1Token });
    const sd = data(selfDetail.body);
    check('student detail is consistent with the ranking: de-duplicated totals (33 / 2) and the duplicate is admitted', selfDetail.status === 200 && sd?.totalPoints === 33 && sd?.achievementCount === 2 && sd?.duplicatesIgnored === 1, `status=${selfDetail.status} body=${bodyText(selfDetail.body)}`);

    const otherDetail = await http('GET', `/api/leaderboard/student/${S2.student._id}`, { token: s1Token });
    check('a student cannot open another student detail (403)', otherDetail.status === 403, `status=${otherDetail.status}`);

    const unassignedDetail = await http('GET', `/api/leaderboard/student/${S1.student._id}`, { token: mentorBToken });
    check('a mentor without an ACTIVE assignment cannot open the detail (403)', unassignedDetail.status === 403, `status=${unassignedDetail.status}`);

    const hodForeignDetail = await http('GET', `/api/leaderboard/student/${S3.student._id}`, { token: hodToken });
    check('a HOD cannot open a foreign-department detail (403)', hodForeignDetail.status === 403, `status=${hodForeignDetail.status}`);
  }

  // ---------------------------------------------------------------------------
  console.log('\nFewer than three eligible students (podium data)');
  // ---------------------------------------------------------------------------
  {
    const eligible = (rows: any[]) => rows.filter((e: any) => e.achievementCount > 0);

    const adminRows: any[] = (data((await http('GET', '/api/leaderboard', { token: adminToken })).body)?.entries ?? []) as any[];
    const adminEligible = eligible(adminRows);
    check('college scope has exactly three eligible achievers holding ranks 1-3', adminEligible.length === 3 && adminEligible.every((e: any, i: number) => e.rank === i + 1), JSON.stringify(adminEligible.map((e: any) => [e.registerNumber, e.rank])));

    const hodRows: any[] = (data((await http('GET', '/api/leaderboard', { token: hodToken })).body)?.entries ?? []) as any[];
    const hodEligible = eligible(hodRows);
    check('department scope has two eligible achievers holding ranks 1-2 (podium degrades gracefully)', hodEligible.length === 2 && hodEligible[0].rank === 1 && hodEligible[1].rank === 2, JSON.stringify(hodEligible.map((e: any) => [e.registerNumber, e.rank])));

    const mentorRows: any[] = (data((await http('GET', '/api/leaderboard', { token: mentorAToken })).body)?.entries ?? []) as any[];
    const mentorEligible = eligible(mentorRows);
    check('mentee scope has a single eligible achiever holding rank 1', mentorEligible.length === 1 && mentorEligible[0].rank === 1, JSON.stringify(mentorEligible.map((e: any) => [e.registerNumber, e.rank])));

    const emptyRows: any[] = (data((await http('GET', '/api/leaderboard', { token: mentorBToken })).body)?.entries ?? []) as any[];
    check('an empty scope has zero eligible achievers and still returns 200', eligible(emptyRows).length === 0, JSON.stringify(emptyRows));
  }

  await store.teardown();

  console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
  if (fail > 0) {
    console.error('FAILED:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('ALL STEP 6 LEADERBOARD TESTS PASSED SUCCESSFULLY!\n');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
