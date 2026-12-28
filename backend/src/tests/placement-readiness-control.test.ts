/**
 * PLACEMENT READINESS CONTROL MODULE — FULL-STACK RUNTIME VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the real Express backend (`src/index.ts`) against an isolated local
 * JSON store (`useTemporaryLocalStore('placement-readiness-control')`) and tests:
 *   1. Default ~20 standard tasks seeded cleanly, editable, no 20-task hard cap
 *   2. Admin full CRUD, validation, duplicate blocking, activation, reordering
 *   3. Principal full task management across departments & years
 *   4. HOD department-scoped management + cross-dept / global refusal (403)
 *   5. Faculty & Student refusal on management routes (403); Faculty active-mentee read-only
 *   6. Year-wise (1st, 2nd, 3rd, Final Year) & Department-wise student task filtering
 *   7. Student completion toggles (`PENDING`/`COMPLETED`), dates & progress percentage
 *   8. Cross-student IDOR prevention & mismatch year/dept refusal
 *   9. Master task edit preserves historical completion snapshots
 *  10. Task archival when historical completions exist (zero completion loss) vs clean delete when unused
 *  11. Concurrent task creation & concurrent completion updates safety
 *  12. Existing Final Year (`/api/placements`) + Step 12 (`/api/placement-readiness`) coexistence
 *  13. Frontend wiring contract check (`Sidebar.tsx`, `PlacementReadinessControlView.tsx`, `client.ts`)
 *
 * Run: npm run test:placement-readiness-control
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('placement-readiness-control');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5155;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'prc-test-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
const rows: Array<{ n: number; name: string; status: Status; evidence: string }> = [];

function record(name: string, status: Status, evidence: string) {
  const n = rows.length + 1;
  rows.push({ n, name, status, evidence });
  console.log(`  [${status}] ${name}\n         ${evidence}`);
}

async function check(name: string, fn: () => Promise<string>) {
  try {
    const evidence = await fn();
    record(name, 'PASS', evidence);
  } catch (err: any) {
    record(name, 'FAIL', err?.message || String(err));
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
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Server did not become healthy');
}

async function login(username: string, password: string): Promise<string> {
  const r = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `login failed for ${username}: status=${r.status} body=${JSON.stringify(r.body)}`);
  return String(token);
}

async function main() {
  console.log(`\n### Placement Readiness Control test store: ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();
  console.log(`### Server ready on ${BASE}\n`);

  const {
    User,
    Department,
    Batch,
    Student,
    Faculty,
    MentorAssignment,
    AuditLog,
    PlacementReadinessTask,
    PlacementReadinessCompletion,
  } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const it: any = await Department.findOne({ code: 'IT' });
  assert(cse && ece && it, 'Missing bootstrapped departments CSE/ECE/IT');

  const batch: any = await Batch.create({ name: '2023-2027-PRC', startYear: 2023, endYear: 2027 });
  const passHash = bcrypt.hashSync('Test@1234', 10);

  const mkUser = (username: string, fullName: string, role: string, dept: any, extra: any = {}) =>
    User.create({
      username,
      passwordHash: passHash,
      role,
      email: `${username}@ksrce.test`,
      fullName,
      department: dept?._id,
      isActive: true,
      mustChangePassword: false,
      ...extra,
    } as any);

  const adminToken = await login('admin', 'Admin@12345');

  const principalUser: any = await mkUser('prc.principal', 'Dr Principal User', 'PRINCIPAL', null);
  const principalToken = await login('prc.principal', 'Test@1234');

  const hodCseUser: any = await mkUser('prc.hodcse', 'Dr CSE HOD', 'HOD', cse);
  const hodCseToken = await login('prc.hodcse', 'Test@1234');

  const hodEceUser: any = await mkUser('prc.hodece', 'Dr ECE HOD', 'HOD', ece);
  const hodEceToken = await login('prc.hodece', 'Test@1234');

  const facUser: any = await mkUser('prc.fac1', 'Dr Faculty One', 'FACULTY', cse);
  const fac1: any = await Faculty.create({
    user: facUser._id,
    employeeId: 'PRCFAC1',
    department: cse._id,
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const facToken = await login('prc.fac1', 'Test@1234');

  const mkStudent = async (reg: string, name: string, dept: any, year: number) => {
    const u: any = await mkUser(reg, name, 'STUDENT', dept);
    const stu: any = await Student.create({
      user: u._id,
      fullName: name,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      departmentId: dept._id,
      departmentCode: dept.code,
      section: 'A',
      year,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Test@1234');
    return { user: u, student: stu, id: String(stu._id), token };
  };

  const s1Cse = await mkStudent('731526101001', 'Aarav Y1 CSE', cse, 1);
  const s2Cse = await mkStudent('731525101002', 'Bhavna Y2 CSE', cse, 2);
  const s3Cse = await mkStudent('731524101003', 'Charan Y3 CSE', cse, 3);
  const s4Cse = await mkStudent('731523101004', 'Divya Y4 CSE', cse, 4);
  const s3Ece = await mkStudent('731524201005', 'Eswar Y3 ECE', ece, 3);

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  await MentorAssignment.create({
    student: s3Cse.student._id,
    mentor: fac1._id,
    department: cse._id,
    status: 'ACTIVE',
    assignedBy: adminUser._id,
  } as any);

  void hodCseUser;
  void hodEceUser;
  void principalUser;

  // ── 1. Default ~20 Tasks & Control Summary ───────────────────────────────
  await check('Default 20 standard placement readiness tasks are seeded on bootstrap', async () => {
    const res = await http('GET', '/api/placement-readiness/control/tasks', { token: adminToken });
    assert(res.status === 200, `status=${res.status}`);
    const tasks = res.body?.data?.tasks || [];
    const summary = res.body?.data?.summary;
    assert(tasks.length === 20, `expected 20 default tasks, got ${tasks.length}`);
    assert(summary?.totalTasks === 20 && summary?.activeTasks === 20, `summary=${JSON.stringify(summary)}`);
    assert(tasks.some((t: any) => t.title === 'Resume / CV Preparation'), 'missing Resume task');
    assert(tasks.some((t: any) => t.title === 'Placement Mock Test'), 'missing Placement Mock Test');
    return `seeded ${tasks.length} default tasks`;
  });

  // ── 2. Dynamic Task Creation beyond 20 + Field Validation + Duplicate Check ─
  let adminGlobalTaskId = '';
  let adminY1TaskId = '';
  let adminY2TaskId = '';
  let hodCseY3TaskId = '';
  let hodCseUnusedTaskId = '';

  await check('Admin validation rejects invalid or empty required fields (400)', async () => {
    const emptyTitle = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: { title: 'A', description: 'Valid desc', academicYear: 'ALL_YEARS', category: 'Aptitude & Reasoning' },
    });
    const noDesc = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: { title: 'Valid Task', description: '', academicYear: 'ALL_YEARS', category: 'Aptitude & Reasoning' },
    });
    const badYear = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: { title: 'Valid Task', description: 'Valid desc', academicYear: 'YEAR_99', category: 'Aptitude & Reasoning' },
    });
    assert(emptyTitle.status === 400 && noDesc.status === 400 && badYear.status === 400, `statuses: ${emptyTitle.status}, ${noDesc.status}, ${badYear.status}`);
    return 'empty title, empty description, invalid year all rejected 400';
  });

  await check('Admin adds dynamic task #21 (no 20-task limit) and duplicate title is refused (409)', async () => {
    const createRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'Git & Version Control Portfolio',
        description: 'Maintain public repositories with clean READMEs and commit history.',
        academicYear: 'ALL_YEARS',
        departmentScope: 'ALL',
        category: 'Projects & Practical',
        isRequired: true,
        isActive: true,
        displayOrder: 21,
      },
    });
    assert(createRes.status === 201, `create status=${createRes.status} body=${JSON.stringify(createRes.body)}`);
    adminGlobalTaskId = createRes.body?.data?.task?.id;
    assert(adminGlobalTaskId, 'missing created task id');

    const dupRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: '  git & version   control portfolio ',
        description: 'Duplicate task check.',
        academicYear: 'FIRST_YEAR',
        departmentScope: 'ALL',
        category: 'Projects & Practical',
        isRequired: true,
        isActive: true,
      },
    });
    assert(dupRes.status === 409, `duplicate status=${dupRes.status}`);
    return `task #21 created (${adminGlobalTaskId}), duplicate blocked 409`;
  });

  // ── 3. Admin Institution Tasks + Principal Strict Read-Only Enforcement ──
  // Policy update (Phase 1 / F-02 remediation): PRINCIPAL is college-wide READ-ONLY.
  // Admin (and Director) own institutional Y1/Y2 global task mutations; Principal
  // retains GET visibility across control & verification endpoints while all write
  // operations (POST, PUT, PATCH status/reorder, DELETE) fail closed with HTTP 403.
  await check('Admin creates Y1/Y2 global tasks while Principal has read-only GET access and 403 on mutations', async () => {
    const y1Res = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'First Year Orientation & Career Roadmap',
        description: 'Attend induction career briefing and outline 4-year learning milestones.',
        academicYear: 'FIRST_YEAR',
        departmentScope: 'ALL',
        category: 'Career & Research',
        isRequired: true,
        isActive: true,
        displayOrder: 22,
      },
    });
    const y2Res = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'Second Year Data Structures Foundation',
        description: 'Complete foundational arrays, linked lists, trees, and sorting modules.',
        academicYear: 'SECOND_YEAR',
        departmentScope: 'ALL',
        category: 'Technical & Coding',
        isRequired: true,
        isActive: true,
        displayOrder: 23,
      },
    });
    assert(y1Res.status === 201 && y2Res.status === 201, `y1=${y1Res.status}, y2=${y2Res.status}`);
    adminY1TaskId = y1Res.body.data.task.id;
    adminY2TaskId = y2Res.body.data.task.id;

    // Admin edit succeeds
    const editRes = await http('PUT', `/api/placement-readiness/control/tasks/${adminY2TaskId}`, {
      token: adminToken,
      body: { description: 'Complete foundational DSA and problem-solving worksheets.' },
    });
    assert(editRes.status === 200, `admin edit status=${editRes.status}`);

    // Principal GET /control/meta & /control/tasks succeed with read-only capabilities
    const pMeta = await http('GET', '/api/placement-readiness/control/meta', { token: principalToken });
    const pTasks = await http('GET', '/api/placement-readiness/control/tasks', { token: principalToken });
    assert(pMeta.status === 200 && pTasks.status === 200, `principal GET=${pMeta.status}/${pTasks.status}`);
    const caps = pMeta.body?.data?.capabilities || {};
    assert(
      caps.canManageTasks === false &&
        caps.canVerifySubmissions === false &&
        caps.isReadOnly === true &&
        caps.canManageAllDepartments === false,
      `unexpected principal capabilities: ${JSON.stringify(caps)}`
    );
    assert(
      Array.isArray(pTasks.body?.data?.tasks) &&
        pTasks.body.data.tasks.length > 0 &&
        pTasks.body.data.tasks.every((t: any) => t.canManage === false),
      'principal GET /control/tasks must serialize canManage=false'
    );

    // Principal write attempts MUST fail with 403
    const pCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: principalToken,
      body: {
        title: 'Unauthorized Principal Global Task',
        description: 'Must be refused for read-only Principal.',
        academicYear: 'FIRST_YEAR',
        departmentScope: 'ALL',
        category: 'Career & Research',
      },
    });
    const pEdit = await http('PUT', `/api/placement-readiness/control/tasks/${adminY2TaskId}`, {
      token: principalToken,
      body: { description: 'Principal unauthorized edit.' },
    });
    const pToggle = await http('PATCH', `/api/placement-readiness/control/tasks/${adminY2TaskId}/status`, {
      token: principalToken,
      body: { isActive: false },
    });
    const pReorder = await http('PATCH', '/api/placement-readiness/control/tasks/reorder', {
      token: principalToken,
      body: { items: [{ taskId: adminY2TaskId, displayOrder: 99 }] },
    });
    const pDelete = await http('DELETE', `/api/placement-readiness/control/tasks/${adminY2TaskId}`, {
      token: principalToken,
    });
    assert(
      pCreate.status === 403 &&
        pEdit.status === 403 &&
        pToggle.status === 403 &&
        pReorder.status === 403 &&
        pDelete.status === 403,
      `principal write statuses=${pCreate.status}/${pEdit.status}/${pToggle.status}/${pReorder.status}/${pDelete.status}`
    );

    return `Admin created Y1 (${adminY1TaskId}), Y2 (${adminY2TaskId}); Principal GET 200 (read-only), all 5 mutations 403`;
  });

  // ── 4. HOD Department Scoping & Cross-Department Boundaries ───────────────
  await check('CSE HOD creates department-scoped tasks but is refused global ALL or ECE tasks (403)', async () => {
    const globalAttempt = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'Unauthorized Global Task by HOD',
        description: 'Should fail for HOD.',
        academicYear: 'ALL_YEARS',
        departmentScope: 'ALL',
        category: 'Technical & Coding',
      },
    });
    assert(globalAttempt.status === 403, `HOD global returned ${globalAttempt.status}`);

    const crossDeptAttempt = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'Unauthorized ECE Task by CSE HOD',
        description: 'Should fail for cross department.',
        academicYear: 'THIRD_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(ece._id),
        category: 'Technical & Coding',
      },
    });
    assert(crossDeptAttempt.status === 403, `HOD cross-dept returned ${crossDeptAttempt.status}`);

    const cseRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'CSE System Design & Core DBMS Review',
        description: 'Complete CSE Year 3 core DBMS/OS interview readiness review.',
        academicYear: 'THIRD_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(cse._id),
        category: 'Technical & Coding',
        isRequired: true,
        isActive: true,
        displayOrder: 24,
      },
    });
    const unusedRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'CSE Temporary Seminar Check',
        description: 'Temporary unused task for deletion check.',
        academicYear: 'FINAL_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(cse._id),
        category: 'Communication & Language',
        isRequired: false,
        isActive: false,
        displayOrder: 25,
      },
    });
    assert(cseRes.status === 201 && unusedRes.status === 201, `cse=${cseRes.status} unused=${unusedRes.status}`);
    hodCseY3TaskId = cseRes.body.data.task.id;
    hodCseUnusedTaskId = unusedRes.body.data.task.id;

    // ECE HOD cannot edit/delete CSE HOD's task or filter CSE
    const eceEditCse = await http('PUT', `/api/placement-readiness/control/tasks/${hodCseY3TaskId}`, {
      token: hodEceToken,
      body: { title: 'Tampered Title' },
    });
    const eceFilterCse = await http('GET', `/api/placement-readiness/control/tasks?departmentId=${cse._id}`, {
      token: hodEceToken,
    });
    const cseEditGlobal = await http('PUT', `/api/placement-readiness/control/tasks/${adminGlobalTaskId}`, {
      token: hodCseToken,
      body: { title: 'HOD Tampering Global Task' },
    });
    assert(eceEditCse.status === 403 && eceFilterCse.status === 403 && cseEditGlobal.status === 403, `eceEdit=${eceEditCse.status} eceFilter=${eceFilterCse.status} cseGlobal=${cseEditGlobal.status}`);
    return 'HOD dept creation succeeded; ALL/cross-dept/global edit blocked with 403';
  });

  // ── 5. Faculty & Student Refusal on Control + Faculty Read-Only ───────────
  await check('Faculty and Students are refused Control APIs (403); Faculty reads active mentee progress only', async () => {
    const facMeta = await http('GET', '/api/placement-readiness/control/meta', { token: facToken });
    const facCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: facToken,
      body: { title: 'Fac Try', description: 'Fail', academicYear: 'ALL_YEARS', category: 'General' },
    });
    const stuCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: s3Cse.token,
      body: { title: 'Stu Try', description: 'Fail', academicYear: 'ALL_YEARS', category: 'General' },
    });
    const facUpdateStu = await http('PUT', `/api/placement-readiness/student/${s3Cse.id}/tasks/${adminGlobalTaskId}`, {
      token: facToken,
      body: { status: 'COMPLETED' },
    });
    const facReadMentee = await http('GET', `/api/placement-readiness/student/${s3Cse.id}/tasks`, { token: facToken });
    const facReadNonMentee = await http('GET', `/api/placement-readiness/student/${s3Ece.id}/tasks`, { token: facToken });

    assert(facMeta.status === 403 && facCreate.status === 403 && stuCreate.status === 403, 'control access leaked');
    assert(facUpdateStu.status === 403, `faculty completion write status=${facUpdateStu.status}`);
    assert(facReadMentee.status === 200 && facReadMentee.body?.data?.canUpdateCompletion === false, 'faculty read-only mentee failed');
    assert(facReadNonMentee.status === 403, `faculty non-mentee status=${facReadNonMentee.status}`);
    return 'Faculty & Student blocked 403 on control; Faculty active-mentee read-only verified';
  });

  // ── 6. Year-Wise & Department-Wise Filtering + Inactive Task Hiding ───────
  await check('Students across Year 1, 2, 3, 4 receive exact year+department active tasks', async () => {
    const [r1, r2, r3Cse, r3Ece, r4] = await Promise.all([
      http('GET', `/api/placement-readiness/student/${s1Cse.id}/tasks`, { token: s1Cse.token }),
      http('GET', `/api/placement-readiness/student/${s2Cse.id}/tasks`, { token: s2Cse.token }),
      http('GET', `/api/placement-readiness/student/self/tasks`, { token: s3Cse.token }),
      http('GET', `/api/placement-readiness/student/${s3Ece.id}/tasks`, { token: s3Ece.token }),
      http('GET', `/api/placement-readiness/student/${s4Cse.id}/tasks`, { token: s4Cse.token }),
    ]);

    const ids1 = new Set((r1.body?.data?.tasks || []).map((t: any) => t.taskId));
    const ids2 = new Set((r2.body?.data?.tasks || []).map((t: any) => t.taskId));
    const ids3Cse = new Set((r3Cse.body?.data?.tasks || []).map((t: any) => t.taskId));
    const ids3Ece = new Set((r3Ece.body?.data?.tasks || []).map((t: any) => t.taskId));
    const ids4 = new Set((r4.body?.data?.tasks || []).map((t: any) => t.taskId));

    // Year 1 sees global + Y1 only
    assert(ids1.has(adminGlobalTaskId) && ids1.has(adminY1TaskId), 'Y1 missing expected tasks');
    assert(!ids1.has(adminY2TaskId) && !ids1.has(hodCseY3TaskId), 'Y1 leaked Y2/Y3 tasks');

    // Year 2 sees global + Y2 only
    assert(ids2.has(adminGlobalTaskId) && ids2.has(adminY2TaskId), 'Y2 missing expected tasks');
    assert(!ids2.has(adminY1TaskId) && !ids2.has(hodCseY3TaskId), 'Y2 leaked Y1/Y3 tasks');

    // Year 3 CSE sees CSE Y3 task; Year 3 ECE does NOT see CSE Y3 task
    assert(ids3Cse.has(hodCseY3TaskId), 'Y3 CSE missing CSE dept task');
    assert(!ids3Ece.has(hodCseY3TaskId), 'Y3 ECE leaked CSE dept task');

    // Inactive CSE Y4 task is hidden from Y4 CSE
    assert(ids4.has(adminGlobalTaskId), 'Y4 missing global task');
    assert(!ids4.has(hodCseUnusedTaskId), 'Inactive task leaked to Y4 CSE');

    return `Y1=${ids1.size} tasks, Y2=${ids2.size} tasks, Y3_CSE=${ids3Cse.size}, Y3_ECE=${ids3Ece.size}, Y4=${ids4.size}`;
  });

  // ── 7 & 8. Evidence-First Submission + Reviewer Verification + Cross-Student IDOR ─
  await check('Blind student toggle is blocked (403); evidence submission & reviewer verification complete tasks cleanly', async () => {
    // Student cannot self-complete without evidence & verification
    const blockedSelfToggle = await http('PUT', `/api/placement-readiness/student/self/tasks/${hodCseY3TaskId}`, {
      token: s3Cse.token,
      body: { status: 'COMPLETED' },
    });
    assert(blockedSelfToggle.status === 403, `self toggle status=${blockedSelfToggle.status}`);

    // Submit evidence -> status is PENDING_VERIFICATION and progress remains 0%
    const subRes = await http('POST', `/api/placement-readiness/student/self/tasks/${hodCseY3TaskId}/evidence`, {
      token: s3Cse.token,
      body: { externalUrl: 'https://github.com/ksrce-demo/system-design-review' },
    });
    assert(subRes.status === 200, `submit evidence status=${subRes.status} body=${JSON.stringify(subRes.body)}`);
    const pendingItem = subRes.body?.data?.tasks?.find((t: any) => t.taskId === hodCseY3TaskId);
    assert(
      pendingItem?.verificationStatus === 'PENDING_VERIFICATION' && pendingItem?.status === 'PENDING',
      `expected PENDING_VERIFICATION/PENDING, got ${pendingItem?.verificationStatus}/${pendingItem?.status}`
    );
    assert(subRes.body?.data?.progress?.verifiedTasks === 0, 'unverified submission must not count as verified');

    // Authorized HOD approves CSE submission -> status becomes VERIFIED/COMPLETED & counts in progress
    const verifyRes = await http(
      'PATCH',
      `/api/placement-readiness/verification/submissions/${s3Cse.id}/${hodCseY3TaskId}`,
      {
        token: hodCseToken,
        body: { decision: 'APPROVE', remarks: 'Verified design notes' },
      }
    );
    assert(verifyRes.status === 200, `verify status=${verifyRes.status} body=${JSON.stringify(verifyRes.body)}`);

    const afterVerify = await http('GET', `/api/placement-readiness/student/self/tasks`, {
      token: s3Cse.token,
    });
    const verifiedItem = afterVerify.body?.data?.tasks?.find((t: any) => t.taskId === hodCseY3TaskId);
    assert(verifiedItem?.verificationStatus === 'VERIFIED' && verifiedItem?.status === 'COMPLETED' && Boolean(verifiedItem?.completedAt), 'verified task mismatch');
    assert(afterVerify.body?.data?.progress?.completedTasks === 1, `completedTasks=${afterVerify.body?.data?.progress?.completedTasks}`);
    assert(afterVerify.body?.data?.progress?.progressPercent > 0, 'progressPercent must be > 0');

    // Cross-student IDOR refusal
    const crossRead = await http('GET', `/api/placement-readiness/student/${s3Ece.id}/tasks`, { token: s3Cse.token });
    const crossWrite = await http('POST', `/api/placement-readiness/student/${s3Ece.id}/tasks/${adminGlobalTaskId}/evidence`, {
      token: s3Cse.token,
      body: { externalUrl: 'https://github.com/ksrce-demo/idor' },
    });
    // Out-of-scope task attempt by ECE student on CSE task
    const wrongDeptWrite = await http('POST', `/api/placement-readiness/student/${s3Ece.id}/tasks/${hodCseY3TaskId}/evidence`, {
      token: s3Ece.token,
      body: { externalUrl: 'https://github.com/ksrce-demo/wrong-dept' },
    });
    // Inactive task attempt
    const inactiveWrite = await http('POST', `/api/placement-readiness/student/${s4Cse.id}/tasks/${hodCseUnusedTaskId}/evidence`, {
      token: s4Cse.token,
      body: { externalUrl: 'https://github.com/ksrce-demo/inactive' },
    });

    assert(crossRead.status === 403 && crossWrite.status === 403, `IDOR read=${crossRead.status} write=${crossWrite.status}`);
    assert(wrongDeptWrite.status === 403, `wrongDeptWrite=${wrongDeptWrite.status}`);
    assert(inactiveWrite.status === 409, `inactiveWrite=${inactiveWrite.status}`);
    return `verified=1 (${afterVerify.body.data.progress.progressPercent}%), self-toggle/IDOR/wrong-dept 403, inactive 409`;
  });

  // ── 9 & 10. Reorder + Master Edit Snapshot Preservation + Archive vs Delete ─
  await check('Master task edit preserves student snapshot; deleting used task soft-archives with zero history loss', async () => {
    const beforeDoc: any = await PlacementReadinessCompletion.findOne({
      studentTaskKey: `${s3Cse.id}::${hodCseY3TaskId}`,
    }).lean();
    assert(beforeDoc?.taskTitleSnapshot === 'CSE System Design & Core DBMS Review', 'snapshot mismatch before edit');

    // Rename master task & reorder
    const editRes = await http('PUT', `/api/placement-readiness/control/tasks/${hodCseY3TaskId}`, {
      token: hodCseToken,
      body: { title: 'CSE Architecture & Core DBMS Mastery' },
    });
    assert(editRes.status === 200, `edit status=${editRes.status}`);

    const reorderRes = await http('PATCH', '/api/placement-readiness/control/tasks/reorder', {
      token: adminToken,
      body: { items: [{ taskId: adminGlobalTaskId, displayOrder: 2 }] },
    });
    assert(reorderRes.status === 200, `reorder status=${reorderRes.status}`);

    const afterEditSnapshot: any = await PlacementReadinessCompletion.findOne({
      studentTaskKey: `${s3Cse.id}::${hodCseY3TaskId}`,
    }).lean();
    assert(
      afterEditSnapshot?.taskTitleSnapshot === 'CSE System Design & Core DBMS Review',
      'master task edit overwrote historical completion snapshot!'
    );

    // Delete task WITH completion record -> soft archive
    const archiveRes = await http('DELETE', `/api/placement-readiness/control/tasks/${hodCseY3TaskId}`, {
      token: hodCseToken,
    });
    assert(archiveRes.status === 200 && archiveRes.body?.data?.archived === true, `archive=${JSON.stringify(archiveRes.body)}`);
    assert(archiveRes.body?.data?.preservedCompletionRecords === 1, 'preserved count mismatch');

    const studentAfterArchive = await http('GET', `/api/placement-readiness/student/self/tasks`, { token: s3Cse.token });
    const activeIds = (studentAfterArchive.body?.data?.tasks || []).map((t: any) => t.taskId);
    const historyRows = studentAfterArchive.body?.data?.historicalCompletions || [];
    assert(!activeIds.includes(hodCseY3TaskId), 'archived task stayed in active checklist');
    assert(historyRows.some((h: any) => h.taskId === hodCseY3TaskId), 'historical completion missing after archive');

    // Delete unused task -> hard removal
    const delUnused = await http('DELETE', `/api/placement-readiness/control/tasks/${hodCseUnusedTaskId}`, {
      token: hodCseToken,
    });
    assert(delUnused.status === 200 && delUnused.body?.data?.archived === false, 'unused delete should not archive');
    const gone = await PlacementReadinessTask.findById(hodCseUnusedTaskId);
    assert(!gone, 'unused deleted task still exists');
    return 'historical snapshot intact across edit+archive; unused task deleted cleanly';
  });

  // ── 11. Concurrency Safety ────────────────────────────────────────────────
  await check('Concurrent duplicate creates & rapid evidence submissions remain atomic without duplicates', async () => {
    await mkUser('prc.director', 'Dr Director User', 'DIRECTOR', null);
    const directorToken = await login('prc.director', 'Test@1234');
    const dupRace = await Promise.all([
      http('POST', '/api/placement-readiness/control/tasks', {
        token: adminToken,
        body: {
          title: 'Concurrent Race Unique Task',
          description: 'Testing serialized creation lock.',
          academicYear: 'ALL_YEARS',
          departmentScope: 'ALL',
          category: 'Technical & Coding',
        },
      }),
      http('POST', '/api/placement-readiness/control/tasks', {
        token: directorToken,
        body: {
          title: 'Concurrent Race Unique Task',
          description: 'Competing request.',
          academicYear: 'ALL_YEARS',
          departmentScope: 'ALL',
          category: 'Technical & Coding',
        },
      }),
    ]);
    const codes = dupRace.map((r) => r.status).sort();
    assert(codes[0] === 201 && codes[1] === 409, `expected [201,409], got ${JSON.stringify(codes)}`);

    // Rapid parallel evidence updates by Student Y4 on same task
    await Promise.all([
      http('POST', `/api/placement-readiness/student/${s4Cse.id}/tasks/${adminGlobalTaskId}/evidence`, {
        token: s4Cse.token,
        body: { externalUrl: 'https://github.com/ksrce-demo/portfolio-v1' },
      }),
      http('POST', `/api/placement-readiness/student/${s4Cse.id}/tasks/${adminGlobalTaskId}/evidence`, {
        token: s4Cse.token,
        body: { externalUrl: 'https://github.com/ksrce-demo/portfolio-v2' },
      }),
      http('POST', `/api/placement-readiness/student/${s4Cse.id}/tasks/${adminGlobalTaskId}/evidence`, {
        token: s4Cse.token,
        body: { externalUrl: 'https://github.com/ksrce-demo/portfolio-v3' },
      }),
    ]);
    const countRows = await PlacementReadinessCompletion.countDocuments({
      studentTaskKey: `${s4Cse.id}::${adminGlobalTaskId}`,
    });
    assert(countRows === 1, `expected 1 completion row under race, got ${countRows}`);
    return 'concurrent race serialized cleanly: [201, 409], 1 completion row persisted';
  });

  // ── 12. Existing Final Year & Step 12 Regression Coexistence + Audit Logs ──
  await check('Final Year placement, Step 12 checklist, and audit trail coexist intact', async () => {
    const placeInit = await http('POST', `/api/placements/student/${s4Cse.id}`, {
      token: adminToken,
      body: { overallStatus: 'TRAINING', trainingStatus: 'IN_PROGRESS', trainingProgress: 50 },
    });
    const y4Tasks = await http('GET', `/api/placement-readiness/student/${s4Cse.id}/tasks`, { token: s4Cse.token });
    const y4Step12 = await http('GET', `/api/placement-readiness/student/${s4Cse.id}`, { token: s4Cse.token });
    const principalStep12Write = await http('PUT', `/api/placement-readiness/student/${s4Cse.id}/items/RESUME`, {
      token: principalToken,
      body: { status: 'IN_PROGRESS' },
    });
    const audits = (await AuditLog.find({ action: { $regex: '^PLACEMENT_TASK_' } }).lean()) as any[];

    assert(placeInit.status === 200 || placeInit.status === 201, `placement status=${placeInit.status}`);
    assert(y4Tasks.body?.data?.finalYearPlacementSummary?.overallStatus === 'TRAINING', 'Final Year summary missing');
    assert(y4Step12.status === 200 && y4Step12.body?.data?.categories?.length === 9, 'Step 12 broken');
    assert(principalStep12Write.status === 403, `Step 12 Principal write returned ${principalStep12Write.status}`);
    assert(audits.length >= 5, `expected >=5 PLACEMENT_TASK_* audit rows, got ${audits.length}`);
    return `Final Year placement + Step 12 + ${audits.length} audit logs intact`;
  });

  // ── 12b. Activation Toggle Propagation + Multi-Dept HOD + Restart Idempotency ─
  await check('Status toggle updates student task visibility immediately; multi-dept HOD & restart idempotency hold', async () => {
    const toggleOff = await http('PATCH', `/api/placement-readiness/control/tasks/${adminGlobalTaskId}/status`, {
      token: adminToken,
      body: { isActive: false },
    });
    assert(toggleOff.status === 200 && toggleOff.body?.data?.task?.isActive === false, 'toggleOff failed');

    const y4Hidden = await http('GET', `/api/placement-readiness/student/${s4Cse.id}/tasks`, { token: s4Cse.token });
    assert(!(y4Hidden.body?.data?.tasks || []).some((t: any) => t.taskId === adminGlobalTaskId), 'deactivated task stayed visible to student');

    const toggleOn = await http('PATCH', `/api/placement-readiness/control/tasks/${adminGlobalTaskId}/status`, {
      token: adminToken,
      body: { isActive: true },
    });
    assert(toggleOn.status === 200 && toggleOn.body?.data?.task?.isActive === true, 'toggleOn failed');

    const y4Restored = await http('GET', `/api/placement-readiness/student/${s4Cse.id}/tasks`, { token: s4Cse.token });
    assert((y4Restored.body?.data?.tasks || []).some((t: any) => t.taskId === adminGlobalTaskId), 'reactivated task missing for student');

    // Multi-department HOD authorization
    await mkUser('prc.hodmulti', 'Dr Multi HOD', 'HOD', cse, { departmentIds: [cse._id, it._id] });
    const multiToken = await login('prc.hodmulti', 'Test@1234');
    const itRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: multiToken,
      body: {
        title: 'IT Cloud Certification Track',
        description: 'Multi-dept HOD creates IT-specific track.',
        academicYear: 'THIRD_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(it._id),
        category: 'Certifications',
      },
    });
    const multiEceRefused = await http('POST', '/api/placement-readiness/control/tasks', {
      token: multiToken,
      body: {
        title: 'Unauthorized ECE Track',
        description: 'Must be refused.',
        academicYear: 'THIRD_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(ece._id),
        category: 'Certifications',
      },
    });
    assert(itRes.status === 201 && multiEceRefused.status === 403, `multi IT=${itRes.status} ECE=${multiEceRefused.status}`);

    // Restart idempotency check
    const beforeBootstrapCount = await PlacementReadinessTask.countDocuments();
    const { ensureSystemBootstrap } = await import('../database/bootstrap.js');
    await ensureSystemBootstrap();
    const afterBootstrapCount = await PlacementReadinessTask.countDocuments();
    assert(beforeBootstrapCount === afterBootstrapCount, `bootstrap modified tasks count: ${beforeBootstrapCount} -> ${afterBootstrapCount}`);

    return 'status toggle propagated immediately, multi-dept HOD enforced, restart preserved catalogue';
  });

  // ── 13. Frontend Contract Wiring Verification ──────────────────────────────
  await check('Frontend Sidebar, Dashboards, ControlView, and Client API are wired consistently', async () => {
    const frontendSrc = path.resolve(process.cwd(), '..', 'frontend', 'src');
    const sidebar = fs.readFileSync(path.join(frontendSrc, 'components', 'common', 'Sidebar.tsx'), 'utf8');
    const appTsx = fs.readFileSync(path.join(frontendSrc, 'App.tsx'), 'utf8');
    const adminDash = fs.readFileSync(path.join(frontendSrc, 'pages', 'admin', 'AdminDashboard.tsx'), 'utf8');
    const principalDash = fs.readFileSync(path.join(frontendSrc, 'pages', 'principal', 'PrincipalDashboard.tsx'), 'utf8');
    const hodDash = fs.readFileSync(path.join(frontendSrc, 'pages', 'hod', 'HodDashboard.tsx'), 'utf8');
    const controlView = fs.readFileSync(path.join(frontendSrc, 'components', 'placement', 'PlacementReadinessControlView.tsx'), 'utf8');
    const readinessView = fs.readFileSync(path.join(frontendSrc, 'components', 'placement', 'PlacementReadinessView.tsx'), 'utf8');

    const keys = sidebar.match(/key: 'placement-readiness-control'/g) || [];
    assert(keys.length === 3, `expected 3 role sidebar entries (ADMIN/PRINCIPAL/HOD), got ${keys.length}`);
    assert(appTsx.includes("currentTab !== 'placement-readiness-control'"), 'App.tsx Principal guard missing');
    assert(adminDash.includes('PlacementReadinessControlView'), 'AdminDashboard missing control view');
    assert(principalDash.includes('PlacementReadinessControlView'), 'PrincipalDashboard missing control view');
    assert(hodDash.includes('PlacementReadinessControlView'), 'HodDashboard missing control view');
    assert(controlView.includes('Total Tasks') && controlView.includes('Active Tasks') && controlView.includes('Add New Task'), 'Control UI missing required elements');
    assert(readinessView.includes('DynamicTasksSection') && readinessView.includes('studentTasks'), 'Student readiness view missing dynamic tasks integration');
    return 'All 3 control role portals, Principal guard, ControlView & Student dynamic tasks verified';
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n${'='.repeat(72)}`);
  console.log(`PLACEMENT READINESS CONTROL: ${passed}/${rows.length} PASS, ${failed} FAIL`);
  console.log(`${'='.repeat(72)}\n`);

  await store.teardown();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error('FATAL', err);
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
