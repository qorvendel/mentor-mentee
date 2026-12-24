/**
 * HOD SUBJECT MANAGEMENT & MULTI-DEPARTMENT YEAR-WISE ASSIGNMENT VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the real server and verifies:
 *  1. Admin Subject Management retains all existing institutional permissions.
 *  2. HOD can access /api/hod/subjects/meta and /api/hod/subjects.
 *  3. /api/hod/subjects/meta only exposes departments the HOD is authorized to manage.
 *  4. HOD can create a subject for their own authorized department.
 *  5. Multi-department assignment: HOD authorized for multiple departments can assign both.
 *  6. Unauthorized department assignment is blocked (403 Forbidden).
 *  7. Year-wise subject assignment: persists academicYears and study years (1..4) alongside semesters.
 *  8. Duplicate subject code within the same scope (dept + sem + year) returns 409 Conflict.
 *  9. Disjoint scopes allow the same subject code (201 Created).
 * 10. HOD subject listing strictly filters out unauthorized department subjects.
 * 11. HOD can edit authorized subjects without losing multi-department or year assignments.
 * 12. Cross-department mutations (update/status/delete) by unauthorized HOD are blocked (403).
 * 13. Subject with recorded marks cannot be deleted (409 Conflict).
 * 14. Subject without marks can be deleted by authorized HOD (200 OK).
 * 15. Unauthorized roles (Faculty, Student, Anonymous) are blocked with 401 / 403.
 *
 * Run: npm run test:hod-subject-management
 */
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('hod-subject-management');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5135;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'hod-subject-mgmt-secret-do-not-use-in-prod';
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
  throw new Error('Server never became healthy');
}

async function main() {
  console.log(`\n### Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User, Student, Department, Batch, InternalMark, Subject } = await import('../models/index.js');

  // 1. Admin login
  const adminLogin = await http('POST', '/api/auth/login', {
    body: { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD },
  });
  const adminToken = adminLogin.body?.data?.token || adminLogin.body?.token;
  assert(adminToken, `Admin login failed: ${JSON.stringify(adminLogin.body)}`);

  // 2. Fetch departments
  const cse: any = await Department.findOne({ code: 'CSE' });
  const it: any = await Department.findOne({ code: 'IT' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const mech: any = await Department.findOne({ code: 'MECH' });
  assert(cse && it && ece && mech, 'Bootstrap departments missing');

  const cseId = String(cse._id);
  const itId = String(it._id);
  const eceId = String(ece._id);
  const mechId = String(mech._id);

  // 3. Prepare cohorts / batches
  let batch2024: any = await Batch.findOne({ name: '2024-2028' });
  if (!batch2024) {
    batch2024 = await Batch.create({
      name: '2024-2028',
      startYear: 2024,
      endYear: 2028,
      isActive: true,
    } as any);
  }
  let batch2025: any = await Batch.findOne({ name: '2025-2029' });
  if (!batch2025) {
    batch2025 = await Batch.create({
      name: '2025-2029',
      startYear: 2025,
      endYear: 2029,
      isActive: true,
    } as any);
  }

  // 4. Create Users:
  // - singleDeptHod: HOD for CSE only
  // - multiDeptHod: HOD for CSE and IT
  // - eceHod: HOD for ECE only
  // - facultyUser
  // - studentUser
  const password = 'Password@123';
  const passwordHash = bcrypt.hashSync(password, 10);

  const cseHodUser: any = await User.create({
    username: 'hod.cse',
    passwordHash,
    role: 'HOD',
    email: 'hod.cse@ksrce.test',
    fullName: 'Dr. CSE HOD',
    department: cse._id,
    isActive: true,
  });

  const multiHodUser: any = await User.create({
    username: 'hod.multi',
    passwordHash,
    role: 'HOD',
    email: 'hod.multi@ksrce.test',
    fullName: 'Dr. Multi HOD (CSE+IT)',
    department: cse._id,
    departmentIds: [cse._id, it._id],
    isActive: true,
  });

  const eceHodUser: any = await User.create({
    username: 'hod.ece',
    passwordHash,
    role: 'HOD',
    email: 'hod.ece@ksrce.test',
    fullName: 'Dr. ECE HOD',
    department: ece._id,
    isActive: true,
  });

  const facultyUser: any = await User.create({
    username: 'fac.cse',
    passwordHash,
    role: 'FACULTY',
    email: 'fac.cse@ksrce.test',
    fullName: 'Prof. CSE Faculty',
    department: cse._id,
    isActive: true,
  });

  const studentUser: any = await User.create({
    username: 'stud.cse',
    passwordHash,
    role: 'STUDENT',
    email: 'stud.cse@ksrce.test',
    fullName: 'Student CSE',
    department: cse._id,
    isActive: true,
  });

  // Login tokens
  const loginCse = await http('POST', '/api/auth/login', { body: { username: 'hod.cse', password } });
  const cseHodToken = loginCse.body?.data?.token || loginCse.body?.token;

  const loginMulti = await http('POST', '/api/auth/login', { body: { username: 'hod.multi', password } });
  const multiHodToken = loginMulti.body?.data?.token || loginMulti.body?.token;

  const loginEce = await http('POST', '/api/auth/login', { body: { username: 'hod.ece', password } });
  const eceHodToken = loginEce.body?.data?.token || loginEce.body?.token;

  const loginFac = await http('POST', '/api/auth/login', { body: { username: 'fac.cse', password } });
  const facToken = loginFac.body?.data?.token || loginFac.body?.token;

  const loginStud = await http('POST', '/api/auth/login', { body: { username: 'stud.cse', password } });
  const studToken = loginStud.body?.data?.token || loginStud.body?.token;

  assert(cseHodToken && multiHodToken && eceHodToken && facToken && studToken, 'User login tokens generated');

  console.log('--- BEGIN TEST EXECUTION ---');

  // Check 1: Admin Subject Management retains all institutional permissions
  let adminSubjectId = '';
  await check('Admin retains full Subject Management capabilities across any department', async () => {
    const metaRes = await http('GET', '/api/admin/subjects/meta', { token: adminToken });
    assert(metaRes.status === 200, `Admin meta failed: ${metaRes.status}`);
    assert(metaRes.body.data.departments.length >= 4, 'Admin sees all departments');

    const createRes = await http('POST', '/api/admin/subjects', {
      token: adminToken,
      body: {
        code: 'ADM101',
        name: 'Institution Wide Core',
        type: 'THEORY',
        departmentIds: [cseId, eceId, mechId],
        academicYears: ['2024-2028'],
        years: [1],
        semesters: [1],
        regulations: ['2022'],
        credit: 3,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(createRes.status === 201, `Admin create failed: ${createRes.status} ${JSON.stringify(createRes.body)}`);
    adminSubjectId = createRes.body.data._id;
    assert(adminSubjectId, 'Subject ID returned');
    assert(createRes.body.data.departmentIds.length === 3, 'Admin assigned 3 departments');
    return `Admin created ADM101 with 3 departments (id=${adminSubjectId})`;
  });

  // Check 2: HOD can access /api/hod/subjects/meta and receives scoped departments
  await check('HOD accesses /api/hod/subjects/meta and sees only authorized departments', async () => {
    const metaRes = await http('GET', '/api/hod/subjects/meta', { token: cseHodToken });
    assert(metaRes.status === 200, `HOD meta failed: ${metaRes.status}`);
    const depts = metaRes.body.data.departments;
    assert(depts.length === 1, `CSE HOD should only see 1 department, saw ${depts.length}`);
    assert(depts[0].id === cseId, `Expected CSE dept, got ${depts[0].code}`);
    assert(Array.isArray(metaRes.body.data.years) && metaRes.body.data.years.length === 4, 'Years 1..4 provided in meta');
    return `CSE HOD sees only [${depts[0].code}] in metadata`;
  });

  // Check 3: Multi-dept HOD sees all authorized departments in meta
  await check('Multi-Department HOD sees all authorized departments in /api/hod/subjects/meta', async () => {
    const metaRes = await http('GET', '/api/hod/subjects/meta', { token: multiHodToken });
    assert(metaRes.status === 200, `Multi HOD meta failed: ${metaRes.status}`);
    const codes = metaRes.body.data.departments.map((d: any) => d.code).sort();
    assert(codes.length === 2 && codes[0] === 'CSE' && codes[1] === 'IT', `Expected CSE and IT, got ${codes.join(',')}`);
    return `Multi HOD sees both [${codes.join(', ')}] in metadata`;
  });

  // Check 4: HOD creates a subject for their authorized department
  let cseSubjectId = '';
  await check('HOD can create a subject for their own authorized department', async () => {
    const res = await http('POST', '/api/hod/subjects', {
      token: cseHodToken,
      body: {
        code: 'CS201',
        name: 'Data Structures and Algorithms',
        type: 'THEORY',
        departmentIds: [cseId],
        academicYears: ['2024-2028'],
        years: [2],
        semesters: [3],
        regulations: ['2022'],
        credit: 4,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(res.status === 201, `HOD create failed: ${res.status} ${JSON.stringify(res.body)}`);
    cseSubjectId = res.body.data._id;
    assert(cseSubjectId, 'CS201 created');
    assert(res.body.data.code === 'CS201', 'Code matches');
    assert(res.body.data.years.includes(2), 'Study year 2 saved');
    return `Created CS201 for CSE dept (id=${cseSubjectId})`;
  });

  // Check 5: Multi-Department assignment by multi-department HOD
  let multiSubjectId = '';
  await check('Multi-Department HOD can assign multiple authorized departments to one subject', async () => {
    const res = await http('POST', '/api/hod/subjects', {
      token: multiHodToken,
      body: {
        code: 'CSIT301',
        name: 'Web Technology & Cloud',
        type: 'INTEGRATED',
        departmentIds: [cseId, itId],
        academicYears: ['2024-2028', '2025-2029'],
        years: [2, 3],
        semesters: [4, 5],
        regulations: ['2022'],
        credit: 4,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(res.status === 201, `Multi-dept create failed: ${res.status} ${JSON.stringify(res.body)}`);
    multiSubjectId = res.body.data._id;
    assert(res.body.data.departmentIds.length === 2, 'Subject linked to 2 departments');
    assert(res.body.data.departmentIds.includes(cseId) && res.body.data.departmentIds.includes(itId), 'Contains CSE & IT');
    return `Created CSIT301 with multi-dept [CSE, IT], cohorts [2024-2028, 2025-2029], years [2, 3]`;
  });

  // Check 6: HOD cannot assign unauthorized department (403 Forbidden)
  await check('HOD assigning unauthorized department is rejected with 403 Forbidden', async () => {
    const res = await http('POST', '/api/hod/subjects', {
      token: cseHodToken,
      body: {
        code: 'CS999',
        name: 'Unauthorized Cross Department Subject',
        type: 'THEORY',
        departmentIds: [cseId, eceId], // CSE HOD trying to include ECE
        academicYears: ['2024-2028'],
        years: [1],
        semesters: [1],
        regulations: ['2022'],
        credit: 3,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(res.status === 403, `Expected 403, got ${res.status} ${JSON.stringify(res.body)}`);
    assert(
      typeof res.body.message === 'string' && res.body.message.includes('not authorized'),
      `Expected message about unauthorized department, got: ${res.body.message}`
    );
    return `403 received as expected: "${res.body.message}"`;
  });

  // Check 7: Year-wise subject assignment and semester mapping
  await check('Year-wise assignment correctly persists and computes study years and semesters', async () => {
    const res = await http('GET', `/api/hod/subjects/${multiSubjectId}`, { token: multiHodToken });
    assert(res.status === 200, `Get subject failed: ${res.status}`);
    const data = res.body.data;
    assert(Array.isArray(data.academicYears) && data.academicYears.length === 2, '2 cohorts saved');
    assert(Array.isArray(data.years) && data.years.includes(2) && data.years.includes(3), 'Study years 2 & 3 saved');
    assert(Array.isArray(data.semesters) && data.semesters.includes(4) && data.semesters.includes(5), 'Semesters 4 & 5 saved');
    return `Subject verified: academicYears=${JSON.stringify(data.academicYears)}, years=${JSON.stringify(data.years)}, semesters=${JSON.stringify(data.semesters)}`;
  });

  // Check 8: Duplicate assignment within same scope rejected (409 Conflict)
  await check('Duplicate subject code in overlapping scope returns 409 Conflict', async () => {
    const res = await http('POST', '/api/hod/subjects', {
      token: cseHodToken,
      body: {
        code: 'CS201', // duplicate of existing CS201 in CSE
        name: 'Data Structures Clone',
        type: 'THEORY',
        departmentIds: [cseId],
        academicYears: ['2024-2028'],
        years: [2],
        semesters: [3],
        regulations: ['2022'],
        credit: 4,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(res.status === 409, `Expected 409, got ${res.status} ${JSON.stringify(res.body)}`);
    assert(
      typeof res.body.message === 'string' && res.body.message.includes('already exists'),
      `Expected duplicate message, got: ${res.body.message}`
    );
    return `409 Conflict received: "${res.body.message}"`;
  });

  // Check 9: Same code in disjoint department or semester is allowed
  await check('Same subject code in a disjoint department is allowed (201 Created)', async () => {
    const res = await http('POST', '/api/hod/subjects', {
      token: eceHodToken,
      body: {
        code: 'CS201', // Same code, but in ECE department
        name: 'Electronics Data Structures',
        type: 'THEORY',
        departmentIds: [eceId],
        academicYears: ['2024-2028'],
        years: [2],
        semesters: [3],
        regulations: ['2022'],
        credit: 4,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(res.status === 201, `Expected 201 for disjoint dept, got ${res.status} ${JSON.stringify(res.body)}`);
    return `CS201 created successfully for disjoint ECE department (id=${res.body.data._id})`;
  });

  // Check 10: Department isolation in listing
  await check('HOD subject list strictly isolates records to authorized departments', async () => {
    // CSE HOD should see CS201, CSIT301, and ADM101 (which has CSE), but NOT ECE-only CS201
    const res = await http('GET', '/api/hod/subjects', { token: cseHodToken });
    assert(res.status === 200, `List failed: ${res.status}`);
    const subjects: any[] = res.body.data.subjects;
    const codes = subjects.map((s) => s.code);
    assert(codes.includes('CS201'), 'Includes CSE CS201');
    assert(codes.includes('CSIT301'), 'Includes CSIT301 (shared with IT)');
    assert(codes.includes('ADM101'), 'Includes ADM101 (shared with CSE)');

    // Ensure ECE-only CS201 is NOT listed as a separate row for CSE HOD
    const cseEntries = subjects.filter((s) => s.code === 'CS201');
    assert(cseEntries.length === 1, `CSE HOD should only see 1 entry for CS201, got ${cseEntries.length}`);
    assert(cseEntries[0].departmentIds.includes(cseId), 'Listed CS201 belongs to CSE');
    return `CSE HOD sees exactly ${subjects.length} authorized subjects with 0 leakage`;
  });

  // Check 11: HOD can edit subject without losing multi-department or year assignments
  await check('HOD can update subject while preserving multi-select and years', async () => {
    const res = await http('PUT', `/api/hod/subjects/${multiSubjectId}`, {
      token: multiHodToken,
      body: {
        code: 'CSIT301',
        name: 'Web Technology and Distributed Cloud',
        departmentIds: [cseId, itId],
        academicYears: ['2024-2028', '2025-2029'],
        years: [2, 3],
        semesters: [4, 5],
        regulations: ['2022'],
        credit: 4,
        maxMarks: 100,
        passMarks: 45, // updated pass marks
      },
    });
    assert(res.status === 200, `Update failed: ${res.status} ${JSON.stringify(res.body)}`);
    const updated = res.body.data;
    assert(updated.name === 'Web Technology and Distributed Cloud', 'Name updated');
    assert(updated.passMarks === 45, 'Pass marks updated to 45');
    assert(updated.departmentIds.length === 2, '2 departments preserved');
    assert(updated.academicYears.length === 2, '2 cohorts preserved');
    assert(updated.years.includes(2) && updated.years.includes(3), 'Study years preserved');
    return `Subject updated successfully with all multi-select departments and years intact`;
  });

  // Check 12: Cross-department mutation rejected (403 Forbidden)
  await check('HOD attempting to edit a subject outside their department is rejected (403)', async () => {
    // ECE HOD attempting to update CSE's CS201
    const res = await http('PUT', `/api/hod/subjects/${cseSubjectId}`, {
      token: eceHodToken,
      body: {
        code: 'CS201',
        name: 'Hacked Subject Name',
        departmentIds: [cseId],
      },
    });
    assert(res.status === 403, `Expected 403, got ${res.status} ${JSON.stringify(res.body)}`);
    return `403 Forbidden received: "${res.body.message}"`;
  });

  // Check 13: Deactivate & Reactivate subject by authorized HOD
  await check('HOD can deactivate and reactivate authorized subject', async () => {
    const deact = await http('PATCH', `/api/hod/subjects/${cseSubjectId}/status`, {
      token: cseHodToken,
      body: { status: 'INACTIVE' },
    });
    assert(deact.status === 200 && deact.body.data.status === 'INACTIVE', 'Subject deactivated');

    const react = await http('PATCH', `/api/hod/subjects/${cseSubjectId}/status`, {
      token: cseHodToken,
      body: { status: 'ACTIVE' },
    });
    assert(react.status === 200 && react.body.data.status === 'ACTIVE', 'Subject reactivated');
    return `CS201 status successfully toggled ACTIVE -> INACTIVE -> ACTIVE`;
  });

  // Check 14: Marks safeguard on delete
  await check('Subject with recorded marks cannot be deleted (409 Conflict)', async () => {
    // Attach an internal mark record referencing cseSubjectId
    const dummyStudent: any = await Student.create({
      user: studentUser._id,
      registerNumber: '7376241CS999',
      fullName: 'Test Student Marks Safeguard',
      department: cse._id,
      batch: batch2024._id,
      residentialType: 'DAY_SCHOLAR',
      year: 2,
      semester: 3,
      section: 'A',
      currentSemester: 3,
      status: 'ACTIVE',
    } as any);

    await InternalMark.create({
      student: dummyStudent._id,
      registerNumber: '7376241CS999',
      subject: cseSubjectId,
      subjectCode: 'CS201',
      subjectName: 'Data Structures and Algorithms',
      semesterNumber: 3,
      ia1: 42,
    } as any);

    const delRes = await http('DELETE', `/api/hod/subjects/${cseSubjectId}`, { token: cseHodToken });
    assert(delRes.status === 409, `Expected 409 due to existing marks, got ${delRes.status}`);
    assert(
      typeof delRes.body.message === 'string' && delRes.body.message.includes('recorded mark'),
      `Expected message about recorded marks, got: ${delRes.body.message}`
    );
    return `409 Conflict received as expected: "${delRes.body.message}"`;
  });

  // Check 15: Subject without marks can be deleted cleanly
  await check('Subject with no marks can be deleted cleanly by authorized HOD', async () => {
    // Create a temporary subject with no marks
    const temp = await http('POST', '/api/hod/subjects', {
      token: cseHodToken,
      body: {
        code: 'CSTEMP01',
        name: 'Temporary Elective',
        type: 'THEORY',
        departmentIds: [cseId],
        academicYears: ['2024-2028'],
        years: [4],
        semesters: [7],
        regulations: ['2022'],
        credit: 3,
        maxMarks: 100,
        passMarks: 50,
      },
    });
    assert(temp.status === 201, 'Temp subject created');
    const tempId = temp.body.data._id;

    const del = await http('DELETE', `/api/hod/subjects/${tempId}`, { token: cseHodToken });
    assert(del.status === 200, `Expected 200, got ${del.status}`);

    const verify = await http('GET', `/api/hod/subjects/${tempId}`, { token: cseHodToken });
    assert(verify.status === 404, `Deleted subject should not be found, got ${verify.status}`);
    return `Temporary subject CSTEMP01 deleted cleanly (404 on subsequent get)`;
  });

  // Check 16: Unauthorized roles (Faculty, Student, Anonymous) are blocked
  await check('Faculty, Student, and Anonymous requests are blocked with 401 / 403', async () => {
    const anon = await http('GET', '/api/hod/subjects');
    assert(anon.status === 401, `Anonymous expected 401, got ${anon.status}`);

    const fac = await http('GET', '/api/hod/subjects', { token: facToken });
    assert(fac.status === 403, `Faculty expected 403, got ${fac.status}`);

    const stud = await http('GET', '/api/hod/subjects', { token: studToken });
    assert(stud.status === 403, `Student expected 403, got ${stud.status}`);

    const facPost = await http('POST', '/api/hod/subjects', {
      token: facToken,
      body: { code: 'FAIL01', name: 'Fail' },
    });
    assert(facPost.status === 403, `Faculty post expected 403, got ${facPost.status}`);

    return `All non-admin/non-HOD callers properly blocked with 401/403`;
  });

  console.log('\n\n========== HOD SUBJECT MANAGEMENT VERIFICATION ==========');
  console.log('\n| # | Requirement | Status | Evidence |');
  console.log('|---|-------------|--------|----------|');
  for (const r of rows) {
    console.log(`| ${r.n} | ${r.requirement} | ${r.status} | ${r.evidence} |`);
  }

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.filter((r) => r.status === 'FAIL').length;
  console.log(`\nTOTAL ${rows.length}  PASS ${passed}  FAIL ${failed}`);

  await store.teardown();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
