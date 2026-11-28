/**
 * BULK UPLOAD — DYNAMIC DEPARTMENTS, ACADEMIC YEAR, CSV AND CASE NORMALISATION
 * ---------------------------------------------------------------------------
 * Full-stack verification against the real HTTP entrypoint and isolated JSON
 * store. Covers all 15 seeded departments, a newly added department without any
 * code change, Excel + CSV templates/uploads, case/whitespace variants, unknown
 * departments, missing/invalid Academic Year, duplicate detection and Admin-only
 * RBAC. Faculty department mapping is checked against the live master and its
 * existing assignment business rules are covered by the regression suites.
 *
 * Run: npm run test:bulk-upload-enhancements
 */
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('bulk-upload-enhancements');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5124;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'bulk-upload-enhancements-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'IT';

const BASE = `http://127.0.0.1:${PORT}`;
type Status = 'PASS' | 'FAIL';
const results: Array<{ requirement: string; status: Status; evidence: string }> = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function check(requirement: string, fn: () => Promise<string>) {
  try {
    const evidence = await fn();
    results.push({ requirement, status: 'PASS', evidence });
    console.log(`  [PASS] ${requirement}\n         evidence: ${evidence}`);
  } catch (err: any) {
    results.push({ requirement, status: 'FAIL', evidence: err?.message || String(err) });
    console.log(`  [FAIL] ${requirement}\n         evidence: ${err?.message || String(err)}`);
  }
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
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function upload(urlPath: string, buffer: Buffer, filename: string, token?: string) {
  const form = new FormData();
  const mime = /\.csv$/i.test(filename) ? 'text/csv' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), filename);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${urlPath}`, { method: 'POST', headers, body: form });
  const text = await res.text();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function download(urlPath: string, token?: string) {
  const res = await fetch(`${BASE}${urlPath}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return {
    status: res.status,
    buffer: Buffer.from(await res.arrayBuffer()),
    disposition: res.headers.get('content-disposition') || '',
  };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string) {
  const r = await http('POST', '/api/auth/login', { body: { username, password } });
  return { status: r.status, token: r.body?.data?.token || r.body?.token };
}

function escapeCsv(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csv(columns: Array<{ header: string; key: string }>, rows: Array<Record<string, any>>): Buffer {
  const headers = columns.map((c) => c.header);
  const lines = [headers, ...rows.map((r) => columns.map((c) => r[c.key] ?? ''))];
  return Buffer.from(`\uFEFF${lines.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}\r\n`, 'utf8');
}

async function main() {
  await import('../index.js');
  await waitForHealth();

  const service: any = await import('../modules/admin/bulk-upload.service.js');
  const { User, Student, Faculty, Department, Batch } = await import('../models/index.js');
  const { toIdString } = await import('../utils/access.util.js');

  const admin = await login('admin', 'Admin@12345');
  assert(admin.token, 'admin could not log in');
  const adminToken = admin.token;

  const studentHeaders: string[] = service.STUDENT_TEMPLATE_COLUMNS.map((c: any) => c.header);
  const facultyHeaders: string[] = service.FACULTY_TEMPLATE_COLUMNS.map((c: any) => c.header);
  const allDepartments: any[] = await Department.find({});

  const studentRow = (overrides: Record<string, any> = {}) => ({
    studentName: 'Enhanced Test Student',
    registerNo: 'ENHSTU001',
    department: 'CSE',
    academicBatch: '2023-2027',
    academicYear: '2026-2027',
    year: '2',
    section: 'A',
    residentialStatus: 'Day Scholar',
    bloodGroup: 'A+',
    mobile: '9876543210',
    dateOfBirth: '2006-01-01',
    emailAddress: 'enh.student@ksrce.test',
    fatherName: 'Test Father',
    fatherContact: '9876543211',
    fatherJob: 'Job',
    motherName: 'Test Mother',
    motherContact: '9876543212',
    motherJob: 'Job',
    permanentAddress: 'Test Address',
    tenthMark: '450/500',
    tenthSchool: 'Test School',
    twelfthMark: '500/600',
    twelfthSchool: 'Test School',
    tneaCutoff: '180',
    admissionMode: 'Counselling',
    scholarship: 'Nil',
    ...overrides,
  });

  const facultyRow = (overrides: Record<string, any> = {}) => ({
    facultyName: 'Enhanced Test Faculty',
    employeeId: 'ENHFAC001',
    department: 'CSE',
    designation: 'Assistant Professor',
    mobile: '9876543220',
    emailAddress: 'enh.faculty@ksrce.test',
    cabinLocation: 'C-1',
    username: 'enh.faculty',
    ...overrides,
  });

  async function buildStudentWorkbook(rows: Record<string, any>[]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Students');
    ws.columns = service.STUDENT_TEMPLATE_COLUMNS.map((c: any) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));
    for (const row of rows) ws.addRow(row);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async function buildFacultyWorkbook(rows: Record<string, any>[]): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Faculty');
    ws.columns = service.FACULTY_TEMPLATE_COLUMNS.map((c: any) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));
    for (const row of rows) ws.addRow(row);
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  await check('1. All 15 configured departments resolve on Student Excel upload', async () => {
    assert(allDepartments.length === 15, `expected 15 seeded departments, got ${allDepartments.length}`);
    const rows = allDepartments.map((d, i) =>
      studentRow({
        registerNo: `ENHD${String(i + 1).padStart(3, '0')}`,
        emailAddress: `enh.d${i + 1}@ksrce.test`,
        department: d.code,
        academicYear: '2026-2027',
      })
    );
    const file = await buildStudentWorkbook(rows);
    const res = await upload('/api/admin/bulk-upload/students/validate', file, 'all-depts.xlsx', adminToken);
    assert(res.status === 200, `validate -> ${res.status}: ${JSON.stringify(res.body)}`);
    const preview = res.body?.data;
    assert(preview.summary.validRows === 15, `validRows=${preview.summary.validRows}`);
    preview.rows.forEach((r: any, i: number) => {
      assert(r.status === 'VALID', `row ${r.rowNumber} -> ${r.status}: ${r.reason}`);
      assert(
        r.parsedData.departmentId === toIdString(allDepartments[i]._id),
        `department ${allDepartments[i].code} not resolved to canonical ID`
      );
      assert(r.parsedData.academicYear === '2026-2027', 'academicYear missing from parsedData');
    });
    return '15/15 seeded departments VALID with canonical IDs and Academic Year';
  });

  await check('2. Newly added department is supported without code changes', async () => {
    const created: any = await Department.create({ code: 'TESTNEW', name: 'Test New Engineering' });
    const rows = [
      studentRow({
        registerNo: 'ENHNEW001',
        emailAddress: 'enh.new@ksrce.test',
        department: 'testnew',
        academicYear: '2026-2027',
      }),
      facultyRow({
        employeeId: 'ENHFACNEW',
        emailAddress: 'enh.facnew@ksrce.test',
        username: 'enh.facnew',
        department: 'Test New Engineering',
      }),
    ];
    const studentValidation = await upload(
      '/api/admin/bulk-upload/students/validate',
      await buildStudentWorkbook([rows[0]]),
      'new-dept.xlsx',
      adminToken
    );
    const facultyValidation = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await buildFacultyWorkbook([rows[1]]),
      'new-dept-faculty.xlsx',
      adminToken
    );
    for (const v of [studentValidation, facultyValidation]) {
      assert(v.status === 200, `validate -> ${v.status}`);
      assert(v.body.data.summary.validRows === 1, JSON.stringify(v.body.data.summary));
      assert(
        v.body.data.rows[0].parsedData.departmentId === toIdString(created._id),
        'new department did not resolve to the live master ID'
      );
    }
    assert(
      studentValidation.body.data.rows[0].departmentNote?.includes('Test New Engineering'),
      'preview did not explain the case-normalised department'
    );
    const template = await download('/api/admin/bulk-upload/students/template', adminToken);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(template.buffer as any);
    const refText = JSON.stringify(wb.getWorksheet('Reference Values')!.getSheetValues());
    assert(refText.includes('TESTNEW'), 'new department missing from the Excel Reference Values sheet');
    return 'New department appears in template + student/faculty validation with no code edit';
  });

  await check('3. Student Excel template carries mandatory Academic Year', async () => {
    const dl = await download('/api/admin/bulk-upload/students/template', adminToken);
    assert(dl.status === 200, `template -> ${dl.status}`);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(dl.buffer as any);
    const ws = wb.getWorksheet('Students')!;
    const headers = (ws.getRow(1).values as any[]).slice(1).map(String);
    assert(headers.includes('Academic Year'), 'Academic Year header missing');
    assert(studentHeaders.includes('Academic Year'), 'shared column constant missing Academic Year');
    const ayCol = headers.indexOf('Academic Year') + 1;
    assert(ws.getCell(2, ayCol).value, 'sample Academic Year value missing');
    const validation = (ws.getCell(2, ayCol) as any).dataValidation;
    assert(validation?.type === 'list', 'Academic Year dropdown missing');
    return `Academic Year is column ${ayCol}, sample-filled and dropdown-backed`;
  });

  await check('4. Student CSV template and upload use the same headers/source', async () => {
    const dl = await download('/api/admin/bulk-upload/students/template?format=csv', adminToken);
    assert(dl.status === 200, `csv template -> ${dl.status}`);
    const text = dl.buffer.toString('utf8');
    assert(text.startsWith('\uFEFF'), 'CSV template must begin with a UTF-8 BOM');
    const firstLine = text.replace(/^\uFEFF/, '').split('\r\n')[0];
    assert(firstLine === studentHeaders.join(','), 'CSV headers differ from Excel headers');
    assert(text.includes('SAMPLE001') && text.includes('2026-2027'), 'CSV sample row is incomplete');
    const csvRows = [
      studentRow({
        registerNo: 'ENHCSV001',
        emailAddress: 'enh.csv@ksrce.test',
        department: ' it ',
        academicYear: '2026-2027',
      }),
    ];
    const res = await upload(
      '/api/admin/bulk-upload/students/validate',
      csv(service.STUDENT_TEMPLATE_COLUMNS, csvRows),
      'students.csv',
      adminToken
    );
    assert(res.status === 200, `csv validate -> ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.summary.validRows === 1, JSON.stringify(res.body.data.summary));
    const it: any = await Department.findOne({ code: 'IT' });
    assert(res.body.data.rows[0].parsedData.departmentId === toIdString(it._id), 'CSV dept not canonical');
    return 'CSV template matches Excel headers; padded IT resolved to canonical IT ID';
  });

  await check('5. Faculty Excel and CSV templates/validation share department master', async () => {
    const xlsx = await download('/api/admin/bulk-upload/faculty/template', adminToken);
    const csvTemplate = await download('/api/admin/bulk-upload/faculty/template?format=csv', adminToken);
    assert(xlsx.status === 200 && csvTemplate.status === 200, 'faculty template downloads failed');
    assert(
      csvTemplate.buffer.toString('utf8').replace(/^\uFEFF/, '').split('\r\n')[0] === facultyHeaders.join(','),
      'faculty CSV headers differ from Excel headers'
    );
    const facultyCsv = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      csv(service.FACULTY_TEMPLATE_COLUMNS, [
        facultyRow({
          employeeId: 'ENHFACCSV',
          emailAddress: 'enh.faccsv@ksrce.test',
          username: 'enh.faccsv',
          department: 'mba',
        }),
      ]),
      'faculty.csv',
      adminToken
    );
    assert(facultyCsv.status === 200, `faculty csv validate -> ${facultyCsv.status}`);
    const mba: any = await Department.findOne({ code: 'MBA' });
    assert(facultyCsv.body.data.summary.validRows === 1, JSON.stringify(facultyCsv.body.data));
    assert(
      facultyCsv.body.data.rows[0].parsedData.departmentId === toIdString(mba._id),
      'faculty CSV department not canonical'
    );
    const facultyExcel = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await buildFacultyWorkbook([facultyRow({ employeeId: 'ENHFACXLS', emailAddress: 'enh.facxls@ksrce.test', username: 'enh.facxls', department: 'Mechanical Engineering' })]),
      'faculty.xlsx',
      adminToken
    );
    assert(facultyExcel.body.data.summary.validRows === 1, 'faculty Excel validation failed');
    return 'Faculty XLSX + CSV templates and validators share the live department master';
  });

  await check('6. Uppercase, lowercase, mixed-case and padded departments resolve', async () => {
    const file = await buildFacultyWorkbook([
      facultyRow({ employeeId: 'ENHFCA1', emailAddress: 'enh.a1@ksrce.test', username: 'enh.a1', department: 'IT' }),
      facultyRow({ employeeId: 'ENHFCA2', emailAddress: 'enh.a2@ksrce.test', username: 'enh.a2', department: 'it' }),
      facultyRow({ employeeId: 'ENHFCA3', emailAddress: 'enh.a3@ksrce.test', username: 'enh.a3', department: 'It' }),
      facultyRow({ employeeId: 'ENHFCA4', emailAddress: 'enh.a4@ksrce.test', username: 'enh.a4', department: '  information technology  ' }),
    ]);
    const res = await upload('/api/admin/bulk-upload/faculty/validate', file, 'faculty-case.xlsx', adminToken);
    assert(res.status === 200, `validate -> ${res.status}`);
    const it: any = await Department.findOne({ code: 'IT' });
    assert(res.body.data.summary.validRows === 4, JSON.stringify(res.body.data.summary));
    res.body.data.rows.forEach((r: any) => {
      assert(r.parsedData.departmentId === toIdString(it._id), `row ${r.rowNumber} wrong department ID`);
      assert(r.department === `Information Technology (IT)`, 'canonical preview name missing');
    });
    assert(res.body.data.rows[1].departmentNote?.includes('resolved to'), 'case note missing');
    assert(res.body.data.rows[3].departmentNote?.includes('resolved to'), 'whitespace note missing');
    const deptCount = await Department.countDocuments({});
    assert(deptCount === 16, `case variants created duplicate departments (count=${deptCount})`);
    return 'IT/it/It/padded full name all resolve to IT; no duplicate departments created';
  });

  await check('7. Unknown faculty department is INVALID with a row-specific error', async () => {
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await buildFacultyWorkbook([facultyRow({ department: 'Not A Real Department' })]),
      'faculty-unknown.xlsx',
      adminToken
    );
    assert(res.status === 200, `validate -> ${res.status}`);
    const row = res.body.data.rows[0];
    assert(row.status === 'INVALID', `status=${row.status}`);
    assert(row.reason.includes('Unknown department'), `reason=${row.reason}`);
    assert(row.departmentNote?.includes('does not match'), 'preview note missing');
    return `Row ${row.rowNumber}: ${row.reason}`;
  });

  await check('8. Missing and invalid Academic Year are rejected row-by-row', async () => {
    const batchFile = await buildStudentWorkbook([
      studentRow({ registerNo: 'ENHAY001', emailAddress: 'enh.ay1@ksrce.test', academicYear: '' }),
      studentRow({ registerNo: 'ENHAY002', emailAddress: 'enh.ay2@ksrce.test', academicYear: '2026/2027' }),
      studentRow({ registerNo: 'ENHAY003', emailAddress: 'enh.ay3@ksrce.test', academicYear: '2024-2028' }),
      studentRow({ registerNo: 'ENHAY004', emailAddress: 'enh.ay4@ksrce.test', academicYear: '2027-2026' }),
      studentRow({ registerNo: 'ENHAY005', emailAddress: 'enh.ay5@ksrce.test', academicYear: '2026-2027' }),
    ]);
    const res = await upload('/api/admin/bulk-upload/students/validate', batchFile, 'ay.xlsx', adminToken);
    assert(res.status === 200, `validate -> ${res.status}`);
    const preview = res.body.data;
    assert(preview.summary.invalidRows === 4 && preview.summary.validRows === 1, JSON.stringify(preview.summary));
    preview.rows.slice(0, 4).forEach((r: any) => {
      assert(r.status === 'INVALID', `row ${r.rowNumber} was not rejected`);
      assert(/Academic Year/.test(r.reason), `row ${r.rowNumber} reason=${r.reason}`);
    });
    assert(preview.rows[4].status === 'VALID', 'valid academic year rejected');
    return '4 invalid rows rejected with Academic Year errors; valid 2026-2027 accepted';
  });

  await check('9. Valid student imports persist Academic Year across departments/year pairs', async () => {
    const rows = [
      studentRow({ registerNo: 'ENHIMP001', emailAddress: 'enh.imp1@ksrce.test', department: 'CSE', academicYear: '2026-2027' }),
      studentRow({ registerNo: 'ENHIMP002', emailAddress: 'enh.imp2@ksrce.test', department: 'ECE', academicYear: '2025-2026' }),
      studentRow({ registerNo: 'ENHIMP003', emailAddress: 'enh.imp3@ksrce.test', department: 'TESTNEW', academicYear: '2024-2025' }),
    ];
    const validation = await upload(
      '/api/admin/bulk-upload/students/validate',
      await buildStudentWorkbook(rows),
      'students-import.xlsx',
      adminToken
    );
    assert(validation.body.data.summary.validRows === 3, JSON.stringify(validation.body.data.summary));
    const imported = await http('POST', '/api/admin/bulk-upload/students/import', {
      token: adminToken,
      body: { rows: validation.body.data.rows },
    });
    assert(imported.status === 200, `import -> ${imported.status}: ${JSON.stringify(imported.body)}`);
    assert(imported.body.data.summary.imported === 3, JSON.stringify(imported.body.data.summary));
    for (let i = 0; i < rows.length; i++) {
      const saved: any = await Student.findOne({ registerNumber: rows[i].registerNo });
      assert(saved, `${rows[i].registerNo} not saved`);
      assert(saved.academicYear === rows[i].academicYear, `saved AY=${saved.academicYear}`);
    }
    return '3 students imported with distinct departments and Academic Years persisted';
  });

  await check('10. Faculty department mapping stores canonical department only', async () => {
    const validation = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await buildFacultyWorkbook([
        facultyRow({ employeeId: 'ENHMAP001', emailAddress: 'enh.map@ksrce.test', username: 'enh.map', department: '  eCe ' }),
      ]),
      'faculty-map.xlsx',
      adminToken
    );
    const imported = await http('POST', '/api/admin/bulk-upload/faculty/import', {
      token: adminToken,
      body: { rows: validation.body.data.rows },
    });
    assert(imported.body.data.summary.imported === 1, JSON.stringify(imported.body.data.summary));
    const faculty: any = await Faculty.findOne({ employeeId: 'ENHMAP001' });
    const user: any = await User.findById(faculty.user);
    const ece: any = await Department.findOne({ code: 'ECE' });
    assert(toIdString(faculty.department) === toIdString(ece._id), 'faculty stored wrong department');
    assert(toIdString(user.department) === toIdString(ece._id), 'faculty user stored wrong department');
    return 'Padded eCe mapped to canonical ECE on both Faculty and User records';
  });

  await check('11. Duplicate student/faculty detection remains intact', async () => {
    const studentValidation = await upload(
      '/api/admin/bulk-upload/students/validate',
      await buildStudentWorkbook([
        studentRow({ registerNo: 'ENHIMP001', emailAddress: 'enh.dup1@ksrce.test' }),
        studentRow({ registerNo: 'ENHIMP001', emailAddress: 'enh.dup2@ksrce.test' }),
      ]),
      'students-dup.xlsx',
      adminToken
    );
    const facultyValidation = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await buildFacultyWorkbook([
        facultyRow({ employeeId: 'ENHMAP001', emailAddress: 'enh.facdup@ksrce.test', username: 'enh.facdup' }),
      ]),
      'faculty-dup.xlsx',
      adminToken
    );
    assert(studentValidation.body.data.rows[0].status === 'ALREADY_EXISTS', 'existing student not detected');
    assert(studentValidation.body.data.rows[1].status === 'DUPLICATE', 'in-file duplicate register not rejected');
    assert(facultyValidation.body.data.rows[0].status === 'ALREADY_EXISTS', 'existing faculty not detected');
    const studentCount = await Student.countDocuments({ registerNumber: 'ENHIMP001' });
    const facultyCount = await Faculty.countDocuments({ employeeId: 'ENHMAP001' });
    assert(studentCount === 1 && facultyCount === 1, 'duplicate records were created');
    return 'Existing IDs ALREADY_EXISTS and in-file duplicate register DUPLICATE; no duplicate rows';
  });

  await check('12. Backend re-validates import rows against live master', async () => {
    const forged = await http('POST', '/api/admin/bulk-upload/students/import', {
      token: adminToken,
      body: {
        rows: [
          {
            rowNumber: 99,
            identifier: 'ENHTAMPER',
            name: 'Tampered',
            department: 'CSE',
            status: 'VALID',
            reason: 'forged',
            parsedData: {
              registerNumber: 'ENHTAMPER',
              departmentId: 'not-a-real-id',
              batchId: 'not-a-real-id',
              academicYear: '2026-2027',
            },
          },
        ],
      },
    });
    assert(forged.status === 200, `import -> ${forged.status}`);
    assert(forged.body.data.summary.imported === 0, 'forged row was imported');
    assert(forged.body.data.results[0].status === 'Failed', 'forged row not marked Failed');
    const student: any = await Student.findOne({ registerNumber: 'ENHTAMPER' });
    assert(!student, 'forged row created a student');
    return 'Forged department/batch IDs rejected at import time';
  });

  await check('13. Admin-only RBAC preserved for templates, validation and imports', async () => {
    const hash = bcrypt.hashSync('Password@123', 10);
    await User.create({
      username: 'enh.hod',
      passwordHash: hash,
      role: 'HOD',
      email: 'enh.hod@ksrce.test',
      fullName: 'Enhanced HOD',
      department: (await Department.findOne({ code: 'CSE' }))?._id,
      isActive: true,
    } as any);
    await User.create({
      username: 'enh.faculty',
      passwordHash: hash,
      role: 'FACULTY',
      email: 'enh.faculty@ksrce.test',
      fullName: 'Enhanced Faculty',
      department: (await Department.findOne({ code: 'CSE' }))?._id,
      isActive: true,
    } as any);
    const hod = await login('enh.hod', 'Password@123');
    const faculty = await login('enh.faculty', 'Password@123');
    assert(hod.token && faculty.token, 'non-admin logins failed');
    const tokenCases = [hod.token!, faculty.token!];
    for (const token of tokenCases) {
      assert((await download('/api/admin/bulk-upload/students/template', token)).status === 403, 'template RBAC');
      assert((await download('/api/admin/bulk-upload/students/template?format=csv', token)).status === 403, 'CSV template RBAC');
      const v = await upload('/api/admin/bulk-upload/students/validate', await buildStudentWorkbook([studentRow()]), 's.xlsx', token);
      assert(v.status === 403, `validate RBAC -> ${v.status}`);
      const i = await http('POST', '/api/admin/bulk-upload/students/import', { token, body: { rows: [] } });
      assert(i.status === 403, `import RBAC -> ${i.status}`);
    }
    assert((await download('/api/admin/bulk-upload/students/template')).status === 401, 'anonymous RBAC');
    return 'HOD/FACULTY 403 and anonymous 401 on Excel + CSV bulk-upload endpoints';
  });

  await check('14. Frontend bulk-upload UI exposes both formats and Academic Year', async () => {
    const frontendSrc = path.resolve(process.cwd(), '..', 'frontend', 'src');
    const client = fs.readFileSync(path.join(frontendSrc, 'api', 'client.ts'), 'utf8');
    const ui = fs.readFileSync(path.join(frontendSrc, 'pages', 'admin', 'AdminBulkUpload.tsx'), 'utf8');
    for (const p of [
      '/admin/bulk-upload/students/template?format=',
      '/admin/bulk-upload/faculty/template?format=',
      '/admin/bulk-upload/students/validate',
      '/admin/bulk-upload/faculty/validate',
    ]) {
      assert(client.includes(p), `client.ts missing ${p}`);
    }
    assert(client.includes('departmentNote'), 'client type missing departmentNote');
    assert(ui.includes('academicYear'), 'preview missing Academic Year');
    assert(ui.includes('Download .csv'), 'CSV template button missing');
    assert(ui.includes('departmentNote'), 'preview missing department note');
    return 'Client contracts and Admin UI expose CSV, Academic Year and department notes';
  });

  const failed = results.filter((r) => r.status === 'FAIL');
  console.log(`\n${results.length - failed.length}/${results.length} checks PASS`);
  await store.teardown();
  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error(err);
  await store.teardown();
  process.exit(1);
});
