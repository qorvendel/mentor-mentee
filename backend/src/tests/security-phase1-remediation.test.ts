/**
 * PHASE 1 HIGH-SEVERITY CYBERSECURITY REMEDIATION REGRESSION SUITE
 * ===========================================================================
 * Isolated end-to-end verification against temporary local store (`useTemporaryLocalStore`)
 * + in-process Mock Ollama server (never touches live `backend/data` or `storage/uploads`).
 *
 * Covers the three code/authorization findings from CYBER_SECURITY_AUDIT_REPORT_2026-12-27.md:
 *   F-01 (H-4):   HOD cross-department SNH data isolation & departmentless fail-closed 403
 *   F-02 (M-11B): PRINCIPAL strict college-wide read-only enforcement on Placement Readiness Control
 *   F-03:         Confidential counselling narrative redaction for STUDENT and PRINCIPAL across
 *                 Student profile, Counselling APIs, and AI Copilot (including outbound LLM prompts)
 *
 * Run: npx tsx src/tests/security-phase1-remediation.test.ts
 */
import httpNode from 'node:http';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('security-phase1-remediation');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5094;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'phase1-remediation-test-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

// Deterministic mock AI provider: disable Gemini/external grammar, route Copilot to local mock Ollama.
process.env.GEMINI_API_KEY = '';
process.env.AI_API_KEY = '';
process.env.OLLAMA_MODEL = 'qwen3:8b';
process.env.OLLAMA_TIMEOUT_MS = '4000';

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
  console.log(`  [${status}] ${n}. ${requirement}\n         evidence: ${evidence}`);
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

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const contentType = res.headers.get('content-type') || '';
  const buffer = Buffer.from(await res.arrayBuffer());
  let parsed: any = null;
  if (contentType.includes('application/json')) {
    try {
      parsed = JSON.parse(buffer.toString('utf8'));
    } catch {
      parsed = buffer.toString('utf8');
    }
  } else {
    parsed = buffer.toString('utf8');
  }
  return { status: res.status, headers: res.headers, body: parsed, buffer, rawText: buffer.toString('utf8') };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = res.body?.data?.token || res.body?.token;
  assert(res.status === 200 && token, `Login failed for ${username}: status=${res.status}`);
  return token;
}

const CANARY_SECRETS = [
  'CANARY_CONCERN_SECRET_901',
  'CANARY_OBSERVATION_SECRET_902',
  'CANARY_CHALLENGE_SECRET_903',
  'CANARY_SKILL_SECRET_904',
  'CANARY_ACTIONPLAN_SECRET_905',
  'CANARY_CORRECTIVE_SECRET_906',
  'CANARY_EXPECTED_SECRET_907',
  'CANARY_FEEDBACK_SECRET_908',
  'CANARY_REMARKS_SECRET_909',
] as const;

const RESTRICTED_KEYS = [
  'concern_reason',
  'concernReason',
  'discussion_observation',
  'discussionObservation',
  'challenge_observed',
  'challengeObserved',
  'skill_needing_improvement',
  'skillNeedingImprovement',
  'action_plan',
  'actionPlan',
  'corrective_action',
  'correctiveAction',
  'expected_improvement',
  'expectedImprovement',
  'student_feedback',
  'studentFeedback',
  'mentor_remarks',
  'mentorRemarks',
] as const;

function assertNoCanaries(payload: unknown, label: string) {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? null);
  for (const canary of CANARY_SECRETS) {
    assert(!text.includes(canary), `${label} leaked confidential canary "${canary}"`);
  }
}

function assertRecordSanitized(rec: any, label: string) {
  assert(rec && typeof rec === 'object', `${label}: expected object row`);
  assert(rec.restricted === true, `${label}: expected restricted=true`);
  for (const key of RESTRICTED_KEYS) {
    assert(rec[key] === undefined, `${label}: sensitive key "${key}" should be omitted`);
  }
  assertNoCanaries(rec, label);
}

let mockOllamaRef: httpNode.Server | null = null;

async function main() {
  const capturedChatBodies: any[] = [];
  const mockOllama = httpNode.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] }));
        return;
      }
      if (req.url === '/api/chat' && req.method === 'POST') {
        try {
          capturedChatBodies.push(JSON.parse(raw));
        } catch {
          capturedChatBodies.push({ raw });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'qwen3:8b',
            message: {
              role: 'assistant',
              content: 'MOCK_COPILOT_REPLY: Quantitative academic metrics reviewed safely.',
            },
            done: true,
          })
        );
        return;
      }
      res.writeHead(404);
      res.end('Not Found');
    });
  });

  mockOllamaRef = mockOllama;
  await new Promise<void>((resolve) => mockOllama.listen(0, '127.0.0.1', resolve));
  const mockPort = (mockOllama.address() as any).port;
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${mockPort}`;

  console.log(`\n### Security Phase 1 isolated store: ${store.dataDir}`);
  console.log(`### Mock Ollama listening on http://127.0.0.1:${mockPort}`);

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real backend server listening on ${BASE}\n`);

  const {
    User,
    Department,
    Batch,
    Faculty,
    Student,
    MentorAssignment,
    SnhMentorAssignment,
    CounsellingRecord,
  } = await import('../models/index.js');
  const { currentAcademicYear, getAcademicYearStart } = await import('../utils/academicYear.util.js');

  const acadYear = currentAcademicYear();
  const acadStart = getAcademicYearStart(acadYear) ?? 2026;

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const it: any = await Department.findOne({ code: 'IT' });
  assert(cse && ece && it, 'Missing bootstrapped departments CSE/ECE/IT');

  // Batch Y1 (SNH eligible) and Batch Y2 (upper-year student for mentoring/PR checks)
  const batchY1Name = `${acadStart}-${acadStart + 4}`;
  const batchY2Name = `${acadStart - 1}-${acadStart + 3}`;
  const batchY1: any =
    (await Batch.findOne({ name: batchY1Name })) ||
    (await Batch.create({
      name: batchY1Name,
      startYear: acadStart,
      endYear: acadStart + 4,
    }));
  const batchY2: any =
    (await Batch.findOne({ name: batchY2Name })) ||
    (await Batch.create({
      name: batchY2Name,
      startYear: acadStart - 1,
      endYear: acadStart + 3,
    }));

  const passHash = bcrypt.hashSync('Phase1@1234', 10);
  const mkUser = (username: string, role: string, dept: any, extra: any = {}) =>
    User.create({
      username,
      passwordHash: passHash,
      role,
      email: `${username}@ksrce.test`,
      fullName: username.toUpperCase(),
      department: dept ? dept._id : null,
      isActive: true,
      mustChangePassword: false,
      ...extra,
    } as any);

  const adminToken = await login('admin', 'Admin@12345');
  const adminUser: any = await User.findOne({ username: 'admin' });
  const enableFiveDomain = await http('PUT', '/api/admin/settings', {
    token: adminToken,
    body: { fiveDomainMentoringEnabled: true },
  });
  assert(enableFiveDomain.status === 200, `enable five-domain failed=${enableFiveDomain.status}`);

  await mkUser('p1.director', 'DIRECTOR', null);
  const directorToken = await login('p1.director', 'Phase1@1234');

  await mkUser('p1.principal', 'PRINCIPAL', null);
  const principalToken = await login('p1.principal', 'Phase1@1234');

  await mkUser('p1.hodcse', 'HOD', cse);
  const hodCseToken = await login('p1.hodcse', 'Phase1@1234');

  await mkUser('p1.hodece', 'HOD', ece);
  const hodEceToken = await login('p1.hodece', 'Phase1@1234');

  await mkUser('p1.hodmulti', 'HOD', cse, { departmentIds: [cse._id, it._id] });
  const hodMultiToken = await login('p1.hodmulti', 'Phase1@1234');

  await mkUser('p1.hodnone', 'HOD', null, { departmentIds: [] });
  const hodNoneToken = await login('p1.hodnone', 'Phase1@1234');

  // Faculty across CSE, ECE, IT
  const facCseUser: any = await mkUser('p1.faccse', 'FACULTY', cse);
  const facCse: any = await Faculty.create({
    user: facCseUser._id,
    employeeId: 'P1FACCSE',
    department: cse._id,
    departmentId: cse._id,
    departmentCode: 'CSE',
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const facCseToken = await login('p1.faccse', 'Phase1@1234');

  const facEceUser: any = await mkUser('p1.facece', 'FACULTY', ece);
  const facEce: any = await Faculty.create({
    user: facEceUser._id,
    employeeId: 'P1FACECE',
    department: ece._id,
    departmentId: ece._id,
    departmentCode: 'ECE',
    designation: 'Assistant Professor',
    isActive: true,
  } as any);

  const facItUser: any = await mkUser('p1.facit', 'FACULTY', it);
  const facIt: any = await Faculty.create({
    user: facItUser._id,
    employeeId: 'P1FACIT',
    department: it._id,
    departmentId: it._id,
    departmentCode: 'IT',
    designation: 'Assistant Professor',
    isActive: true,
  } as any);

  const mkStudent = async (reg: string, name: string, dept: any, batch: any, mentorFac?: any) => {
    const u: any = await mkUser(reg.toLowerCase(), 'STUDENT', dept);
    const stu: any = await Student.create({
      user: u._id,
      fullName: name,
      registerNumber: reg,
      email: `${reg.toLowerCase()}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      departmentId: dept._id,
      departmentCode: dept.code,
      academicYear: acadYear,
      batch: batch._id,
      mentor: mentorFac?._id,
      section: 'A',
      residentialType: 'DAY_SCHOLAR',
      parent: {},
      siblings: [],
      school: {},
      isActive: true,
    } as any);
    const token = await login(reg.toLowerCase(), 'Phase1@1234');
    return { user: u, student: stu, id: String(stu._id), token, reg, name };
  };

  // First-year SNH students (CSE, ECE, IT)
  const snhCseStu = await mkStudent('731526104001', 'Alpha SNH CSE Student', cse, batchY1);
  const snhEceStu = await mkStudent('731526106001', 'Bravo SNH ECE Student', ece, batchY1);
  const snhItStu = await mkStudent('731526205001', 'Charlie SNH IT Student', it, batchY1);

  // Seed SNH records:
  // 1) CSE student allocated to CSE mentor
  // 2) ECE student allocated to ECE mentor
  // 3) IT student allocated to IT mentor
  const snhCseRec: any = await SnhMentorAssignment.create({
    student: snhCseStu.student._id,
    mentor: facCse._id,
    studentDepartment: cse._id,
    mentorDepartment: cse._id,
    academicYear: acadYear,
    assignedFrom: new Date(),
    status: 'ACTIVE',
    assignedBy: adminUser._id,
    notes: 'CSE SNH Record',
  });
  const snhEceRec: any = await SnhMentorAssignment.create({
    student: snhEceStu.student._id,
    mentor: facEce._id,
    studentDepartment: ece._id,
    mentorDepartment: ece._id,
    academicYear: acadYear,
    assignedFrom: new Date(),
    status: 'ACTIVE',
    assignedBy: adminUser._id,
    notes: 'ECE SNH Record',
  });
  await SnhMentorAssignment.create({
    student: snhItStu.student._id,
    mentor: facIt._id,
    studentDepartment: it._id,
    mentorDepartment: it._id,
    academicYear: acadYear,
    assignedFrom: new Date(),
    status: 'ACTIVE',
    assignedBy: adminUser._id,
    notes: 'IT SNH Record',
  });

  // Upper-year CSE student mentored by facCse with confidential counselling canary narratives
  const cseMentee = await mkStudent('731525104011', 'Deepak CSE Mentee', cse, batchY2, facCse);
  await MentorAssignment.create({
    student: cseMentee.student._id,
    mentor: facCse._id,
    department: cse._id,
    departmentId: cse._id,
    departmentCode: 'CSE',
    academicYear: acadYear,
    assignedFrom: new Date(Date.now() - 30 * 86400000),
    status: 'ACTIVE',
    assignedBy: adminUser._id,
  } as any);

  const todayIso = new Date().toISOString().slice(0, 10);
  await CounsellingRecord.create({
    student: cseMentee.student._id,
    studentId: cseMentee.student._id,
    mentor: facCse._id,
    mentorId: facCse._id,
    departmentId: cse._id,
    departmentCode: 'CSE',
    academicYear: acadYear,
    date: todayIso,
    sessionDate: todayIso,
    followUpDate: todayIso,
    category: 'Academic Development',
    categories: ['Academic Development'],
    discussionWith: ['student'],
    recordKind: 'INDIVIDUAL',
    concernReason: 'CANARY_CONCERN_SECRET_901',
    discussionObservation: 'CANARY_OBSERVATION_SECRET_902',
    challengeObserved: 'CANARY_CHALLENGE_SECRET_903',
    skillNeedingImprovement: 'CANARY_SKILL_SECRET_904',
    actionPlan: 'CANARY_ACTIONPLAN_SECRET_905',
    correctiveAction: 'CANARY_CORRECTIVE_SECRET_906',
    expectedImprovement: 'CANARY_EXPECTED_SECRET_907',
    studentFeedback: 'CANARY_FEEDBACK_SECRET_908',
    mentorRemarks: 'CANARY_REMARKS_SECRET_909',
    status: 'Completed',
  } as any);

  // =========================================================================
  // SECTION 1: F-01 — HOD CROSS-DEPARTMENT SNH ISOLATION
  // =========================================================================
  await check('F-01: ADMIN, DIRECTOR, and PRINCIPAL retain college-wide SNH access across CSE/ECE/IT', async () => {
    for (const [label, tok] of [
      ['ADMIN', adminToken],
      ['DIRECTOR', directorToken],
      ['PRINCIPAL', principalToken],
    ] as const) {
      const [dash, studs, recs, recDetail, exp] = await Promise.all([
        http('GET', '/api/snh/dashboard', { token: tok }),
        http('GET', '/api/snh/students?limit=50', { token: tok }),
        http('GET', '/api/snh/records?limit=50', { token: tok }),
        http('GET', `/api/snh/records/${snhEceRec._id}`, { token: tok }),
        http('GET', '/api/snh/export?format=csv', { token: tok }),
      ]);
      assert(dash.status === 200 && studs.status === 200 && recs.status === 200, `${label} read statuses: ${dash.status}/${studs.status}/${recs.status}`);
      assert(recDetail.status === 200, `${label} record detail status=${recDetail.status}`);
      assert(exp.status === 200, `${label} export status=${exp.status}`);
      const stuRegs = new Set((studs.body?.data?.students || []).map((s: any) => s.register_number || s.registerNumber));
      assert(
        stuRegs.has(snhCseStu.reg) && stuRegs.has(snhEceStu.reg) && stuRegs.has(snhItStu.reg),
        `${label} missing college-wide students: ${JSON.stringify([...stuRegs])}`
      );
      assert(
        exp.rawText.includes(snhCseStu.reg) && exp.rawText.includes(snhEceStu.reg),
        `${label} CSV export missing college-wide rows`
      );
    }
    return 'ADMIN, DIRECTOR, and PRINCIPAL see CSE + ECE + IT SNH records & CSV exports';
  });

  await check('F-01: CSE HOD sees only CSE SNH data across dashboard, mentors, mentees, students, records, and exports', async () => {
    const [dash, mentors, mentees, studs, recs, recCse, csvExp, xlsxExp, pdfExp] = await Promise.all([
      http('GET', '/api/snh/dashboard', { token: hodCseToken }),
      http('GET', '/api/snh/mentors', { token: hodCseToken }),
      http('GET', `/api/snh/mentors/${facCse._id}/mentees`, { token: hodCseToken }),
      http('GET', '/api/snh/students?limit=50', { token: hodCseToken }),
      http('GET', '/api/snh/records?limit=50', { token: hodCseToken }),
      http('GET', `/api/snh/records/${snhCseRec._id}`, { token: hodCseToken }),
      http('GET', '/api/snh/export?format=csv', { token: hodCseToken }),
      http('GET', '/api/snh/export?format=xlsx', { token: hodCseToken }),
      http('GET', '/api/snh/export?format=pdf', { token: hodCseToken }),
    ]);

    assert(dash.status === 200 && mentors.status === 200 && mentees.status === 200, `statuses ${dash.status}/${mentors.status}/${mentees.status}`);
    assert(studs.status === 200 && recs.status === 200 && recCse.status === 200, `statuses ${studs.status}/${recs.status}/${recCse.status}`);
    assert(csvExp.status === 200 && xlsxExp.status === 200 && pdfExp.status === 200, `export statuses ${csvExp.status}/${xlsxExp.status}/${pdfExp.status}`);

    // Students contain ONLY CSE
    const studList = studs.body?.data?.students || [];
    assert(studList.length > 0 && studList.every((s: any) => String(s.department_code || s.departmentCode) === 'CSE'), 'non-CSE student leaked in /students');
    assert(studList.some((s: any) => (s.register_number || s.registerNumber) === snhCseStu.reg), 'CSE student missing');

    // Mentors contain ONLY CSE faculty
    const mentorList = mentors.body?.data?.mentors || [];
    assert(mentorList.length > 0 && mentorList.every((m: any) => String(m.department_code || m.departmentCode) === 'CSE'), 'non-CSE mentor leaked in /mentors');

    // Mentees contain ONLY CSE
    const menteeList = mentees.body?.data?.mentees || [];
    assert(menteeList.some((m: any) => (m.register_number || m.registerNumber) === snhCseStu.reg), 'CSE mentee missing');
    assert(!JSON.stringify(menteeList).includes(snhEceStu.reg), 'ECE student leaked in mentor mentees');

    // Records contain ONLY CSE
    const recList = recs.body?.data?.records || [];
    assert(recList.length > 0 && !JSON.stringify(recList).includes(snhEceStu.reg) && !JSON.stringify(recList).includes(snhItStu.reg), 'cross-dept record leaked in /records');

    // CSV contains CSE only, no ECE/IT
    assert(csvExp.rawText.includes(snhCseStu.reg) && !csvExp.rawText.includes(snhEceStu.reg) && !csvExp.rawText.includes(snhItStu.reg), 'CSV export leaked non-CSE student');

    // XLSX binary contains CSE only, no ECE/IT
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxExp.buffer as any);
    let xlsxText = '';
    wb.eachSheet((ws) => ws.eachRow((row) => { xlsxText += ' ' + JSON.stringify(row.values); }));
    assert(xlsxText.includes(snhCseStu.reg) && !xlsxText.includes(snhEceStu.reg) && !xlsxText.includes(snhItStu.reg), 'XLSX export leaked non-CSE student');

    // PDF header sanity
    assert(pdfExp.buffer.slice(0, 5).toString('ascii') === '%PDF-', 'PDF export invalid header');

    return 'CSE HOD scoped strictly to CSE across all 7 endpoints & CSV/XLSX/PDF exports';
  });

  await check('F-01: CSE HOD blocked (403) on cross-department ?department=, ?mentorId=, :mentorId/mentees, :id, and export overrides', async () => {
    const attempts = await Promise.all([
      http('GET', `/api/snh/dashboard?department=${ece._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/mentors?department=${ece._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/mentors/${facEce._id}/mentees`, { token: hodCseToken }),
      http('GET', `/api/snh/students?department=${ece._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/records?department=${ece._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/records?mentorId=${facEce._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/records/${snhEceRec._id}`, { token: hodCseToken }),
      http('GET', `/api/snh/export?format=csv&department=${ece._id}`, { token: hodCseToken }),
    ]);
    assert(attempts.every((r) => r.status === 403), `expected all 403, got ${attempts.map((r) => r.status).join(',')}`);
    return 'All 8 cross-department override/IDOR attempts returned 403';
  });

  await check('F-01: Multi-department HOD (CSE+IT) accesses CSE & IT only (403 on ECE); departmentless HOD fails closed (403)', async () => {
    const multiStuds = await http('GET', '/api/snh/students?limit=50', { token: hodMultiToken });
    const multiIt = await http('GET', `/api/snh/records?department=${it._id}`, { token: hodMultiToken });
    const multiEce = await http('GET', `/api/snh/records?department=${ece._id}`, { token: hodMultiToken });
    const multiEceDetail = await http('GET', `/api/snh/records/${snhEceRec._id}`, { token: hodMultiToken });

    assert(multiStuds.status === 200 && multiIt.status === 200, `multi statuses=${multiStuds.status}/${multiIt.status}`);
    const multiRegs = new Set((multiStuds.body?.data?.students || []).map((s: any) => s.register_number || s.registerNumber));
    assert(multiRegs.has(snhCseStu.reg) && multiRegs.has(snhItStu.reg) && !multiRegs.has(snhEceStu.reg), `unexpected multiRegs=${JSON.stringify([...multiRegs])}`);
    assert(multiEce.status === 403 && multiEceDetail.status === 403, `multi ECE blocked=${multiEce.status}/${multiEceDetail.status}`);

    const deptless = await Promise.all([
      http('GET', '/api/snh/dashboard', { token: hodNoneToken }),
      http('GET', '/api/snh/mentors', { token: hodNoneToken }),
      http('GET', `/api/snh/mentors/${facCse._id}/mentees`, { token: hodNoneToken }),
      http('GET', '/api/snh/students', { token: hodNoneToken }),
      http('GET', '/api/snh/records', { token: hodNoneToken }),
      http('GET', `/api/snh/records/${snhCseRec._id}`, { token: hodNoneToken }),
      http('GET', '/api/snh/export?format=csv', { token: hodNoneToken }),
    ]);
    assert(deptless.every((r) => r.status === 403), `departmentless statuses=${deptless.map((r) => r.status).join(',')}`);
    return 'Multi-dept HOD scoped to [CSE, IT] and 403 on ECE; departmentless HOD 403 across all 7 routes';
  });

  // =========================================================================
  // SECTION 2: F-02 — PRINCIPAL READ-ONLY ON PLACEMENT READINESS CONTROL
  // =========================================================================
  await check('F-02: PRINCIPAL retains Control/Verification GET views (200) while all mutations fail closed (403); ADMIN/DIRECTOR/HOD preserved', async () => {
    // Admin creates a task + Director creates a task + HOD creates CSE dept task
    const adminCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'Phase1 Admin Institutional Task',
        description: 'Global placement readiness baseline task.',
        academicYear: 'ALL_YEARS',
        departmentScope: 'ALL',
        category: 'Career & Research',
      },
    });
    const dirCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: directorToken,
      body: {
        title: 'Phase1 Director Institutional Task',
        description: 'Director retains full task creation.',
        academicYear: 'SECOND_YEAR',
        departmentScope: 'ALL',
        category: 'Technical & Coding',
      },
    });
    const hodCreate = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'Phase1 CSE HOD Dept Task',
        description: 'Department-scoped placement check.',
        academicYear: 'SECOND_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(cse._id),
        category: 'Technical & Coding',
      },
    });
    assert(adminCreate.status === 201 && dirCreate.status === 201 && hodCreate.status === 201, `creates=${adminCreate.status}/${dirCreate.status}/${hodCreate.status}`);
    const adminTaskId = adminCreate.body.data.task.id;

    // Student submits evidence URL so Principal can test verification GET + 403 review
    const subRes = await http('POST', `/api/placement-readiness/student/self/tasks/${adminTaskId}/evidence`, {
      token: cseMentee.token,
      body: { externalUrl: 'https://github.com/ksrce-demo/phase1-portfolio' },
    });
    assert(subRes.status === 200, `student submit=${subRes.status}`);

    // Principal GETs succeed with read-only metadata
    const [pMeta, pTasks, pSubs] = await Promise.all([
      http('GET', '/api/placement-readiness/control/meta', { token: principalToken }),
      http('GET', '/api/placement-readiness/control/tasks', { token: principalToken }),
      http('GET', '/api/placement-readiness/verification/submissions', { token: principalToken }),
    ]);
    assert(pMeta.status === 200 && pTasks.status === 200 && pSubs.status === 200, `principal GETs=${pMeta.status}/${pTasks.status}/${pSubs.status}`);
    assert(
      pMeta.body?.data?.capabilities?.canManageTasks === false &&
        pMeta.body?.data?.capabilities?.canVerifySubmissions === false &&
        pMeta.body?.data?.capabilities?.isReadOnly === true,
      `bad principal caps=${JSON.stringify(pMeta.body?.data?.capabilities)}`
    );
    assert((pTasks.body?.data?.tasks || []).every((t: any) => t.canManage === false), 'Principal saw canManage=true on a task');

    // Principal mutations MUST ALL return 403
    const pWrites = await Promise.all([
      http('POST', '/api/placement-readiness/control/tasks', {
        token: principalToken,
        body: { title: 'Principal Illegal Task', description: 'Must fail', academicYear: 'ALL_YEARS', departmentScope: 'ALL', category: 'General' },
      }),
      http('PUT', `/api/placement-readiness/control/tasks/${adminTaskId}`, {
        token: principalToken,
        body: { title: 'Principal Illegal Edit' },
      }),
      http('PATCH', `/api/placement-readiness/control/tasks/${adminTaskId}/status`, {
        token: principalToken,
        body: { isActive: false },
      }),
      http('PATCH', '/api/placement-readiness/control/tasks/reorder', {
        token: principalToken,
        body: { items: [{ taskId: adminTaskId, displayOrder: 99 }] },
      }),
      http('DELETE', `/api/placement-readiness/control/tasks/${adminTaskId}`, { token: principalToken }),
      http('PATCH', `/api/placement-readiness/verification/submissions/${cseMentee.id}/${adminTaskId}`, {
        token: principalToken,
        body: { decision: 'APPROVE', remarks: 'Unauthorized Principal approve' },
      }),
      http('PATCH', `/api/placement-readiness/verification/submissions/${cseMentee.id}/${adminTaskId}`, {
        token: principalToken,
        body: { decision: 'REJECT', remarks: 'Unauthorized Principal reject' },
      }),
    ]);
    assert(pWrites.every((r) => r.status === 403), `expected all 403 for Principal writes, got ${pWrites.map((r) => r.status).join(',')}`);

    // Director can still approve submission legitimately
    const dirApprove = await http('PATCH', `/api/placement-readiness/verification/submissions/${cseMentee.id}/${adminTaskId}`, {
      token: directorToken,
      body: { decision: 'APPROVE', remarks: 'Verified by Director.' },
    });
    assert(dirApprove.status === 200, `director approve=${dirApprove.status}`);
    return 'PRINCIPAL read-only verified across all 7 write/verify paths (403); ADMIN/DIRECTOR/HOD intact';
  });

  // =========================================================================
  // SECTION 3: F-03 — CONFIDENTIAL COUNSELLING NARRATIVE EXPOSURE
  // =========================================================================
  await check('F-03: STUDENT (self) & PRINCIPAL receive zero confidential narratives from Student profile or Counselling APIs', async () => {
    for (const [label, tok] of [
      ['STUDENT', cseMentee.token],
      ['PRINCIPAL', principalToken],
    ] as const) {
      const stuProfile = await http('GET', `/api/students/${cseMentee.id}`, { token: tok });
      assert(stuProfile.status === 200, `${label} /students/:id status=${stuProfile.status}`);
      assertNoCanaries(stuProfile.rawText, `${label} /students/:id`);
      const pRecords = stuProfile.body?.data?.counsellingRecords || [];
      assert(pRecords.length === 1, `${label} expected 1 summary row in /students/:id (keys=${Object.keys(stuProfile.body?.data || {}).join(',')})`);
      assertRecordSanitized(pRecords[0], `${label} /students/:id counsellingRecords[0]`);

      const perStudent = await http('GET', `/api/counselling/${cseMentee.id}`, { token: tok });
      assert(perStudent.status === 200, `${label} /counselling/:studentId status=${perStudent.status}`);
      assertNoCanaries(perStudent.rawText, `${label} /counselling/:studentId`);
      const listA = Array.isArray(perStudent.body?.data) ? perStudent.body.data : [];
      assert(listA.length === 1, `${label} expected 1 row in /counselling/:studentId`);
      assertRecordSanitized(listA[0], `${label} /counselling/:studentId[0]`);

      const allRecords = await http('GET', `/api/counselling/records?studentId=${cseMentee.id}`, { token: tok });
      assertNoCanaries(allRecords.rawText, `${label} /counselling/records`);
      if (label === 'STUDENT') {
        assert(allRecords.status === 403, `STUDENT /counselling/records expected 403, got ${allRecords.status}`);
      } else {
        assert(allRecords.status === 200, `${label} /counselling/records status=${allRecords.status}`);
        const listB = allRecords.body?.data?.records || [];
        assert(listB.length === 1, `${label} expected 1 row in /counselling/records`);
        assertRecordSanitized(listB[0], `${label} /counselling/records[0]`);
      }
    }
    return 'All 9 canary strings & all 18 confidential keys stripped for STUDENT and PRINCIPAL across all 3 endpoints';
  });

  await check('F-03: STUDENT & PRINCIPAL AI Copilot responses and outbound Ollama prompts exclude confidential counselling narratives', async () => {
    for (const [label, tok] of [
      ['STUDENT', cseMentee.token],
      ['PRINCIPAL', principalToken],
    ] as const) {
      for (const capability of ['PROGRESS_SUMMARY', 'FOLLOW_UP_RECOMMENDATION', 'COUNSELLING_PREP'] as const) {
        const beforeCount = capturedChatBodies.length;
        const r = await http('POST', '/api/ai/copilot', {
          token: tok,
          body: { capability, studentId: cseMentee.id },
        });
        assertNoCanaries(r.rawText, `${label} AI Copilot ${capability} HTTP response`);
        if (r.status === 200) {
          assert(capturedChatBodies.length > beforeCount, `${label} ${capability} did not reach Ollama mock`);
          const outboundPrompt = capturedChatBodies[capturedChatBodies.length - 1];
          assertNoCanaries(outboundPrompt, `${label} AI Copilot ${capability} Ollama prompt`);
        } else {
          // If role capability guard rejects (e.g. STUDENT -> COUNSELLING_PREP = 403), ensure no prompt leaked either
          assert(r.status === 403, `${label} ${capability} unexpected status=${r.status}`);
        }
      }
      // Explicitly verify PROGRESS_SUMMARY & FOLLOW_UP_RECOMMENDATION succeed cleanly without confidential leakage
      for (const reqCap of ['PROGRESS_SUMMARY', 'FOLLOW_UP_RECOMMENDATION'] as const) {
        const r = await http('POST', '/api/ai/copilot', {
          token: tok,
          body: { capability: reqCap, studentId: cseMentee.id },
        });
        assert(r.status === 200, `${label} ${reqCap} failed with ${r.status}: ${r.rawText}`);
        assertNoCanaries(r.body, `${label} ${reqCap} body`);
      }
    }
    assertNoCanaries(capturedChatBodies, 'All captured STUDENT/PRINCIPAL Ollama payloads');
    return 'Zero confidential narratives reached AI Copilot facts, HTTP responses, or outbound Ollama prompts for STUDENT and PRINCIPAL';
  });

  await check('F-03: FACULTY mentor, CSE HOD, DIRECTOR, and ADMIN retain full access to confidential counselling narratives', async () => {
    for (const [label, tok] of [
      ['FACULTY_MENTOR', facCseToken],
      ['HOD_CSE', hodCseToken],
      ['DIRECTOR', directorToken],
      ['ADMIN', adminToken],
    ] as const) {
      const stuProfile = await http('GET', `/api/students/${cseMentee.id}`, { token: tok });
      const perStudent = await http('GET', `/api/counselling/${cseMentee.id}`, { token: tok });
      const allRecords = await http('GET', `/api/counselling/records?studentId=${cseMentee.id}`, { token: tok });
      assert(stuProfile.status === 200 && perStudent.status === 200 && allRecords.status === 200, `${label} statuses=${stuProfile.status}/${perStudent.status}/${allRecords.status}`);

      assert(stuProfile.rawText.includes('CANARY_CHALLENGE_SECRET_903') && stuProfile.rawText.includes('CANARY_REMARKS_SECRET_909'), `${label} missing narratives in /students/:id`);
      for (const canary of CANARY_SECRETS) {
        assert(perStudent.rawText.includes(canary), `${label} missing "${canary}" in /counselling/:studentId`);
        assert(allRecords.rawText.includes(canary), `${label} missing "${canary}" in /counselling/records`);
      }
    }
    return 'FACULTY mentor, HOD, DIRECTOR, and ADMIN receive complete unredacted counselling narratives';
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n${'='.repeat(72)}`);
  console.log(`PHASE 1 SECURITY REMEDIATION SUITE: ${passed}/${rows.length} PASS, ${failed} FAIL`);
  console.log(`${'='.repeat(72)}\n`);

  try {
    mockOllama.close();
  } catch {
    /* ignore */
  }
  await store.teardown();
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(async (err) => {
  console.error('FATAL', err);
  try {
    mockOllamaRef?.close();
  } catch {
    /* ignore */
  }
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
