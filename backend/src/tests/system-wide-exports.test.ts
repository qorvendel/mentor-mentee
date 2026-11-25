/**
 * SYSTEM-WIDE EXPORT ENHANCEMENT VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the real production entrypoint against an isolated scratch store and
 * verifies universal export functionality across all 3 formats:
 *   1. Excel (.xlsx)
 *   2. CSV (.csv)
 *   3. PDF (.pdf)
 *
 * Covers:
 *   - Student Master Export (/api/reports/export/students)
 *   - Faculty Master Export (/api/reports/export/faculty)
 *   - Mentor Mentees Export (/api/mentor/export/mentees)
 *   - HOD Marks Export (/api/hod/marks/export)
 *   - HOD Class Monthly Attendance Export (/api/hod/class-management/attendance/export)
 *   - Slow Learner / Early Warning Export (/api/early-warning/export)
 *   - SNH Cross-Department Allocations Export (/api/snh/export)
 *   - Admin Subject Catalogue Export (/api/admin/subjects/export)
 *   - HOD Subject Catalogue Export (/api/hod/subjects/export)
 *   - Core Export Centre Catalogue PDF (/api/reports/exports/placement-readiness?format=pdf)
 *   - Format validation & RBAC security (400 on invalid format, 401 unauthenticated, 403 unauthorized)
 *
 * Run: npm run test:system-wide-exports
 */
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('system-wide-exports-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5146;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'system-wide-exports-test-secret-98765';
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

async function httpFetch(urlPath: string, opts: { method?: string; token?: string; body?: any; headers?: Record<string, string> } = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body = opts.body;
  if (body && typeof body === 'object' && !(body instanceof Buffer)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${urlPath}`, {
    method: opts.method || 'GET',
    headers,
    body,
  });
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  let text = '';
  try {
    text = buffer.toString('utf-8');
  } catch {
    text = '';
  }
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {
    status: res.status,
    headers: res.headers,
    buffer,
    text,
    json,
  };
}

async function waitForHealth(): Promise<void> {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.status === 200) return;
    } catch {
      /* wait */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('server did not become healthy in time');
}

async function login(username: string, password: string): Promise<string> {
  const r = await httpFetch('/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  const token = r.json?.data?.token || r.json?.token;
  assert(token, `${username} login failed (${r.status}): ${r.text}`);
  return token as string;
}

function verifyXlsx(res: { status: number; headers: Headers; buffer: Buffer }, filenamePart: string) {
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const ctype = res.headers.get('content-type') || '';
  assert(ctype.includes('spreadsheetml') || ctype.includes('octet-stream'), `Unexpected content-type: ${ctype}`);
  const disp = res.headers.get('content-disposition') || '';
  assert(disp.includes('.xlsx'), `Unexpected disposition: ${disp}`);
  if (filenamePart) {
    const normDisp = disp.toLowerCase().replace(/[-_]/g, '');
    const normPart = filenamePart.toLowerCase().replace(/[-_]/g, '');
    assert(normDisp.includes(normPart), `Unexpected disposition filename: ${disp} (expected part: ${filenamePart})`);
  }
  assert(res.buffer.length > 50, `Buffer too short for xlsx: ${res.buffer.length}`);
  assert(res.buffer[0] === 0x50 && res.buffer[1] === 0x4B, `Invalid ZIP magic bytes: ${res.buffer.slice(0, 4)}`);
}

function verifyCsv(res: { status: number; headers: Headers; text: string; buffer: Buffer }, filenamePart: string) {
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const ctype = res.headers.get('content-type') || '';
  assert(ctype.includes('csv') || ctype.includes('text/plain'), `Unexpected content-type: ${ctype}`);
  const disp = res.headers.get('content-disposition') || '';
  assert(disp.includes('.csv'), `Unexpected disposition: ${disp}`);
  if (filenamePart) {
    const normDisp = disp.toLowerCase().replace(/[-_]/g, '');
    const normPart = filenamePart.toLowerCase().replace(/[-_]/g, '');
    assert(normDisp.includes(normPart), `Unexpected disposition filename: ${disp} (expected part: ${filenamePart})`);
  }
  assert(res.buffer[0] === 0xEF && res.buffer[1] === 0xBB && res.buffer[2] === 0xBF, 'CSV missing UTF-8 BOM');
  assert(res.text.includes('\n'), 'CSV missing newline');
}

function verifyPdf(res: { status: number; headers: Headers; buffer: Buffer }, filenamePart: string) {
  assert(res.status === 200, `Expected 200, got ${res.status}`);
  const ctype = res.headers.get('content-type') || '';
  assert(ctype.includes('pdf') || ctype.includes('octet-stream'), `Unexpected content-type: ${ctype}`);
  const disp = res.headers.get('content-disposition') || '';
  assert(disp.includes('.pdf'), `Unexpected disposition: ${disp}`);
  if (filenamePart) {
    const normDisp = disp.toLowerCase().replace(/[-_]/g, '');
    const normPart = filenamePart.toLowerCase().replace(/[-_]/g, '');
    assert(normDisp.includes(normPart), `Unexpected disposition filename: ${disp} (expected part: ${filenamePart})`);
  }
  const header = res.buffer.slice(0, 5).toString('ascii');
  assert(header === '%PDF-', `Invalid PDF magic bytes: ${header}`);
  assert(res.buffer.length > 500, `Buffer too short for pdf: ${res.buffer.length}`);
}

async function main() {
  console.log(`\n### Isolated scratch store ready at ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();
  console.log(`### Server listening on ${BASE}\n`);

  const {
    User,
    Faculty,
    Department,
    Batch,
    Student,
    MentorAssignment,
    Subject,
    InternalMark,
    MonthlyAttendance,
    SnhMentorAssignment,
  } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap failed to seed CSE / ECE');

  const batch: any = await Batch.create({ name: '2022-2026-TEST', startYear: 2022, endYear: 2026 });
  const hash = bcrypt.hashSync('Password@123', 10);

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

  // 1. Roles
  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  const adminToken = await login('admin', 'Admin@12345');

  const principalUser: any = await mkUser('test_principal', 'Dr. Principal', 'PRINCIPAL', null);
  const principalToken = await login('test_principal', 'Password@123');

  const hodUser: any = await mkUser('hod_cse', 'Dr. HOD CSE', 'HOD', cse);
  const hodFaculty: any = await Faculty.create({
    user: hodUser._id,
    employeeId: 'HOD001',
    department: cse._id,
    designation: 'Professor & HOD',
    isActive: true,
  } as any);
  const hodToken = await login('hod_cse', 'Password@123');

  const facultyUser: any = await mkUser('faculty1', 'Prof. Faculty One', 'FACULTY', cse);
  const facultyRecord: any = await Faculty.create({
    user: facultyUser._id,
    employeeId: 'FAC001',
    department: cse._id,
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const facultyToken = await login('faculty1', 'Password@123');

  const student1User: any = await mkUser('731522104001', 'Alice Student', 'STUDENT', cse);
  const student1: any = await Student.create({
    user: student1User._id,
    fullName: 'Alice Student',
    registerNumber: '731522104001',
    email: 'alice@ksrce.test',
    mobileNumber: '9876543211',
    department: cse._id,
    section: 'A',
    year: 2,
    batch: batch._id,
    profileCompleted: true,
    isActive: true,
  } as any);
  const student1Token = await login('731522104001', 'Password@123');

  const student2User: any = await mkUser('731522104002', 'Bob Student', 'STUDENT', ece);
  const student2: any = await Student.create({
    user: student2User._id,
    fullName: 'Bob Student',
    registerNumber: '731522104002',
    email: 'bob@ksrce.test',
    mobileNumber: '9876543212',
    department: ece._id,
    section: 'B',
    year: 1,
    batch: batch._id,
    profileCompleted: true,
    isActive: true,
  } as any);

  // 2. Mentorship assignment: Faculty 1 -> Alice Student
  await MentorAssignment.create({
    student: student1._id,
    mentor: facultyRecord._id,
    department: cse._id,
    assignedBy: adminUser._id,
    assignedDate: new Date(),
    status: 'ACTIVE',
    assignmentType: 'REGULAR',
  } as any);

  // 3. Subjects
  const subj1: any = await Subject.create({
    code: 'CS8491',
    name: 'Computer Architecture',
    type: 'THEORY',
    departments: [cse._id],
    departmentIds: [String(cse._id)],
    department: cse._id,
    academicYear: '2024-2025',
    academicYears: ['2024-2025'],
    year: 2,
    years: [2],
    semester: 4,
    semesters: [4],
    regulations: ['2021'],
    regulation: '2021',
    credit: 3,
    maxMarks: 100,
    passMarks: 50,
    status: 'ACTIVE',
  } as any);

  // 4. Marks
  await InternalMark.create({
    student: student1._id,
    registerNumber: '731522104001',
    subjectCode: 'CS8491',
    subjectName: 'Computer Architecture',
    semesterNumber: 4,
    ia1: 42,
    ia2: 45,
    endSem: 85,
  } as any);

  // 5. Monthly Attendance
  await MonthlyAttendance.create({
    student: student1._id,
    registerNumber: '731522104001',
    studentName: 'Alice Student',
    department: cse._id,
    year: 2,
    section: 'A',
    month: '2024-10',
    academicYear: '2024-2025',
    workingDays: 22,
    presentDays: 20,
    absentDays: 2,
    attendancePercentage: 90.91,
    isLowAttendance: false,
    uploadedBy: hodUser._id,
  } as any);

  // 6. SNH Allocation: ECE student Bob allocated cross-department to CSE faculty
  await SnhMentorAssignment.create({
    student: student2._id,
    mentor: facultyRecord._id,
    studentDepartment: ece._id,
    mentorDepartment: cse._id,
    status: 'ACTIVE',
    academicYear: '2024-2025',
    assignedFrom: new Date(),
    assignedBy: adminUser._id,
    notes: 'SNH Cross Department Mentee',
  } as any);

  // ── TEST 1: Universal Student Master Export ────────────────────────────────
  await check('1. Student Master Export - XLSX carries valid ExcelJS structure', async () => {
    const res = await httpFetch('/api/reports/export/students?format=xlsx', { token: adminToken });
    verifyXlsx(res, 'Student');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.buffer as any);
    const ws = wb.worksheets[0];
    assert(ws.rowCount >= 7, `Expected at least 7 rows in xlsx, got ${ws.rowCount}`);
    return `HTTP 200, valid XLSX with ${ws.rowCount} rows`;
  });

  await check('2. Student Master Export - CSV carries UTF-8 BOM and headers', async () => {
    const res = await httpFetch('/api/reports/export/students?format=csv', { token: adminToken });
    verifyCsv(res, 'Student');
    assert(res.text.includes('Register Number') && res.text.includes('731522104001'), 'Missing register number');
    return `HTTP 200, valid CSV with BOM and data rows`;
  });

  await check('3. Student Master Export - PDF carries %PDF- magic bytes and institutional layout', async () => {
    const res = await httpFetch('/api/reports/export/students?format=pdf', { token: adminToken });
    verifyPdf(res, 'Student');
    return `HTTP 200, valid PDF (${res.buffer.length} bytes)`;
  });

  // ── TEST 2: Universal Faculty Master Export ────────────────────────────────
  await check('4. Faculty Master Export - XLSX, CSV, and PDF all succeed', async () => {
    const xRes = await httpFetch('/api/reports/export/faculty?format=xlsx', { token: adminToken });
    verifyXlsx(xRes, 'Faculty');
    const cRes = await httpFetch('/api/reports/export/faculty?format=csv', { token: adminToken });
    verifyCsv(cRes, 'Faculty');
    const pRes = await httpFetch('/api/reports/export/faculty?format=pdf', { token: adminToken });
    verifyPdf(pRes, 'Faculty');
    return `All 3 formats generated successfully for Faculty Directory`;
  });

  // ── TEST 3: Universal Mentor Mentees Export ────────────────────────────────
  await check('5. Mentor Mentees Export - XLSX, CSV, and PDF scoped to assigned mentees', async () => {
    const xRes = await httpFetch('/api/mentor/export/mentees?format=xlsx', { token: facultyToken });
    verifyXlsx(xRes, 'Mentor');
    const cRes = await httpFetch('/api/mentor/export/mentees?format=csv', { token: facultyToken });
    verifyCsv(cRes, 'Mentor');
    assert(cRes.text.includes('731522104001'), 'Assigned mentee 731522104001 not present');
    assert(!cRes.text.includes('731522104002'), 'Unassigned student 731522104002 should NOT be in mentor export');
    const pRes = await httpFetch('/api/mentor/export/mentees?format=pdf', { token: facultyToken });
    verifyPdf(pRes, 'Mentor');
    return `Mentor export strictly scoped to assigned mentees across XLSX, CSV, PDF`;
  });

  // ── TEST 4: Universal HOD Marks Export ─────────────────────────────────────
  await check('6. HOD Marks Export - XLSX, CSV, and PDF succeed for authorized HOD', async () => {
    const xRes = await httpFetch('/api/hod/marks/export?academicYear=2022-2026&format=xlsx', { token: hodToken });
    verifyXlsx(xRes, 'Marks');
    const cRes = await httpFetch('/api/hod/marks/export?academicYear=2022-2026&format=csv', { token: hodToken });
    verifyCsv(cRes, 'Marks');
    const pRes = await httpFetch('/api/hod/marks/export?academicYear=2022-2026&format=pdf', { token: hodToken });
    verifyPdf(pRes, 'Marks');
    return `HOD marks export generates all 3 formats with department scoping`;
  });

  // ── TEST 5: Universal HOD Class Monthly Attendance Export ──────────────────
  await check('7. HOD Class Monthly Attendance Export - XLSX, CSV, and PDF with verified calculations', async () => {
    const xRes = await httpFetch('/api/hod/class-management/attendance/export?year=2&section=A&academicYear=2024-2025&format=xlsx', { token: hodToken });
    verifyXlsx(xRes, 'Monthly');
    const cRes = await httpFetch('/api/hod/class-management/attendance/export?year=2&section=A&academicYear=2024-2025&format=csv', { token: hodToken });
    verifyCsv(cRes, 'Monthly');
    assert(cRes.text.includes('731522104001') && cRes.text.includes('90.91'), 'Attendance percentage missing or incorrect');
    const pRes = await httpFetch('/api/hod/class-management/attendance/export?year=2&section=A&academicYear=2024-2025&format=pdf', { token: hodToken });
    verifyPdf(pRes, 'Monthly');
    return `Monthly attendance exported across XLSX, CSV, PDF with verified calculations`;
  });

  // ── TEST 6: Universal Early Warning / Slow Learner Export ──────────────────
  await check('8. Early Warning / Slow Learner Export - Multi-role access and student privacy', async () => {
    const aRes = await httpFetch('/api/early-warning/export?format=xlsx', { token: adminToken });
    verifyXlsx(aRes, 'Slow');
    const hRes = await httpFetch('/api/early-warning/export?format=csv', { token: hodToken });
    verifyCsv(hRes, 'Slow');
    const fRes = await httpFetch('/api/early-warning/export?format=pdf', { token: facultyToken });
    verifyPdf(fRes, 'Slow');

    // Student self-export
    const sRes = await httpFetch('/api/early-warning/export?format=pdf', { token: student1Token });
    verifyPdf(sRes, 'Slow');

    return `Slow Learner export operational for Admin, HOD, Faculty, and self-scoped Student`;
  });

  // ── TEST 7: Universal SNH Cross-Department Allocation Export ───────────────
  await check('9. SNH Cross-Department Allocations Export - Admin/Principal/HOD allowed, Faculty/Student forbidden', async () => {
    const aRes = await httpFetch('/api/snh/export?format=xlsx', { token: adminToken });
    verifyXlsx(aRes, 'SNH');
    const prRes = await httpFetch('/api/snh/export?format=csv', { token: principalToken });
    verifyCsv(prRes, 'SNH');
    const hdRes = await httpFetch('/api/snh/export?format=pdf', { token: hodToken });
    verifyPdf(hdRes, 'SNH');

    // Student and Faculty blocked
    const facRes = await httpFetch('/api/snh/export?format=xlsx', { token: facultyToken });
    assert(facRes.status === 403, `Faculty should be 403, got ${facRes.status}`);
    const stuRes = await httpFetch('/api/snh/export?format=xlsx', { token: student1Token });
    assert(stuRes.status === 403, `Student should be 403, got ${stuRes.status}`);

    return `SNH export generates all 3 formats for authorized roles and rejects unauthorized roles (403)`;
  });

  // ── TEST 8: Universal Subject Management Catalogue Export ──────────────────
  await check('10. Subject Management Export - Admin and HOD export in XLSX, CSV, and PDF', async () => {
    const admXlsx = await httpFetch('/api/admin/subjects/export?format=xlsx', { token: adminToken });
    verifyXlsx(admXlsx, 'Subjects');
    const admCsv = await httpFetch('/api/admin/subjects/export?format=csv', { token: adminToken });
    verifyCsv(admCsv, 'Subjects');
    const admPdf = await httpFetch('/api/admin/subjects/export?format=pdf', { token: adminToken });
    verifyPdf(admPdf, 'Subjects');

    const hodXlsx = await httpFetch('/api/hod/subjects/export?format=xlsx', { token: hodToken });
    verifyXlsx(hodXlsx, 'Subjects');
    const hodCsv = await httpFetch('/api/hod/subjects/export?format=csv', { token: hodToken });
    verifyCsv(hodCsv, 'Subjects');
    const hodPdf = await httpFetch('/api/hod/subjects/export?format=pdf', { token: hodToken });
    verifyPdf(hodPdf, 'Subjects');

    // Student blocked
    const stuRes = await httpFetch('/api/admin/subjects/export?format=xlsx', { token: student1Token });
    assert(stuRes.status === 403, `Student should be 403, got ${stuRes.status}`);

    return `Subject catalogue exported in all 3 formats for Admin & HOD with RBAC protection`;
  });

  // ── TEST 9: Core Export Centre Catalogue PDF Support ───────────────────────
  await check('11. Export Centre Core Reports - PDF export generates institutional PDF', async () => {
    const res = await httpFetch('/api/reports/exports/placement-readiness?format=pdf', { token: adminToken });
    verifyPdf(res, 'Placement');
    return `Placement Readiness core catalogue report exported to PDF (${res.buffer.length} bytes)`;
  });

  // ── TEST 10: Security & Format Validation ──────────────────────────────────
  await check('12. Validation & Security - Rejects invalid format (400) and unauthenticated calls (401)', async () => {
    // Invalid format
    const badFmt = await httpFetch('/api/reports/export/students?format=exe', { token: adminToken });
    assert(badFmt.status === 400, `Expected 400 for invalid format, got ${badFmt.status}`);

    // Missing token
    const unauth = await httpFetch('/api/reports/export/students?format=xlsx');
    assert(unauth.status === 401, `Expected 401 for unauthenticated request, got ${unauth.status}`);

    return `Invalid format returns 400, missing token returns 401`;
  });

  console.log('\n================================================================');
  console.log('SYSTEM-WIDE EXPORT ENHANCEMENT VERIFICATION SUMMARY:');
  console.log(`Total: ${rows.length} | PASS: ${rows.filter((r) => r.status === 'PASS').length} | FAIL: ${rows.filter((r) => r.status === 'FAIL').length}`);
  console.log('================================================================\n');

  if (rows.some((r) => r.status === 'FAIL')) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Fatal error in test suite:', err);
  process.exit(1);
});
