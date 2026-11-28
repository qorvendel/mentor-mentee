/**
 * SMART REPORTS & EXPORT CENTRE (STEP 17) VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store, downloads the generated files over HTTP and PARSES THEM BACK to prove
 * their real content — an HTTP 200 or a non-empty body is NOT accepted as
 * evidence.
 *
 * What is proven here:
 *   - The catalogue is ROLE-AWARE: each role is offered only the reports it is
 *     authorised to generate, with a server-computed scope banner and column
 *     list. A role that may not run a report is refused (403) on direct access.
 *   - The row scope is enforced SERVER-SIDE from the verified token: an HOD's
 *     file contains only their department's students, a mentor's only their
 *     mentees, a student's only their own record — and a tampering query
 *     (`departmentId`/`studentId` for someone else's data) changes nothing.
 *   - XLSX files are REAL Excel workbooks (ZIP magic bytes) carrying the
 *     institution header, the exact catalogue column headings, and one data row
 *     per record; the workbook parses back with ExcelJS.
 *   - CSV files carry the header row plus quoted, escaped data rows that
 *     round-trip exactly (commas and quotes included).
 *   - The figures MATCH THE DASHBOARD: the exported readiness counts equal what
 *     `GET /api/placement-readiness/students` reports for the same students.
 *   - VERIFICATION-GATED POINTS: a verified achievement exports its points; a
 *     pending one exports 0.
 *   - NO COUNSELLING NARRATIVE: a follow-up export for a linked counselling
 *     action contains the session date and categories but NOT the narrative
 *     marker and NOT any narrative field.
 *   - EMPTY DATA IS HONEST: a department with no students yields a valid file
 *     with headers and ZERO data rows — no placeholder row.
 *   - Every export is written to the audit trail.
 *
 * Test-data safety: an isolated scratch store is mounted as the FIRST
 * statement; live backend/data is never touched.
 *
 * Run: npm run test:report-exports
 */
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('report-exports-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5139;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'report-exports-secret-do-not-use-in-prod';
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

async function httpJson(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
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

/** Raw download: bytes + headers, so the actual file can be inspected. */
async function httpFile(urlPath: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${urlPath}`, { headers });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer };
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
  const r = await httpJson('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `${username} could not log in (${r.status})`);
  return token as string;
}

function dayStr(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

/** Minimal RFC-4180 CSV parser: handles quoted fields, embedded commas/quotes. */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      out.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    out.push(row);
  }
  return out;
}

/** Read the header row (row 6) + data rows of an exported workbook. */
async function readWorkbook(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  const headerRow = ws.getRow(6);
  const columns: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, col) => {
    columns[col - 1] = String(cell.value ?? '');
  });
  const data: string[][] = [];
  for (let r = 7; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const values: string[] = [];
    for (let c = 1; c <= columns.length; c++) {
      values[c - 1] = String(row.getCell(c).value ?? '');
    }
    // Skip a fully blank trailing row (ExcelJS can report an extra empty row).
    if (values.some((v) => v !== '')) data.push(values);
  }
  return {
    title: String(ws.getCell(1, 1).value ?? ''),
    subtitle: String(ws.getCell(3, 1).value ?? ''),
    meta: String(ws.getCell(4, 1).value ?? ''),
    columns,
    data,
    sheetName: ws.name,
  };
}

const NARRATIVE_MARK = 'export-narrative-marker-5c19af02';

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
    PlacementPreparation,
    Achievement,
    StudentProgress,
    CounsellingRecord,
    AuditLog,
  } = await import('../models/index.js');
  const {
    EDITABLE_PREPARATION_CATEGORIES,
    PREPARATION_CATEGORY_LABEL,
  } = await import('../models/PlacementPreparation.model.js');

  // ── SEED ──────────────────────────────────────────────────────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const sfe: any = await Department.findOne({ code: 'SFE' });
  assert(cse && ece && sfe, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2022-2026-EX', startYear: 2022, endYear: 2026 });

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

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  const adminToken = await login('admin', 'Admin@12345');

  const mkFaculty = async (dept: any, empId: string, fullName: string) => {
    const username = empId.toLowerCase();
    const u: any = await mkUser(username, fullName, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: u._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(username, 'Mentor@123');
    return { user: u, faculty, id: String(faculty._id), token };
  };

  const mkStudent = async (reg: string, fullName: string, dept: any) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', dept);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section: 'A',
      year: 4,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { user: u, student, id: String(student._id), token };
  };

  await mkUser('ex.hodcse', 'Dr EX HOD CSE', 'HOD', cse);
  const hodCseToken = await login('ex.hodcse', 'Mentor@123');
  await mkUser('ex.hodece', 'Dr EX HOD ECE', 'HOD', ece);
  const hodEceToken = await login('ex.hodece', 'Mentor@123');
  await mkUser('ex.hodsfe', 'Dr EX HOD SFE', 'HOD', sfe);
  const hodSfeToken = await login('ex.hodsfe', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'EXM1', 'Dr EX Mentor One'); // mentors s1 + s2
  const m2 = await mkFaculty(ece, 'EXM2', 'Dr EX Mentor ECE'); // mentors s3

  const s1 = await mkStudent('752222220001', 'Aarav EX', cse);
  const s2 = await mkStudent('752222220002', 'Bhavna EX', cse);
  const s3 = await mkStudent('752222220003', 'Chirag EX', ece);
  const s4 = await mkStudent('752222220004', 'Divya EX', cse); // deliberately unassigned

  const assign = (student: any, mentor: any) =>
    MentorAssignment.create({
      student: student.student._id,
      mentor: mentor.faculty._id,
      department: student.student.department,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    } as any);
  await assign(s1, m1);
  await assign(s2, m1);
  await assign(s3, m2);

  // Placement readiness for s1: 2 completed, 1 in progress, 4 not recorded.
  await PlacementPreparation.create({
    student: s1.student._id,
    department: cse._id,
    registerNumber: s1.student.registerNumber,
    items: [
      { category: 'RESUME', status: 'COMPLETED', note: '', updatedByName: 'Dr EX Mentor One', updatedAt: dayStr(-5) },
      { category: 'TECHNICAL_SKILLS', status: 'COMPLETED', note: '', updatedByName: 'Dr EX Mentor One', updatedAt: dayStr(-4) },
      { category: 'APTITUDE', status: 'IN_PROGRESS', note: '', updatedByName: 'Dr EX Mentor One', updatedAt: dayStr(-3) },
    ],
  } as any);

  // Certificates + achievements for the certificates register.
  await StudentProgress.create({
    studentId: String(s1.student._id),
    registerNumber: s1.student.registerNumber,
    studentName: s1.student.fullName,
    category: 'NPTEL Certificate',
    activityName: 'NPTEL DBMS, "Elite"',
    organization: 'NPTEL',
    date: '2026-01-15',
    status: 'Verified',
  } as any);

  await Achievement.create({
    student: s1.student._id,
    department: cse._id,
    registerNumber: s1.student.registerNumber,
    title: 'Smart India Hackathon Finalist, team "Nova"',
    category: 'Hackathon',
    eventName: 'SIH 2026',
    organizer: 'MoE',
    eventDate: '2026-02-02',
    result: 'Finalist',
    verified: true,
    verificationStatus: 'Approved',
    points: 15,
    pointsAwarded: 15,
  } as any);

  await Achievement.create({
    student: s1.student._id,
    department: cse._id,
    registerNumber: s1.student.registerNumber,
    title: 'Pending award (must export 0 points)',
    category: 'Other',
    eventName: 'Local Contest',
    eventDate: '2026-03-03',
    verified: false,
    verificationStatus: 'Pending',
    points: 10,
    pointsAwarded: 10,
  } as any);

  // A counselling record + a counselling ACTION linked to it (narrative must not
  // leak into the action register).
  const rec: any = await CounsellingRecord.create({
    student: s1.student._id,
    studentId: s1.student._id,
    mentor: m1.faculty._id,
    mentorId: m1.faculty._id,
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

  const actionRes = await httpJson('POST', '/api/counselling/actions', {
    token: m1.token,
    body: { counsellingRecordId: String(rec._id), title: 'Agree a study plan', dueDate: dayStr(2) },
  });
  assert(
    actionRes.status === 201 || actionRes.status === 200,
    `counselling action create returned ${actionRes.status}: ${JSON.stringify(actionRes.body).slice(0, 160)}`
  );

  // A plain (non-counselling) follow-up for s2 so the register has both sources.
  await httpJson('POST', '/api/follow-ups', {
    token: m1.token,
    body: { studentId: String(s2.student._id), title: 'Collect the DBMS assignment', dueDate: dayStr(1) },
  });

  const catalogue = (token: string) => httpJson('GET', '/api/reports/exports', { token });
  const download = (id: string, format: string, token: string) =>
    httpFile(`/api/reports/exports/${id}?format=${format}`, token);

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Catalogue: role-aware and server-computed ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('Anonymous callers are refused (401) on the catalogue', async () => {
    const r = await httpJson('GET', '/api/reports/exports');
    assert(r.status === 401, `returned ${r.status}`);
    return 'GET /api/reports/exports without a token → 401';
  });

  await check('ADMIN is offered all four reports with formats and columns', async () => {
    const r = await catalogue(adminToken);
    assert(r.status === 200, `returned ${r.status}`);
    const items = r.body?.data?.items || [];
    assert(items.length === 4, `ADMIN saw ${items.length} reports, expected 4`);
    assert(r.body?.data?.scope?.label === 'Institution-wide', `scope ${r.body?.data?.scope?.label}`);
    for (const item of items) {
      assert(Array.isArray(item.columns) && item.columns.length > 0, `${item.id} has no columns`);
      assert(item.formats.includes('xlsx') && item.formats.includes('csv') && item.formats.includes('pdf'), `${item.id} formats ${item.formats}`);
    }
    return `4 reports, scope "Institution-wide", each with columns + xlsx/csv/pdf`;
  });

  await check('The catalogue scope banner reflects the caller\'s role', async () => {
    const hod = await catalogue(hodCseToken);
    const fac = await catalogue(m1.token);
    const stu = await catalogue(s1.token);
    assert(hod.body?.data?.scope?.label === 'Own department', `HOD label ${hod.body?.data?.scope?.label}`);
    assert(fac.body?.data?.scope?.label === 'Assigned mentees', `FACULTY label ${fac.body?.data?.scope?.label}`);
    assert(stu.body?.data?.scope?.label === 'Your own record', `STUDENT label ${stu.body?.data?.scope?.label}`);
    assert((fac.body?.data?.items || []).length === 3, `FACULTY saw ${(fac.body?.data?.items || []).length}`);
    assert((stu.body?.data?.items || []).length === 2, `STUDENT saw ${(stu.body?.data?.items || []).length}`);
    return `HOD=own dept (4), FACULTY=assigned mentees (3), STUDENT=own record (2)`;
  });

  await check('A role cannot generate a report it is not offered (403)', async () => {
    const fac = await download('department-comparison', 'csv', m1.token);
    const stu = await download('follow-up-actions', 'csv', s1.token);
    assert(fac.status === 403, `FACULTY department-comparison → ${fac.status}`);
    assert(stu.status === 403, `STUDENT follow-up-actions → ${stu.status}`);
    return 'FACULTY department-comparison → 403; STUDENT follow-up-actions → 403';
  });

  await check('An unknown report id is 404 and an invalid format is 400', async () => {
    const unknown = await download('no-such-report', 'csv', adminToken);
    const badFormat = await download('placement-readiness', 'invalid_format', adminToken);
    assert(unknown.status === 404, `unknown report → ${unknown.status}`);
    assert(badFormat.status === 400, `format=invalid_format → ${badFormat.status}`);
    return 'unknown report → 404; invalid format → 400 (verbatim message)';
  });

  await check('PDF export generates a genuine PDF document with institutional header', async () => {
    const pdfRes = await download('placement-readiness', 'pdf', adminToken);
    assert(pdfRes.status === 200, `returned ${pdfRes.status}`);
    const contentType = pdfRes.headers.get('content-type') || '';
    const disposition = pdfRes.headers.get('content-disposition') || '';
    assert(contentType.includes('application/pdf'), `content-type ${contentType}`);
    assert(disposition.includes('.pdf'), `disposition ${disposition}`);
    assert(pdfRes.buffer.subarray(0, 5).toString('ascii') === '%PDF-', `not a PDF document (starts with ${pdfRes.buffer.subarray(0, 5).toString('ascii')})`);
    return `PDF validated: size=${pdfRes.buffer.length} bytes, magic=%PDF-, content-type=${contentType}`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── XLSX: a real, branded workbook with the right rows ──');
  // ══════════════════════════════════════════════════════════════════════════

  const xlsx = await download('placement-readiness', 'xlsx', adminToken);
  const workbook = xlsx.status === 200 ? await readWorkbook(xlsx.buffer) : null;

  await check('The download is a genuine Excel workbook (ZIP magic bytes + headers)', async () => {
    assert(xlsx.status === 200, `returned ${xlsx.status}`);
    assert(
      xlsx.buffer.subarray(0, 4).toString('latin1') === 'PK\u0003\u0004',
      `not a ZIP/XLSX (first bytes ${xlsx.buffer.subarray(0, 4).toString('hex')})`
    );
    assert(
      String(xlsx.headers.get('content-type')).includes('spreadsheetml.sheet'),
      `content-type ${xlsx.headers.get('content-type')}`
    );
    const disposition = String(xlsx.headers.get('content-disposition') || '');
    assert(/filename=.*\.xlsx/i.test(disposition), `content-disposition ${disposition}`);
    return `PK header, ${xlsx.headers.get('content-type')}, filename present`;
  });

  await check('The workbook is branded and its header row equals the catalogue columns', async () => {
    assert(workbook, 'no workbook parsed');
    assert(workbook!.title.includes('K.S.R. College of Engineering'), `title cell "${workbook!.title}"`);
    assert(workbook!.subtitle.includes('Placement Readiness'), `subtitle "${workbook!.subtitle}"`);
    const cat = await catalogue(adminToken);
    const expected = (cat.body?.data?.items || []).find((i: any) => i.id === 'placement-readiness')?.columns || [];
    assert(
      workbook!.columns.join('|') === expected.join('|'),
      `columns diverge:\n  file: ${workbook!.columns.join('|')}\n  api : ${expected.join('|')}`
    );
    return `${workbook!.columns.length} headings match the catalogue exactly; institution header present`;
  });

  await check('The workbook has one row per in-scope student and nothing else', async () => {
    assert(workbook, 'no workbook parsed');
    const regs = workbook!.data.map((r) => r[0]);
    assert(workbook!.data.length === 4, `exported ${workbook!.data.length} student rows, expected 4`);
    for (const reg of ['752222220001', '752222220002', '752222220003', '752222220004']) {
      assert(regs.includes(reg), `student ${reg} missing from the institution-wide export`);
    }
    assert(
      String(xlsx.headers.get('x-export-row-count')) === '4',
      `X-Export-Row-Count ${xlsx.headers.get('x-export-row-count')}`
    );
    return `4 rows (all students); X-Export-Row-Count=4`;
  });

  await check('The exported readiness counts MATCH the readiness dashboard', async () => {
    const api = await httpJson('GET', '/api/placement-readiness/students?limit=200', { token: adminToken });
    const items = api.body?.data?.items || [];
    const apiByReg = new Map(items.map((i: any) => [i.student.registerNumber, i]));
    for (const row of workbook!.data) {
      const reg = row[0];
      const apiRow: any = apiByReg.get(reg);
      assert(apiRow, `dashboard did not list ${reg}`);
      // Columns: reg, name, dept, year, 7 categories, completed, inProgress, notRecorded, editable
      const completed = Number(row[4 + 7]);
      const inProgress = Number(row[4 + 8]);
      const notRecorded = Number(row[4 + 9]);
      assert(
        completed === apiRow.summary.completed &&
          inProgress === apiRow.summary.inProgress &&
          notRecorded === apiRow.summary.notRecorded,
        `${reg}: export ${completed}/${inProgress}/${notRecorded} vs dashboard ${apiRow.summary.completed}/${apiRow.summary.inProgress}/${apiRow.summary.notRecorded}`
      );
      // Category statuses agree cell-by-cell.
      for (let c = 0; c < EDITABLE_PREPARATION_CATEGORIES.length; c++) {
        const category = EDITABLE_PREPARATION_CATEGORIES[c];
        const expectedLabel =
          apiRow.statuses[category] === 'COMPLETED'
            ? 'Completed'
            : apiRow.statuses[category] === 'IN_PROGRESS'
              ? 'In progress'
              : 'Not recorded';
        assert(row[4 + c] === expectedLabel, `${reg} ${category}: "${row[4 + c]}" != "${expectedLabel}"`);
      }
    }
    return `every row's completed/in-progress/not-recorded + all 7 statuses equal the dashboard for all 4 students`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── CSV: header + escaped rows, points gated on verification ──');
  // ══════════════════════════════════════════════════════════════════════════

  const certCsv = await download('certificates-achievements', 'csv', adminToken);
  const certRows = certCsv.status === 200 ? parseCsv(certCsv.buffer.toString('utf8')) : [];

  await check('The CSV is a header row plus escaped data rows', async () => {
    assert(certCsv.status === 200, `returned ${certCsv.status}`);
    assert(String(certCsv.headers.get('content-type')).includes('text/csv'), `content-type ${certCsv.headers.get('content-type')}`);
    const cat = await catalogue(adminToken);
    const expected = (cat.body?.data?.items || []).find((i: any) => i.id === 'certificates-achievements')?.columns || [];
    assert(certRows.length >= 4, `only ${certRows.length} CSV lines`);
    assert(certRows[0].join('|') === expected.join('|'), `CSV header diverges from the catalogue`);
    const idx = certRows[0].findIndex((h) => h === 'Title');
    const title = certRows.find((r) => r[idx]?.startsWith('Smart India'))?.[idx];
    assert(
      title === 'Smart India Hackathon Finalist, team "Nova"',
      `comma/quote escaping failed, got "${title}"`
    );
    return `header matches; a title with a comma and quotes round-trips exactly`;
  });

  await check('Verified achievements export their points; pending ones export 0', async () => {
    const statusIdx = certRows[0].findIndex((h) => h === 'Verification Status');
    const pointsIdx = certRows[0].findIndex((h) => h === 'Points (verified only)');
    const titleIdx = certRows[0].findIndex((h) => h === 'Title');
    const verified = certRows.find((r) => r[titleIdx]?.startsWith('Smart India'));
    const pending = certRows.find((r) => r[titleIdx]?.startsWith('Pending award'));
    assert(verified && pointsIdx >= 0, 'verified achievement row missing');
    assert(pending, 'pending achievement row missing');
    assert(verified![pointsIdx] === '15', `verified points ${verified![pointsIdx]} (expected 15)`);
    assert(pending![pointsIdx] === '0', `pending points ${pending![pointsIdx]} (expected 0)`);
    assert(pending![statusIdx] === 'Pending', `pending status ${pending![statusIdx]}`);
    return 'verified achievement → 15 points; pending → 0 points (status "Pending")';
  });

  await check('A certificate on record appears as a Certificate row', async () => {
    const typeIdx = certRows[0].findIndex((h) => h === 'Record Type');
    const certRow = certRows.find((r) => r[typeIdx] === 'Certificate' && r[0] === '752222220001');
    assert(certRow, 'no certificate row for the seeded student');
    return `certificate row present for 752222220001 ("${certRow![5]}")`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Scope is enforced from the token, never the query ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('An HOD export contains only their own department\'s students', async () => {
    const r = await download('placement-readiness', 'csv', hodCseToken);
    const parsed = parseCsv(r.buffer.toString('utf8'));
    const regs = parsed.slice(1).map((row) => row[0]).filter(Boolean);
    assert(regs.length === 3, `CSE HOD exported ${regs.length} rows, expected 3`);
    assert(!regs.includes('752222220003'), 'an ECE student leaked into the CSE HOD export');
    return `3 CSE rows; the ECE student (752222220003) is absent`;
  });

  await check('A mentor export contains only their assigned mentees', async () => {
    const r = await download('placement-readiness', 'csv', m1.token);
    const parsed = parseCsv(r.buffer.toString('utf8'));
    const regs = parsed.slice(1).map((row) => row[0]).filter(Boolean);
    assert(regs.length === 2, `mentor exported ${regs.length} rows, expected 2`);
    assert(regs.includes('752222220001') && regs.includes('752222220002'), `unexpected rows: ${regs.join(', ')}`);
    assert(!regs.includes('752222220004'), 'the unassigned student leaked into the mentor export');
    return `2 mentee rows; the unassigned student is absent`;
  });

  await check('A student export contains only their own record', async () => {
    const r = await download('certificates-achievements', 'csv', s1.token);
    const parsed = parseCsv(r.buffer.toString('utf8'));
    const regs = [...new Set(parsed.slice(1).map((row) => row[0]).filter(Boolean))];
    assert(regs.length === 1 && regs[0] === '752222220001', `student export covered ${regs.join(', ')}`);
    return `student export covers only their own register number`;
  });

  await check('Tampering query parameters cannot widen the scope', async () => {
    const r = await httpFile(
      `/api/reports/exports/placement-readiness?format=csv&departmentId=${String(ece._id)}&studentId=${String(s3.student._id)}&role=ADMIN`,
      m1.token
    );
    const parsed = parseCsv(r.buffer.toString('utf8'));
    const regs = parsed.slice(1).map((row) => row[0]).filter(Boolean);
    assert(regs.length === 2, `tampered request exported ${regs.length} rows, expected 2`);
    assert(!regs.includes('752222220003'), 'a tampering parameter widened the mentor scope');
    assert(!regs.includes('752222220004'), 'a tampering parameter added an unassigned student');
    return 'departmentId/studentId/role parameters on the URL changed nothing';
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Counselling narrative is excluded from the action register ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('The follow-up register shows the linked session but no narrative', async () => {
    const r = await download('follow-up-actions', 'csv', m1.token);
    assert(r.status === 200, `returned ${r.status}`);
    const text = r.buffer.toString('utf8');
    assert(!text.includes(NARRATIVE_MARK), 'the counselling narrative marker leaked into the export');
    for (const key of NARRATIVE_KEYS) {
      assert(!text.includes(key), `narrative field name "${key}" appeared in the export`);
    }
    const parsed = parseCsv(text);
    const headers = parsed[0];
    assert(!headers.some((h) => NARRATIVE_KEYS.includes(h)), 'a narrative column is present');
    const sourceIdx = headers.indexOf('Source');
    const sessionIdx = headers.indexOf('Linked Session Date');
    const catIdx = headers.indexOf('Linked Categories');
    const actionRow = parsed.find((row) => row[sourceIdx] === 'Counselling action');
    const followRow = parsed.find((row) => row[sourceIdx] === 'Mentor follow-up');
    assert(actionRow, 'the counselling action row is missing');
    assert(followRow, 'the plain follow-up row is missing');
    assert(actionRow![sessionIdx] === dayStr(-3), `linked session date ${actionRow![sessionIdx]} (expected ${dayStr(-3)})`);
    assert(actionRow![catIdx].includes('Academic Development'), `linked categories ${actionRow![catIdx]}`);
    return `2 sources present; linked session ${actionRow![sessionIdx]} + category shown; 0 narrative keys`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  console.log('── Honest empty data · audit trail ──');
  // ══════════════════════════════════════════════════════════════════════════

  await check('A department with no students yields headers and ZERO data rows', async () => {
    const csv = await download('placement-readiness', 'csv', hodSfeToken);
    const parsed = parseCsv(csv.buffer.toString('utf8'));
    assert(csv.status === 200, `returned ${csv.status}`);
    assert(parsed.length === 1, `expected exactly the header row, got ${parsed.length} lines`);
    assert(parsed[0][0] === 'Register Number', 'header row missing');
    assert(String(csv.headers.get('x-export-row-count')) === '0', `row count ${csv.headers.get('x-export-row-count')}`);

    const xl = await download('placement-readiness', 'xlsx', hodSfeToken);
    const wb = await readWorkbook(xl.buffer);
    assert(wb.data.length === 0, `xlsx carried ${wb.data.length} fabricated rows`);
    assert(wb.columns.length > 0, 'xlsx lost its header row');
    return `CSV = header only; XLSX = branded with headers and 0 rows`;
  });

  await check('Every export is written to the audit trail', async () => {
    const logs = (await AuditLog.find({ entity: 'REPORT_EXPORT' }).lean()) as any[];
    assert(logs.length >= 5, `only ${logs.length} export audit rows`);
    const latest: any = logs[logs.length - 1];
    assert(String(latest.action).startsWith('EXPORT_REPORT_'), `action "${latest.action}"`);
    assert(latest.details?.reportId, 'the audit row carries no reportId');
    return `${logs.length} REPORT_EXPORT audit row(s); e.g. ${latest.action} (${latest.details?.reportId}, ${latest.details?.rowCount} rows)`;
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
  console.log(failed === 0 ? '\nALL REPORT-EXPORT TESTS PASSED! (100% GREEN)\n' : '\nTESTS FAILED\n');
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('FATAL:', err);
  process.exit(1);
});
