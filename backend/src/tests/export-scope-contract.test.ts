/**
 * Regression for the legacy mentee-export contract after department/year scoping.
 *
 * Scope filters must narrow WHICH rows are exported, never CHANGE the columns of
 * the legacy XLSX/CSV files. Boots the real entrypoint against a temporary JSON
 * store so the assertions cover Express -> controller -> export service -> file.
 */
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('export-scope-contract');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5152;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_FIXTURE_ONLY_EXPORT_SCOPE_NOT_A_REAL_SECRET';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'TEST_FIXTURE_ONLY_EXPORT_SCOPE_ADMIN_LOGIN';
process.env.ADMIN_DEPT = 'CSE';

const BASE = `http://127.0.0.1:${PORT}`;
const failures: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (error: any) {
    failures.push(`${name}: ${error?.message || String(error)}`);
    console.log(`  [FAIL] ${name}\n         ${error?.message || String(error)}`);
  }
}

async function http(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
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
  return { status: res.status, body: parsed, headers: res.headers };
}

async function httpBuffer(urlPath: string, token: string) {
  const res = await fetch(`${BASE}${urlPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buffer, contentType: res.headers.get('content-type') || '' };
}

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(res.status === 200, `login ${username} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${username} returned no token`);
  return token;
}

async function main() {
  await import('../index.js');
  await waitForHealth();

  const models: any = await import('../models/index.js');
  const scope: any = await import('../utils/recordScope.util.js');

  const hash = bcrypt.hashSync('TEST_FIXTURE_ONLY_EXPORT_SCOPE_USER_LOGIN', 10);
  const adminToken = await login('admin', 'TEST_FIXTURE_ONLY_EXPORT_SCOPE_ADMIN_LOGIN');
  const cse: any = await models.Department.findOne({ code: 'CSE' });
  const ece: any = await models.Department.findOne({ code: 'ECE' });
  const batch: any = await models.Batch.findOne();
  assert(cse && ece && batch, 'bootstrap reference data is missing');

  const mentorUser: any = await models.User.create({
    username: 'export.mentor',
    passwordHash: hash,
    role: 'FACULTY',
    email: 'export.mentor@ksrce.test',
    fullName: 'Export Mentor',
    department: cse._id,
    isActive: true,
  });
  const mentor: any = await models.Faculty.create({
    user: mentorUser._id,
    employeeId: 'EXPORTFAC001',
    department: cse._id,
    designation: 'Assistant Professor',
    cabinLocation: 'C-1',
    isActive: true,
    ...scope.scopeFieldsForWrite(cse, '2026-2027'),
  } as any);

  async function makeStudent(reg: string, dept: any) {
    const user: any = await models.User.create({
      username: reg.toLowerCase(),
      passwordHash: hash,
      role: 'STUDENT',
      email: `${reg.toLowerCase()}@ksrce.test`,
      fullName: reg,
      department: dept._id,
      isActive: true,
    });
    const student: any = await models.Student.create({
      user: user._id,
      registerNumber: reg,
      fullName: reg,
      department: dept._id,
      batch: batch._id,
      residentialType: 'DAY_SCHOLAR',
      parent: {},
      siblings: [],
      school: {},
      profileCompleted: false,
      isActive: true,
      ...scope.scopeFieldsForWrite(dept, '2026-2027'),
    } as any);
    await models.MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: dept._id,
      assignedBy: (await models.User.findOne({ role: 'ADMIN' }))._id,
      assignedFrom: new Date('2026-07-01').toISOString(),
      status: 'ACTIVE',
      changeReason: 'Export contract regression',
      ...scope.scopeFieldsForWrite(dept, '2026-2027'),
    } as any);
    return student;
  }

  const cseStudent: any = await makeStudent('EXPCSE001', cse);
  const eceStudent: any = await makeStudent('EXPECE001', ece);
  const expectedLegacyHeaders = [
    'S.NO',
    'MENTOR NAME',
    'S.NO',
    'REG NUMBER',
    'STUDENT NAME (MENTEE)',
    'EMAIL',
    'DEPARTMENT',
    'CLASS & SECTION',
    'CGPA',
    'SGPA',
    'ARREAR STATUS',
    'NPTEL COMPLETED',
    'GLOBAL CERTIFICATION',
    'FINAL YEAR PLACED',
    'HACKATHON PARTICIPATION',
    'SYMPOSIUM PARTICIPATION',
    'PROGRAM ATTENDED IN OTHER STATE',
    'EXTENSION ACTIVITIES',
    'EXTRA CURRICULAR',
    'AWARD',
  ];

  async function exportRows(urlPath: string) {
    const exported = await httpBuffer(urlPath, adminToken);
    assert(exported.status === 200, `export ${urlPath} -> ${exported.status}`);
    assert(exported.buffer.subarray(0, 2).toString() === 'PK', 'response was not a real xlsx');
    const workbook = new (ExcelJS as any).Workbook();
    await workbook.xlsx.load(exported.buffer as any);
    const sheet = workbook.worksheets[0];
    const header: string[] = [];
    sheet.getRow(6).eachCell((cell: any, n: number) => {
      header[n - 1] = String(cell.value ?? '');
    });
    const regs: string[] = [];
    for (let i = 7; i <= sheet.rowCount; i += 1) {
      const reg = String(sheet.getRow(i).getCell(4).value ?? '').trim();
      if (reg) regs.push(reg);
    }
    return { header, regs };
  }

  await check('XLSX export keeps the exact legacy 20-column header', async () => {
    const { header, regs } = await exportRows(
      `/api/mentorship/export/mentees?mentorId=${String(mentor._id)}`
    );
    assert(
      JSON.stringify(header) === JSON.stringify(expectedLegacyHeaders),
      `header changed: ${JSON.stringify(header)}`
    );
    assert(
      regs.includes(cseStudent.registerNumber) && regs.includes(eceStudent.registerNumber),
      `expected both mentees, got ${JSON.stringify(regs)}`
    );
  });

  await check('XLSX department/year filters still narrow rows without adding columns', async () => {
    const { header, regs } = await exportRows(
      `/api/mentorship/export/mentees?mentorId=${String(mentor._id)}&departmentCode=ECE&academicYear=2026-2027`
    );
    assert(header.length === 20, `filtered export header changed: ${JSON.stringify(header)}`);
    assert(
      regs.includes(eceStudent.registerNumber) && !regs.includes(cseStudent.registerNumber),
      `ECE filter leaked rows: ${JSON.stringify(regs)}`
    );
  });

  await check('CSV export keeps the exact legacy 7-column header', async () => {
    const exported = await httpBuffer(
      `/api/mentorship/export/mentees?mentorId=${String(mentor._id)}&format=csv`,
      adminToken
    );
    assert(exported.status === 200, `csv export -> ${exported.status}`);
    const firstLine = exported.buffer
      .toString('utf8')
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/, 1)[0];
    const header = firstLine.split(',').map((cell) => cell.replace(/^"|"$/g, ''));
    assert(
      JSON.stringify(header) ===
        JSON.stringify([
          'Register Number',
          'Student Name',
          'Department',
          'Batch',
          'Residential Type',
          'Mobile',
          'Email',
        ]),
      `csv header changed: ${firstLine}`
    );
  });
}

main()
  .then(async () => {
    await store.teardown();
    console.log(`\n${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
    process.exit(failures.length === 0 ? 0 : 1);
  })
  .catch(async (error) => {
    console.error('Export scope contract regression test crashed:', error);
    await store.teardown();
    process.exit(1);
  });
