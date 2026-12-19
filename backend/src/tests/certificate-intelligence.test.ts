/**
 * ACHIEVEMENT & CERTIFICATE INTELLIGENCE (STEP 13) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives /api/certificates, the document upload/verify flow and the
 * leaderboard over HTTP exactly as the dashboards do.
 *
 * What is proven here:
 *   - Duplicate-submission detection on upload: the IDENTICAL file re-uploaded
 *     for the same student is refused (409, content SHA-256); the same
 *     (title, category, eventDate) TRIPLE with different bytes is refused
 *     (409, metadata identity); a similar title ALONE never blocks; the rule
 *     is per-student (another student may hold the same triple); refusals
 *     create no rows and store no files.
 *   - The certificate archive (/api/certificates/student/:id) is the
 *     DE-DUPLICATED view built by the same unified merge the mentor review
 *     screen uses (a progress row and a document row referencing the same
 *     physical file are listed ONCE), carries full details + honest
 *     fileAvailable flags, honours status/category/search filters, and refuses
 *     an unknown status (400).
 *   - Scope RBAC: anonymous 401; STUDENT self only; FACULTY active mentees
 *     only; HOD own department only; ADMIN institution-wide; PRINCIPAL
 *     institution-wide READ-ONLY.
 *   - History (/api/certificates/record/:id/history) is DERIVED from the
 *     immutable audit trail (upload -> approve -> submit -> confirm appear in
 *     order with actors and from/to states); it exists only on this router as
 *     reads — the router exposes no mutation endpoint at all; a missing record
 *     is an honest 404, a malformed id a 400; the same scope RBAC applies.
 *   - Leaderboard integrity: a PENDING achievement awards 0 points; flipping
 *     it server-side to verified/Approved awards its points EXACTLY once; a
 *     REJECTED achievement awards nothing.
 *   - Side effects: reading the archive/history creates NO notifications.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:certificate-intelligence
 */
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('certificate-intelligence-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5135;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'certificate-intelligence-secret-do-not-use-in-prod';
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

/** A genuine minimal PDF whose bytes are unique per seed. */
function mkPdf(seed: string): Buffer {
  return Buffer.from(
    `%PDF-1.4\n% cert-intelligence-unique:${seed}\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n` +
      `2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`,
    'utf8'
  );
}

async function uploadDocument(
  token: string,
  studentId: string,
  file: { name: string; type: string; buffer: Buffer },
  fields: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  const form = new FormData();
  form.append('studentId', studentId);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.type }), file.name);
  const res = await fetch(`${BASE}/api/documents/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* ignore */
  }
  return { status: res.status, body: parsed };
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
    StudentProgress,
    Achievement,
    Notification,
  } = await import('../models/index.js');

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-CI', startYear: 2023, endYear: 2027 });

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
    const user: any = await mkUser(`ci.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`ci.${empId.toLowerCase()}`, 'Mentor@123');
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

  await mkUser('ci.hodcse', 'Dr HOD CSE', 'HOD', cse);
  const hodCseToken = await login('ci.hodcse', 'Mentor@123');
  await mkUser('ci.hodece', 'Dr HOD ECE', 'HOD', ece);
  const hodEceToken = await login('ci.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'CIM1', 'Dr Ci Mentor One'); // mentor of sA + sB
  const me1 = await mkFaculty(ece, 'CIME1', 'Dr Ci Mentor ECE'); // mentor of sD

  const sA = await mkStudent('741523311001', 'Anita CI', cse, 'A', 3);
  const sB = await mkStudent('741523311002', 'Bala CI', cse, 'B', 4);
  const sD = await mkStudent('741523311004', 'Deepa CI', ece, 'A', 3);

  await mkUser('ci.principal', 'Dr Principal CI', 'PRINCIPAL', null);
  const principalToken = await login('ci.principal', 'Mentor@123');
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

  const archive = (token: string, id: string, qs = '') =>
    http('GET', `/api/certificates/student/${id}${qs}`, { token });
  const history = (token: string, id: string) =>
    http('GET', `/api/certificates/record/${encodeURIComponent(id)}/history`, { token });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Duplicate-submission detection on upload ──────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers cannot upload (401)', async () => {
    const r = await uploadDocument('', sA.id, { name: 'x.pdf', type: 'application/pdf', buffer: mkPdf('anon') });
    assert(r.status === 401, `upload returned ${r.status}`);
    return `upload 401`;
  });

  const PDF = { name: 'cert-one.pdf', type: 'application/pdf', buffer: mkPdf('one') };
  const F1 = {
    title: 'NPTEL Cloud Computing',
    category: 'NPTEL Certificate',
    eventName: 'Cloud Computing',
    organizer: 'NPTEL',
    eventDate: '2026-07-10',
  };

  let doc1: any = null;
  let doc3: any = null;
  await check('A genuine certificate uploads (201, lands Pending)', async () => {
    const r = await uploadDocument(sA.token, sA.id, PDF, F1);
    assert(r.status === 201 || r.status === 200, `upload returned ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
    doc1 = r.body?.data?.document || r.body?.data;
    assert(doc1?._id, 'upload returned no document id');
    assert(doc1.verificationStatus === 'Pending', `status is ${doc1.verificationStatus}`);
    return `201, id ${doc1._id}, status Pending`;
  });

  await check('Re-uploading the IDENTICAL file for the same student is refused (409, content hash)', async () => {
    const r = await uploadDocument(sA.token, sA.id, { ...PDF, name: 'same-bytes-other-name.pdf' }, F1);
    assert(r.status === 409, `expected 409, got ${r.status}`);
    const msg = String(r.body?.message || r.body?.error || '');
    assert(/duplicate/i.test(msg), `message does not explain the duplication: ${msg.slice(0, 160)}`);
    const count = await StudentDocument.countDocuments({ studentId: sA.student._id, isPrimary: false } as any);
    assert(count === 1, `refused upload still created a row (count ${count})`);
    return `409, "${msg.slice(0, 90)}…", no row created`;
  });

  await check('The same (title, category, eventDate) TRIPLE with different bytes is refused (409)', async () => {
    const r = await uploadDocument(sA.token, sA.id, { name: 'reworded.pdf', type: 'application/pdf', buffer: mkPdf('two') }, F1);
    assert(r.status === 409, `expected 409, got ${r.status}`);
    return `409 for identical title+category+eventDate with different content`;
  });

  await check('A similar title ALONE never blocks (same title, different event date -> 201)', async () => {
    const r = await uploadDocument(sA.token, sA.id, { name: 'cert-three.pdf', type: 'application/pdf', buffer: mkPdf('three') }, { ...F1, eventDate: '2026-08-01' });
    assert(r.status === 201 || r.status === 200, `expected 201, got ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`);
    doc3 = r.body?.data?.document || r.body?.data;
    assert(doc3?._id, 'no document id returned');
    return `201 — title similarity alone is not a duplicate rule`;
  });

  await check('The triple rule is PER-STUDENT (another student may hold the same triple -> 201)', async () => {
    const r = await uploadDocument(sB.token, sB.id, { name: 'cert-four.pdf', type: 'application/pdf', buffer: mkPdf('four') }, F1);
    assert(r.status === 201 || r.status === 200, `expected 201, got ${r.status}`);
    return `201 for sB with sA's triple — duplication is scoped to one student`;
  });

  await check('The stored document carries a SHA-256 content hash stamped at upload', async () => {
    const row: any = await StudentDocument.findById(doc1._id).lean();
    const expected = crypto.createHash('sha256').update(PDF.buffer).digest('hex');
    assert(row?.contentHash === expected, `contentHash ${row?.contentHash} != sha256 of the uploaded bytes`);
    return `contentHash matches sha256 of the file bytes (64-hex)`;
  });

  await check('No points, ranks or achievements are produced by an upload', async () => {
    const achCount = await Achievement.countDocuments({ student: sA.student._id } as any);
    assert(achCount === 0, `upload created ${achCount} achievement rows`);
    const row: any = await StudentDocument.findById(doc1._id).lean();
    assert(!('points' in (row || {})) && !('pointsAwarded' in (row || {})), 'document row carries point fields');
    return `0 achievements; the document row stores no point fields`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Certificate archive: scope, de-duplication, filters ────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused the archive (401)', async () => {
    const r = await archive('', sA.id);
    assert(r.status === 401, `archive returned ${r.status}`);
    return `401`;
  });

  await check('A student reads their OWN archive with full details (200)', async () => {
    const r = await archive(sA.token, sA.id);
    assert(r.status === 200, `archive returned ${r.status}`);
    const d = r.body?.data;
    assert(d?.summary?.total === 2, `expected 2 records, got ${d?.summary?.total}`);
    assert(d?.summary?.pending === 2 && d?.summary?.verified === 0, `summary pending/verified = ${d?.summary?.pending}/${d?.summary?.verified}`);
    assert(d?.scope?.label === 'Your own record', `scope label is ${d?.scope?.label}`);
    assert(d?.policy?.dedupe && d?.policy?.verification, 'policy block missing');
    const c = d.certificates[0];
    for (const f of ['title', 'category', 'organization', 'eventName', 'eventDate', 'status', 'statusLabel', 'uploadedAt', 'fileName', 'fileUrlView', 'fileUrlDownload', 'fileAvailable', 'historyUrl', 'permissions']) {
      assert(f in c, `certificate row is missing the ${f} field`);
    }
    assert(!('history' in c), 'the archive row stores/returns a timeline (history must be derived on demand)');
    return `2 records, full detail fields present, no stored timeline field`;
  });

  await check('The archive honours the server scope: student cross-read refused (403)', async () => {
    const r = await archive(sA.token, sB.id);
    assert(r.status === 403, `expected 403, got ${r.status}`);
    return `403`;
  });

  await check('A mentor reads an ASSIGNED mentee (200) and is refused an unassigned student (403)', async () => {
    const ok = await archive(m1.token, sA.id);
    const no = await archive(m1.token, sD.id);
    assert(ok.status === 200, `mentee read returned ${ok.status}`);
    assert(ok.body?.data?.scope?.label === 'Assigned mentee', `scope label is ${ok.body?.data?.scope?.label}`);
    assert(no.status === 403, `unassigned read returned ${no.status}`);
    return `200 Assigned mentee / 403 unassigned`;
  });

  await check('A HOD reads own department (200) and is refused across departments (403)', async () => {
    const ok = await archive(hodCseToken, sA.id);
    const no = await archive(hodCseToken, sD.id);
    assert(ok.status === 200, `own-dept read returned ${ok.status}`);
    assert(no.status === 403, `cross-dept read returned ${no.status}`);
    return `200 own department / 403 foreign department`;
  });

  await check('An ADMIN reads institution-wide (200); the PRINCIPAL reads READ-ONLY (200)', async () => {
    const a = await archive(adminToken, sD.id);
    const p = await archive(principalToken, sA.id);
    assert(a.status === 200, `admin read returned ${a.status}`);
    assert(p.status === 200, `principal read returned ${p.status}`);
    assert(p.body?.data?.scope?.label === 'Institution-wide (read-only)', `principal scope is ${p.body?.data?.scope?.label}`);
    return `admin 200 / principal 200 read-only`;
  });

  await check('Cross-store de-duplication: a progress row and a document row for ONE file are listed ONCE', async () => {
    // The SAME physical file (doc3's) referenced by the progress ledger, seeded
    // directly exactly as the certificate-visibility suite does.
    await StudentProgress.create({
      studentId: sA.student._id,
      registerNumber: sA.student.registerNumber,
      studentName: sA.student.fullName,
      category: 'Hackathon Certificate',
      activityName: 'Duplicate Should Collapse',
      certificateUrl: doc3.fileUrl,
      fileName: doc3.fileName,
      fileSize: doc3.fileSize,
      fileType: doc3.fileType,
      status: 'Pending',
    } as any);
    const r = await archive(sA.token, sA.id);
    const d = r.body?.data;
    assert(d?.summary?.total === 2, `expected the merged view to stay at 2 records, got ${d?.summary?.total}`);
    const keys = d.certificates.map((c: any) => String(c.certificateUrl || '').split('/').pop());
    const unique = new Set(keys);
    assert(unique.size === keys.length, `the same file is listed twice: ${keys.join(', ')}`);
    return `archive still lists 2 records — one physical file = one row`;
  });

  // sD gets two directly-seeded rows (one Pending, one Verified) with ghost
  // file paths so fileAvailable honesty can be checked against missing files.
  await StudentDocument.create({
    studentId: sD.student._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'ghost-pending.pdf',
    fileUrl: '/uploads/documents/ghost-pending-ci.pdf',
    title: 'GhostHack Participation',
    category: 'Hackathon Certificate',
    eventName: 'GhostHack 2026',
    eventDate: '2026-05-01',
    fileType: 'application/pdf',
    fileSize: 12,
    verificationStatus: 'Pending',
    uploadedAt: new Date('2026-05-02'),
  } as any);
  await StudentDocument.create({
    studentId: sD.student._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'ghost-verified.pdf',
    fileUrl: '/uploads/documents/ghost-verified-ci.pdf',
    title: 'GhostTech Symposium',
    category: 'Conference Certificate',
    eventName: 'GhostTech 2026',
    eventDate: '2026-03-11',
    fileType: 'application/pdf',
    fileSize: 14,
    verificationStatus: 'Verified',
    uploadedAt: new Date('2026-03-12'),
  } as any);

  await check('Status filter returns exactly the matching records; unknown status is refused (400)', async () => {
    const v = await archive(sD.token, sD.id, '?status=Verified');
    const p = await archive(sD.token, sD.id, '?status=Pending');
    const bad = await archive(sD.token, sD.id, '?status=Approvedd');
    assert(v.status === 200 && v.body?.data?.certificates?.length === 1, `status=Verified returned ${v.body?.data?.certificates?.length}`);
    assert(p.status === 200 && p.body?.data?.certificates?.length === 1, `status=Pending returned ${p.body?.data?.certificates?.length}`);
    assert(bad.status === 400, `unknown status returned ${bad.status}`);
    return `Verified->1, Pending->1, unknown status 400`;
  });

  await check('Category and search filters work server-side', async () => {
    const c = await archive(sD.token, sD.id, '?category=Hackathon%20Certificate');
    const s = await archive(sD.token, sD.id, '?search=GhostTech');
    assert(c.status === 200 && c.body?.data?.certificates?.length === 1, `category filter returned ${c.body?.data?.certificates?.length}`);
    assert(s.status === 200 && s.body?.data?.certificates?.length === 1, `search returned ${s.body?.data?.certificates?.length}`);
    return `category -> 1 row, search "GhostTech" -> 1 row`;
  });

  await check('fileAvailable is honest: ghost file paths are reported unavailable, real uploads available', async () => {
    const d = await archive(sD.token, sD.id);
    assert(d.body?.data?.summary?.fileMissing === 2, `expected 2 missing files, got ${d.body?.data?.summary?.fileMissing}`);
    const a = await archive(sA.token, sA.id);
    assert(a.body?.data?.summary?.fileAvailable === 2, `expected sA's 2 real uploads available, got ${a.body?.data?.summary?.fileAvailable}`);
    return `sD ghost files unavailable (2); sA real uploads available (2)`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Verification workflow + audit-derived history ─────────────');
  // ══════════════════════════════════════════════════════════════════════════

  const verify = (token: string, id: string, body: any) =>
    http('PATCH', `/api/documents/${encodeURIComponent(id)}/verify`, { token, body });

  await check('Mentor approves -> student submits -> mentor confirms (the full documented path)', async () => {
    const a = await verify(m1.token, doc1._id, { verificationStatus: 'Approved' });
    assert(a.status === 200, `approve returned ${a.status}: ${JSON.stringify(a.body).slice(0, 160)}`);
    const s = await http('POST', `/api/documents/${encodeURIComponent(doc1._id)}/submit`, { token: sA.token });
    assert(s.status === 200, `submit returned ${s.status}: ${JSON.stringify(s.body).slice(0, 160)}`);
    const c = await verify(m1.token, doc1._id, { verificationStatus: 'Verified' });
    assert(c.status === 200, `confirm returned ${c.status}: ${JSON.stringify(c.body).slice(0, 160)}`);
    const row: any = await StudentDocument.findById(doc1._id).lean();
    assert(row?.verificationStatus === 'Verified', `final state is ${row?.verificationStatus}`);
    return `Pending -> Approved -> Submitted -> Verified (server-side only)`;
  });

  await check('The archive summary now reports the Verified record (verified=1, pending=1)', async () => {
    const r = await archive(sA.token, sA.id);
    const d = r.body?.data;
    assert(d?.summary?.verified === 1 && d?.summary?.pending === 1 && d?.summary?.total === 2,
      `summary is verified=${d?.summary?.verified} pending=${d?.summary?.pending} total=${d?.summary?.total}`);
    return `verified=1, pending=1, total=2`;
  });

  await check('History is derived from the audit trail: upload -> approve -> submit -> confirm, in order', async () => {
    const r = await history(sA.token, doc1._id);
    assert(r.status === 200, `history returned ${r.status}`);
    const h = r.body?.data?.history || [];
    assert(h.length >= 4, `expected >= 4 timeline entries, got ${h.length}`);
    assert(h[0].action === 'UPLOAD_DOCUMENT', `first entry is ${h[0].action}`);
    const actions = h.map((e: any) => e.action);
    for (const expected of ['APPROVE_DOCUMENT', 'SUBMIT_DOCUMENT', 'VERIFY_DOCUMENT']) {
      assert(actions.includes(expected), `timeline is missing ${expected} (has: ${actions.join(', ')})`);
    }
    const confirm = h[h.length - 1];
    assert(confirm.to === 'Verified', `last entry to=${confirm.to}`);
    assert(/Mentor One/.test(confirm.byName), `actor recorded as ${confirm.byName}`);
    assert(h.every((e: any) => e.at && e.actionLabel), 'an entry lacks a timestamp or label');
    const rec = r.body?.data?.record;
    assert(rec?.status === 'Verified' && rec?.source === 'DOCUMENT', `record block is ${JSON.stringify(rec).slice(0, 120)}`);
    return `${h.length} entries, oldest first, last = Verified by ${confirm.byName}`;
  });

  await check('History obeys the same scope RBAC (owner/mentor/dept/admin/principal only)', async () => {
    const results: Array<[string, number, number]> = [];
    const run = async (name: string, token: string, expected: number) => {
      const r = await history(token, doc1._id);
      results.push([name, r.status, expected]);
      assert(r.status === expected, `${name} returned ${r.status}, expected ${expected}`);
    };
    await run('anonymous', '', 401);
    await run('other student (sB)', sB.token, 403);
    await run('mentor of record (m1)', m1.token, 200);
    await run('foreign mentor (me1)', me1.token, 403);
    await run('HOD CSE', hodCseToken, 200);
    await run('HOD ECE', hodEceToken, 403);
    await run('ADMIN', adminToken, 200);
    await run('PRINCIPAL', principalToken, 200);
    return results.map(([n, s]) => `${n} ${s}`).join(' / ');
  });

  await check('A missing record is an honest 404; a malformed id is a 400', async () => {
    const ghostId = 'a'.repeat(24);
    const missing = await history(adminToken, ghostId);
    const malformed = await history(adminToken, 'not-an-id');
    assert(missing.status === 404, `missing record returned ${missing.status}`);
    assert(malformed.status === 400, `malformed id returned ${malformed.status}`);
    return `404 missing / 400 malformed`;
  });

  await check('The certificates router exposes NO mutation endpoint (it only reports)', async () => {
    const p = await http('POST', `/api/certificates/student/${sA.id}`, { token: adminToken, body: { anything: 1 } });
    const patch = await http('PATCH', `/api/certificates/record/${doc1._id}/history`, { token: adminToken, body: { from: 'Pending' } });
    assert(p.status === 404, `POST returned ${p.status}`);
    assert(patch.status === 404, `PATCH returned ${patch.status}`);
    return `POST/PATCH both 404 — verification stays in the state-machine routers`;
  });

  await check('Safe file access through the links the archive ships (owner 200, other student 403)', async () => {
    const view = await fetch(`${BASE}/api/documents/${doc1._id}/file`, { headers: { Authorization: `Bearer ${sA.token}` } });
    const cross = await fetch(`${BASE}/api/documents/${doc1._id}/file`, { headers: { Authorization: `Bearer ${sB.token}` } });
    assert(view.status === 200, `owner file fetch returned ${view.status}`);
    assert(cross.status === 403, `cross-student file fetch returned ${cross.status}`);
    return `owner 200 / other student 403`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Leaderboard integrity (points are server-awarded only) ────');
  // ══════════════════════════════════════════════════════════════════════════

  const pointsFor = async (token: string, studentId: string): Promise<number> => {
    const r = await http('GET', '/api/leaderboard', { token });
    const entries = r.body?.data?.entries || r.body?.entries || [];
    const row = entries.find((e: any) => String(e.studentId) === String(studentId));
    return Number(row?.totalPoints ?? -1);
  };

  let pendAch: any = null;
  await check('A PENDING achievement awards ZERO points (never 50)', async () => {
    pendAch = await Achievement.create({
      student: sD.student._id,
      department: ece._id,
      registerNumber: sD.student.registerNumber,
      title: 'GhostHack Winner',
      category: 'Hackathon',
      eventName: 'GhostHack 2026',
      eventDate: '2026-05-01',
      verified: false,
      verificationStatus: 'Pending',
      pointsAwarded: 50,
      createdBy: sD.user._id,
    } as any);
    const pts = await pointsFor(adminToken, sD.student._id);
    assert(pts === 0, `pending achievement contributed ${pts} points, expected 0`);
    return `totalPoints = 0 while Pending (50 stored but unawarded)`;
  });

  await check('Server-side verification awards the points EXACTLY once', async () => {
    await Achievement.updateOne({ _id: pendAch._id } as any, {
      verified: true,
      verificationStatus: 'Approved',
      verifiedAt: new Date(),
      verifiedBy: me1.user._id,
    } as any);
    const pts = await pointsFor(adminToken, sD.student._id);
    assert(pts === 50, `expected exactly 50 after verification, got ${pts}`);
    return `totalPoints = 50 after the server marked it verified/Approved`;
  });

  await check('A REJECTED achievement awards nothing', async () => {
    await Achievement.create({
      student: sD.student._id,
      department: ece._id,
      registerNumber: sD.student.registerNumber,
      title: 'Rejected Entry',
      category: 'Hackathon',
      verified: false,
      verificationStatus: 'Rejected',
      rejectionReason: 'Document illegible',
      pointsAwarded: 25,
      createdBy: sD.user._id,
    } as any);
    const pts = await pointsFor(adminToken, sD.student._id);
    assert(pts === 50, `rejected achievement moved the total to ${pts}, expected 50`);
    return `totalPoints stays 50 with a rejected 25-point entry on record`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── No side effects from reading ──────────────────────────────');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Reading the archive and history creates NO notifications', async () => {
    const before = await Notification.countDocuments({} as any);
    await archive(adminToken, sA.id);
    await archive(principalToken, sD.id);
    await history(adminToken, doc1._id);
    await history(sA.token, doc1._id);
    const after = await Notification.countDocuments({} as any);
    assert(after === before, `notification count moved ${before} -> ${after}`);
    return `notifications ${before} -> ${after}`;
  });

  await check('The archive persists across reads with stable identity (one row per record)', async () => {
    const r1 = await archive(sA.token, sA.id);
    const r2 = await archive(sA.token, sA.id);
    const ids1 = r1.body?.data?.certificates?.map((c: any) => c.id).sort();
    const ids2 = r2.body?.data?.certificates?.map((c: any) => c.id).sort();
    assert(JSON.stringify(ids1) === JSON.stringify(ids2), 'record ids changed between reads');
    assert(new Set(ids1).size === ids1.length, 'the archive lists a record twice');
    return `${ids1.length} stable, unique record ids across reads`;
  });

  // ── SUMMARY ────────────────────────────────────────────────────────────────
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
  console.log(failed === 0 ? '\nALL CERTIFICATE-INTELLIGENCE TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
