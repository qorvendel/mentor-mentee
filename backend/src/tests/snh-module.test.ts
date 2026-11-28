/**
 * SNH (SCIENCE & HUMANITIES) CROSS-DEPARTMENT MENTOR-MENTEE TEST SUITE
 * ============================================================================
 * Verifies all 12 requirements for the SNH Module:
 *  1. Admin can create, edit, delete, and allocate SNH records.
 *  2. Principal and HOD can view and review SNH records according to permissions.
 *  3. Cross-department student-to-mentor allocation works (IT -> ECE, CSE -> MECH).
 *  4. Same-department matching is NOT enforced.
 *  5. A mentor can receive up to 20 SNH mentees.
 *  6. The 21st allocation is rejected (400 Bad Request).
 *  7. Remaining students are NOT automatically allocated.
 *  8. Admin can manually allocate unassigned students to another mentor.
 *  9. SNH dashboard displays only SNH data.
 * 10. Normal Mentor dashboard data and functionality remain unchanged.
 * 11. Role-based access is enforced on backend APIs (401 / 403 guards).
 * 12. Duplicate active allocations for the same student are prevented.
 * ============================================================================
 */

import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import { currentAcademicYear } from '../utils/academicYear.util.js';

const store = useTemporaryLocalStore('snh-module-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5099;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'snh-secret-test-key-for-local-verification';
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
      /* wait */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Server never became healthy');
}

async function main() {
  console.log(`\n### SNH Local file store ready at ${store.dataDir}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const {
    User,
    Student,
    Faculty,
    Department,
    Batch,
    MentorAssignment,
    SnhMentorAssignment,
  } = await import('../models/index.js');

  const passwordHash = bcrypt.hashSync('Password@123', 10);

  // 1. Authenticate Admin
  const adminLogin = await http('POST', '/api/auth/login', {
    body: { username: 'admin', password: 'Admin@12345' },
  });
  assert(adminLogin.status === 200, 'Admin login failed');
  const adminToken = adminLogin.body.data.token;

  // 2. Fetch seeded departments
  const cseDept = await Department.findOne({ code: 'CSE' });
  const itDept = await Department.findOne({ code: 'IT' });
  const eceDept = await Department.findOne({ code: 'ECE' });
  const mechDept = await Department.findOne({ code: 'MECH' });
  assert(cseDept && itDept && eceDept && mechDept, 'Departments CSE, IT, ECE, MECH must exist');

  // SNH eligibility follows the same batch-derived year rule as Class
  // Management, so the fixture cohort must be the current academic year's
  // admissions batch (not a hardcoded 2024-2028 cohort).
  const firstYearStart = Number(currentAcademicYear().slice(0, 4));
  const firstYearBatchName = `${firstYearStart}-${firstYearStart + 4}`;
  let batch: any = await Batch.findOne({ name: firstYearBatchName });
  if (!batch) {
    batch = await Batch.create({
      name: firstYearBatchName,
      startYear: firstYearStart,
      endYear: firstYearStart + 4,
      isActive: true,
    });
  }
  assert(batch, `Batch ${firstYearBatchName} must exist`);

  // 3. Create Principal User
  const principalUser = await User.create({
    username: 'snh_principal',
    email: 'principal_snh@ksrce.test',
    passwordHash,
    role: 'PRINCIPAL',
    fullName: 'Dr. SNH Principal',
    department: cseDept._id,
    isActive: true,
  });

  const principalLogin = await http('POST', '/api/auth/login', {
    body: { username: 'snh_principal', password: 'Password@123' },
  });
  assert(principalLogin.status === 200, 'Principal login failed');
  const principalToken = principalLogin.body.data.token;

  // 4. Create HOD User (CSE)
  const hodUser = await User.create({
    username: 'snh_hod_cse',
    email: 'hod_cse_snh@ksrce.test',
    passwordHash,
    role: 'HOD',
    fullName: 'Dr. SNH CSE HOD',
    department: cseDept._id,
    isActive: true,
  });

  const hodLogin = await http('POST', '/api/auth/login', {
    body: { username: 'snh_hod_cse', password: 'Password@123' },
  });
  assert(hodLogin.status === 200, 'HOD login failed');
  const hodToken = hodLogin.body.data.token;

  // 5. Create Mentors from DIFFERENT departments:
  // - Mentor 1: ECE Department (Dr. ECE Mentor)
  // - Mentor 2: Mechanical Department (Dr. Mech Mentor)
  const eceMentorUser = await User.create({
    username: 'ece_mentor_1',
    email: 'ece_mentor@ksrce.test',
    passwordHash,
    role: 'FACULTY',
    fullName: 'Dr. ECE Mentor',
    department: eceDept._id,
    isActive: true,
  });
  const eceMentor = await Faculty.create({
    user: eceMentorUser._id,
    employeeId: 'EMP_ECE_01',
    department: eceDept._id,
    designation: 'Associate Professor',
    isActive: true,
  });

  const mechMentorUser = await User.create({
    username: 'mech_mentor_1',
    email: 'mech_mentor@ksrce.test',
    passwordHash,
    role: 'FACULTY',
    fullName: 'Dr. Mech Mentor',
    department: mechDept._id,
    isActive: true,
  });
  const mechMentor = await Faculty.create({
    user: mechMentorUser._id,
    employeeId: 'EMP_MECH_01',
    department: mechDept._id,
    designation: 'Professor',
    isActive: true,
  });

  // 6. Create 25 First-Year Students from different departments:
  // - 10 IT Students (year: 1)
  // - 10 CSE Students (year: 1)
  // - 5 ECE Students (year: 1)
  const itStudents: any[] = [];
  for (let i = 1; i <= 10; i++) {
    const sUser = await User.create({
      username: `731524IT${100 + i}`,
      email: `it_student_${i}@ksrce.test`,
      passwordHash,
      role: 'STUDENT',
      fullName: `IT Student ${i}`,
      department: itDept._id,
      isActive: true,
    });
    const s = await Student.create({
      user: sUser._id,
      registerNumber: `731524IT${100 + i}`,
      fullName: `IT Student ${i}`,
      department: itDept._id,
      batch: batch._id,
      year: 1,
      residentialType: 'DAY_SCHOLAR',
      isActive: true,
    });
    itStudents.push(s);
  }

  const cseStudents: any[] = [];
  for (let i = 1; i <= 10; i++) {
    const sUser = await User.create({
      username: `731524CS${100 + i}`,
      email: `cs_student_${i}@ksrce.test`,
      passwordHash,
      role: 'STUDENT',
      fullName: `CSE Student ${i}`,
      department: cseDept._id,
      isActive: true,
    });
    const s = await Student.create({
      user: sUser._id,
      registerNumber: `731524CS${100 + i}`,
      fullName: `CSE Student ${i}`,
      department: cseDept._id,
      batch: batch._id,
      year: 1,
      residentialType: 'DAY_SCHOLAR',
      isActive: true,
    });
    cseStudents.push(s);
  }

  const eceStudents: any[] = [];
  for (let i = 1; i <= 5; i++) {
    const sUser = await User.create({
      username: `731524EC${100 + i}`,
      email: `ec_student_${i}@ksrce.test`,
      passwordHash,
      role: 'STUDENT',
      fullName: `ECE Student ${i}`,
      department: eceDept._id,
      isActive: true,
    });
    const s = await Student.create({
      user: sUser._id,
      registerNumber: `731524EC${100 + i}`,
      fullName: `ECE Student ${i}`,
      department: eceDept._id,
      batch: batch._id,
      year: 1,
      residentialType: 'DAY_SCHOLAR',
      isActive: true,
    });
    eceStudents.push(s);
  }

  // Also seed a NORMAL assignment for a second-year student to verify zero cross-contamination
  const normalStudentUser = await User.create({
    username: '731523CS099',
    email: 'normal_student@ksrce.test',
    passwordHash,
    role: 'STUDENT',
    fullName: 'Normal Second Year Student',
    department: cseDept._id,
    isActive: true,
  });
  const normalStudent = await Student.create({
    user: normalStudentUser._id,
    registerNumber: '731523CS099',
    fullName: 'Normal Second Year Student',
    department: cseDept._id,
    batch: batch._id,
    year: 2,
    residentialType: 'DAY_SCHOLAR',
    isActive: true,
  });
  await MentorAssignment.create({
    student: normalStudent._id,
    mentor: eceMentor._id,
    department: cseDept._id,
    assignedFrom: '2026-01-01',
    status: 'ACTIVE',
    assignedBy: adminUserLogin(),
  });

  function adminUserLogin() {
    return adminLogin.body.data.user._id || adminLogin.body.data.user.id;
  }

  const initialNormalAssignmentsCount = await MentorAssignment.countDocuments({ status: 'ACTIVE' });

  console.log('\n--- EXECUTING SNH VERIFICATION CHECKS ---\n');

  // TEST 1: Cross-department student-to-mentor allocation (IT student -> ECE mentor)
  await check('Cross-department allocation: IT students allocated to ECE mentor', async () => {
    // Allocate 5 IT students to ECE mentor
    const studentIds = itStudents.slice(0, 5).map((s) => s._id.toString());
    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: eceMentor._id.toString(),
        studentIds,
        notes: 'Cross-dept batch: IT to ECE',
      },
    });

    assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.assignedCount === 5, `Expected 5 assigned, got ${res.body.data.assignedCount}`);
    assert(res.body.data.newMenteeCount === 5, `Expected mentee count 5, got ${res.body.data.newMenteeCount}`);
    assert(res.body.data.remainingCapacity === 15, `Expected 15 remaining capacity, got ${res.body.data.remainingCapacity}`);

    // Verify stored record has studentDept IT and mentorDept ECE
    const records = await SnhMentorAssignment.find({ mentor: eceMentor._id, status: 'ACTIVE' });
    assert(records.length === 5, 'Stored records must equal 5');
    assert(records[0].studentDepartment.toString() === itDept._id.toString(), 'Student dept must be IT');
    assert(records[0].mentorDepartment.toString() === eceDept._id.toString(), 'Mentor dept must be ECE');

    return `Allocated 5 IT students to ECE mentor (${records.length} active records, cross-dept confirmed)`;
  });

  // TEST 2: Same-department matching is not enforced (Mix students from CSE & MECH to ECE mentor)
  await check('Same-department matching is NOT enforced: Mixing CSE students with ECE mentor', async () => {
    // Allocate 5 CSE students to the same ECE mentor (total now 10)
    const studentIds = cseStudents.slice(0, 5).map((s) => s._id.toString());
    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: eceMentor._id.toString(),
        studentIds,
        notes: 'Cross-dept batch: CSE to ECE',
      },
    });

    assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.newMenteeCount === 10, `Expected 10 total mentees, got ${res.body.data.newMenteeCount}`);
    assert(res.body.data.remainingCapacity === 10, `Expected 10 remaining capacity, got ${res.body.data.remainingCapacity}`);

    return `ECE mentor now has 10 mixed mentees (5 IT + 5 CSE), zero department restriction`;
  });

  // TEST 3: Duplicate allocation prevention
  await check('Duplicate allocation prevention: Student cannot receive duplicate SNH allocation', async () => {
    // Try allocating student 1 (already assigned) again to Mech mentor
    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: mechMentor._id.toString(),
        studentIds: [itStudents[0]._id.toString()],
      },
    });

    assert(res.status === 400, `Expected 400 for duplicate, got ${res.status}`);
    assert(res.body.message.includes('already have an active SNH mentor'), `Unexpected message: ${res.body.message}`);

    return `Duplicate allocation rejected with 400: "${res.body.message}"`;
  });

  // TEST 4: A mentor can receive up to 20 SNH mentees
  await check('A mentor can receive up to 20 SNH mentees', async () => {
    // ECE mentor currently has 10. Allocate 10 more (5 IT + 5 CSE) to reach exactly 20.
    const moreStudentIds = [
      ...itStudents.slice(5, 10).map((s) => s._id.toString()),
      ...cseStudents.slice(5, 10).map((s) => s._id.toString()),
    ];
    assert(moreStudentIds.length === 10, 'Must have 10 more students');

    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: eceMentor._id.toString(),
        studentIds: moreStudentIds,
        notes: 'Filling to 20 cap',
      },
    });

    assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.newMenteeCount === 20, `Expected 20 mentees, got ${res.body.data.newMenteeCount}`);
    assert(res.body.data.remainingCapacity === 0, `Expected 0 remaining capacity, got ${res.body.data.remainingCapacity}`);

    const activeCount = await SnhMentorAssignment.countDocuments({ mentor: eceMentor._id, status: 'ACTIVE' });
    assert(activeCount === 20, `Expected exactly 20 active assignments, got ${activeCount}`);

    return `ECE mentor reached exactly 20 mentees (capacity = 0)`;
  });

  // TEST 5: The 21st allocation is rejected
  await check('The 21st allocation is rejected (capacity limit strictly enforced)', async () => {
    // ECE mentor already has 20. Attempt to allocate 1 ECE student (21st mentee).
    const extraStudentId = eceStudents[0]._id.toString();
    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: eceMentor._id.toString(),
        studentIds: [extraStudentId],
      },
    });

    assert(res.status === 400, `Expected 400, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(
      res.body.message.includes('21st allocation is rejected') ||
        res.body.message.includes('maximum capacity') ||
        res.body.message.includes('limit exceeded'),
      `Unexpected error message: ${res.body.message}`
    );

    // Verify still exactly 20
    const activeCount = await SnhMentorAssignment.countDocuments({ mentor: eceMentor._id, status: 'ACTIVE' });
    assert(activeCount === 20, 'Mentor active count must remain 20');

    return `21st allocation rejected with 400: "${res.body.message}"`;
  });

  // TEST 6: Remaining students are NOT automatically allocated
  await check('Remaining students are NOT automatically allocated to another mentor', async () => {
    // Check that Mech mentor still has 0 mentees
    const mechCount = await SnhMentorAssignment.countDocuments({ mentor: mechMentor._id, status: 'ACTIVE' });
    assert(mechCount === 0, `Mech mentor must have 0 mentees, got ${mechCount}`);

    // Check that eceStudents[0] is still unassigned
    const asgn = await SnhMentorAssignment.findOne({ student: eceStudents[0]._id, status: 'ACTIVE' });
    assert(!asgn, 'Student eceStudents[0] must remain unassigned');

    return `Rejected student remained unassigned; Mech mentor still has 0 mentees (no automatic rollover)`;
  });

  // TEST 7: Admin can manually allocate unassigned students to another mentor
  await check('Admin can manually allocate unassigned students to another mentor', async () => {
    // Manually allocate 5 ECE students to Mech mentor (Mechanical mentor)
    const eceIds = eceStudents.map((s) => s._id.toString());
    const res = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: mechMentor._id.toString(),
        studentIds: eceIds,
        notes: 'Manual allocation to second mentor',
      },
    });

    assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body.data.assignedCount === 5, `Expected 5 assigned, got ${res.body.data.assignedCount}`);
    assert(res.body.data.newMenteeCount === 5, `Expected 5 mentees, got ${res.body.data.newMenteeCount}`);
    assert(res.body.data.remainingCapacity === 15, `Expected 15 remaining capacity, got ${res.body.data.remainingCapacity}`);

    return `5 ECE students manually allocated to Mech mentor (now 5/20)`;
  });

  // TEST 8: Admin can create, edit, and delete SNH records (CRUD)
  await check('Admin CRUD operations on SNH records (create, edit, delete)', async () => {
    // 1. Create a 6th student in ECE
    const extraUser = await User.create({
      username: '731524EC106',
      email: 'ec_extra@ksrce.test',
      passwordHash,
      role: 'STUDENT',
      fullName: 'ECE Extra Student',
      department: eceDept._id,
      isActive: true,
    });
    const extraStudent = await Student.create({
      user: extraUser._id,
      registerNumber: '731524EC106',
      fullName: 'ECE Extra Student',
      department: eceDept._id,
      batch: batch._id,
      year: 1,
      residentialType: 'DAY_SCHOLAR',
      isActive: true,
    });

    // Create SNH Record
    const createRes = await http('POST', '/api/snh/records', {
      token: adminToken,
      body: {
        studentId: extraStudent._id.toString(),
        mentorId: mechMentor._id.toString(),
        notes: 'Individual created record',
      },
    });
    assert(createRes.status === 201, `Create failed: ${JSON.stringify(createRes.body)}`);
    const recordId = createRes.body.data.assigned[0].assignmentId;
    assert(recordId, 'Must return created assignment ID');

    // Edit SNH Record (update notes and reason)
    const updateRes = await http('PUT', `/api/snh/records/${recordId}`, {
      token: adminToken,
      body: {
        notes: 'Updated notes by Admin',
        changeReason: 'Admin corrected notes',
      },
    });
    assert(updateRes.status === 200, `Update failed: ${JSON.stringify(updateRes.body)}`);
    assert(updateRes.body.data.notes === 'Updated notes by Admin', 'Notes must be updated');

    // Delete SNH Record
    const deleteRes = await http('DELETE', `/api/snh/records/${recordId}`, {
      token: adminToken,
    });
    assert(deleteRes.status === 200, `Delete failed: ${JSON.stringify(deleteRes.body)}`);
    assert(deleteRes.body.data.deleted === true, 'Deleted flag must be true');

    // Verify record is gone
    const recordAfter = await SnhMentorAssignment.findById(recordId);
    assert(!recordAfter, 'Record must be deleted');

    return `Created record ${recordId}, updated notes successfully, and deleted record (student unassigned)`;
  });

  // TEST 9: Principal and HOD can view and review SNH records according to permissions
  await check('Principal and HOD permissions: View/review allowed (200), mutations blocked (403)', async () => {
    // Principal GET dashboard -> 200
    const princDash = await http('GET', '/api/snh/dashboard', { token: principalToken });
    assert(princDash.status === 200, `Principal dashboard failed with ${princDash.status}`);

    // HOD GET dashboard -> 200
    const hodDash = await http('GET', '/api/snh/dashboard', { token: hodToken });
    assert(hodDash.status === 200, `HOD dashboard failed with ${hodDash.status}`);

    // Principal GET mentors -> 200
    const princMentors = await http('GET', '/api/snh/mentors', { token: principalToken });
    assert(princMentors.status === 200, `Principal mentors failed with ${princMentors.status}`);

    // HOD GET students -> 200
    const hodStudents = await http('GET', '/api/snh/students', { token: hodToken });
    assert(hodStudents.status === 200, `HOD students failed with ${hodStudents.status}`);

    // Principal POST allocate -> MUST BE 403 (Admin only)
    const princAllocate = await http('POST', '/api/snh/allocate', {
      token: principalToken,
      body: { mentorId: mechMentor._id.toString(), studentIds: [itStudents[0]._id.toString()] },
    });
    assert(princAllocate.status === 403, `Principal allocate should be 403, got ${princAllocate.status}`);

    // HOD POST allocate -> MUST BE 403 (Admin only)
    const hodAllocate = await http('POST', '/api/snh/allocate', {
      token: hodToken,
      body: { mentorId: mechMentor._id.toString(), studentIds: [itStudents[0]._id.toString()] },
    });
    assert(hodAllocate.status === 403, `HOD allocate should be 403, got ${hodAllocate.status}`);

    // HOD DELETE record -> MUST BE 403
    const hodDelete = await http('DELETE', '/api/snh/records/dummy-id', { token: hodToken });
    assert(hodDelete.status === 403, `HOD delete should be 403, got ${hodDelete.status}`);

    return `Principal & HOD get 200 on view/review endpoints; get 403 on mutate endpoints`;
  });

  // TEST 10: Anonymous requests are rejected (401)
  await check('Anonymous access rejected with 401 on all SNH endpoints', async () => {
    const r1 = await http('GET', '/api/snh/dashboard');
    assert(r1.status === 401, `Expected 401, got ${r1.status}`);

    const r2 = await http('POST', '/api/snh/allocate', { body: {} });
    assert(r2.status === 401, `Expected 401, got ${r2.status}`);

    return `401 Unauthorized enforced when no JWT token provided`;
  });

  // TEST 11: SNH dashboard displays only SNH data (independent counts)
  await check('SNH dashboard displays only SNH data and correct cross-dept flow counts', async () => {
    const res = await http('GET', '/api/snh/dashboard', { token: adminToken });
    assert(res.status === 200, `Dashboard failed with ${res.status}`);
    const data = res.body.data;

    // Total assigned in SNH is 25 (20 for ECE mentor + 5 for Mech mentor)
    assert(data.summary.totalAssigned === 25, `Expected 25 assigned in SNH, got ${data.summary.totalAssigned}`);
    assert(data.summary.maxMenteesPerMentor === 20, 'Max mentees per mentor must report 20');
    assert(data.summary.fullMentorsCount === 1, `Expected 1 full mentor (ECE), got ${data.summary.fullMentorsCount}`);
    assert(data.summary.activeMentorsCount === 2, `Expected 2 active mentors (ECE + Mech), got ${data.summary.activeMentorsCount}`);

    // Verify cross department flows are reported
    assert(data.crossDepartmentFlows.length > 0, 'Cross-department flows must be reported');

    return `SNH Dashboard: totalAssigned=25, fullMentors=1, activeMentors=2, maxCap=20, flows=${data.crossDepartmentFlows.length}`;
  });

  // TEST 11b: First-year eligibility must come from the current academic year's
  // batch, never from a stale stored `year: 1` on an older cohort.
  await check('First-year eligibility excludes stale year:1 students from older cohorts', async () => {
    const oldBatch = await Batch.findOne({ name: '2024-2028' });
    assert(oldBatch, 'Batch 2024-2028 must exist for the stale-year fixture');

    const staleStudents: any[] = [];
    for (let i = 1; i <= 2; i++) {
      const registerNumber = `STALE2024YR1${i}`;
      const sUser = await User.create({
        username: `stale_year_one_${i}`,
        email: `stale_year_one_${i}@ksrce.test`,
        passwordHash,
        role: 'STUDENT',
        fullName: `Stale Year One Student ${i}`,
        department: itDept._id,
        isActive: true,
      });
      staleStudents.push(
        await Student.create({
          user: sUser._id,
          registerNumber,
          fullName: `Stale Year One Student ${i}`,
          department: itDept._id,
          batch: oldBatch._id,
          year: 1,
          residentialType: 'DAY_SCHOLAR',
          isActive: true,
        })
      );
    }

    const listRes = await http('GET', '/api/snh/students?limit=100', { token: adminToken });
    assert(listRes.status === 200, `Students list failed: ${listRes.status}`);
    const listedRegisters = new Set(
      (listRes.body.data.students || []).map((s: any) => s.register_number)
    );
    for (const s of staleStudents) {
      assert(
        !listedRegisters.has(s.registerNumber),
        `Stale student ${s.registerNumber} must not appear in the SNH student list`
      );
    }

    const dashRes = await http('GET', '/api/snh/dashboard', { token: adminToken });
    assert(dashRes.status === 200, `Dashboard failed: ${dashRes.status}`);
    const { summary } = dashRes.body.data;
    assert(
      summary.totalFirstYearStudents === listRes.body.data.total,
      `Dashboard first-year count ${summary.totalFirstYearStudents} != eligible students ${listRes.body.data.total}`
    );
    assert(
      summary.totalUnassigned === Math.max(0, summary.totalFirstYearStudents - summary.totalAssigned),
      `Unassigned count ${summary.totalUnassigned} is not derived from the eligible population`
    );

    const staleAllocation = await http('POST', '/api/snh/allocate', {
      token: adminToken,
      body: {
        mentorId: mechMentor._id.toString(),
        studentIds: [staleStudents[0]._id.toString()],
      },
    });
    assert(staleAllocation.status === 400, 'Allocating a stale year:1 student must be rejected');
    assert(
      String(staleAllocation.body.message || '').includes('reserved for first-year students'),
      `Unexpected rejection message: ${staleAllocation.body.message}`
    );

    return `Excluded ${staleStudents.length} stale year:1 students; eligible=${summary.totalFirstYearStudents}, assigned=${summary.totalAssigned}, unassigned=${summary.totalUnassigned}`;
  });

  // TEST 12: Normal Mentor dashboard data and functionality remain unchanged
  await check('Normal Mentor dashboard counts and records remain completely unchanged', async () => {
    const finalNormalAssignmentsCount = await MentorAssignment.countDocuments({ status: 'ACTIVE' });
    assert(
      finalNormalAssignmentsCount === initialNormalAssignmentsCount,
      `Normal assignments changed! Initial: ${initialNormalAssignmentsCount}, Final: ${finalNormalAssignmentsCount}`
    );

    // Call normal admin overview endpoint
    const normalOverview = await http('GET', '/api/admin/overview/dashboard', { token: adminToken });
    assert(normalOverview.status === 200, `Normal overview failed with ${normalOverview.status}`);

    return `Normal MentorAssignment count unchanged (${finalNormalAssignmentsCount}); normal dashboard 200 OK`;
  });

  console.log('\n================== SNH VERIFICATION RESULTS ==================\n');
  console.table(rows);

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.filter((r) => r.status === 'FAIL').length;
  console.log(`TOTAL: ${rows.length} | PASS: ${passed} | FAIL: ${failed}\n`);

  if (failed > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('Test runner fatal error:', err);
  process.exit(1);
});
