/**
 * HOD CLASS MANAGEMENT VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the new /api/hod/class-management endpoints over HTTP
 * exactly as the Class Management page does.
 *
 * Two departments are seeded with students spread across study years, sections
 * and cohorts, so the grouping and the department boundary are provable rather
 * than assumed:
 *   - every year + section must appear exactly once in the unfiltered list
 *   - student counts and the derived cohort label must come from stored rows
 *   - a HOD must never see another department's classes or roster
 *
 * Run: npm run test:hod-class-management
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('hod-class-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5098;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'hod-class-secret-do-not-use-in-prod';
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

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User, Student, Department, Batch, InternalMark } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected reference data');

  const hash = bcrypt.hashSync('Mentor@123', 10);

  async function makeHod(dept: any, suffix: string) {
    const user: any = await User.create({
      username: `cm.hod.${suffix}`, passwordHash: hash, role: 'HOD',
      email: `cm.hod.${suffix}@ksrce.test`, fullName: `Dr Class Hod ${suffix.toUpperCase()}`,
      department: dept._id, isActive: true,
    });
    const login = await http('POST', '/api/auth/login', {
      body: { username: `cm.hod.${suffix}`, password: 'Mentor@123' },
    });
    const token = login.body?.data?.token || login.body?.token;
    assert(token, `${suffix} HOD could not log in`);
    return { user, token, deptId: String(dept._id) };
  }

  const batch2024: any = await Batch.findOne({ name: '2024-2028' });
  const batch2023: any = await Batch.findOne({ name: '2023-2027' });
  const batch2025: any = await Batch.findOne({ name: '2025-2029' });
  assert(batch2024 && batch2023, 'bootstrap did not create the expected batches');

  async function makeStudent(dept: any, reg: string, name: string, year: number | null, section: string, batchId: any) {
    const user: any = await User.create({
      username: reg.toLowerCase(), passwordHash: hash, role: 'STUDENT',
      email: `${reg.toLowerCase()}@ksrce.test`, fullName: name,
      department: dept._id, isActive: true,
    });
    const student: any = await Student.create({
      user: user._id, registerNumber: reg, fullName: name,
      department: dept._id, batch: batchId, year: year ?? undefined, section,
      residentialType: 'DAY_SCHOLAR',
      parent: {}, siblings: [], school: {}, profileCompleted: false, isActive: true,
    } as any);
    return { user, student, id: String(student._id) };
  }

  const hodCse = await makeHod(cse, 'cse');
  const hodEce = await makeHod(ece, 'ece');

  // Current academic year is 2026-2027 (derived from the clock, July–June).
  // Correct study years for this institution's batches:
  //   2024-2028 -> III Year, 2025-2029 -> II Year, 2023-2027 -> IV Year.
  // The stored `year` values below are deliberately STALE (all 1) to prove the
  // grouping is driven by the admission batch, not by `Student.year`.
  //
  // CSE: III Year (2024-2028) has two sections (A: 2, B: 1); IV Year
  // (2023-2027) has section A (1); II Year (2025-2029) has section A (1).
  // ECE: III Year section A (1) — must never appear in the CSE HOD's lists.
  await makeStudent(cse, 'CM100002', 'Cse Y3 A Two', 1, 'A', batch2024._id);
  await makeStudent(cse, 'CM100001', 'Cse Y3 A One', 1, 'A', batch2024._id);
  await makeStudent(cse, 'CM100003', 'Cse Y3 B One', 1, 'B', batch2024._id);
  await makeStudent(cse, 'CM200001', 'Cse Y4 A One', 1, 'A', batch2023._id);
  await makeStudent(cse, 'CM300001', 'Cse Y2 A One', 1, 'A', batch2025._id);
  await makeStudent(ece, 'CM900001', 'Ece Y3 A One', 1, 'A', batch2024._id);
  // A CSE student pointing at a batch id that no longer exists, so the batch
  // cannot be populated and no study year can be resolved from the real code
  // path (the "malformed/missing batch" case).
  await makeStudent(cse, 'CM400001', 'Cse Unknown Batch', 1, 'A', 'nonexistent-batch-id');

  // A non-HOD token to prove the role gate.
  const studentLogin = await http('POST', '/api/auth/login', {
    body: { username: 'cm100001', password: 'Mentor@123' },
  });
  const studentToken = studentLogin.body?.data?.token || studentLogin.body?.token;
  assert(studentToken, 'seeded student could not log in');

  // ── 1. Unfiltered class list ───────────────────────────────────────────────
  await check('Unfiltered list groups every year + section exactly once', async () => {
    const r = await http('GET', '/api/hod/class-management/classes', { token: hodCse.token });
    assert(r.status === 200, `GET classes -> ${r.status}`);
    const all = r.body.data as any[];
    const list = all.filter((c) => c.year !== 0);
    assert(all.length === 5, `expected 5 entries (4 numbered + 1 Not recorded), got ${all.length}: ${JSON.stringify(all.map((c) => `${c.year}${c.section}`))}`);
    assert(list.length === 4, `expected 4 numbered classes, got ${list.length}: ${JSON.stringify(list.map((c) => `${c.year}${c.section}`))}`);
    const keys = list.map((c) => `${c.year}${c.section}`);
    assert(new Set(keys).size === keys.length, `duplicate class keys: ${keys.join(',')}`);
    assert(keys.join(',') === '2A,3A,3B,4A', `unexpected order/keys: ${keys.join(',')}`);
    const y3a = list.find((c) => c.year === 3 && c.section === 'A');
    assert(y3a.studentCount === 2, `year3 sectionA studentCount ${y3a.studentCount}, expected 2`);
    assert(y3a.academicYear === '2024-2028', `year3 sectionA cohort ${y3a.academicYear}`);
    assert(Array.isArray(y3a.subjects) && y3a.subjects.length === 0, 'subjects should be empty without recorded marks');
    const y4a = list.find((c) => c.year === 4);
    assert(y4a.academicYear === '2023-2027', `year4 cohort ${y4a.academicYear}`);
    return `4 classes (2A=1, 3A=2, 3B=1, 4A=1), cohorts derived from batches, subjects empty`;
  });

  await check('Study year is derived from the admission batch, not the stale stored year', async () => {
    // Every seeded student stores year=1, yet the correct years are II/III/IV.
    const r = await http('GET', '/api/hod/class-management/classes', { token: hodCse.token });
    assert(r.status === 200, `GET classes -> ${r.status}`);
    const list = r.body.data as any[];
    const numbered = list.filter((c) => c.year !== 0);
    const byKey: Record<string, number> = {};
    numbered.forEach((c) => { byKey[c.academicYear] = c.year; });
    assert(byKey['2024-2028'] === 3, `2024-2028 cohort mapped to ${byKey['2024-2028']}, expected III Year`);
    assert(byKey['2025-2029'] === 2, `2025-2029 cohort mapped to ${byKey['2025-2029']}, expected II Year`);
    assert(byKey['2023-2027'] === 4, `2023-2027 cohort mapped to ${byKey['2023-2027']}, expected IV Year`);
    assert(!numbered.some((c) => c.year === 1), 'a student with stale year=1 leaked into I Year');
    return `2024-2028->III, 2025-2029->II, 2023-2027->IV (stored year=1 ignored)`;
  });

  await check('A student with no resolvable batch is surfaced as "Not recorded", never guessed', async () => {
    const r = await http('GET', '/api/hod/class-management/classes', { token: hodCse.token });
    const list = r.body.data as any[];
    const unknown = list.filter((c) => c.year === 0);
    assert(unknown.length >= 1, 'expected a Not recorded (year 0) bucket for the batch-less student');
    const total = unknown.reduce((sum, c) => sum + c.studentCount, 0);
    assert(total === 1, `Not recorded bucket should hold exactly 1 student, got ${total}`);
    assert(unknown.every((c) => c.yearUnknown === true), 'Not recorded bucket missing the yearUnknown flag');
    // The batch-less student must NOT appear under any numbered year.
    const numbered = list.filter((c) => c.year !== 0);
    assert(!numbered.some((c) => c.academicYear === '' && c.studentCount > 0), 'unresolved student leaked into a numbered year');
    return `year 0 bucket ${unknown.map((c) => c.section).join(',')} = ${total} student, yearUnknown flag set`;
  });

  await check('Year filter excludes students whose year is unresolved', async () => {
    const r = await http('GET', '/api/hod/class-management/classes?year=1', { token: hodCse.token });
    assert(r.status === 200, `GET classes?year=1 -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 0, `expected 0 year-1 classes (stale years ignored), got ${list.length}`);
    return `year=1 -> ${list.length} classes`;
  });

  await check('The "Not recorded" bucket roster is reachable via year=0 and labelled honestly', async () => {
    const r = await http('GET', '/api/hod/class-management/students?year=0&section=A', { token: hodCse.token });
    assert(r.status === 200, `GET roster year=0 -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 1, `expected 1 unresolved student in the year-0 roster, got ${list.length}`);
    assert(list[0].registerNumber === 'CM400001', `unexpected roster row ${list[0].registerNumber}`);
    assert(list[0].year === null, `unresolved roster year should be null, got ${list[0].year}`);
    assert(list[0].yearUnknown === true, 'unresolved roster row missing the yearUnknown flag');
    return `year=0 roster -> ${list[0].registerNumber} (year null, yearUnknown true)`;
  });

  await check('Year filter narrows the list to one study year', async () => {
    const r = await http('GET', '/api/hod/class-management/classes?year=3', { token: hodCse.token });
    assert(r.status === 200, `GET classes?year=3 -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 2, `expected 2 year-3 classes, got ${list.length}`);
    assert(list.every((c) => c.year === 3), 'a non year-3 class leaked into the filtered list');
    return `year=3 -> ${list.length} sections (${list.map((c) => c.section).join(', ')})`;
  });

  await check('Cohort filter narrows the list to one batch session', async () => {
    const r = await http('GET', '/api/hod/class-management/classes?academicYear=2023-2027', { token: hodCse.token });
    assert(r.status === 200, `GET classes?academicYear=... -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 1, `expected 1 class for cohort 2023-2027, got ${list.length}`);
    assert(list[0].year === 4 && list[0].section === 'A', `unexpected class ${list[0].year}${list[0].section}`);
    return `academicYear=2023-2027 -> ${list.length} class (4A)`;
  });

  await check('An invalid year value is rejected with 400', async () => {
    const r = await http('GET', '/api/hod/class-management/classes?year=abc', { token: hodCse.token });
    assert(r.status === 400, `invalid year expected 400, got ${r.status}`);
    return `year=abc -> ${r.status}`;
  });

  // ── 2. Class roster ────────────────────────────────────────────────────────
  await check('Class roster returns only that class, sorted by register number', async () => {
    const r = await http('GET', '/api/hod/class-management/students?year=3&section=A', { token: hodCse.token });
    assert(r.status === 200, `GET class students -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length === 2, `expected 2 students in 3A, got ${list.length}`);
    const regs = list.map((s) => s.registerNumber);
    assert(regs.join(',') === 'CM100001,CM100002', `unexpected order: ${regs.join(',')}`);
    assert(list.every((s) => s.year === 3 && s.section === 'A'), 'roster contained a student from another class');
    assert(list.every((s) => s.batch === '2024-2028'), 'roster batch label missing');
    return `3A roster -> ${regs.join(', ')} (no marks, sorted)`;
  });

  await check('Class roster requires year and section', async () => {
    const r = await http('GET', '/api/hod/class-management/students?year=3', { token: hodCse.token });
    assert(r.status === 400, `missing section expected 400, got ${r.status}`);
    return `students?year=3 -> ${r.status}`;
  });

  // ── 2b. Marks surfaces agree with the class list / roster ──────────────────
  //
  // This is the regression guard for the "pages disagree" defect: every seeded
  // CSE student stores the STALE year=1, so before the fix the marks endpoints
  // (which matched the stored field) returned an empty class while the roster
  // returned the batch-derived class. All of these now share one rule.
  //
  // Seed one real mark so the subjects/report paths have genuine stored data.
  {
    const cm100001 = await Student.findOne({ registerNumber: 'CM100001' });
    assert(cm100001, 'seed student CM100001 missing');
    await InternalMark.create({
      student: cm100001._id,
      registerNumber: 'CM100001',
      semesterNumber: 5,
      subjectCode: 'CS301',
      subjectName: 'Database Systems',
      ia1: 42,
      ia2: null,
      endSem: null,
      updatedBy: 'seed',
      updatedByName: 'Seed',
    } as any);
  }

  await check('Marks "subjects" for a stale-year class returns the batch-derived class', async () => {
    const r = await http('GET', '/api/hod/marks/subjects?academicYear=2024-2028&year=3&section=A', { token: hodCse.token });
    assert(r.status === 200, `GET marks/subjects -> ${r.status}`);
    const list = r.body.data as any[];
    assert(list.length >= 1, `expected the seeded subject for 3A, got ${list.length}`);
    assert(list.some((s) => s.subjectCode === 'CS301'), `seeded subject not surfaced: ${JSON.stringify(list.map((s) => s.subjectCode))}`);
    return `marks/subjects (year=3, stored year=1) -> ${list.map((s) => s.subjectCode).join(',')}`;
  });

  await check('Marks "students" for a stale-year class matches the class roster exactly', async () => {
    const rosterRes = await http('GET', '/api/hod/class-management/students?year=3&section=A&academicYear=2024-2028', { token: hodCse.token });
    const marksRes = await http('GET', '/api/hod/marks/students?academicYear=2024-2028&year=3&section=A&subjectCode=CS301&semesterNumber=5', { token: hodCse.token });
    assert(marksRes.status === 200, `GET marks/students -> ${marksRes.status}`);
    const roster = (rosterRes.body.data as any[]).map((s) => s.registerNumber).sort();
    const marks = (marksRes.body.data as any[]).map((s) => s.registerNumber).sort();
    assert(roster.join(',') === 'CM100001,CM100002', `roster unexpected: ${roster.join(',')}`);
    assert(marks.join(',') === roster.join(','), `marks class (${marks.join(',')}) != roster (${roster.join(',')}) — pages disagree`);
    return `roster == marks/students == ${roster.join(', ')} (stored year=1 ignored)`;
  });

  await check('Marks "class-subject" read matches the batch-derived class', async () => {
    const r = await http('GET', '/api/hod/marks/class-subject?academicYear=2024-2028&year=3&section=A&subjectCode=CS301&semesterNumber=5', { token: hodCse.token });
    assert(r.status === 200, `GET marks/class-subject -> ${r.status}`);
    const students = (r.body.data?.students || []) as any[];
    const regs = students.map((s) => s.registerNumber).sort();
    assert(regs.join(',') === 'CM100001,CM100002', `class-subject students unexpected: ${regs.join(',')}`);
    const y3 = students.find((s) => s.registerNumber === 'CM100001');
    assert(y3?.year === 3, `class-subject row year ${y3?.year}, expected 3 (batch-derived)`);
    assert(y3?.ia1 === 42, `class-subject row lost the stored mark (ia1=${y3?.ia1})`);
    return `class-subject -> ${regs.join(', ')} with the real IA1 preserved`;
  });

  await check('Marks "report" for a stale-year class includes the batch-derived students', async () => {
    const r = await http('GET', '/api/hod/marks/report?academicYear=2024-2028&year=3&section=A', { token: hodCse.token });
    assert(r.status === 200, `GET marks/report -> ${r.status}`);
    const marks = (r.body.data?.marks || []) as any[];
    assert(marks.length === 1, `expected exactly 1 recorded mark for 3A, got ${marks.length}`);
    assert(marks[0].registerNumber === 'CM100001', `report row ${marks[0].registerNumber}`);
    assert(marks[0].year === 3, `report row year ${marks[0].year}, expected 3`);
    return `marks/report -> ${marks.length} row (${marks[0].registerNumber}, year ${marks[0].year})`;
  });

  await check('Marks template download includes the batch-derived class (not an empty sheet)', async () => {
    const r = await fetch(
      `${BASE}/api/hod/marks/template?academicYear=2024-2028&year=3&section=A&subjectCode=CS301&subjectName=Database%20Systems&semesterNumber=5`,
      { headers: { Authorization: `Bearer ${hodCse.token}` } }
    );
    assert(r.status === 200, `GET marks/template -> ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    assert(buf.length > 2000, `template unexpectedly small (${buf.length} bytes)`);
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const sheet = wb.getWorksheet('Marks Entry');
    assert(sheet, 'template is missing the "Marks Entry" sheet');
    const col: Record<string, number> = {};
    sheet.getRow(1).eachCell((cell, n) => { col[String(cell.value || '').trim()] = n; });
    const regCol = col['Register Number'];
    assert(regCol, 'template is missing the Register Number column');
    const regs: string[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const v = row.getCell(regCol).value;
      if (v && typeof v === 'string' && /^CM/.test(v)) regs.push(v);
    });
    regs.sort();
    assert(regs.join(',') === 'CM100001,CM100002', `template rows unexpected: ${regs.join(',')}`);
    return `marks/template -> both 3A students present (${regs.join(', ')})`;
  });

  await check('Marks export includes the batch-derived class', async () => {
    const r = await fetch(
      `${BASE}/api/hod/marks/export?academicYear=2024-2028&year=3&section=A`,
      { headers: { Authorization: `Bearer ${hodCse.token}` } }
    );
    assert(r.status === 200, `GET marks/export -> ${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    assert(buf.length > 2000, `export unexpectedly small (${buf.length} bytes)`);
    const { default: ExcelJS } = await import('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const allValues: string[] = [];
    wb.eachSheet((ws) => {
      ws.eachRow((row) => row.eachCell((cell) => {
        if (typeof cell.value === 'string') allValues.push(cell.value);
      }));
    });
    assert(allValues.some((v) => v === 'CM100001'), `export is missing the batch-derived student row (values: ${allValues.slice(0, 12).join('|')})`);
    return `marks/export -> ${buf.length} bytes with the recorded student`;
  });

  await check('A saved mark lands on a batch-derived class member (save path agrees)', async () => {
    const r = await http('POST', '/api/hod/marks/class-subject/save', {
      token: hodCse.token,
      body: {
        academicYear: '2024-2028',
        year: 3,
        section: 'A',
        subjectCode: 'CS301',
        subjectName: 'Database Systems',
        semesterNumber: 5,
        marks: [{ studentId: (await Student.findOne({ registerNumber: 'CM100002' }))!._id, registerNumber: 'CM100002', ia1: 30 }],
      },
    });
    assert(r.status === 200, `POST save -> ${r.status}`);
    assert(r.body.data?.saved === 1, `expected 1 saved, got ${r.body.data?.saved} (failed ${r.body.data?.failed})`);
    const stored: any = await InternalMark.findOne({ registerNumber: 'CM100002', subjectCode: 'CS301', semesterNumber: 5 });
    assert(stored && stored.ia1 === 30, 'saved mark not found / wrong value');
    // The student's stored year is still the stale 1 — proving nothing was mutated.
    const student: any = await Student.findOne({ registerNumber: 'CM100002' });
    assert(student.year === 1, `save must not rewrite the stored year (got ${student.year})`);
    return `saved IA1=30 for CM100002; stored year untouched (still 1)`;
  });

  // ── 3. Department boundary ─────────────────────────────────────────────────
  await check('Classes and roster never cross the department boundary', async () => {
    const eceClasses = await http('GET', '/api/hod/class-management/classes', { token: hodEce.token });
    assert(eceClasses.status === 200, `ECE classes -> ${eceClasses.status}`);
    const eceList = eceClasses.body.data as any[];
    assert(eceList.length === 1, `ECE expected 1 class, got ${eceList.length}`);
    assert(eceList[0].studentCount === 1, `ECE class studentCount ${eceList[0].studentCount}`);

    const cseRoster = await http('GET', '/api/hod/class-management/students?year=3&section=A', { token: hodCse.token });
    const leaked = (cseRoster.body.data as any[]).some((s) => s.registerNumber === 'CM900001');
    assert(!leaked, 'CSE roster leaked the ECE student');
    return `CSE HOD -> 5 entries / ECE HOD -> 1 class; CSE roster excludes the ECE student`;
  });

  // ── 4. Role gate ───────────────────────────────────────────────────────────
  await check('Class endpoints are HOD-only', async () => {
    const anon = await http('GET', '/api/hod/class-management/classes');
    assert(anon.status === 401, `anonymous classes expected 401, got ${anon.status}`);
    const asStudent = await http('GET', '/api/hod/class-management/classes', { token: studentToken });
    assert(asStudent.status === 403, `student classes expected 403, got ${asStudent.status}`);
    const rosterAsStudent = await http('GET', '/api/hod/class-management/students?year=3&section=A', { token: studentToken });
    assert(rosterAsStudent.status === 403, `student roster expected 403, got ${rosterAsStudent.status}`);
    return `anonymous -> ${anon.status}, student -> ${asStudent.status}, student roster -> ${rosterAsStudent.status}`;
  });

  // ── REPORT ────────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n========== HOD CLASS MANAGEMENT VERIFICATION ==========\n');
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
