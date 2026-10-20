/**
 * PLACEMENT READINESS TRACKER (STEP 12) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives /api/placement-readiness over HTTP exactly as the
 * dashboards do.
 *
 * What is proven here:
 *   - Route + scope RBAC: anonymous refused; STUDENT self-only (read AND
 *     write); FACULTY assigned mentees only; HOD own department; ADMIN
 *     institution-wide; PRINCIPAL institution-wide READ-ONLY (write 403).
 *   - Checklist semantics: the payload carries exactly the 9 canonical
 *     categories; an untouched category is NOT_RECORDED (never silently done
 *     or failed); summary counts reconcile; NO readiness percentage or score
 *     field exists anywhere in the payload (client-supplied score/percentage
 *     is refused, not stored).
 *   - The two DERIVED categories (CERTIFICATIONS, ACADEMIC_ELIGIBILITY) are
 *     computed from existing records and REFUSE every write (409):
 *       * CERTIFICATIONS counts only VERIFIED certificates (a Pending one is
 *         excluded) and verified achievements, de-duplicated by the same
 *         unified merge the mentor review screen uses.
 *       * ACADEMIC_ELIGIBILITY uses the ONE documented rule (final-year
 *         scope): a year-3 student is "not established", a year-4 student is
 *         eligible.
 *   - Identity is server-stamped (updatedByName comes from the token, never
 *     the body); the update is audit-logged with from/to; readiness writes
 *     create NO notifications.
 *   - The mentee-wise overview list scopes per role, searches, paginates and
 *     reports counts only (never a percentage).
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:placement-readiness
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('placement-readiness-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5134;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'placement-readiness-secret-do-not-use-in-prod';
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

/** Deep-search the payload for any key that smells like a percentage/score. */
function findForbiddenMetric(node: any, path = ''): string | null {
  if (node === null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const hit = findForbiddenMetric(node[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, value] of Object.entries(node)) {
    const lower = key.toLowerCase();
    if (lower.includes('percent') || lower === 'score' || lower.includes('readiness%')) {
      return `${path}.${key}`;
    }
    const hit = findForbiddenMetric(value, `${path}.${key}`);
    if (hit) return hit;
  }
  return null;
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
    StudentDocument,
    Achievement,
    Notification,
    AuditLog,
    PlacementPreparation,
  } = await import('../models/index.js');

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-PR', startYear: 2023, endYear: 2027 });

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
    const user: any = await mkUser(`pr.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`pr.${empId.toLowerCase()}`, 'Mentor@123');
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

  const hodCseUser: any = await mkUser('pr.hodcse', 'Dr HOD CSE', 'HOD', cse);
  const hodCseToken = await login('pr.hodcse', 'Mentor@123');
  const hodEceUser: any = await mkUser('pr.hodece', 'Dr HOD ECE', 'HOD', ece);
  const hodEceToken = await login('pr.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'PRM1', 'Dr Mentor One'); // mentored sA + sB
  const me1 = await mkFaculty(ece, 'PRME1', 'Dr Mentor ECE'); // mentored sD

  const sA = await mkStudent('731523311001', 'Anita R', cse, 'A', 3);
  const sB = await mkStudent('731523311002', 'Bala K', cse, 'B', 4); // final year
  const sD = await mkStudent('731523311004', 'Deepa S', ece, 'A', 3);

  const principalUser: any = await mkUser('pr.principal', 'Dr Principal', 'PRINCIPAL', null);
  const principalToken = await login('pr.principal', 'Mentor@123');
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

  const getStudent = (token: string, id: string) =>
    http('GET', `/api/placement-readiness/student/${id}`, { token });
  const putItem = (token: string, id: string, category: string, body: any) =>
    http('PUT', `/api/placement-readiness/student/${id}/items/${category}`, { token, body });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── RBAC & scope ──────────────────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused (401) on read and write', async () => {
    const r = await getStudent('', sA.id);
    const w = await putItem('', sA.id, 'RESUME', { status: 'IN_PROGRESS' });
    assert(r.status === 401, `read returned ${r.status}`);
    assert(w.status === 401, `write returned ${w.status}`);
    return `read 401, write 401`;
  });

  await check('A student reads their OWN readiness (200)', async () => {
    const r = await getStudent(sA.token, sA.id);
    assert(r.status === 200, `returned ${r.status}`);
    assert(r.body?.data?.student?.id === sA.id, 'wrong student in payload');
    assert(r.body?.data?.scope?.label === 'Your own record', `scope: ${r.body?.data?.scope?.label}`);
    return `scope="${r.body.data.scope.label}", student=${r.body.data.student.registerNumber}`;
  });

  await check('A student CANNOT read another student (403)', async () => {
    const r = await getStudent(sA.token, sB.id);
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected`;
  });

  await check('A mentor reads an ASSIGNED mentee (200)', async () => {
    const r = await getStudent(m1.token, sA.id);
    assert(r.status === 200, `returned ${r.status}`);
    assert(r.body?.data?.scope?.label === 'Assigned mentee', `scope: ${r.body?.data?.scope?.label}`);
    return `scope="${r.body.data.scope.label}"`;
  });

  await check('A mentor CANNOT read an unassigned student (403)', async () => {
    const r = await getStudent(m1.token, sD.id);
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected (sD is mentored in ECE)`;
  });

  await check('A HOD reads a student in their OWN department (200) and is refused across departments (403)', async () => {
    const ok = await getStudent(hodCseToken, sA.id);
    const no = await getStudent(hodCseToken, sD.id);
    assert(ok.status === 200, `own dept returned ${ok.status}`);
    assert(no.status === 403, `other dept returned ${no.status}`);
    return `own-dept 200, other-dept 403`;
  });

  await check('An ADMIN reads any student (200)', async () => {
    const r = await getStudent(adminToken, sD.id);
    assert(r.status === 200, `returned ${r.status}`);
    return `admin read 200`;
  });

  await check('The PRINCIPAL reads institution-wide but the payload is marked read-only', async () => {
    const r = await getStudent(principalToken, sA.id);
    assert(r.status === 200, `returned ${r.status}`);
    assert(r.body?.data?.scope?.canManage === false, 'scope.canManage must be false for PRINCIPAL');
    assert(String(r.body?.data?.scope?.label).includes('read-only'), `scope: ${r.body?.data?.scope?.label}`);
    return `scope="${r.body.data.scope.label}", canManage=false`;
  });

  await check('The PRINCIPAL cannot write (403)', async () => {
    const r = await putItem(principalToken, sA.id, 'RESUME', { status: 'IN_PROGRESS' });
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected`;
  });

  await check('A student CANNOT write another student\'s checklist (403)', async () => {
    const r = await putItem(sA.token, sB.id, 'RESUME', { status: 'IN_PROGRESS' });
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected`;
  });

  await check('A mentor CANNOT write a non-mentee\'s checklist (403)', async () => {
    const r = await putItem(m1.token, sD.id, 'RESUME', { status: 'IN_PROGRESS' });
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Checklist semantics ───────────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Empty state: exactly 9 categories, every one NOT_RECORDED, counts reconcile, no percentage anywhere', async () => {
    const r = await getStudent(sA.token, sA.id);
    const d = r.body?.data;
    assert(d?.categories?.length === 9, `expected 9 categories, got ${d?.categories?.length}`);
    assert(
      d.categories.every((c: any) => c.status === 'NOT_RECORDED'),
      'an untouched category was not NOT_RECORDED'
    );
    assert(d.summary.completed === 0 && d.summary.inProgress === 0, 'empty summary must be 0/0');
    assert(d.summary.notRecorded === 9, `notRecorded=${d.summary.notRecorded}`);
    const forbidden = findForbiddenMetric(d);
    assert(!forbidden, `payload carries a forbidden metric field: ${forbidden}`);
    const labels = d.categories.map((c: any) => c.label).join(' | ');
    return `9 categories, all "Not recorded"; labels: ${labels.slice(0, 90)}…`;
  });

  await check('The payload ships the honest readiness policy (no percentage / derived / eligibility notes)', async () => {
    const r = await getStudent(sA.token, sA.id);
    const p = r.body?.data?.policy;
    assert(p?.scoring?.includes('No readiness percentage'), 'policy.scoring missing');
    assert(p?.derived?.includes('derived server-side'), 'policy.derived missing');
    assert(p?.eligibility?.includes('final-year'), 'policy.eligibility missing');
    return `policy ships scoring/derived/eligibility notes`;
  });

  await check('The student updates RESUME to IN_PROGRESS with a note (200) and identity is server-stamped', async () => {
    const r = await putItem(sA.token, sA.id, 'RESUME', { status: 'IN_PROGRESS', note: 'Draft with the career cell.' });
    assert(r.status === 200, `returned ${r.status}`);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'RESUME');
    assert(cat?.status === 'IN_PROGRESS', `status=${cat?.status}`);
    assert(cat?.note === 'Draft with the career cell.', `note=${cat?.note}`);
    assert(cat?.updatedByName === 'Anita R', `updatedByName=${cat?.updatedByName} (must come from the token)`);
    assert(cat?.editable === true && cat?.derived === false, 'RESUME must be editable');
    assert(r.body?.data?.summary?.inProgress === 1, 'summary.inProgress must be 1');
    assert(r.body?.data?.summary?.notRecorded === 8, 'summary.notRecorded must be 8');
    return `RESUME -> In progress by ${cat.updatedByName}; summary 0 completed / 1 in progress / 8 not recorded`;
  });

  await check('Client-supplied identity or metric fields are REFUSED (400), not stored', async () => {
    const a = await putItem(sA.token, sA.id, 'RESUME', { status: 'COMPLETED', updatedByName: 'Hacked Name' });
    const b = await putItem(sA.token, sA.id, 'RESUME', { status: 'COMPLETED', percentage: 100 });
    const c = await putItem(sA.token, sA.id, 'RESUME', { status: 'COMPLETED', score: 99 });
    assert(a.status === 400, `updatedByName returned ${a.status}`);
    assert(b.status === 400, `percentage returned ${b.status}`);
    assert(c.status === 400, `score returned ${c.status}`);
    const after = await getStudent(sA.token, sA.id);
    const cat = after.body?.data?.categories?.find((x: any) => x.category === 'RESUME');
    assert(cat?.status === 'IN_PROGRESS', 'the refused writes must not have changed the stored status');
    assert(cat?.updatedByName === 'Anita R', 'updatedByName was tampered');
    return `updatedByName/percentage/score all 400; stored state unchanged`;
  });

  await check('An unknown category is refused (400) and an invalid status is refused (400)', async () => {
    const a = await putItem(sA.token, sA.id, 'TIME_TRAVEL', { status: 'COMPLETED' });
    const b = await putItem(sA.token, sA.id, 'RESUME', { status: 'KILL_IT_WITH_FIRE' });
    assert(a.status === 400, `unknown category returned ${a.status}`);
    assert(b.status === 400, `invalid status returned ${b.status}`);
    return `both 400`;
  });

  await check('A note longer than 500 characters is refused (400)', async () => {
    const r = await putItem(sA.token, sA.id, 'RESUME', { status: 'IN_PROGRESS', note: 'x'.repeat(501) });
    assert(r.status === 400, `returned ${r.status}`);
    return `400 as expected`;
  });

  await check('Missing body fields are handled honestly (no status supplied -> 400)', async () => {
    const r = await putItem(sA.token, sA.id, 'RESUME', { note: 'no status given' });
    assert(r.status === 400, `returned ${r.status}`);
    return `400 as expected`;
  });

  await check('A student can reset their own item back to NOT_RECORDED', async () => {
    const r = await putItem(sA.token, sA.id, 'RESUME', { status: 'NOT_RECORDED' });
    assert(r.status === 200, `returned ${r.status}`);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'RESUME');
    assert(cat?.status === 'NOT_RECORDED', `status=${cat?.status}`);
    assert(r.body?.data?.summary?.inProgress === 0, 'inProgress must be back to 0');
    return `RESUME reset to Not recorded; summary 0/0/9 again`;
  });

  await check('The student record resolves by REGISTER NUMBER as well as by id', async () => {
    const r = await getStudent(sA.token, sA.student.registerNumber);
    assert(r.status === 200, `returned ${r.status}`);
    assert(r.body?.data?.student?.id === sA.id, 'register number resolved to the wrong student');
    return `register number ${sA.student.registerNumber} resolved`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Derived categories ────────────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('CERTIFICATIONS with no records is NOT_RECORDED and says so honestly', async () => {
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'CERTIFICATIONS');
    assert(cat?.derived === true && cat?.editable === false, 'CERTIFICATIONS must be derived+read-only');
    assert(cat?.status === 'NOT_RECORDED', `status=${cat?.status}`);
    assert(String(cat?.explanation).includes('not recorded'), `explanation: ${cat?.explanation}`);
    assert(cat?.detail?.verifiedCertificates === 0, `verifiedCertificates=${cat?.detail?.verifiedCertificates}`);
    return `NOT_RECORDED; "${String(cat.explanation).slice(0, 80)}…"`;
  });

  await check('A PENDING certificate is NOT counted as verified', async () => {
    await StudentDocument.create({
      studentId: sA.student._id,
      documentType: 'certificate',
      fileName: 'pending.pdf',
      fileUrl: 'uploads/pr/pending.pdf',
      category: 'Event Certificate',
      title: 'Pending Workshop Certificate',
      verificationStatus: 'Pending',
    } as any);
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'CERTIFICATIONS');
    assert(cat?.detail?.verifiedCertificates === 0, `pending certificate was counted: ${cat?.detail?.verifiedCertificates}`);
    assert(cat?.status === 'NOT_RECORDED', `status=${cat?.status}`);
    return `verifiedCertificates stays 0 with one Pending certificate on record`;
  });

  await check('A VERIFIED certificate flips CERTIFICATIONS to COMPLETED and the count is exact', async () => {
    await StudentDocument.create({
      studentId: sA.student._id,
      documentType: 'certificate',
      fileName: 'verified.pdf',
      fileUrl: 'uploads/pr/verified.pdf',
      category: 'NPTEL Certificate',
      title: 'Verified NPTEL Certificate',
      verificationStatus: 'Verified',
    } as any);
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'CERTIFICATIONS');
    assert(cat?.status === 'COMPLETED', `status=${cat?.status}`);
    assert(cat?.detail?.verifiedCertificates === 1, `verifiedCertificates=${cat?.detail?.verifiedCertificates} (the Pending one must not count)`);
    assert(r.body?.data?.summary?.completed === 1, 'summary.completed must include the derived category');
    return `COMPLETED; verifiedCertificates=1 (Pending excluded); summary.completed=1`;
  });

  await check('A verified ACHIEVEMENT is counted alongside certificates', async () => {
    await Achievement.create({
      student: sA.student._id,
      department: cse._id,
      registerNumber: sA.student.registerNumber,
      title: 'Smart India Hackathon Finalist',
      category: 'Hackathon',
      hackathonResult: 'Finalist',
      verified: true,
      verificationStatus: 'Approved',
      pointsAwarded: 15,
    } as any);
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'CERTIFICATIONS');
    assert(cat?.detail?.verifiedAchievements === 1, `verifiedAchievements=${cat?.detail?.verifiedAchievements}`);
    assert(cat?.detail?.verifiedCertificates === 1, 'certificate count must be unchanged');
    return `verifiedCertificates=1 + verifiedAchievements=1`;
  });

  await check('Writing to a DERIVED category is refused (409) for student, mentor and admin alike', async () => {
    const a = await putItem(sA.token, sA.id, 'CERTIFICATIONS', { status: 'NOT_RECORDED' });
    const b = await putItem(m1.token, sA.id, 'ACADEMIC_ELIGIBILITY', { status: 'COMPLETED' });
    const c = await putItem(adminToken, sA.id, 'CERTIFICATIONS', { status: 'IN_PROGRESS' });
    assert(a.status === 409, `student CERTIFICATIONS returned ${a.status}`);
    assert(b.status === 409, `mentor ACADEMIC_ELIGIBILITY returned ${b.status}`);
    assert(c.status === 409, `admin CERTIFICATIONS returned ${c.status}`);
    return `all three 409 ("derived by the server … cannot be edited")`;
  });

  await check('After the refused writes the derived values are unchanged', async () => {
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'CERTIFICATIONS');
    assert(cat?.status === 'COMPLETED', `status=${cat?.status}`);
    assert(cat?.detail?.verifiedCertificates === 1 && cat?.detail?.verifiedAchievements === 1, 'derived counts changed');
    return `CERTIFICATIONS still COMPLETED with 1+1 verified records`;
  });

  await check('ACADEMIC_ELIGIBILITY: a year-3 student is "not established" (NOT_RECORDED) under the documented rule', async () => {
    const r = await getStudent(sA.token, sA.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'ACADEMIC_ELIGIBILITY');
    assert(cat?.status === 'NOT_RECORDED', `status=${cat?.status}`);
    assert(cat?.detail?.eligible === false, 'eligible must be false');
    assert(cat?.detail?.year === 3, `year=${cat?.detail?.year}`);
    assert(String(cat?.explanation).includes('final-year'), `explanation: ${cat?.explanation}`);
    return `NOT_RECORDED; year=3; "${String(cat.explanation).slice(0, 80)}…"`;
  });

  await check('ACADEMIC_ELIGIBILITY: a year-4 student is eligible (COMPLETED) under the SAME documented rule', async () => {
    const r = await getStudent(sB.token, sB.id);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'ACADEMIC_ELIGIBILITY');
    assert(cat?.status === 'COMPLETED', `status=${cat?.status}`);
    assert(cat?.detail?.eligible === true, 'eligible must be true');
    assert(cat?.detail?.year === 4, `year=${cat?.detail?.year}`);
    return `COMPLETED; year=4; eligible=true`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Server stamping, audit, notifications ─────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A MENTOR update is stamped with the mentor identity (not the student\'s)', async () => {
    const r = await putItem(m1.token, sA.id, 'APTITUDE', { status: 'IN_PROGRESS', note: 'R.S. Aggarwal, 2 sets a week.' });
    assert(r.status === 200, `returned ${r.status}`);
    const cat = r.body?.data?.categories?.find((c: any) => c.category === 'APTITUDE');
    assert(cat?.updatedByName === 'Dr Mentor One', `updatedByName=${cat?.updatedByName}`);
    return `APTITUDE updated by ${cat.updatedByName}`;
  });

  await check('The update is audit-logged (PLACEMENT_PREP_UPDATE with from/to)', async () => {
    const entries = (await AuditLog.find({ action: 'PLACEMENT_PREP_UPDATE' }).lean()) as any[];
    assert(entries.length >= 2, `expected >=2 audit rows, got ${entries.length}`);
    const last = entries[entries.length - 1];
    assert(last.details?.from && last.details?.to, `details missing from/to: ${JSON.stringify(last.details)}`);
    assert(last.details?.category, 'details missing category');
    const resumeEntry = entries.find((e) => e.details?.category === 'RESUME' && e.details?.from === 'NOT_RECORDED' && e.details?.to === 'IN_PROGRESS');
    assert(resumeEntry, 'the RESUME NOT_RECORDED->IN_PROGRESS transition was not logged');
    return `${entries.length} audit rows; RESUME NOT_RECORDED->IN_PROGRESS recorded with actor "${last.userName || last.details?.category}"`;
  });

  await check('Readiness updates create NO notifications (in-app checklist only)', async () => {
    const before = (await Notification.find({ type: 'PLACEMENT_READINESS' }).lean()) as any[];
    await putItem(sA.token, sA.id, 'COMMUNICATION', { status: 'IN_PROGRESS' });
    const after = (await Notification.find({ type: 'PLACEMENT_READINESS' }).lean()) as any[];
    assert(before.length === 0 && after.length === 0, 'a readiness notification was created');
    return `0 readiness notifications before and after an update`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Mentee-wise overview list ─────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A STUDENT is refused the overview list (403)', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: sA.token });
    assert(r.status === 403, `returned ${r.status}`);
    return `403 as expected`;
  });

  await check('A mentor\'s overview lists ONLY their assigned mentees', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: m1.token });
    assert(r.status === 200, `returned ${r.status}`);
    const ids = (r.body?.data?.items || []).map((i: any) => i.student.id);
    assert(ids.includes(sA.id) && ids.includes(sB.id), 'mentees missing from the mentor list');
    assert(!ids.includes(sD.id), 'a non-mentee leaked into the mentor list');
    assert(r.body?.data?.scope?.label === 'Assigned mentees', `scope: ${r.body?.data?.scope?.label}`);
    return `2 mentees listed (sA, sB); sD (ECE) absent`;
  });

  await check('A HOD\'s overview lists only their OWN department', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: hodCseToken });
    assert(r.status === 200, `returned ${r.status}`);
    const regs = (r.body?.data?.items || []).map((i: any) => i.student.registerNumber);
    assert(regs.includes(sA.student.registerNumber) && regs.includes(sB.student.registerNumber), 'own-dept students missing');
    assert(!regs.includes(sD.student.registerNumber), 'a student from another department leaked in');
    return `CSE students only; ECE student absent`;
  });

  await check('The HOD of another department sees none of the CSE students', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: hodEceToken });
    assert(r.status === 200, `returned ${r.status}`);
    const regs = (r.body?.data?.items || []).map((i: any) => i.student.registerNumber);
    assert(regs.includes(sD.student.registerNumber), 'own-dept student missing');
    assert(!regs.includes(sA.student.registerNumber), 'CSE student leaked into the ECE HOD list');
    return `ECE list contains sD only`;
  });

  await check('The ADMIN overview is institution-wide and the PRINCIPAL list is read-only', async () => {
    const a = await http('GET', '/api/placement-readiness/students?limit=200', { token: adminToken });
    const p = await http('GET', '/api/placement-readiness/students', { token: principalToken });
    assert(a.status === 200 && a.body?.data?.items?.length >= 3, `admin list: ${a.body?.data?.items?.length}`);
    assert(a.body?.data?.scope?.label === 'Institution-wide', `admin scope: ${a.body?.data?.scope?.label}`);
    assert(p.status === 200, `principal returned ${p.status}`);
    assert(p.body?.data?.scope?.label?.includes('read-only'), `principal scope: ${p.body?.data?.scope?.label}`);
    return `admin ${a.body.data.items.length} rows institution-wide; principal scope read-only`;
  });

  await check('Overview rows report COUNTS AND STATUSES only — never a percentage', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: m1.token });
    const forbidden = findForbiddenMetric(r.body?.data);
    assert(!forbidden, `overview payload carries a forbidden metric field: ${forbidden}`);
    const row = r.body?.data?.items?.find((i: any) => i.student.id === sA.id);
    assert(row?.summary?.totalEditable === 7, `totalEditable=${row?.summary?.totalEditable}`);
    assert(
      row?.summary?.completed + row?.summary?.inProgress + row?.summary?.notRecorded === 7,
      'summary counts do not reconcile to the 7 editable categories'
    );
    assert(row?.statuses?.RESUME === 'NOT_RECORDED' && row?.statuses?.APTITUDE === 'IN_PROGRESS', `statuses=${JSON.stringify(row?.statuses)}`);
    return `sA: ${row.summary.completed} completed / ${row.summary.inProgress} in progress / ${row.summary.notRecorded} not recorded (of 7)`;
  });

  await check('The overview search filter matches by name and by register number', async () => {
    const byName = await http('GET', '/api/placement-readiness/students?search=anita', { token: m1.token });
    const byReg = await http('GET', `/api/placement-readiness/students?search=${sB.student.registerNumber}`, { token: m1.token });
    assert(byName.body?.data?.items?.length === 1, `name search returned ${byName.body?.data?.items?.length}`);
    assert(byReg.body?.data?.items?.length === 1, `register search returned ${byReg.body?.data?.items?.length}`);
    return `name search -> 1 row; register search -> 1 row`;
  });

  await check('The overview paginates honestly (page/limit/total/pages)', async () => {
    const r = await http('GET', '/api/placement-readiness/students?page=1&limit=1', { token: adminToken });
    const pg = r.body?.data?.pagination;
    assert(pg?.limit === 1 && pg?.page === 1, `pagination=${JSON.stringify(pg)}`);
    assert(pg?.total >= 3 && pg?.pages >= 3, `total=${pg?.total} pages=${pg?.pages}`);
    assert(r.body?.data?.items?.length === 1, `page returned ${r.body?.data?.items?.length} rows`);
    return `limit=1 -> 1 row of ${pg.total}, ${pg.pages} pages`;
  });

  await check('The overview ships the same honest readiness policy as the detail view', async () => {
    const r = await http('GET', '/api/placement-readiness/students', { token: adminToken });
    assert(r.body?.data?.policy?.scoring?.includes('No readiness percentage'), 'policy missing from the overview');
    return `policy present`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Persistence & linkage ─────────────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Updates persist across reads (stored once per student, no duplicates)', async () => {
    const docs = (await PlacementPreparation.find({ student: sA.student._id }).lean()) as any[];
    assert(docs.length === 1, `expected exactly 1 preparation document, got ${docs.length}`);
    const again = await getStudent(adminToken, sA.id);
    const apt = again.body?.data?.categories?.find((c: any) => c.category === 'APTITUDE');
    assert(apt?.status === 'IN_PROGRESS', `persisted APTITUDE status=${apt?.status}`);
    return `1 document for sA; APTITUDE still In progress on re-read by admin`;
  });

  await check('The payload links the student\'s existing growth-plan goals (count only, no notes)', async () => {
    const r = await getStudent(sA.token, sA.id);
    const cg = r.body?.data?.careerGoals;
    assert(cg && typeof cg.count === 'number' && typeof cg.active === 'number', `careerGoals=${JSON.stringify(cg)}`);
    return `careerGoals: ${cg.count} goal(s), ${cg.active} active`;
  });

  await check('A student with NO checklist still gets a full, honest payload (no crash, no fabrication)', async () => {
    const r = await getStudent(sD.token, sD.id);
    assert(r.status === 200, `returned ${r.status}`);
    assert(r.body?.data?.categories?.length === 9, 'missing categories');
    assert(r.body?.data?.summary?.notRecorded === 9, 'summary not honest for an empty checklist');
    return `sD (untouched): 9 categories, 9 not recorded`;
  });

  // ── SUMMARY ───────────────────────────────────────────────────────────────
  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n${'='.repeat(72)}`);
  console.log(`PLACEMENT READINESS (STEP 12): ${passed}/${rows.length} PASS, ${failed} FAIL`);
  console.log(`${'='.repeat(72)}`);
  if (failed > 0) {
    for (const row of rows.filter((r) => r.status === 'FAIL')) {
      console.log(`  FAIL #${row.n} ${row.requirement}\n        ${row.evidence}`);
    }
  }
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('FATAL', err);
  process.exit(1);
});
