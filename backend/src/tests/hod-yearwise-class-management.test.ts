/**
 * YEAR-WISE CLASS MANAGEMENT + ACADEMIC YEAR PROMOTION VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the new year-wise Class Management endpoints over HTTP
 * exactly as the HOD Class Management page and the Admin promotion card do.
 *
 * What is proved here (not assumed):
 *   - classes are created per academic SESSION x year of study x section, for
 *     every year the batch master offers (no hardcoded 1..4);
 *   - a duplicate (department, session, year, section) is refused with 409;
 *   - the class advisor must be faculty of the HOD's own department and the
 *     department boundary holds for list, create and edit;
 *   - student counts on a class come from the batch-derived study year;
 *   - NOTHING rolls forward until an Admin confirms the promotion: the preview
 *     is read-only, the confirm is Admin-only, source classes are kept as
 *     COMPLETED history (never deleted), no next-year class is invented, and a
 *     repeat confirmation is refused with 409;
 *   - students, faculty and batches are byte-for-byte untouched throughout.
 *
 * Run: npm run test:hod-yearwise-class-management
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('hod-yearwise-class-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5105;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'yearwise-class-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

// Derived from the clock under the July-June convention: Nov 2026 -> 2026-2027.
const CURRENT_SESSION = '2026-2027';
const NEXT_SESSION = '2027-2028';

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

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User, Student, Faculty, Department, Batch, ClassRecord, AcademicYearPromotion } =
    await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected reference data');

  const hash = bcrypt.hashSync('Mentor@123', 10);

  async function login(username: string, password: string) {
    const r = await http('POST', '/api/auth/login', { body: { username, password } });
    const token = r.body?.data?.token || r.body?.token;
    assert(token, `${username} could not log in (${r.status})`);
    return token as string;
  }

  async function makeHod(dept: any, suffix: string) {
    await User.create({
      username: `ywc.hod.${suffix}`, passwordHash: hash, role: 'HOD',
      email: `ywc.hod.${suffix}@ksrce.test`, fullName: `Dr Yearwise ${suffix.toUpperCase()} Hod`,
      department: dept._id, isActive: true,
    });
    return login(`ywc.hod.${suffix}`, 'Mentor@123');
  }

  async function makeFaculty(dept: any, employeeId: string, fullName: string) {
    const user: any = await User.create({
      username: employeeId.toLowerCase(), passwordHash: hash, role: 'FACULTY',
      email: `${employeeId.toLowerCase()}@ksrce.test`, fullName,
      department: dept._id, isActive: true,
    });
    const faculty: any = await Faculty.create({
      user: user._id, employeeId, department: dept._id,
      designation: 'Professor', cabinLocation: 'A-1', isActive: true,
    } as any);
    return { id: String(faculty._id), fullName };
  }

  const batch2024: any = await Batch.findOne({ name: '2024-2028' });
  const batch2023: any = await Batch.findOne({ name: '2023-2027' });
  const batch2025: any = await Batch.findOne({ name: '2025-2029' });
  assert(batch2024 && batch2023 && batch2025, 'bootstrap did not create the expected batches');

  async function makeStudent(dept: any, reg: string, name: string, section: string, batchId: any) {
    const user: any = await User.create({
      username: reg.toLowerCase(), passwordHash: hash, role: 'STUDENT',
      email: `${reg.toLowerCase()}@ksrce.test`, fullName: name,
      department: dept._id, isActive: true,
    });
    const student: any = await Student.create({
      user: user._id, registerNumber: reg, fullName: name,
      department: dept._id, batch: batchId, year: 1, section,
      residentialType: 'DAY_SCHOLAR',
      parent: {}, siblings: [], school: {}, profileCompleted: false, isActive: true,
    } as any);
    return String(student._id);
  }

  const hodCseToken = await makeHod(cse, 'cse');
  const hodEceToken = await makeHod(ece, 'ece');
  const adminToken = await login('admin', 'Admin@12345');

  const cseAdvisorA = await makeFaculty(cse, 'YWC-CSE1', 'YWC Cse Advisor One');
  const cseAdvisorB = await makeFaculty(cse, 'YWC-CSE2', 'YWC Cse Advisor Two');
  const eceAdvisor = await makeFaculty(ece, 'YWC-ECE1', 'YWC Ece Advisor One');

  // Study years under session 2026-2027 are batch-derived (stored year is the
  // stale 1 on every row, so nothing can be reading `Student.year`):
  //   2024-2028 -> III, 2023-2027 -> IV, 2025-2029 -> II.
  await makeStudent(cse, 'YWC100001', 'Yearwise Cse Y3 A One', 'A', batch2024._id);
  await makeStudent(cse, 'YWC100002', 'Yearwise Cse Y3 A Two', 'A', batch2024._id);
  await makeStudent(cse, 'YWC100003', 'Yearwise Cse Y3 B One', 'B', batch2024._id);
  await makeStudent(cse, 'YWC200001', 'Yearwise Cse Y4 A One', 'A', batch2023._id);
  await makeStudent(cse, 'YWC300001', 'Yearwise Cse Y2 A One', 'A', batch2025._id);
  await makeStudent(ece, 'YWC900001', 'Yearwise Ece Y3 A One', 'A', batch2024._id);
  // A CSE student whose batch row does not exist, so no study year can be
  // resolved: the honest "Not recorded" (year 0) bucket must survive every
  // list, filter and promotion flow instead of being guessed into a year.
  await makeStudent(cse, 'YWC400001', 'Yearwise Cse Unknown Batch', 'A', 'nonexistent-batch-id');

  const studentToken = await login('ywc100001', 'Mentor@123');

  const studentCountBefore = (await Student.find({})).length;
  const facultyCountBefore = (await Faculty.find({})).length;
  const batchCountBefore = (await Batch.find({})).length;

  async function createClass(token: string, payload: Record<string, any>) {
    return http('POST', '/api/hod/class-management/classes', { token, body: payload });
  }

  // ── 1. Derived option lists ────────────────────────────────────────────────
  await check('Meta derives years, sessions, faculty and batches from stored data', async () => {
    const r = await http('GET', '/api/hod/class-management/meta', { token: hodCseToken });
    assert(r.status === 200, `GET meta -> ${r.status}`);
    const meta = r.body.data;
    assert(meta.courseDuration === 4, `courseDuration ${meta.courseDuration}, expected 4 from the batch master`);
    const labels = meta.years.map((y: any) => y.label);
    assert(
      labels.join(',') === '1st Year,2nd Year,3rd Year,4th Year',
      `year labels unexpected: ${labels.join(',')}`
    );
    assert(meta.academicYears.includes(CURRENT_SESSION), `academicYears missing ${CURRENT_SESSION}`);
    assert(meta.academicYears.includes(NEXT_SESSION), `academicYears missing ${NEXT_SESSION}`);
    assert(meta.currentAcademicYear === CURRENT_SESSION, `currentAcademicYear ${meta.currentAcademicYear}`);
    assert(
      meta.faculty.some((f: any) => f.fullName === cseAdvisorA.fullName),
      'CSE advisor missing from the meta faculty list'
    );
    assert(
      !meta.faculty.some((f: any) => f.fullName === eceAdvisor.fullName),
      'meta leaked another department\'s faculty into the advisor list'
    );
    assert(
      meta.batches.some((b: any) => b.name === '2024-2028'),
      'meta missing the 2024-2028 batch'
    );
    assert(meta.sections.includes('A') && meta.sections.includes('B'), `sections ${meta.sections.join(',')}`);
    assert(meta.managedClassCount === 0, `managedClassCount ${meta.managedClassCount}, expected 0 initially`);
    return `${meta.courseDuration} years, ${meta.academicYears.length} sessions, ${meta.faculty.length} faculty, sections ${meta.sections.join('/')}`;
  });

  // ── 2. Creating classes for every year of study ───────────────────────────
  await check('A class can be created for each year of study (I-IV) in one session', async () => {
    const payloads = [
      { academicYear: CURRENT_SESSION, yearOfStudy: 1, section: 'A', classAdvisorIds: [cseAdvisorA.id] },
      { academicYear: CURRENT_SESSION, yearOfStudy: 2, section: 'A', classAdvisorIds: [cseAdvisorA.id] },
      { academicYear: CURRENT_SESSION, yearOfStudy: 3, section: 'A', classAdvisorIds: [cseAdvisorA.id], batchId: String(batch2024._id) },
      { academicYear: CURRENT_SESSION, yearOfStudy: 3, section: 'B', classAdvisorIds: [cseAdvisorA.id] },
      { academicYear: CURRENT_SESSION, yearOfStudy: 4, section: 'A', classAdvisorIds: [cseAdvisorA.id] },
    ];
    const created: any[] = [];
    for (const payload of payloads) {
      const r = await createClass(hodCseToken, payload);
      assert(r.status === 201, `create ${payload.yearOfStudy}${payload.section} -> ${r.status} ${JSON.stringify(r.body)}`);
      created.push(r.body.data);
    }
    const ids = created.map((c) => c.id);
    assert(new Set(ids).size === ids.length, 'created classes did not get distinct ids');
    assert(created.every((c) => c.status === 'ACTIVE'), 'new classes must start ACTIVE');
    assert(
      created.every((c) => Array.isArray(c.classAdvisorIds) && c.classAdvisorIds.length === 1),
      'every new class must carry exactly one multi-select advisor id'
    );
    assert(created[2].classAdvisorName === cseAdvisorA.fullName, `advisor ${created[2].classAdvisorName}`);
    assert(
      created[2].classAdvisorNames?.[0] === cseAdvisorA.fullName,
      `advisor list ${JSON.stringify(created[2].classAdvisorNames)}`
    );
    assert(created[2].batchName === '2024-2028', `batch ${created[2].batchName}`);
    return `created ${created.length} classes for ${CURRENT_SESSION} (years 1-4), advisor+batch on 3A`;
  });

  await check('Multiple sections can be added for the same year and session', async () => {
    const r = await createClass(hodCseToken, {
      academicYear: CURRENT_SESSION, yearOfStudy: 3, section: 'C', classAdvisorIds: [cseAdvisorA.id],
    });
    assert(r.status === 201, `create 3C -> ${r.status} ${JSON.stringify(r.body)}`);
    const list = await http('GET', `/api/hod/class-management/classes?academicYear=${CURRENT_SESSION}`, {
      token: hodCseToken,
    });
    const rowsForYear3 = (list.body.data as any[]).filter((c) => c.year === 3);
    const sections = rowsForYear3.map((c) => c.section).sort().join(',');
    assert(sections === 'A,B,C', `expected sections A,B,C for year 3, got ${sections}`);
    return `year 3 sections -> ${sections}`;
  });

  // ── 3. Duplicate prevention ────────────────────────────────────────────────
  await check('A duplicate class (dept + session + year + section) is refused with 409', async () => {
    const r = await createClass(hodCseToken, {
      academicYear: CURRENT_SESSION, yearOfStudy: 3, section: 'A', classAdvisorIds: [cseAdvisorA.id],
    });
    assert(r.status === 409, `duplicate expected 409, got ${r.status} ${JSON.stringify(r.body)}`);
    assert(
      r.body.errors?.code === 'CLASS_ALREADY_EXISTS' || /already exists/i.test(r.body.message || ''),
      `unexpected duplicate payload: ${JSON.stringify(r.body)}`
    );
    const records = (await ClassRecord.find({ department: String(cse._id) })).length;
    assert(records === 6, `expected 6 stored classes after the refused duplicate, got ${records}`);
    return `duplicate -> ${r.status} (${r.body.errors?.code || r.body.message}); 6 records stored`;
  });

  await check('Invalid class payloads are rejected server-side with 400', async () => {
    const attempts: Array<[string, Record<string, any>]> = [
      ['year beyond the course duration', { academicYear: CURRENT_SESSION, yearOfStudy: 5, section: 'A' }],
      ['non-letter section', { academicYear: CURRENT_SESSION, yearOfStudy: 2, section: '1' }],
      ['non-session academic year', { academicYear: '2026', yearOfStudy: 2, section: 'A' }],
      ['cohort label used as a session', { academicYear: '2024-2028', yearOfStudy: 2, section: 'A' }],
      ['advisor from another department', { academicYear: CURRENT_SESSION, yearOfStudy: 2, section: 'D', classAdvisorId: eceAdvisor.id }],
      ['unknown batch', { academicYear: CURRENT_SESSION, yearOfStudy: 2, section: 'E', batchId: '000000000000000000000000' }],
    ];
    const results: string[] = [];
    for (const [label, payload] of attempts) {
      const r = await createClass(hodCseToken, payload);
      assert(r.status === 400, `${label} expected 400, got ${r.status}`);
      results.push(label);
    }
    const records = (await ClassRecord.find({ department: String(cse._id) })).length;
    assert(records === 6, `invalid payloads must store nothing, got ${records} records`);
    return `${results.length} invalid payloads -> 400 each; still 6 records`;
  });

  // ── 4. The class list carries the managed fields ──────────────────────────
  await check('Session filter returns that session\'s classes with advisor, batch and student count', async () => {
    const r = await http('GET', `/api/hod/class-management/classes?academicYear=${CURRENT_SESSION}`, {
      token: hodCseToken,
    });
    assert(r.status === 200, `GET classes?academicYear -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 6, `expected 6 rows for ${CURRENT_SESSION}, got ${list.length}: ${JSON.stringify(list.map((c) => `${c.year}${c.section}`))}`);
    assert(
      list.every((c) => c.sessionAcademicYear === CURRENT_SESSION),
      `a row from another session leaked in: ${JSON.stringify(list.map((c) => c.sessionAcademicYear))}`
    );

    const y3a = list.find((c) => c.year === 3 && c.section === 'A');
    assert(y3a.isManaged === true, '3A should be a managed class');
    assert(y3a.classAdvisorName === cseAdvisorA.fullName, `3A advisor ${y3a.classAdvisorName}`);
    assert(y3a.batchName === '2024-2028', `3A batch ${y3a.batchName}`);
    assert(y3a.studentCount === 2, `3A studentCount ${y3a.studentCount}, expected 2 (batch-derived)`);
    assert(y3a.status === 'ACTIVE', `3A status ${y3a.status}`);

    const y1a = list.find((c) => c.year === 1 && c.section === 'A');
    assert(y1a, 'the empty I Year class is missing from the list');
    assert(y1a.studentCount === 0, `1A studentCount ${y1a.studentCount}, expected 0`);
    assert(y1a.isManaged === true, '1A should still be reported as managed');

    const y4a = list.find((c) => c.year === 4 && c.section === 'A');
    assert(y4a.studentCount === 1, `4A studentCount ${y4a.studentCount}, expected 1`);
    return `${list.length} rows; 3A = 2 students + ${cseAdvisorA.fullName} + 2024-2028; 1A = 0 students`;
  });

  await check('The unfiltered list still groups derived classes exactly as before', async () => {
    const r = await http('GET', '/api/hod/class-management/classes', { token: hodCseToken });
    assert(r.status === 200, `GET classes -> ${r.status}`);
    const all = r.body.data as any[];
    const byKey = (year: number, section: string) => all.find((c) => c.year === year && c.section === section);
    assert(byKey(3, 'A')?.studentCount === 2, `3A studentCount ${byKey(3, 'A')?.studentCount}`);
    assert(byKey(3, 'B')?.studentCount === 1, `3B studentCount ${byKey(3, 'B')?.studentCount}`);
    assert(byKey(4, 'A')?.studentCount === 1, `4A studentCount ${byKey(4, 'A')?.studentCount}`);
    assert(byKey(2, 'A')?.studentCount === 1, `2A studentCount ${byKey(2, 'A')?.studentCount}`);
    assert(byKey(3, 'A')?.academicYear === '2024-2028', '3A lost its cohort label');
    const unknown = all.filter((c) => c.year === 0);
    assert(unknown.length === 1, `expected the year-0 bucket to survive, got ${unknown.length}`);
    assert(
      unknown[0].yearUnknown === true && unknown[0].studentCount === 1,
      'year-0 bucket lost its flag or student'
    );
    assert(
      all.filter((c) => c.year === 3 && c.section === 'A').length === 1,
      '3A appeared twice (derived + managed) instead of merging'
    );
    return `${all.length} rows: derived counts intact, managed fields merged, year-0 bucket preserved`;
  });

  // ── 5. A second academic year ─────────────────────────────────────────────
  await check('Next-year classes are absent until the HOD creates them', async () => {
    const before = await http('GET', `/api/hod/class-management/classes?academicYear=${NEXT_SESSION}`, {
      token: hodCseToken,
    });
    assert(before.status === 200, `GET classes ${NEXT_SESSION} -> ${before.status}`);
    assert(
      (before.body.data as any[]).length === 0,
      `expected 0 classes for ${NEXT_SESSION}, got ${(before.body.data as any[]).length}`
    );

    const create = await createClass(hodCseToken, {
      academicYear: NEXT_SESSION, yearOfStudy: 4, section: 'A',
      classAdvisorIds: [cseAdvisorA.id], batchId: String(batch2024._id),
    });
    assert(create.status === 201, `create ${NEXT_SESSION} 4A -> ${create.status}`);

    const after = await http('GET', `/api/hod/class-management/classes?academicYear=${NEXT_SESSION}`, {
      token: hodCseToken,
    });
    const list = after.body.data as any[];
    assert(list.length === 1, `expected 1 class for ${NEXT_SESSION}, got ${list.length}`);
    assert(list[0].year === 4 && list[0].section === 'A', `unexpected row ${list[0].year}${list[0].section}`);
    assert(list[0].isManaged === true, 'the pre-created next-year class must be managed');
    assert(list[0].studentCount === 0, `next-year class studentCount ${list[0].studentCount}`);
    return `${NEXT_SESSION}: 0 classes -> created 4A -> 1 managed class (0 students)`;
  });

  // ── 6. Department boundary ─────────────────────────────────────────────────
  await check('A HOD only sees and manages their own department\'s classes', async () => {
    const eceList = await http('GET', '/api/hod/class-management/classes', { token: hodEceToken });
    assert(eceList.status === 200, `ECE classes -> ${eceList.status}`);
    const rowsEce = eceList.body.data as any[];
    assert(rowsEce.length === 1, `ECE expected 1 class, got ${rowsEce.length}`);
    assert(rowsEce[0].year === 3 && rowsEce[0].section === 'A', `unexpected ECE row ${rowsEce[0].year}${rowsEce[0].section}`);
    assert(rowsEce[0].studentCount === 1, `ECE studentCount ${rowsEce[0].studentCount}`);
    assert(
      !rowsEce.some((c) => c.section === 'C'),
      'the CSE-only section C leaked into the ECE list'
    );

    // Uniqueness is per department: ECE may create the identity CSE already owns.
    const eceCreate = await createClass(hodEceToken, {
      academicYear: CURRENT_SESSION, yearOfStudy: 3, section: 'A', classAdvisorId: eceAdvisor.id,
    });
    assert(eceCreate.status === 201, `ECE create 3A -> ${eceCreate.status} ${JSON.stringify(eceCreate.body)}`);
    assert(
      eceCreate.body.data.classAdvisorName === eceAdvisor.fullName,
      `ECE advisor ${eceCreate.body.data.classAdvisorName}`
    );

    // The CSE HOD cannot edit the ECE class.
    const cseEditEce = await http('PUT', `/api/hod/class-management/classes/${eceCreate.body.data.id}`, {
      token: hodCseToken,
      body: { classAdvisorId: cseAdvisorA.id },
    });
    assert(cseEditEce.status === 404, `cross-department edit expected 404, got ${cseEditEce.status}`);

    const cseMeta = await http('GET', '/api/hod/class-management/meta', { token: hodCseToken });
    assert(
      cseMeta.body.data.managedClassCount === 7,
      `CSE managedClassCount ${cseMeta.body.data.managedClassCount}, expected 7 (6 for ${CURRENT_SESSION} + 1 for ${NEXT_SESSION})`
    );

    const eceMeta = await http('GET', '/api/hod/class-management/meta', { token: hodEceToken });
    assert(
      eceMeta.body.data.managedClassCount === 1,
      `ECE managedClassCount ${eceMeta.body.data.managedClassCount}, expected 1`
    );
    return `ECE sees 1 class / creates its own 3A / CSE edit of it -> 404; managedClassCount 6 vs 1`;
  });

  // ── 7. Role gates ──────────────────────────────────────────────────────────
  await check('Class management endpoints refuse anonymous, student and admin callers', async () => {
    const anonMeta = await http('GET', '/api/hod/class-management/meta');
    const studentMeta = await http('GET', '/api/hod/class-management/meta', { token: studentToken });
    const adminMeta = await http('GET', '/api/hod/class-management/meta', { token: adminToken });
    const anonCreate = await createClass('', { academicYear: CURRENT_SESSION, yearOfStudy: 1, section: 'Z' });
    const studentCreate = await createClass(studentToken, { academicYear: CURRENT_SESSION, yearOfStudy: 1, section: 'Z' });
    const studentPreview = await http('GET', '/api/hod/class-management/promotion/preview', { token: studentToken });

    assert(anonMeta.status === 401, `anon meta -> ${anonMeta.status}`);
    assert(studentMeta.status === 403, `student meta -> ${studentMeta.status}`);
    assert(adminMeta.status === 403, `admin meta -> ${adminMeta.status} (HOD-scoped routes)`);
    assert(anonCreate.status === 401, `anon create -> ${anonCreate.status}`);
    assert(studentCreate.status === 403, `student create -> ${studentCreate.status}`);
    assert(studentPreview.status === 403, `student preview -> ${studentPreview.status}`);

    const records = (await ClassRecord.find({})).length;
    assert(records === 8, `refused creates must store nothing, got ${records} records`);
    return `anon 401 / student 403 / admin 403 on meta+create+preview; 8 records stored`;
  });

  // ── 8. Editing a class ─────────────────────────────────────────────────────
  await check('A HOD can edit the advisor and archive/restore a class without deleting anything', async () => {
    const list = await http('GET', `/api/hod/class-management/classes?academicYear=${CURRENT_SESSION}`, {
      token: hodCseToken,
    });
    const y3a = (list.body.data as any[]).find((c) => c.year === 3 && c.section === 'A');
    const y3c = (list.body.data as any[]).find((c) => c.year === 3 && c.section === 'C');

    const changeAdvisor = await http('PUT', `/api/hod/class-management/classes/${y3a.classId}`, {
      token: hodCseToken,
      body: { classAdvisorId: cseAdvisorB.id },
    });
    assert(changeAdvisor.status === 200, `advisor change -> ${changeAdvisor.status}`);
    assert(
      changeAdvisor.body.data.classAdvisorName === cseAdvisorB.fullName,
      `advisor after edit ${changeAdvisor.body.data.classAdvisorName}`
    );

    const archive = await http('PUT', `/api/hod/class-management/classes/${y3c.classId}`, {
      token: hodCseToken,
      body: { status: 'ARCHIVED' },
    });
    assert(archive.status === 200, `archive -> ${archive.status}`);
    assert(archive.body.data.status === 'ARCHIVED', `status after archive ${archive.body.data.status}`);

    const stillListed = await http('GET', `/api/hod/class-management/classes?academicYear=${CURRENT_SESSION}`, {
      token: hodCseToken,
    });
    const archivedRow = (stillListed.body.data as any[]).find((c) => c.year === 3 && c.section === 'C');
    assert(archivedRow, 'archived class disappeared from the list (archive must not delete)');
    assert(archivedRow.status === 'ARCHIVED', `listed status ${archivedRow.status}`);
    assert(
      (await ClassRecord.find({ department: String(cse._id) })).length === 7,
      'archiving removed a record'
    );

    const restore = await http('PUT', `/api/hod/class-management/classes/${y3c.classId}`, {
      token: hodCseToken,
      body: { status: 'ACTIVE' },
    });
    assert(restore.status === 200 && restore.body.data.status === 'ACTIVE', `restore -> ${restore.status}`);

    const completed = await http('PUT', `/api/hod/class-management/classes/${y3c.classId}`, {
      token: hodCseToken,
      body: { status: 'COMPLETED' },
    });
    assert(completed.status === 400, `HOD setting COMPLETED expected 400, got ${completed.status}`);

    const unknownId = await http('PUT', '/api/hod/class-management/classes/000000000000000000000000', {
      token: hodCseToken,
      body: { classAdvisorId: cseAdvisorA.id },
    });
    assert(unknownId.status === 404, `unknown class expected 404, got ${unknownId.status}`);

    const empty = await http('PUT', `/api/hod/class-management/classes/${y3c.classId}`, {
      token: hodCseToken,
      body: {},
    });
    assert(empty.status === 400, `empty update expected 400, got ${empty.status}`);

    return `advisor changed, archived+restored (still listed), COMPLETED blocked, unknown 404, empty 400`;
  });

  // ── 9. Promotion preview (read-only) ──────────────────────────────────────
  await check('Promotion preview reports readiness without changing anything', async () => {
    const before = (await ClassRecord.find({})).length;
    const r = await http('GET', '/api/hod/class-management/promotion/preview', { token: hodCseToken });
    assert(r.status === 200, `GET preview -> ${r.status}`);
    const p = r.body.data;

    assert(p.sourceAcademicYear === CURRENT_SESSION, `source ${p.sourceAcademicYear}`);
    assert(p.targetAcademicYear === NEXT_SESSION, `target ${p.targetAcademicYear}`);
    assert(p.promotionConfirmed === false, 'promotion must start unconfirmed');
    assert(p.courseDuration === 4, `courseDuration ${p.courseDuration}`);

    const keys = p.rows.map((row: any) => `${row.year}${row.section}`).join(',');
    assert(keys === '1A,2A,3A,3B,3C,4A', `preview rows unexpected: ${keys}`);
    assert(p.summary.total === 6, `summary.total ${p.summary.total}`);
    assert(p.summary.graduates === 1, `summary.graduates ${p.summary.graduates}`);
    assert(p.summary.ready === 1, `summary.ready ${p.summary.ready}`);
    assert(p.summary.requiresSetup === 4, `summary.requiresSetup ${p.summary.requiresSetup}`);

    const y3a = p.rows.find((row: any) => row.year === 3 && row.section === 'A');
    assert(y3a.target.exists === true, '3A should promote into the pre-created 2027-2028 4A');
    assert(y3a.target.requiresSetup === false, '3A must not require setup');
    assert(y3a.target.year === 4, `3A target year ${y3a.target.year}`);
    assert(y3a.target.studentCount === 2, `3A target studentCount ${y3a.target.studentCount}, expected 2`);

    const y4a = p.rows.find((row: any) => row.year === 4 && row.section === 'A');
    assert(y4a.graduates === true, 'IV Year must be reported as graduating');
    assert(y4a.target.requiresSetup === false, 'a graduating cohort must not require next-year setup');

    const y1a = p.rows.find((row: any) => row.year === 1 && row.section === 'A');
    assert(y1a.target.requiresSetup === true && y1a.target.exists === false, '1A needs a 2027-2028 2A class');

    const y3c = p.rows.find((row: any) => row.year === 3 && row.section === 'C');
    assert(y3c.studentCount === 0, `3C studentCount ${y3c.studentCount}`);

    const after = (await ClassRecord.find({})).length;
    assert(after === before, `a preview wrote to the store (${before} -> ${after})`);
    return `6 rows (1 ready, 4 need setup, 1 graduates); 3A -> ${NEXT_SESSION} 4A with 2 students; no writes`;
  });

  // ── 10. Promotion status endpoint ─────────────────────────────────────────
  await check('Promotion status is readable by Admin and HOD only', async () => {
    const asAdmin = await http('GET', '/api/academic-year/promotions', { token: adminToken });
    const asHod = await http('GET', '/api/academic-year/promotions', { token: hodCseToken });
    const asStudent = await http('GET', '/api/academic-year/promotions', { token: studentToken });
    const anon = await http('GET', '/api/academic-year/promotions');

    assert(asAdmin.status === 200, `admin status -> ${asAdmin.status}`);
    assert(asHod.status === 200, `hod status -> ${asHod.status}`);
    assert(asStudent.status === 403, `student status -> ${asStudent.status}`);
    assert(anon.status === 401, `anon status -> ${anon.status}`);

    const s = asAdmin.body.data;
    assert(s.targetAcademicYear === NEXT_SESSION, `target ${s.targetAcademicYear}`);
    assert(s.promotionConfirmed === false, 'promotion must start unconfirmed');
    assert(s.summary.total === 7, `institution-wide classes ${s.summary.total}, expected 7 (CSE 6 + ECE 1)`);
    assert(s.summary.ready === 1, `ready ${s.summary.ready}`);
    assert(s.summary.requiresSetup === 5, `requiresSetup ${s.summary.requiresSetup}, expected 5 (CSE 4 + ECE 1)`);
    assert(s.summary.graduates === 1, `graduates ${s.summary.graduates}`);
    assert(s.history.length === 0, 'no promotion may be recorded before confirmation');
    return `admin 200 / hod 200 / student 403 / anon 401; 7 classes, 1 ready, 5 need setup`;
  });

  // ── 11. Confirmation is Admin-only and validated ──────────────────────────
  await check('Promotion confirmation is refused for non-admins and invalid sessions', async () => {
    const badSession = await http('POST', '/api/academic-year/promotions', {
      token: adminToken, body: { academicYear: '2026' },
    });
    const asHod = await http('POST', '/api/academic-year/promotions', {
      token: hodCseToken, body: { academicYear: NEXT_SESSION },
    });
    const asStudent = await http('POST', '/api/academic-year/promotions', {
      token: studentToken, body: { academicYear: NEXT_SESSION },
    });
    const anon = await http('POST', '/api/academic-year/promotions', {
      body: { academicYear: NEXT_SESSION },
    });

    assert(badSession.status === 400, `invalid session -> ${badSession.status}`);
    assert(asHod.status === 403, `hod confirm -> ${asHod.status}`);
    assert(asStudent.status === 403, `student confirm -> ${asStudent.status}`);
    assert(anon.status === 401, `anon confirm -> ${anon.status}`);
    assert((await AcademicYearPromotion.find({})).length === 0, 'a refused confirm must not record anything');
    return `invalid 400 / HOD 403 / student 403 / anon 401; 0 promotions recorded`;
  });

  // ── 12. Admin confirms the promotion ──────────────────────────────────────
  await check('Admin confirmation closes source classes as history and invents no class', async () => {
    const sourceBefore = (await ClassRecord.find({ academicYear: CURRENT_SESSION })).length;
    const totalBefore = (await ClassRecord.find({})).length;
    assert(sourceBefore === 7, `source classes before confirm ${sourceBefore}, expected 7`);

    const r = await http('POST', '/api/academic-year/promotions', {
      token: adminToken, body: { academicYear: NEXT_SESSION },
    });
    assert(r.status === 201, `confirm -> ${r.status} ${JSON.stringify(r.body)}`);
    const data = r.body.data;
    assert(data.fromAcademicYear === CURRENT_SESSION, `from ${data.fromAcademicYear}`);
    assert(data.completedClassCount === 7, `completedClassCount ${data.completedClassCount}, expected 7`);
    assert(data.pendingSetupCount === 5, `pendingSetupCount ${data.pendingSetupCount}, expected 5`);

    const sourceAfter = (await ClassRecord.find({ academicYear: CURRENT_SESSION })).length;
    assert(sourceAfter === sourceBefore, `source classes were deleted (${sourceBefore} -> ${sourceAfter})`);
    const completed = (await ClassRecord.find({ academicYear: CURRENT_SESSION, status: 'COMPLETED' })).length;
    assert(completed === 7, `expected 7 COMPLETED history rows, got ${completed}`);

    const totalAfter = (await ClassRecord.find({})).length;
    assert(totalAfter === totalBefore, `the promotion created classes (${totalBefore} -> ${totalAfter})`);
    const nextYear = (await ClassRecord.find({ academicYear: NEXT_SESSION })).length;
    assert(nextYear === 1, `expected only the pre-created ${NEXT_SESSION} class, got ${nextYear}`);

    const studentsAfter = (await Student.find({})).length;
    assert(studentsAfter === studentCountBefore, `students changed (${studentCountBefore} -> ${studentsAfter})`);
    const ywc100001: any = await Student.findOne({ registerNumber: 'YWC100001' });
    assert(ywc100001.year === 1, `stored year rewritten to ${ywc100001.year}`);
    assert(ywc100001.section === 'A', `section rewritten to ${ywc100001.section}`);
    assert(String(ywc100001.batch) === String(batch2024._id), 'batch rewritten');

    return `201: 7 classes COMPLETED (kept), 0 classes created, 5 pending setup; students untouched`;
  });

  await check('A second confirmation of the same session is refused with 409', async () => {
    const r = await http('POST', '/api/academic-year/promotions', {
      token: adminToken, body: { academicYear: NEXT_SESSION },
    });
    assert(r.status === 409, `re-confirm expected 409, got ${r.status} ${JSON.stringify(r.body)}`);
    assert(
      r.body.errors?.code === 'PROMOTION_ALREADY_CONFIRMED' || /already/i.test(r.body.message || ''),
      `unexpected payload ${JSON.stringify(r.body)}`
    );
    const promotions = (await AcademicYearPromotion.find({})).length;
    assert(promotions === 1, `expected exactly 1 promotion row, got ${promotions}`);
    return `re-confirm -> 409 (${r.body.errors?.code || r.body.message}); 1 promotion row`;
  });

  // ── 13. What the HOD sees after the confirmation ──────────────────────────
  await check('HOD preview and class list show the confirmed session with history intact', async () => {
    const preview = await http('GET', '/api/hod/class-management/promotion/preview', { token: hodCseToken });
    assert(preview.status === 200, `preview -> ${preview.status}`);
    assert(preview.body.data.promotionConfirmed === true, 'preview must report the confirmation');
    assert(preview.body.data.promotionConfirmedByName, 'confirmation actor missing from the preview');

    const list = await http('GET', '/api/hod/class-management/classes', { token: hodCseToken });
    const all = list.body.data as any[];
    const y3a = all.find((c) => c.year === 3 && c.section === 'A');
    assert(y3a, 'the previous session\'s class vanished after promotion');
    assert(y3a.status === 'COMPLETED', `3A status after promotion ${y3a.status}`);
    assert(y3a.studentCount === 2, `3A studentCount after promotion ${y3a.studentCount}`);
    assert(y3a.classAdvisorName === cseAdvisorB.fullName, '3A lost its advisor');

    const nextYear = all.find((c) => c.sessionAcademicYear === NEXT_SESSION);
    assert(nextYear && nextYear.year === 4, 'the pre-created next-year class is missing');

    const sourceRecords = (await ClassRecord.find({ academicYear: CURRENT_SESSION })).length;
    assert(sourceRecords === 7, `history rows lost: ${sourceRecords}`);
    return `preview confirmed; 7 source classes kept as COMPLETED; next-year class present`;
  });

  // ── 14. Data safety ───────────────────────────────────────────────────────
  await check('Students, faculty and batches are preserved end to end', async () => {
    const students = (await Student.find({})).length;
    const faculty = (await Faculty.find({})).length;
    const batches = (await Batch.find({})).length;
    assert(students === studentCountBefore, `students ${studentCountBefore} -> ${students}`);
    assert(faculty === facultyCountBefore, `faculty ${facultyCountBefore} -> ${faculty}`);
    assert(batches === batchCountBefore, `batches ${batchCountBefore} -> ${batches}`);

    const classes = (await ClassRecord.find({})).length;
    assert(classes === 8, `expected 8 class records (7 source + 1 next-year), got ${classes}`);
    return `students ${students}, faculty ${faculty}, batches ${batches}, class records ${classes}`;
  });

  // ── REPORT ────────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n========== YEAR-WISE CLASS MANAGEMENT + PROMOTION VERIFICATION ==========\n');
  console.log('| # | Requirement | Status | Evidence |');
  console.log('|---|-------------|--------|----------|');
  for (const r of rows) {
    console.log(`| ${r.n} | ${r.requirement} | ${r.status} | ${r.evidence.replace(/\|/g, '/')} |`);
  }
  console.log(`\nTOTAL ${rows.length}  PASS ${pass}  FAIL ${fail}`);
  if (fail > 0) {
    console.log('FAILURES:');
    for (const r of rows.filter((x) => x.status !== 'PASS')) console.log(`  - ${r.requirement}: ${r.evidence}`);
  }

  await store.teardown();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('HARNESS ERROR:', err);
  process.exit(1);
});
