import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import {
  Student,
  Faculty,
  Department,
  MentorAssignment,
  SnhMentorAssignment,
  User,
} from '../models/index.js';
import { ROLES } from '../config/constants.js';
import { JWT_SECRET } from '../middleware/auth.middleware.js';
import adminRoutes from '../modules/admin/admin.routes.js';
import {
  STUDENT_TEMPLATE_COLUMNS,
  FACULTY_TEMPLATE_COLUMNS,
} from '../modules/admin/bulk-upload.service.js';
import {
  buildStudentsExcel,
  buildFacultyExcel,
  buildMentorsExcel,
  buildFacultyAndMentorsExcel,
  formatExportDate,
} from '../modules/admin/admin-excel-export.service.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  FAIL  ${name}: ${err?.message || err}`);
    failed++;
  }
}

async function readWorkbook(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return wb;
}

function getHeaderValues(sheet: ExcelJS.Worksheet): string[] {
  const row = sheet.getRow(1);
  const headers: string[] = [];
  for (let i = 1; i <= row.cellCount; i++) {
    headers.push(String(row.getCell(i).value ?? ''));
  }
  return headers;
}

function makeToken(user: any): string {
  return jwt.sign(
    {
      id: String(user._id),
      username: user.username,
      role: user.role,
      email: user.email,
      fullName: user.fullName,
      departmentId: user.department ? String(user.department) : undefined,
      tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
}

async function fetchRaw(baseUrl: string, path: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { headers });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buffer: buf };
}

async function run() {
  console.log('\n=== Admin Master Excel Export Test Suite ===\n');

  const today = formatExportDate(new Date());
  const totalStudents = await Student.countDocuments({});
  const totalFaculty = await Faculty.countDocuments({});
  const allDepts = await Department.find({}).lean();
  const sampleDept = allDepts[0] as any;
  const deptStudentCount = sampleDept
    ? await Student.countDocuments({ department: sampleDept._id })
    : 0;

  const [facultyRows, regularActive, snhActive] = await Promise.all([
    Faculty.find({}).select('_id').lean(),
    MentorAssignment.find({ status: 'ACTIVE' }).select('mentor student').lean(),
    SnhMentorAssignment.find({ status: 'ACTIVE' }).select('mentor student').lean(),
  ]);
  const facultyIdSet = new Set((facultyRows as any[]).map((f) => String(f._id)));
  const expectedActiveMentorIds = new Set<string>();
  for (const a of [...(regularActive as any[]), ...(snhActive as any[])]) {
    if (a.mentor && a.student && facultyIdSet.has(String(a.mentor))) {
      expectedActiveMentorIds.add(String(a.mentor));
    }
  }

  console.log(
    `  DATA  students=${totalStudents}, faculty=${totalFaculty}, expectedActiveMentors=${expectedActiveMentorIds.size}`
  );

  // 1. Students Excel
  await test('Students Excel matches template headers, count (>50), formatting, and zero secrets', async () => {
    const result = await buildStudentsExcel({});
    assert.equal(result.filename, `KSRCE_Students_${today}.xlsx`);
    assert.equal(result.rowCount, totalStudents, 'Export count must match total DB students');
    assert.ok(totalStudents > 50, 'Expected more than 50 students to verify pagination bypass');

    const wb = await readWorkbook(result.buffer);
    assert.deepEqual(wb.worksheets.map((s) => s.name), ['Students']);

    const sheet = wb.getWorksheet('Students')!;
    const headers = getHeaderValues(sheet);
    const expectedHeaders = STUDENT_TEMPLATE_COLUMNS.map((c) => c.header);
    assert.deepEqual(headers, expectedHeaders);

    // No password/secret headers
    for (const h of headers) {
      assert.ok(!/password|hash|token|secret/i.test(h), `Unexpected sensitive header: ${h}`);
    }

    // Freeze header row + autoFilter + bold header
    assert.equal((sheet.views[0] as any)?.state, 'frozen');
    assert.equal((sheet.views[0] as any)?.ySplit, 1);
    assert.ok(sheet.autoFilter, 'autoFilter must be enabled');
    assert.equal(sheet.getRow(1).getCell(1).font?.bold, true);

    // Exact row count = header + all students
    assert.equal(sheet.rowCount, totalStudents + 1);

    // Register No. and Mobile columns formatted as text
    assert.equal(sheet.getColumn(2).numFmt, '@');
    assert.equal(sheet.getColumn(10).numFmt, '@');
    assert.equal(sheet.getColumn(14).numFmt, '@');
    assert.equal(sheet.getColumn(17).numFmt, '@');

    // No duplicate Register Nos.
    const seen = new Set<string>();
    for (let r = 2; r <= sheet.rowCount; r++) {
      const reg = String(sheet.getRow(r).getCell(2).value ?? '').trim();
      assert.ok(!seen.has(reg), `Duplicate register number exported: ${reg}`);
      seen.add(reg);
    }
  });

  await test('Students Excel department filter returns exact subset', async () => {
    assert.ok(sampleDept, 'Need at least one department');
    const result = await buildStudentsExcel({ departmentId: String(sampleDept._id) });
    assert.equal(result.rowCount, deptStudentCount);
    const wb = await readWorkbook(result.buffer);
    const sheet = wb.getWorksheet('Students')!;
    assert.equal(sheet.rowCount, deptStudentCount + 1);
  });

  await test('Students Excel empty match returns valid workbook with intact headers', async () => {
    const result = await buildStudentsExcel({ search: '___NO_STUDENT_MATCH_999999___' });
    assert.equal(result.rowCount, 0);
    const wb = await readWorkbook(result.buffer);
    const sheet = wb.getWorksheet('Students')!;
    assert.deepEqual(getHeaderValues(sheet), STUDENT_TEMPLATE_COLUMNS.map((c) => c.header));
    assert.equal(sheet.rowCount, 1);
  });

  // 2. Faculty Excel
  await test('Faculty Excel matches template headers, count (>50), formatting, and zero secrets', async () => {
    const result = await buildFacultyExcel({});
    assert.equal(result.filename, `KSRCE_Faculty_${today}.xlsx`);
    assert.equal(result.rowCount, totalFaculty, 'Export count must match total DB faculty');
    assert.ok(totalFaculty > 50, 'Expected more than 50 faculty to verify pagination bypass');

    const wb = await readWorkbook(result.buffer);
    assert.deepEqual(wb.worksheets.map((s) => s.name), ['Faculty']);

    const sheet = wb.getWorksheet('Faculty')!;
    assert.deepEqual(getHeaderValues(sheet), FACULTY_TEMPLATE_COLUMNS.map((c) => c.header));
    assert.equal((sheet.views[0] as any)?.state, 'frozen');
    assert.equal((sheet.views[0] as any)?.ySplit, 1);
    assert.ok(sheet.autoFilter);
    assert.equal(sheet.getRow(1).getCell(1).font?.bold, true);
    assert.equal(sheet.getColumn(2).numFmt, '@');
    assert.equal(sheet.getColumn(5).numFmt, '@');
    assert.equal(sheet.rowCount, totalFaculty + 1);

    // Zero duplicate Employee IDs
    const seen = new Set<string>();
    for (let r = 2; r <= sheet.rowCount; r++) {
      const empId = String(sheet.getRow(r).getCell(2).value ?? '').trim();
      assert.ok(!seen.has(empId), `Duplicate employee ID exported: ${empId}`);
      seen.add(empId);
    }
  });

  await test('Faculty Excel empty match returns valid workbook with intact headers', async () => {
    const result = await buildFacultyExcel({ search: '___NO_FACULTY_MATCH_999999___' });
    assert.equal(result.rowCount, 0);
    const wb = await readWorkbook(result.buffer);
    const sheet = wb.getWorksheet('Faculty')!;
    assert.deepEqual(getHeaderValues(sheet), FACULTY_TEMPLATE_COLUMNS.map((c) => c.header));
    assert.equal(sheet.rowCount, 1);
  });

  // 3. Mentors Excel
  await test('Mentors Excel includes ONLY active assigned mentors and preserves Faculty + Mentor Assignments sheets', async () => {
    const result = await buildMentorsExcel({});
    assert.equal(result.filename, `KSRCE_Mentors_${today}.xlsx`);
    assert.equal(result.rowCount, expectedActiveMentorIds.size);
    assert.ok(
      result.rowCount < totalFaculty,
      'Must NOT classify every faculty member as a mentor'
    );

    const wb = await readWorkbook(result.buffer);
    assert.deepEqual(wb.worksheets.map((s) => s.name), ['Faculty', 'Mentor Assignments']);

    const facSheet = wb.getWorksheet('Faculty')!;
    assert.deepEqual(getHeaderValues(facSheet), FACULTY_TEMPLATE_COLUMNS.map((c) => c.header));
    assert.equal(facSheet.rowCount, expectedActiveMentorIds.size + 1);

    const asgSheet = wb.getWorksheet('Mentor Assignments')!;
    assert.equal((asgSheet.views[0] as any)?.state, 'frozen');
    assert.equal((asgSheet.views[0] as any)?.ySplit, 1);
    assert.ok(asgSheet.autoFilter);
    assert.equal(asgSheet.rowCount, expectedActiveMentorIds.size + 1);
    assert.ok(getHeaderValues(asgSheet).includes('Total Active Mentees'));
  });

  // 4. Combined workbook
  await test('Combined Faculty & Mentors Excel contains Faculty, Mentors, and Mentor Assignments sheets', async () => {
    const result = await buildFacultyAndMentorsExcel({});
    assert.equal(result.filename, `KSRCE_Faculty_And_Mentors_${today}.xlsx`);
    assert.equal(result.rowCount, totalFaculty);
    assert.equal(result.mentorCount, expectedActiveMentorIds.size);

    const wb = await readWorkbook(result.buffer);
    assert.deepEqual(wb.worksheets.map((s) => s.name), ['Faculty', 'Mentors', 'Mentor Assignments']);
    assert.equal(wb.getWorksheet('Faculty')!.rowCount, totalFaculty + 1);
    assert.equal(wb.getWorksheet('Mentors')!.rowCount, expectedActiveMentorIds.size + 1);
    assert.equal(wb.getWorksheet('Mentor Assignments')!.rowCount, expectedActiveMentorIds.size + 1);
  });

  // 5. HTTP RBAC & endpoint verification (real adminRoutes, real authenticate middleware)
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as any;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const allUsers = await User.find({ isActive: true }).lean() as any[];
    const userByRole = (role: string) => allUsers.find((u) => u.role === role);
    const endpoints = [
      '/api/admin/export/students',
      '/api/admin/export/faculty',
      '/api/admin/export/mentors',
      '/api/admin/export/faculty-and-mentors',
    ];

    await test('Unauthenticated requests are rejected with 401 on all 4 export endpoints', async () => {
      for (const ep of endpoints) {
        const res = await fetchRaw(baseUrl, ep);
        assert.equal(res.status, 401, `${ep} should return 401 without token`);
      }
    });

    for (const deniedRole of [
      ROLES.STUDENT,
      ROLES.FACULTY,
      ROLES.HOD,
      ROLES.PRINCIPAL,
      ROLES.GUEST,
      ROLES.PLATFORM_DEVELOPER,
    ]) {
      const account = userByRole(deniedRole);
      if (!account) {
        console.log(`  SKIP  No active ${deniedRole} account found for HTTP test`);
        continue;
      }
      await test(`${deniedRole} is denied (403) on all 4 Admin export endpoints`, async () => {
        const token = makeToken(account);
        for (const ep of endpoints) {
          const res = await fetchRaw(baseUrl, ep, token);
          assert.equal(res.status, 403, `${ep} should reject ${deniedRole} with 403, got ${res.status}`);
        }
      });
    }

    const adminAccount = userByRole(ROLES.ADMIN);
    assert.ok(adminAccount, 'Active ADMIN account required');
    const adminToken = makeToken(adminAccount);

    await test('ADMIN receives valid XLSX downloads with row count header and no-store cache', async () => {
      const checks = [
        { ep: '/api/admin/export/students', count: totalStudents, prefix: 'KSRCE_Students_' },
        { ep: '/api/admin/export/faculty', count: totalFaculty, prefix: 'KSRCE_Faculty_' },
        { ep: '/api/admin/export/mentors', count: expectedActiveMentorIds.size, prefix: 'KSRCE_Mentors_' },
        { ep: '/api/admin/export/faculty-and-mentors', count: totalFaculty, prefix: 'KSRCE_Faculty_And_Mentors_' },
      ];
      for (const chk of checks) {
        const res = await fetchRaw(baseUrl, chk.ep, adminToken);
        assert.equal(res.status, 200, `${chk.ep} expected 200, got ${res.status}`);
        assert.equal(
          res.headers.get('content-type'),
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        assert.ok(
          (res.headers.get('content-disposition') || '').includes(chk.prefix),
          `Missing filename prefix ${chk.prefix}`
        );
        assert.equal(res.headers.get('x-export-row-count'), String(chk.count));
        assert.equal(res.headers.get('cache-control'), 'no-store');
        const wb = await readWorkbook(res.buffer);
        assert.ok(wb.worksheets.length >= 1);
      }
    });

    await test('Invalid departmentId filter returns 400 safely', async () => {
      const res = await fetchRaw(baseUrl, '/api/admin/export/students?departmentId=not-an-id', adminToken);
      assert.equal(res.status, 400);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal test failure:', err);
  process.exit(1);
});
