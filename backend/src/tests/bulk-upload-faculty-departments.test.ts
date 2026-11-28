/**
 * FACULTY BULK UPLOAD — ADMIN-CONTROLLED DEPARTMENT RESOLUTION
 * ---------------------------------------------------------------------------
 * Full-stack verification against the real HTTP entrypoint and isolated JSON
 * store. Covers the live Department Master (original 15 + additional/new units),
 * distinct-value preview, Admin mapping vs confirmed creation, duplicate
 * prevention, Excel/CSV header and e-mail mapping, mobile normalisation,
 * dot/date parsing, date-vs-e-mail separation, RBAC and no-overwrite rules.
 *
 * Run: npm run test:faculty-bulk-departments
 */
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('faculty-bulk-departments');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5129;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'faculty-bulk-departments-secret-do-not-use-in-prod';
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

async function upload(
  urlPath: string,
  buffer: Buffer,
  filename: string,
  token?: string,
  mappings?: any[]
) {
  const form = new FormData();
  const mime = /\.csv$/i.test(filename)
    ? 'text/csv'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  form.append('file', new Blob([new Uint8Array(buffer)], { type: mime }), filename);
  if (mappings) form.append('mappings', JSON.stringify(mappings));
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

function csv(headers: string[], rows: any[][]): Buffer {
  const lines = [headers, ...rows];
  return Buffer.from(
    `\uFEFF${lines.map((row) => row.map(escapeCsv).join(',')).join('\r\n')}\r\n`,
    'utf8'
  );
}

async function xlsx(headers: string[], rows: any[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Faculty');
  ws.addRow(headers);
  for (const row of rows) ws.addRow(row);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function main() {
  await import('../index.js');
  await waitForHealth();

  const service: any = await import('../modules/admin/bulk-upload.service.js');
  const { User, Faculty, Department } = await import('../models/index.js');
  const { toIdString } = await import('../utils/access.util.js');

  const admin = await login('admin', 'Admin@12345');
  assert(admin.token, 'admin could not log in');
  const adminToken = admin.token;

  const columns: Array<{ header: string; key: string }> = service.FACULTY_TEMPLATE_COLUMNS;
  const standardHeaders = columns.map((c) => c.header);
  const standard = (overrides: Record<string, any> = {}) => ({
    facultyName: 'Department Test Faculty',
    employeeId: 'FACDEPT001',
    department: 'CSE',
    designation: 'Assistant Professor',
    mobile: '9876543210',
    emailAddress: 'fac.dept@ksrce.test',
    cabinLocation: 'C-1',
    username: 'fac.dept',
    ...overrides,
  });
  const standardRows = (rows: Array<Record<string, any>>) =>
    rows.map((row) => columns.map((c) => row[c.key] ?? ''));
  const standardXlsx = (rows: Array<Record<string, any>>) =>
    xlsx(standardHeaders, standardRows(rows));

  const initialDepartments: any[] = await Department.find({});
  assert(
    initialDepartments.length === 15,
    `expected 15 seeded departments, got ${initialDepartments.length}`
  );
  const cse = initialDepartments.find((d) => d.code === 'CSE');
  assert(cse, 'CSE master department missing');

  // Additional academic/administrative units and a newly added department.
  const chemical = await Department.create({ code: 'CHEM', name: 'Chemical Sciences' });
  const iqac = await Department.create({ code: 'IQAC', name: 'IQAC' });
  const testNew = await Department.create({ code: 'TESTNEW', name: 'Test New Engineering' });
  const chemicalId = String(toIdString(chemical._id));
  const iqacId = String(toIdString(iqac._id));
  const testNewId = String(toIdString(testNew._id));

  const hash = await bcrypt.hash('Role@12345', 10);
  await User.create({
    username: 'depttestfaculty',
    passwordHash: hash,
    role: 'FACULTY',
    email: 'depttest.faculty@ksrce.test',
    fullName: 'Role Test Faculty',
    department: cse._id,
    isActive: true,
  });
  await User.create({
    username: 'depttesthod',
    passwordHash: hash,
    role: 'HOD',
    email: 'depttest.hod@ksrce.test',
    fullName: 'Role Test HOD',
    department: cse._id,
    isActive: true,
  });
  const facultyLogin = await login('depttestfaculty', 'Role@12345');
  const hodLogin = await login('depttesthod', 'Role@12345');
  assert(facultyLogin.token && hodLogin.token, 'role users could not log in');

  // The isolated store has no seeded faculty; create one to prove no-overwrite.
  const facultyAccount = await User.findOne({ username: 'depttestfaculty' });
  const existingFaculty = await Faculty.create({
    user: facultyAccount._id,
    employeeId: '123',
    department: cse._id,
    designation: 'Assistant Professor',
    cabinLocation: 'Original Cabin',
    phoneNumber: '9000000000',
    maxMentees: 25,
    isActive: true,
  });
  assert(existingFaculty, 'existing faculty fixture missing');

  await check('1. Original 15 plus additional/new departments resolve dynamically in Excel and CSV', async () => {
    const extraRows = [
      standard({
        employeeId: 'FACDYN001',
        emailAddress: 'fac.dyn1@ksrce.test',
        username: 'fac.dyn1',
        department: 'iqac',
      }),
      standard({
        employeeId: 'FACDYN002',
        emailAddress: 'fac.dyn2@ksrce.test',
        username: 'fac.dyn2',
        department: 'TEST NEW ENGINEERING',
      }),
      standard({
        employeeId: 'FACDYN003',
        emailAddress: 'fac.dyn3@ksrce.test',
        username: 'fac.dyn3',
        department: 'chemical sciences',
      }),
    ];
    const excel = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await standardXlsx(extraRows),
      'dynamic.xlsx',
      adminToken
    );
    assert(excel.status === 200, `Excel validate -> ${excel.status}: ${JSON.stringify(excel.body)}`);
    const csvRes = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      csv(standardHeaders, standardRows(extraRows)),
      'dynamic.csv',
      adminToken
    );
    assert(csvRes.status === 200, `CSV validate -> ${csvRes.status}: ${JSON.stringify(csvRes.body)}`);
    for (const preview of [excel.body.data, csvRes.body.data]) {
      assert(preview.summary.validRows === 3, `validRows=${preview.summary.validRows}`);
      assert(
        preview.rows[0].parsedData.departmentId === iqacId,
        'IQAC case/space variant did not resolve to its canonical ID'
      );
      assert(
        preview.rows[1].parsedData.departmentId === testNewId,
        'newly added department did not resolve'
      );
      assert(
        preview.rows[2].parsedData.departmentId === chemicalId,
        'additional academic unit did not resolve'
      );
    }
    return '15 seeded + IQAC + TESTNEW + CHEM resolved by code/name variants in both formats';
  });

  await check('2. Preview shows distinct values, canonical names, matched/unmatched and duplicates', async () => {
    const rows = [
      standard({ employeeId: 'FACDET001', emailAddress: 'fac.det1@ksrce.test', username: 'fac.det1', department: 'CSE' }),
      standard({ employeeId: 'FACDET002', emailAddress: 'fac.det2@ksrce.test', username: 'fac.det2', department: ' cse ' }),
      standard({ employeeId: 'FACDET003', emailAddress: 'fac.det3@ksrce.test', username: 'fac.det3', department: 'Computer Science and Engineering' }),
      standard({ employeeId: 'FACDET004', emailAddress: 'fac.det4@ksrce.test', username: 'fac.det4', department: 'CHEMISTRY' }),
      standard({ employeeId: 'FACDET005', emailAddress: 'fac.det5@ksrce.test', username: 'fac.det5', department: 'PLACEMENT TRAINING' }),
      standard({ employeeId: 'FACDET006', emailAddress: 'fac.det6@ksrce.test', username: 'fac.det6', department: 'MECHANICS' }),
    ];
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await standardXlsx(rows),
      'departments.xlsx',
      adminToken
    );
    assert(res.status === 200, `validate -> ${res.status}`);
    const preview = res.body.data;
    const d = preview.departments;
    // Six raw spellings are all shown; case/whitespace collapses " CSE " into
    // "CSE" while the full department name stays visible as a duplicate variant.
    assert(d.detected.length === 5, `expected 5 distinct uploaded names, got ${d.detected.length}`);
    assert(d.matched === 2, `matched=${d.matched}`);
    assert(d.unmatched === 3, `unmatched=${d.unmatched}`);
    const cseGroup = d.detected.find((x: any) => x.key === 'cse');
    assert(cseGroup?.status === 'MATCHED', `CSE status=${cseGroup?.status}`);
    assert(
      cseGroup.canonicalName === 'Computer Science and Engineering' && cseGroup.canonicalCode === 'CSE',
      `CSE canonical=${JSON.stringify(cseGroup)}`
    );
    assert(
      d.duplicateGroups.some(
        (g: any) =>
          g.variants.includes('CSE') && g.variants.includes('Computer Science and Engineering')
      ),
      'CSE code/full-name variants were not reported as possible duplicates'
    );
    const chemistry = d.detected.find((x: any) => x.key === 'chemistry');
    assert(chemistry?.status === 'UNMATCHED', 'CHEMISTRY must not be silently matched');
    assert(Array.isArray(chemistry.suggestions), 'unmatched value missing suggestions array');
    assert(
      preview.rows.find((r: any) => r.rowNumber === 5).status === 'INVALID',
      'unmatched department row should be INVALID before mapping'
    );
    return `${d.detected.length} distinct uploaded names shown: ${d.matched} matched, ${d.unmatched} unmatched, ${d.duplicateGroups.length} duplicate group(s)`;
  });

  await check('3. Creation is never automatic — unconfirmed mapping is refused with 400', async () => {
    const before = (await Department.find({})).length;
    const file = await standardXlsx([
      standard({ employeeId: 'FACCFM001', emailAddress: 'fac.cfm@ksrce.test', username: 'fac.cfm', department: 'PLACEMENT TRAINING' }),
    ]);
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      file,
      'unconfirmed.xlsx',
      adminToken,
      [{ source: 'PLACEMENT TRAINING', action: 'create', code: 'PLT', name: 'Placement Training', confirm: false }]
    );
    assert(res.status === 400, `unconfirmed create -> ${res.status}`);
    assert(
      String(res.body?.message || '').toLowerCase().includes('confirm'),
      `message=${res.body?.message}`
    );
    assert((await Department.find({})).length === before, 'unconfirmed create wrote a department');
    return '400 and zero Department Master writes without explicit confirmation';
  });

  await check('4. Admin-mapped unmatched value resolves to an existing department and imports', async () => {
    const rows = [
      standard({ employeeId: 'FACMAP001', emailAddress: 'fac.map1@ksrce.test', username: 'fac.map1', department: 'CHEMISTRY', mobile: '9171346521' }),
      standard({ employeeId: 'FACMAP002', emailAddress: 'fac.map2@ksrce.test', username: 'fac.map2', department: 'CHEMISTRY' }),
    ];
    const file = await standardXlsx(rows);
    const previewRes = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      file,
      'mapped.xlsx',
      adminToken,
      [{ source: 'CHEMISTRY', action: 'map', departmentId: chemicalId }]
    );
    assert(previewRes.status === 200, `mapped validate -> ${previewRes.status}: ${JSON.stringify(previewRes.body)}`);
    const preview = previewRes.body.data;
    assert(preview.departments.mapped === 1, `mapped=${preview.departments.mapped}`);
    assert(preview.departments.unmatched === 0, `unmatched=${preview.departments.unmatched}`);
    assert(
      preview.summary.validRows === 2,
      `validRows=${preview.summary.validRows}; reasons=${JSON.stringify(preview.rows.map((r: any) => r.reason))}`
    );
    assert(
      preview.rows[0].parsedData.departmentId === chemicalId,
      'mapped department ID missing from parsedData'
    );
    assert(
      preview.rows[0].parsedData.phoneNumber === '9171346521',
      `10-digit mobile starting with 91 was altered: ${preview.rows[0].parsedData.phoneNumber}`
    );
    assert(
      String(preview.rows[0].departmentNote).includes('Admin-mapped'),
      `departmentNote=${preview.rows[0].departmentNote}`
    );

    const imported = await http('POST', '/api/admin/bulk-upload/faculty/import', {
      token: adminToken,
      body: { rows: preview.rows },
    });
    assert(imported.status === 200, `import -> ${imported.status}: ${JSON.stringify(imported.body)}`);
    assert(imported.body.data.summary.imported === 2, `imported=${imported.body.data.summary.imported}`);
    const created = await Faculty.findOne({ employeeId: 'FACMAP001' });
    assert(created && String(toIdString(created.department)) === chemicalId, 'imported faculty department is wrong');
    return 'CHEMISTRY mapped to CHEM, 9171346521 preserved, 2 faculty imported with canonical ID';
  });

  await check('5. Confirmed create makes a new department, is idempotent and future uploads auto-match', async () => {
    const before = (await Department.find({})).length;
    const rows = [
      standard({ employeeId: 'FACPLT001', emailAddress: 'fac.plt@ksrce.test', username: 'fac.plt', department: 'PLACEMENT TRAINING' }),
    ];
    const file = await standardXlsx(rows);
    const mapping = [{ source: 'PLACEMENT TRAINING', action: 'create', code: 'PLT', name: 'Placement Training', confirm: true }];
    const first = await upload('/api/admin/bulk-upload/faculty/validate', file, 'create.xlsx', adminToken, mapping);
    assert(first.status === 200, `confirmed create -> ${first.status}: ${JSON.stringify(first.body)}`);
    const createdDept = await Department.findOne({ code: 'PLT' });
    assert(createdDept, 'confirmed create did not create PLT');
    const pltId = String(toIdString(createdDept._id));
    assert(first.body.data.departments.mapped === 1, 'created department was not marked MAPPED');
    assert(
      first.body.data.rows[0].parsedData.departmentId === pltId,
      'created department ID missing from parsed row'
    );
    assert(
      String(first.body.data.rows[0].departmentNote).includes('Created and mapped'),
      `departmentNote=${first.body.data.rows[0].departmentNote}`
    );

    const again = await upload('/api/admin/bulk-upload/faculty/validate', file, 'create-again.xlsx', adminToken, mapping);
    assert(again.status === 200, `idempotent revalidation -> ${again.status}`);
    assert((await Department.find({})).length === before + 1, 'revalidation created a duplicate department');

    const future = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await standardXlsx([
        standard({ employeeId: 'FACPLT002', emailAddress: 'fac.plt2@ksrce.test', username: 'fac.plt2', department: ' placement  training ' }),
      ]),
      'future.xlsx',
      adminToken
    );
    assert(future.status === 200, `future upload -> ${future.status}`);
    assert(future.body.data.departments.matched === 1, 'new department not recognised on a later upload');
    assert(
      future.body.data.rows[0].parsedData.departmentId === pltId,
      'later upload did not use the created department ID'
    );
    return 'PLT created once, mapped on creation, then recognised automatically with case/spacing variants';
  });

  await check('6. Case/whitespace duplicates in Department Master are refused', async () => {
    const before = (await Department.find({})).length;
    const file = await standardXlsx([
      standard({ employeeId: 'FACDUP001', emailAddress: 'fac.dup@ksrce.test', username: 'fac.dup', department: 'CHEMISTRY' }),
    ]);
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      file,
      'duplicate-dept.xlsx',
      adminToken,
      [{ source: 'CHEMISTRY', action: 'create', code: 'chem', name: '  Chemistry ', confirm: true }]
    );
    assert(res.status === 400, `case/whitespace duplicate create -> ${res.status}`);
    assert(
      String(res.body?.message || '').toLowerCase().includes('already'),
      `message=${res.body?.message}`
    );
    assert((await Department.find({})).length === before, 'duplicate department was created');
    return '400 for code-only casing and padded-name collisions; master count unchanged';
  });

  await check('7. Misspelled department is not silently rejected into a write or auto-created', async () => {
    const rows = [
      standard({ employeeId: 'FACUNK001', emailAddress: 'fac.unk@ksrce.test', username: 'fac.unk', department: 'MECHANICS' }),
    ];
    const file = await standardXlsx(rows);
    const before = (await Department.find({})).length;
    const beforeFaculty = (await Faculty.find({})).length;
    const preview = await upload('/api/admin/bulk-upload/faculty/validate', file, 'unknown.xlsx', adminToken);
    assert(preview.status === 200, `validate -> ${preview.status}`);
    assert(preview.body.data.departments.unmatched === 1, 'MECHANICS should be unmatched');
    assert(
      String(preview.body.data.rows[0].reason).includes('Unknown department: "MECHANICS"'),
      `reason=${preview.body.data.rows[0].reason}`
    );
    const imported = await http('POST', '/api/admin/bulk-upload/faculty/import', {
      token: adminToken,
      body: { rows: preview.body.data.rows },
    });
    assert(imported.body.data.summary.imported === 0, 'unknown department row was imported');
    assert((await Department.find({})).length === before, 'unknown value auto-created a department');
    assert((await Faculty.find({})).length === beforeFaculty, 'unknown value auto-created a faculty record');
    return 'MECHANICS stays UNMATCHED/INVALID/Failed; no department or faculty record created';
  });

  await check('8. Excel/CSV e-mail header variants map to the e-mail column, never another field', async () => {
    const csvHeaders = ['Employee ID', 'Faculty Name', 'Department', 'Designation', 'Faculty Email', 'Mobile', 'Cabin Location', 'Username'];
    const csvRows = [
      ['FACEMAIL001', 'CSV Email Faculty', 'CSE', 'Assistant Professor', 'csv.email@ksrce.test', '9876543201', 'C-2', 'csv.email'],
    ];
    const csvRes = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      csv(csvHeaders, csvRows),
      'email-variant.csv',
      adminToken
    );
    assert(csvRes.status === 200, `CSV -> ${csvRes.status}`);
    assert(csvRes.body.data.summary.validRows === 1, `CSV validRows=${csvRes.body.data.summary.validRows}`);
    assert(csvRes.body.data.rows[0].parsedData.email === 'csv.email@ksrce.test', 'CSV Faculty Email not mapped');

    const excelHeaders = ['Employee ID', 'Faculty Name', 'Department', 'Designation', 'Official Email Address', 'Mobile', 'Cabin Location', 'Username'];
    const excelRows = [
      ['FACEMAIL002', 'Excel Email Faculty', 'CSE', 'Assistant Professor', 'excel.email@ksrce.test', '9876543202', 'C-3', 'excel.email'],
      ['FACEMAIL003', 'Dash Email Faculty', 'CSE', 'Assistant Professor', 'dash.email@ksrce.test', '9876543203', 'C-4', 'dash.email'],
    ];
    const excelRes = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await xlsx(excelHeaders, excelRows),
      'email-variant.xlsx',
      adminToken
    );
    assert(excelRes.status === 200, `Excel -> ${excelRes.status}`);
    assert(excelRes.body.data.summary.validRows === 2, `Excel validRows=${excelRes.body.data.summary.validRows}`);
    assert(excelRes.body.data.rows[0].parsedData.email === 'excel.email@ksrce.test', 'Official Email Address not mapped');
    assert(
      service.parseContactNumber(' 9171346521 ') === '9171346521',
      'parseContactNumber did not keep a genuine 10-digit 91... value'
    );
    return 'CSV Faculty Email and Excel Official Email Address map to parsedData.email; no invented emails';
  });

  await check('9. Date of Joining uses accepted formats and stays separate from e-mail', async () => {
    assert(service.parseIsoDate('1.07.2024') === '2024-07-01', 'DD.MM.YYYY was not accepted');
    assert(service.parseIsoDate('01/07/2024') === '2024-07-01', 'DD/MM/YYYY was not accepted');
    assert(service.parseIsoDate('2024-07-01') === '2024-07-01', 'YYYY-MM-DD was not accepted');
    assert(service.parseIsoDate('32.07.2024') === null, 'invalid date should be refused');
    assert(service.parseIsoDate('1.07.2024 yamunaranibme@ksrce.ac.in') === null, 'date containing e-mail must be refused');

    const headers = ['Faculty Name', 'Employee ID', 'Department', 'Designation', 'Date of Joining', 'Mobile', 'Email Address', 'Cabin Location', 'Username'];
    const rows = [
      ['Yamuna Rani', 'FACDOJ001', 'CSE', 'Assistant Professor', '1.07.2024 yamunaranibme@ksrce.ac.in', '9876543210', 'yamuna.rani@ksrce.test', 'C-5', 'yamuna.rani'],
      ['Date Only Faculty', 'FACDOJ002', 'CSE', 'Assistant Professor', '1.07.2024', '9876543211', 'date.only@ksrce.test', 'C-6', 'date.only'],
      ['Bad Date Faculty', 'FACDOJ003', 'CSE', 'Assistant Professor', '32.07.2024', '9876543212', 'bad.date@ksrce.test', 'C-7', 'bad.date'],
      ['Email Stuck In DOJ', 'FACDOJ004', 'CSE', 'Assistant Professor', 'yamunaranibme@ksrce.ac.in', '9876543213', '', 'C-9', 'stuck.doj'],
    ];
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      await xlsx(headers, rows),
      'date-email.xlsx',
      adminToken
    );
    assert(res.status === 200, `validate -> ${res.status}`);
    const preview = res.body.data;
    assert(preview.rows[0].status === 'INVALID', `mixed date/email row -> ${preview.rows[0].reason}`);
    assert(
      String(preview.rows[0].reason).includes('Date of Joining must be a date only'),
      `reason=${preview.rows[0].reason}`
    );
    assert(preview.rows[0].rawData.dateOfJoining === '1.07.2024 yamunaranibme@ksrce.ac.in', 'DOJ raw value lost');
    assert(preview.rows[0].parsedData === undefined, 'mixed date/email row must not create a parsed record');
    assert(preview.rows[1].status === 'VALID', `valid DOJ row -> ${preview.rows[1].reason}`);
    assert(preview.rows[1].parsedData.email === 'date.only@ksrce.test', 'e-mail was not read from Email Address column');
    assert(preview.rows[1].parsedData.dateOfJoining === undefined, 'unsupported DOJ leaked into parsedData');
    assert(preview.rows[2].status === 'INVALID', 'invalid DOJ row should be INVALID');
    assert(
      String(preview.rows[2].reason).includes('Invalid Date of Joining'),
      `reason=${preview.rows[2].reason}`
    );
    assert(preview.rows[3].status === 'INVALID', 'email only in DOJ column must stay invalid');
    assert(
      String(preview.rows[3].reason).includes('Email Address is required'),
      `reason=${preview.rows[3].reason}`
    );
    return '1.07.2024 accepted; e-mail in a DOJ cell is never mined; e-mail comes only from its own column';
  });

  await check('10. Numeric and string mobiles normalise to exactly 10 digits', async () => {
    const headers = standardHeaders;
    const rows = standardRows([
      standard({ employeeId: 'FACMOB001', emailAddress: 'fac.mob1@ksrce.test', username: 'fac.mob1', mobile: 9171346521 }),
      standard({ employeeId: 'FACMOB002', emailAddress: 'fac.mob2@ksrce.test', username: 'fac.mob2', mobile: ' 9171346521 ' }),
      standard({ employeeId: 'FACMOB003', emailAddress: 'fac.mob3@ksrce.test', username: 'fac.mob3', mobile: '+91 9171346521' }),
      standard({ employeeId: 'FACMOB004', emailAddress: 'fac.mob4@ksrce.test', username: 'fac.mob4', mobile: '09171346521' }),
      standard({ employeeId: 'FACMOB005', emailAddress: 'fac.mob5@ksrce.test', username: 'fac.mob5', mobile: '12345' }),
    ]);
    const excel = await upload('/api/admin/bulk-upload/faculty/validate', await xlsx(headers, rows), 'mobiles.xlsx', adminToken);
    assert(excel.status === 200, `Excel -> ${excel.status}`);
    for (let i = 0; i < 4; i++) {
      assert(excel.body.data.rows[i].status === 'VALID', `row ${i + 1} -> ${excel.body.data.rows[i].reason}`);
      assert(
        excel.body.data.rows[i].parsedData.phoneNumber === '9171346521',
        `row ${i + 1} phone=${excel.body.data.rows[i].parsedData.phoneNumber}`
      );
    }
    assert(excel.body.data.rows[4].status === 'INVALID', 'short mobile should be INVALID');
    assert(
      String(excel.body.data.rows[4].reason).includes('Mobile must be a 10-digit number'),
      `reason=${excel.body.data.rows[4].reason}`
    );

    const csvRes = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      csv(headers, rows),
      'mobiles.csv',
      adminToken
    );
    assert(csvRes.status === 200, `CSV -> ${csvRes.status}`);
    assert(csvRes.body.data.rows[0].parsedData.phoneNumber === '9171346521', 'CSV mobile not normalised');
    return 'Excel numeric + four string forms all normalised to 9171346521; 12345 rejected';
  });

  await check('11. Merged banner row, line breaks and reordered headers are parsed by name', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Faculty');
    ws.mergeCells('A1:H1');
    ws.getCell('A1').value = 'Faculty bulk upload — institution template';
    ws.getCell('A2').value = 'Completed form';
    const headerRow = ws.getRow(3);
    [
      'Faculty\nName',
      'Employee\nID',
      ' Department ',
      'Designation',
      'Mobile',
      'Email\nAddress',
      'Cabin',
      'Username',
    ].forEach((value, i) => {
      headerRow.getCell(i + 1).value = value;
    });
    ws.addRow([
      'Merged Header Faculty',
      'FACMERGE001',
      'cse',
      'Assistant Professor',
      9171346521,
      'merged.header@ksrce.test',
      'C-8',
      'merged.header',
    ]);
    const res = await upload(
      '/api/admin/bulk-upload/faculty/validate',
      Buffer.from(await wb.xlsx.writeBuffer()),
      'merged.xlsx',
      adminToken
    );
    assert(res.status === 200, `validate -> ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.summary.totalRows === 1, `totalRows=${res.body.data.summary.totalRows}`);
    assert(res.body.data.summary.validRows === 1, `validRows=${res.body.data.summary.validRows}`);
    const row = res.body.data.rows[0];
    assert(row.rowNumber === 4, `source row should be 4, got ${row.rowNumber}`);
    assert(row.parsedData.email === 'merged.header@ksrce.test', `email=${row.parsedData.email}`);
    assert(row.parsedData.phoneNumber === '9171346521', `phone=${row.parsedData.phoneNumber}`);
    assert(row.parsedData.departmentId === String(toIdString(cse._id)), 'department not resolved');
    return 'Header row detected at row 3 after merged banner; name-based columns resolved correctly';
  });

  await check('12. Existing faculty are never overwritten by duplicate or already-existing rows', async () => {
    const original = await Faculty.findById(existingFaculty._id);
    const file = await standardXlsx([
      standard({
        employeeId: existingFaculty.employeeId,
        emailAddress: 'different.email@ksrce.test',
        username: 'different.username',
        department: 'CSE',
        facultyName: 'Attempted Overwrite',
      }),
    ]);
    const preview = await upload('/api/admin/bulk-upload/faculty/validate', file, 'existing.xlsx', adminToken);
    assert(preview.status === 200, `validate -> ${preview.status}`);
    assert(preview.body.data.rows[0].status === 'ALREADY_EXISTS', `status=${preview.body.data.rows[0].status}`);
    const imported = await http('POST', '/api/admin/bulk-upload/faculty/import', {
      token: adminToken,
      body: { rows: preview.body.data.rows },
    });
    assert(imported.body.data.summary.imported === 0, `imported=${imported.body.data.summary.imported}`);
    const after = await Faculty.findById(existingFaculty._id);
    assert(
      after.employeeId === original.employeeId &&
        after.designation === original.designation &&
        after.cabinLocation === original.cabinLocation,
      'existing faculty record was changed'
    );
    return `Employee ID ${existingFaculty.employeeId} stayed ALREADY_EXISTS/Skipped; record unchanged`;
  });

  await check('13. Faculty mapping endpoints stay Admin-only (HOD/FACULTY 403, anonymous 401)', async () => {
    const file = await standardXlsx([standard({ employeeId: 'FACRBAC001', emailAddress: 'fac.rbac@ksrce.test', username: 'fac.rbac' })]);
    const hod = await upload('/api/admin/bulk-upload/faculty/validate', file, 'rbac.xlsx', hodLogin.token, [
      { source: 'CSE', action: 'map', departmentId: String(toIdString(cse._id)) },
    ]);
    assert(hod.status === 403, `HOD validate -> ${hod.status}`);
    const faculty = await upload('/api/admin/bulk-upload/faculty/validate', file, 'rbac.xlsx', facultyLogin.token);
    assert(faculty.status === 403, `FACULTY validate -> ${faculty.status}`);
    const anon = await upload('/api/admin/bulk-upload/faculty/validate', file, 'rbac.xlsx');
    assert(anon.status === 401, `anonymous validate -> ${anon.status}`);
    return '403 for HOD/FACULTY and 401 for anonymous, including mapping payloads';
  });

  await check('14. Frontend contract exposes mapping UI and service has no hardcoded departments', async () => {
    const root = path.resolve(process.cwd(), '..');
    const client = fs.readFileSync(path.join(root, 'frontend', 'src', 'api', 'client.ts'), 'utf8');
    const ui = fs.readFileSync(path.join(root, 'frontend', 'src', 'pages', 'admin', 'AdminBulkUpload.tsx'), 'utf8');
    const source = fs.readFileSync(path.join(root, 'backend', 'src', 'modules', 'admin', 'bulk-upload.service.ts'), 'utf8');
    for (const token of [
      'FacultyDepartmentMapping',
      'validateFaculty(selectedFile, departmentMappings)',
      'Map or create',
      'Admin-mapped',
      'Confirm & create',
      'Possible duplicate department values',
    ]) {
      assert(client.includes(token) || ui.includes(token), `frontend missing ${token}`);
    }
    for (const hardcoded of ['CHEMISTRY', 'PLACEMENT TRAINING', 'IQAC']) {
      assert(!source.includes(hardcoded), `service hardcodes ${hardcoded}`);
      assert(!ui.includes(hardcoded), `UI hardcodes ${hardcoded}`);
    }
    return 'Typed client, mapping modal and duplicate panel present; no hardcoded department names';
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
