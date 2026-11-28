/**
 * MULTIPLE CLASS ADVISORS (1..3) — VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives the HOD class-management endpoints over HTTP exactly as the
 * Class Management page and its FacultyMultiSelect do.
 *
 * What is proved here (not assumed):
 *   1. a class can be created with exactly ONE advisor;
 *   2. a class can be created with TWO advisors;
 *   3. a class can be created with THREE advisors (the maximum);
 *   4. a 4th advisor is refused by the backend with the exact message
 *      "Maximum 3 class advisors allowed." and nothing is stored;
 *   5. an advisor can be removed and replaced while the 1..3 rule holds;
 *   6. an edit that touches only the batch/identity PRESERVES the existing
 *      advisor selection (no silent reset to the first advisor);
 *   7. every assigned advisor is returned on the class LIST, the managed
 *      record row and the promotion preview (the surfaces the UI renders);
 *   8. the legacy single field and legacy zero-advisor classes stay usable,
 *      duplicate ids are folded, cross-department / anon / student writes are
 *      refused, and existing permission rules are unchanged.
 *
 * Run: npm run test:hod-multiple-advisors
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('hod-multiple-advisors-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5141;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'multi-advisor-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;
const SESSION = '2026-2027';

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

  const { User, Student, Faculty, Department, Batch, ClassRecord } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected reference data');
  const batch2024: any = await Batch.findOne({ name: '2024-2028' });
  assert(batch2024, 'bootstrap did not create the 2024-2028 batch');

  const hash = bcrypt.hashSync('Mentor@123', 10);

  async function login(username: string, password: string) {
    const r = await http('POST', '/api/auth/login', { body: { username, password } });
    const token = r.body?.data?.token || r.body?.token;
    assert(token, `${username} could not log in (${r.status})`);
    return token as string;
  }

  async function makeHod(dept: any, suffix: string) {
    await User.create({
      username: `ma.hod.${suffix}`, passwordHash: hash, role: 'HOD',
      email: `ma.hod.${suffix}@ksrce.test`, fullName: `Dr Multi Advisor ${suffix.toUpperCase()} Hod`,
      department: dept._id, isActive: true,
    });
    return login(`ma.hod.${suffix}`, 'Mentor@123');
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

  const hodCseToken = await makeHod(cse, 'cse');
  const hodEceToken = await makeHod(ece, 'ece');
  const adminToken = await login('admin', 'Admin@12345');

  // Four CSE faculty (enough to attempt a 4th advisor) plus one ECE faculty to
  // prove the department boundary still holds for advisor selection.
  const f1 = await makeFaculty(cse, 'MA-CSE1', 'Advisor Alpha');
  const f2 = await makeFaculty(cse, 'MA-CSE2', 'Advisor Bravo');
  const f3 = await makeFaculty(cse, 'MA-CSE3', 'Advisor Charlie');
  const f4 = await makeFaculty(cse, 'MA-CSE4', 'Advisor Delta');
  const eceFaculty = await makeFaculty(ece, 'MA-ECE1', 'Ece Advisor Echo');

  async function makeStudent(reg: string, name: string, section: string) {
    const user: any = await User.create({
      username: reg.toLowerCase(), passwordHash: hash, role: 'STUDENT',
      email: `${reg.toLowerCase()}@ksrce.test`, fullName: name,
      department: cse._id, isActive: true,
    });
    await Student.create({
      user: user._id, registerNumber: reg, fullName: name,
      department: cse._id, batch: batch2024._id, year: 1, section,
      residentialType: 'DAY_SCHOLAR',
      parent: {}, siblings: [], school: {}, profileCompleted: false, isActive: true,
    } as any);
    return String(user._id);
  }

  const studentUserId = await makeStudent('MA100001', 'Multi Advisor Cse Student', 'A');
  const studentToken = await login('ma100001', 'Mentor@123');

  const studentCountBefore = (await Student.find({})).length;
  const facultyCountBefore = (await Faculty.find({})).length;
  const batchCountBefore = (await Batch.find({})).length;

  function createClass(token: string, payload: Record<string, any>) {
    return http('POST', '/api/hod/class-management/classes', { token, body: payload });
  }
  function updateClass(token: string, id: string, payload: Record<string, any>) {
    return http('PUT', `/api/hod/class-management/classes/${id}`, { token, body: payload });
  }
  const names = (row: any): string[] => Array.isArray(row?.classAdvisorNames) ? row.classAdvisorNames : [];

  // ── 1. One advisor ────────────────────────────────────────────────────────
  let oneId = '';
  await check('1. A class can be created with exactly 1 class advisor', async () => {
    const r = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 1, section: 'A', classAdvisorIds: [f1.id],
    });
    assert(r.status === 201, `create -> ${r.status} ${JSON.stringify(r.body)}`);
    const row = r.body.data;
    oneId = row.id;
    assert(row.classAdvisorIds?.length === 1, `classAdvisorIds ${JSON.stringify(row.classAdvisorIds)}`);
    assert(row.classAdvisorIds[0] === f1.id, `first advisor ${row.classAdvisorIds[0]} != ${f1.id}`);
    assert(names(row).join(',') === f1.fullName, `names ${JSON.stringify(names(row))}`);
    assert(row.classAdvisorId === f1.id, `legacy singular id ${row.classAdvisorId}`);
    assert(row.classAdvisorName === f1.fullName, `legacy singular name ${row.classAdvisorName}`);
    const stored: any = await ClassRecord.findById(oneId);
    assert(stored.classAdvisors?.length === 1, `stored advisors ${JSON.stringify(stored.classAdvisors)}`);
    return `${f1.fullName} stored on ${row.academicYear} Y1 ${row.section}`;
  });

  // ── 2. Two advisors ───────────────────────────────────────────────────────
  let twoId = '';
  await check('2. A class can be created with 2 class advisors', async () => {
    const r = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 2, section: 'A', classAdvisorIds: [f1.id, f2.id],
    });
    assert(r.status === 201, `create -> ${r.status} ${JSON.stringify(r.body)}`);
    const row = r.body.data;
    twoId = row.id;
    assert(row.classAdvisorIds?.length === 2, `classAdvisorIds ${JSON.stringify(row.classAdvisorIds)}`);
    assert(
      row.classAdvisorIds.join(',') === `${f1.id},${f2.id}`,
      `order lost: ${row.classAdvisorIds.join(',')}`
    );
    assert(names(row).join(',') === `${f1.fullName},${f2.fullName}`, `names ${JSON.stringify(names(row))}`);
    assert(row.classAdvisorId === f1.id, 'legacy singular field must follow the first advisor');
    return names(row).join(' + ');
  });

  // ── 3. Three advisors ─────────────────────────────────────────────────────
  let threeId = '';
  await check('3. A class can be created with the maximum of 3 class advisors', async () => {
    const r = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'B',
      classAdvisorIds: [f1.id, f2.id, f3.id],
    });
    assert(r.status === 201, `create -> ${r.status} ${JSON.stringify(r.body)}`);
    const row = r.body.data;
    threeId = row.id;
    assert(row.classAdvisorIds?.length === 3, `classAdvisorIds ${JSON.stringify(row.classAdvisorIds)}`);
    assert(names(row).join(',') === `${f1.fullName},${f2.fullName},${f3.fullName}`, `names ${JSON.stringify(names(row))}`);
    assert(row.classAdvisorId === f1.id && row.classAdvisorName === f1.fullName, 'legacy fields out of sync');
    return names(row).join(' + ');
  });

  // ── 4. Fourth advisor blocked ─────────────────────────────────────────────
  await check('4. A 4th advisor is blocked with "Maximum 3 class advisors allowed."', async () => {
    const before = (await ClassRecord.find({})).length;
    const create = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 4, section: 'A',
      classAdvisorIds: [f1.id, f2.id, f3.id, f4.id],
    });
    assert(create.status === 400, `create with 4 -> ${create.status} ${JSON.stringify(create.body)}`);
    assert(
      create.body?.message === 'Maximum 3 class advisors allowed.',
      `message ${JSON.stringify(create.body?.message)}`
    );
    assert(create.body?.errors?.code === 'TOO_MANY_CLASS_ADVISORS', `code ${JSON.stringify(create.body?.errors)}`);

    // The edit path must enforce the same limit.
    const edit = await updateClass(hodCseToken, threeId, {
      classAdvisorIds: [f1.id, f2.id, f3.id, f4.id],
    });
    assert(edit.status === 400, `edit with 4 -> ${edit.status}`);
    assert(edit.body?.message === 'Maximum 3 class advisors allowed.', `edit message ${edit.body?.message}`);

    const stored: any = await ClassRecord.findById(threeId);
    assert(stored.classAdvisors.length === 3, 'a rejected edit must not persist a 4th advisor');
    const after = (await ClassRecord.find({})).length;
    assert(after === before, `record count changed ${before} -> ${after}`);
    return `create 400 / edit 400 / record count unchanged (${after}); message verbatim`;
  });

  // ── 5. Remove and replace ─────────────────────────────────────────────────
  await check('5. An advisor can be removed and replaced (2 -> 2)', async () => {
    const replace = await updateClass(hodCseToken, twoId, { classAdvisorIds: [f2.id, f3.id] });
    assert(replace.status === 200, `replace -> ${replace.status} ${JSON.stringify(replace.body)}`);
    assert(
      replace.body.data.classAdvisorIds.join(',') === `${f2.id},${f3.id}`,
      `after replace ${JSON.stringify(replace.body.data.classAdvisorIds)}`
    );
    assert(names(replace.body.data).join(',') === `${f2.fullName},${f3.fullName}`, `names ${JSON.stringify(names(replace.body.data))}`);
    assert(replace.body.data.classAdvisorId === f2.id, 'legacy singular field must follow new first advisor');

    // Removing one from a 2-advisor class must keep the remaining advisor.
    const remove = await updateClass(hodCseToken, twoId, { classAdvisorIds: [f3.id] });
    assert(remove.status === 200, `remove -> ${remove.status}`);
    assert(remove.body.data.classAdvisorIds.length === 1 && remove.body.data.classAdvisorIds[0] === f3.id,
      `after remove ${JSON.stringify(remove.body.data.classAdvisorIds)}`);
    return `replaced ${f1.fullName}->${f3.fullName}, then removed ${f2.fullName}`;
  });

  // ── 6. Editing preserves selections ───────────────────────────────────────
  await check('6. Editing only the batch preserves existing advisor selections', async () => {
    const r = await updateClass(hodCseToken, threeId, { batchId: String(batch2024._id) });
    assert(r.status === 200, `batch edit -> ${r.status} ${JSON.stringify(r.body)}`);
    const row = r.body.data;
    assert(
      row.classAdvisorIds.join(',') === `${f1.id},${f2.id},${f3.id}`,
      `advisors lost on batch edit: ${JSON.stringify(row.classAdvisorIds)}`
    );
    assert(
      names(row).join(',') === `${f1.fullName},${f2.fullName},${f3.fullName}`,
      `names lost on batch edit: ${JSON.stringify(names(row))}`
    );

    // Identity-only edits must preserve them too.
    const r2 = await updateClass(hodCseToken, threeId, { section: 'C' });
    assert(r2.status === 200, `section edit -> ${r2.status}`);
    assert(r2.body.data.classAdvisorIds.length === 3, `advisors lost on section edit: ${JSON.stringify(r2.body.data.classAdvisorIds)}`);
    return 'batch + section edits kept all 3 advisors';
  });

  // ── 7. Display across surfaces ────────────────────────────────────────────
  await check('7. All advisors appear in class lists, record rows and promotion preview', async () => {
    const list = await http('GET', `/api/hod/class-management/classes?academicYear=${SESSION}`, { token: hodCseToken });
    assert(list.status === 200, `list -> ${list.status}`);
    const y3c = (list.body.data as any[]).find((c) => c.year === 3 && c.section === 'C');
    assert(y3c, '3rd Year Section C missing from the class list');
    assert(
      y3c.classAdvisorIds?.length === 3 && names(y3c).length === 3,
      `list advisors ${JSON.stringify(y3c.classAdvisorIds)} / ${JSON.stringify(y3c.classAdvisorNames)}`
    );
    assert(y3c.classAdvisorIds.join(',') === `${f1.id},${f2.id},${f3.id}`, 'list advisor order wrong');

    const y1a = (list.body.data as any[]).find((c) => c.year === 1 && c.section === 'A');
    assert(y1a && y1a.classAdvisorNames?.length === 1, '1-advisor class not shown on the list');

    const managed = await http('GET', '/api/hod/class-management/classes', { token: hodCseToken });
    const row = (managed.body.data as any[]).find((c) => c.classId === threeId);
    assert(row && row.classAdvisorNames?.length === 3, 'managed row missing advisors');

    const preview = await http('GET', '/api/hod/class-management/promotion/preview', { token: hodCseToken });
    assert(preview.status === 200, `preview -> ${preview.status}`);
    const flat = JSON.stringify(preview.body.data);
    assert(flat.includes(f1.fullName) && flat.includes(f2.fullName) && flat.includes(f3.fullName),
      'promotion preview does not carry the assigned advisor names');

    // The student roster remains intact and department-scoped: the batch
    // 2024-2028 student resolves to Year 3 in the 2026-2027 session.
    const roster = await http('GET', `/api/hod/class-management/students?year=3&section=A&academicYear=${SESSION}`, { token: hodCseToken });
    assert(roster.status === 200 && Array.isArray(roster.body.data), `roster -> ${roster.status}`);
    assert(
      (roster.body.data as any[]).some((s) => s.fullName === 'Multi Advisor Cse Student'),
      'the batch-derived student is missing from the class roster'
    );
    return `list Y3C=${names(y3c).join('+')}; preview carries all names; roster ${roster.body.data.length} student(s)`;
  });

  // ── 8. Validation, backward compatibility and permissions ─────────────────
  await check('8. Backend validation, legacy compatibility and permission rules hold', async () => {
    // 8a. duplicate ids are folded rather than stored twice
    const dup = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'D', classAdvisorIds: [f1.id, f1.id, f2.id],
    });
    assert(dup.status === 201, `duplicate ids -> ${dup.status} ${JSON.stringify(dup.body)}`);
    assert(dup.body.data.classAdvisorIds.length === 2, `duplicate ids not folded: ${JSON.stringify(dup.body.data.classAdvisorIds)}`);

    // 8b. at least one advisor is required on a new class
    const empty = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'E', classAdvisorIds: [],
    });
    assert(empty.status === 400, `empty advisors -> ${empty.status}`);
    assert(empty.body?.message === 'At least one class advisor is required.', `empty message ${empty.body?.message}`);

    // 8c. the legacy single advisor field is still accepted
    const legacy = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'F', classAdvisorId: f3.id,
    });
    assert(legacy.status === 201, `legacy single advisor -> ${legacy.status} ${JSON.stringify(legacy.body)}`);
    assert(legacy.body.data.classAdvisorIds.length === 1 && legacy.body.data.classAdvisorIds[0] === f3.id,
      `legacy ids ${JSON.stringify(legacy.body.data.classAdvisorIds)}`);

    // 8d. a legacy zero-advisor class (created directly in storage, as an old
    //     record would be) can be edited without being forced to add one.
    const legacyRow: any = await ClassRecord.create({
      department: cse._id, academicYear: SESSION, yearOfStudy: 3, section: 'G',
      classAdvisor: null, classAdvisorName: '', batch: null, batchName: '', status: 'ACTIVE',
    });
    const legacyEdit = await updateClass(hodCseToken, String(legacyRow._id), { batchId: String(batch2024._id) });
    assert(legacyEdit.status === 200, `legacy no-advisor edit -> ${legacyEdit.status} ${JSON.stringify(legacyEdit.body)}`);
    assert(legacyEdit.body.data.classAdvisorIds.length === 0, 'legacy zero-advisor row was rewritten');

    // 8e. cross-department advisor is refused
    const cross = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'H', classAdvisorIds: [eceFaculty.id],
    });
    assert(cross.status === 400, `cross-department advisor -> ${cross.status}`);
    assert(cross.body?.errors?.code === 'INVALID_CLASS_ADVISOR', `cross code ${JSON.stringify(cross.body?.errors)}`);

    // 8f. an invalid (non-faculty) id is refused
    const bad = await createClass(hodCseToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'I', classAdvisorIds: [String(studentUserId)],
    });
    assert(bad.status === 400, `student as advisor -> ${bad.status}`);

    // 8g. permission rules unchanged: anon 401, student 403, other HOD cannot edit
    const anon = await createClass(undefined as any, {
      academicYear: SESSION, yearOfStudy: 3, section: 'J', classAdvisorIds: [f1.id],
    });
    assert(anon.status === 401, `anon create -> ${anon.status}`);
    const student = await createClass(studentToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'J', classAdvisorIds: [f1.id],
    });
    assert(student.status === 403, `student create -> ${student.status}`);
    const otherHod = await updateClass(hodEceToken, threeId, { classAdvisorIds: [eceFaculty.id] });
    assert(otherHod.status === 404, `other HOD edit -> ${otherHod.status}`);
    const adminCreate = await createClass(adminToken, {
      academicYear: SESSION, yearOfStudy: 3, section: 'J', classAdvisorIds: [f1.id],
    });
    assert(adminCreate.status === 403, `admin create -> ${adminCreate.status}`);

    // 8h. no student / faculty / batch row changed
    const students = (await Student.find({})).length;
    const faculty = (await Faculty.find({})).length;
    const batches = (await Batch.find({})).length;
    assert(students === studentCountBefore, `students ${studentCountBefore} -> ${students}`);
    assert(faculty === facultyCountBefore, `faculty ${facultyCountBefore} -> ${faculty}`);
    assert(batches === batchCountBefore, `batches ${batchCountBefore} -> ${batches}`);
    return `dup folded / >=1 enforced / legacy accepted / cross-dept 400 / anon 401 / student 403 / other HOD 404 / admin 403 / data untouched`;
  });

  // ── REPORT ────────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n========== MULTIPLE CLASS ADVISORS VERIFICATION ==========\n');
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
