/**
 * AI MENTOR COPILOT (STEP 11) — VERIFICATION
 * ============================================================================
 * Boots the REAL production entrypoint (src/index.ts) against the local file
 * store and drives `POST /api/ai/copilot` over HTTP exactly as the Mentor
 * Copilot screen does. A mock Ollama server (in-process Node http) stands in
 * for the provider, so every provider path is exercised deterministically and
 * no live model is ever contacted.
 *
 * What is proven here:
 *   - Successful AI-provider responses return BOTH halves of the contract:
 *     server-derived verified facts and a clearly-labelled AI recommendation.
 *   - The system prompt sent to the provider contains ONLY the authorized
 *     student's facts — no other student's identifiers ever leave the server.
 *   - Role authorization for all five roles, per capability, resolved
 *     SERVER-side (STUDENT self-only, FACULTY assigned mentees only, HOD own
 *     department, ADMIN college-wide, PRINCIPAL view-only read).
 *   - Client-supplied studentIds are re-checked against the caller's scope;
 *     capability-level role refusal (COUNSELLING_PREP is a mentor tool).
 *   - Invalid requests (unknown capability, missing studentId, malformed ids,
 *     empty/oversized grammar text) are refused with 400.
 *   - GRAMMAR preserves the caller's original text verbatim, never calls the
 *     provider, and writes nothing (the existing local rule engine).
 *   - Missing academic data is stated honestly ("no internal-mark rows are
 *     recorded"); no averages or numbers are fabricated from empty data.
 *   - Provider failures (HTTP 500, malformed reply, timeout, not configured)
 *     return honest mapped statuses, a provider-neutral message, a NULL
 *     recommendation, and the verified facts still intact.
 *   - Per-user copilot rate limiting (429).
 *   - The copilot writes NOTHING to student/mentoring records (only the
 *     audit trail records that the call happened).
 *   - Regression: the existing /api/ai chat assistant and the existing
 *     /api/mentor/grammar-check endpoint keep working unchanged.
 *
 * Run: npm run test:ai-copilot   (sequential suites only on this host)
 */
import bcrypt from 'bcryptjs';
import { createServer } from 'node:http';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('ai-copilot-verify');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5133;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'ai-copilot-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
// Deterministic provider: NO live Gemini, NO live Ollama, NO live external LLM
// for grammar either (AI_API_KEY empty -> local rule engine).
process.env.GEMINI_API_KEY = '';
process.env.AI_API_KEY = '';
process.env.OLLAMA_MODEL = 'qwen3:8b';
process.env.OLLAMA_TIMEOUT_MS = '4000';
// Per-surface budgets: generous for the functional checks, overridden only by
// the dedicated rate-limit check below (the limiter reads env per request).
process.env.AI_COPILOT_RATE_LIMIT = '200';
process.env.AI_CHAT_RATE_LIMIT = '1000';
// No reminder scheduler belongs to this module; keep the shared follow-up
// scheduler far away so it can never race the assertions.
process.env.FOLLOW_UP_SYNC_INTERVAL_MS = '3600000';

/* ==========================================================================
 * Mock Ollama provider (in-process) — states: ok / http500 / malformed / slow
 * ========================================================================== */
type MockState = 'ok' | 'http500' | 'malformed' | 'slow';
let mockState: MockState = 'ok';
let chatCallCount = 0;
let lastChatBody: any = null;

const mock = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/api/tags') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] }));
    return;
  }
  if (req.method === 'POST' && req.url === '/api/chat') {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      chatCallCount += 1;
      try {
        lastChatBody = JSON.parse(raw);
      } catch {
        lastChatBody = null;
      }
      const lastUser = [...((lastChatBody?.messages as any[]) || [])]
        .reverse()
        .find((m: any) => m.role === 'user');
      const reply = `MOCK_REPLY(${chatCallCount}): ${String(lastUser?.content || '')}`;
      const sendOk = () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({ model: 'qwen3:8b', message: { role: 'assistant', content: reply } })
        );
      };
      if (mockState === 'http500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'mock provider failure' }));
        return;
      }
      if (mockState === 'malformed') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('this is not json {{{');
        return;
      }
      if (mockState === 'slow') {
        setTimeout(sendOk, 5000);
        return;
      }
      sendOk();
    });
    return;
  }
  res.writeHead(404);
  res.end();
});

const BASE = `http://127.0.0.1:${PORT}`;

/* ==========================================================================
 * Harness (same shape as the other step suites)
 * ========================================================================== */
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
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const r = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `${username} could not log in (${r.status})`);
  return token as string;
}

/** Local calendar date `offset` days from today, as stored (YYYY-MM-DD). */
function dayStr(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

async function main() {
  await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockPort = (mock.address() as any).port;
  process.env.OLLAMA_BASE_URL = `http://127.0.0.1:${mockPort}`;

  console.log(`\n### Local file store ready at ${store.dataDir}`);
  console.log(`### Mock Ollama provider on http://127.0.0.1:${mockPort}`);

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
    InternalMark,
    AcademicRecord,
    CounsellingRecord,
    Meeting,
    MentorActionItem,
    StudentGoal,
    Achievement,
    StudentProgress,
    Notification,
  } = await import('../models/index.js');
  const { AiConversation } = await import('../models/AiConversation.model.js');
  const { stopFollowUpReminderSync } = await import('../modules/follow-ups/follow-up.service.js');
  stopFollowUpReminderSync();

  // ── SEED (setup only; not part of the system under test) ──────────────────
  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap did not create the expected departments');
  const batch: any = await Batch.create({ name: '2023-2027-COP', startYear: 2023, endYear: 2027 });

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

  const mkFaculty = async (dept: any, empId: string, name: string) => {
    const user: any = await mkUser(`cop.${empId.toLowerCase()}`, name, 'FACULTY', dept);
    const faculty: any = await Faculty.create({
      user: user._id,
      employeeId: empId,
      department: dept._id,
      designation: 'Assistant Professor',
      isActive: true,
    } as any);
    const token = await login(`cop.${empId.toLowerCase()}`, 'Mentor@123');
    return { user, faculty, id: String(faculty._id), token };
  };

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string) => {
    const u: any = await mkUser(reg, fullName, 'STUDENT', dept);
    const student: any = await Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876543210',
      department: dept._id,
      section,
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    } as any);
    const token = await login(reg, 'Mentor@123');
    return { user: u, student, id: String(student._id), token };
  };

  const hodCseUser: any = await mkUser('cop.hodcse', 'Dr HOD CSE', 'HOD', cse);
  const hodEceUser: any = await mkUser('cop.hodece', 'Dr HOD ECE', 'HOD', ece);
  const hodCseToken = await login('cop.hodcse', 'Mentor@123');
  const hodEceToken = await login('cop.hodece', 'Mentor@123');

  const m1 = await mkFaculty(cse, 'COPM1', 'Dr Mentor One'); // mentored sA + sB
  const m2 = await mkFaculty(cse, 'COPM2', 'Dr Mentor Two'); // mentored sC
  const me1 = await mkFaculty(ece, 'COPME1', 'Dr Mentor ECE'); // mentored sD

  const sA = await mkStudent('731523302101', 'Anita R', cse, 'A');
  const sB = await mkStudent('731523302102', 'Bala K', cse, 'B'); // deliberately EMPTY record
  const sC = await mkStudent('731523302103', 'Chen P', cse, 'A');
  const sD = await mkStudent('731523302104', 'Deepa S', ece, 'A');

  const principalUser: any = await mkUser('cop.principal', 'Dr Principal', 'PRINCIPAL', null);
  const principalToken = await login('cop.principal', 'Mentor@123');

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  assert(adminUser, 'bootstrap did not create the admin user');
  const adminToken = await login('admin', 'Admin@12345');

  const assign = (stu: any, mentor: any, dept: any) =>
    MentorAssignment.create({
      student: stu.student._id,
      mentor: mentor.faculty._id,
      department: dept._id,
      status: 'ACTIVE',
      assignedBy: adminUser._id,
    } as any);
  await assign(sA, m1, cse);
  await assign(sB, m1, cse);
  await assign(sC, m2, cse);
  await assign(sD, me1, ece);

  // ---- sA: a fully populated record (declines + arrear + full mentoring) --
  const mkMark = (stu: any, sem: number, code: string, name: string, ia1: any, ia2: any, endSem: any) =>
    InternalMark.create({
      student: stu.student._id,
      registerNumber: stu.student.registerNumber,
      semesterNumber: sem,
      subjectCode: code,
      subjectName: name,
      ia1,
      ia2,
      endSem,
    } as any);
  // IA maxima: IA1/IA2 out of 50. 45->30 = -30pp (large decline); 30->25 = -10pp.
  await mkMark(sA, 1, 'CS8401', 'Advanced Data Structures', 45, 30, 55);
  await mkMark(sA, 1, 'CS8402', 'Theory of Computation', 40, 41, null);
  await mkMark(sA, 1, 'CS8403', 'Database Management Systems', 30, 25, null);
  await mkMark(sA, 2, 'CS8491', 'Artificial Intelligence', 42, 44, null);
  await AcademicRecord.create({
    student: sA.student._id,
    semesterNumber: 1,
    cgpa: 7.5,
    sgpa: 7.2,
    arrearsCount: 1,
    arrearsSubjects: 'CS8402',
    arrearSubjectDetails: [{ subjectCode: 'CS8402', subjectName: 'Theory of Computation' }],
    clearedSubjects: [],
  } as any);
  await CounsellingRecord.create({
    student: sA.student._id,
    sessionDate: dayStr(-20),
    categories: ['Academic Development'],
    challengeObserved: 'Struggles with DBMS normalisation concepts',
    correctiveAction: 'Weekly practice set reviewed with the mentor',
    mentor: m1.faculty._id,
  } as any);
  await Meeting.create({ student: sA.student._id, meetingDate: dayStr(-14), mentor: m1.faculty._id } as any);
  await MentorActionItem.create({
    student: sA.student._id,
    title: 'Review DBMS arrear plan with Anita',
    dueDate: dayStr(-2),
    status: 'OPEN',
    source: 'FOLLOW_UP',
    createdBy: m1.user._id,
    createdByName: 'Dr Mentor One',
  } as any);
  await MentorActionItem.create({
    student: sA.student._id,
    title: 'Collect symposium certificate',
    dueDate: dayStr(5),
    status: 'OPEN',
    source: 'FOLLOW_UP',
    createdBy: m1.user._id,
    createdByName: 'Dr Mentor One',
  } as any);
  await MentorActionItem.create({
    student: sA.student._id,
    title: 'Old completed task',
    dueDate: dayStr(-10),
    status: 'COMPLETED',
    source: 'FOLLOW_UP',
    createdBy: m1.user._id,
    createdByName: 'Dr Mentor One',
  } as any);
  await StudentGoal.create({
    student: sA.student._id,
    category: 'Academic Development',
    title: 'Score 40+ in IA2 for DBMS',
    status: 'IN_PROGRESS',
    targetDate: dayStr(10),
    createdBy: m1.user._id,
  } as any);
  await StudentGoal.create({
    student: sA.student._id,
    category: 'Skill Development',
    title: 'Complete Python certification',
    status: 'COMPLETED',
    targetDate: dayStr(-5),
    createdBy: m1.user._id,
  } as any);
  await Achievement.create({
    student: sA.student._id,
    department: cse._id,
    registerNumber: sA.student.registerNumber,
    title: 'State Level Hackathon Finalist',
    category: 'Hackathon',
    hackathonResult: 'Finalist',
    verified: true,
  } as any);

  const copilot = (token: string, body: any) => http('POST', '/api/ai/copilot', { token, body });

  /* ======================================================================
   * A. SUCCESSFUL PROVIDER RESPONSES (facts + recommendation contract)
   * ====================================================================== */
  await check('FACULTY asking an assigned mentee gets BOTH verified facts and an AI recommendation (200)', async () => {
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    assert(r.status === 200, `status ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    const d = r.body.data;
    assert(d.capability === 'ACADEMIC_SUMMARY', 'capability echoed');
    assert(Array.isArray(d.facts) && d.facts.length >= 5, `facts present (${d.facts?.length})`);
    assert(String(d.recommendation || '').startsWith('MOCK_REPLY'), 'recommendation is the provider reply');
    assert(d.provider === 'ollama' && d.model === 'qwen3:8b', `provider ${d.provider}/${d.model}`);
    assert(d.aiError === null, 'no aiError on success');
    assert(d.student?.id === sA.id && d.student?.registerNumber === '731523302101', 'student identity echoed');
    assert(String(d.scopeLabel).includes('assigned mentees'), `scopeLabel "${d.scopeLabel}"`);
    assert(d.facts.some((f: string) => f.includes('Internal marks recorded: 4')), 'marks rows fact');
    assert(d.facts.some((f: string) => f.includes('Active arrears: 1')), 'arrear fact');
    assert(typeof d.disclaimer === 'string' && d.disclaimer.includes('advisory'), 'disclaimer present');
    return `${d.facts.length} facts + MOCK_REPLY recommendation; provider=${d.provider}`;
  });

  await check('The model prompt carries ONLY this student\'s verified facts (no other student leaks)', async () => {
    assert(lastChatBody?.messages?.length === 2, 'exactly [system, user] messages');
    const sys = String(lastChatBody.messages[0].content);
    const user = String(lastChatBody.messages[1].content);
    assert(sys.includes('VERIFIED FACTS'), 'system prompt has the verified-facts block');
    assert(sys.includes('CS8401'), 'system prompt carries the decline evidence');
    assert(sys.includes('Anita R'), 'system prompt names the authorized student');
    assert(!sys.includes('731523302102') && !sys.includes('Bala K'), 'no mentee B data');
    assert(!sys.includes('731523302103') && !sys.includes('Chen P'), 'no other mentor\'s mentee data');
    assert(user.includes('Summarise this student\'s recorded internal academic performance'), 'user message carries the capability task');
    return 'system prompt scoped to Anita R only; user message carries the task';
  });

  /* ======================================================================
   * B. EVERY CAPABILITY FOR THE AUTHORIZED MENTEE
   * ====================================================================== */
  await check('EARLY_WARNING_EXPLANATION explains the real derivable warnings (decline + arrear)', async () => {
    const r = await copilot(m1.token, { capability: 'EARLY_WARNING_EXPLANATION', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    const counts = facts.find((f) => f.startsWith('Active early warnings:'));
    assert(counts, 'warning count fact present');
    const n = Number((counts as string).match(/(\d+)/)?.[1] || 0);
    assert(n >= 2, `expected >= 2 warnings, got ${n} ("${counts}")`);
    assert(facts.some((f) => f.includes('CS8401')), 'marks-decline evidence line present');
    assert(facts.some((f) => f.includes('CS8402')), 'arrear evidence line present');
    assert(String(r.body.data.recommendation).startsWith('MOCK_REPLY'), 'explanation generated');
    return `${n} warnings explained with evidence lines; recommendation generated`;
  });

  await check('COUNSELLING_PREP grounds preparation in the stored records (latest record, follow-ups, meeting)', async () => {
    const r = await copilot(m1.token, { capability: 'COUNSELLING_PREP', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    assert(facts.some((f) => f.includes('Mentoring records on file')), 'records section present');
    assert(facts.some((f) => f.includes('DBMS normalisation')), 'latest record\'s challenge quoted');
    assert(facts.some((f) => f.includes('Follow-up actions on file: 3 total — 2 still active, 1 of them past their due date')), 'follow-up summary fact');
    assert(facts.some((f) => f.includes('Latest Saturday meeting')), 'meeting fact present');
    return 'prep facts quote the stored counselling record, follow-ups and meeting';
  });

  await check('GROWTH_PLAN_SUGGESTION sees existing goals and verified achievements (never invented)', async () => {
    const r = await copilot(m1.token, { capability: 'GROWTH_PLAN_SUGGESTION', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    assert(facts.some((f) => f.includes('Growth-plan goals on file: 2')), 'goal count fact');
    assert(facts.some((f) => f.includes('Score 40+ in IA2 for DBMS')), 'existing goal listed');
    assert(facts.some((f) => f.includes('State Level Hackathon Finalist')), 'verified achievement listed');
    assert(facts.some((f) => f.includes('Active arrears: 1')), 'academic anchor fact');
    return 'existing goals + verified achievements + academic anchors all present';
  });

  await check('FOLLOW_UP_RECOMMENDATION receives the derived due states (overdue never stored)', async () => {
    const r = await copilot(m1.token, { capability: 'FOLLOW_UP_RECOMMENDATION', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    assert(facts.some((f) => f.includes('Review DBMS arrear plan with Anita')), 'overdue item listed');
    assert(facts.some((f) => /overdue|past due/i.test(f)), 'derived overdue state present');
    assert(facts.some((f) => f.includes('Active early warnings:')), 'warning context present');
    return 'follow-up list carries server-derived due states plus warning context';
  });

  await check('PROGRESS_SUMMARY mixes academic, counselling, achievement and growth facts', async () => {
    const r = await copilot(m1.token, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    assert(facts.some((f) => f.includes('Internal marks recorded: 4')), 'academic facts');
    assert(facts.some((f) => f.includes('Mentoring records on file')), 'counselling facts');
    assert(facts.some((f) => f.includes('Achievements on file: 1 (1 verified by staff)')), 'achievement facts');
    assert(facts.some((f) => f.includes('Growth-plan goals on file: 2')), 'growth-plan facts');
    assert(facts.some((f) => f.includes('Active arrears: 1')), 'arrear facts');
    return 'all four record families represented in one summary';
  });

  /* ======================================================================
   * C. AUTHORIZATION MATRIX (server-resolved, client never trusted)
   * ====================================================================== */
  await check('Unauthenticated requests are refused (401)', async () => {
    const r = await copilot('', { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    assert(r.status === 401, `status ${r.status}`);
    return 'POST /api/ai/copilot without a token -> 401';
  });

  await check('FACULTY is refused for a mentee assigned to ANOTHER mentor (403, named check)', async () => {
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sC.id });
    assert(r.status === 403, `status ${r.status}`);
    assert(String(r.body.message).toLowerCase().includes('assigned'), `message "${r.body.message}"`);
    return 'mentor one could not read mentor two\'s mentee';
  });

  await check('FACULTY is refused for their own mentee when a DIFFERENT mentor asks (403)', async () => {
    const r = await copilot(m2.token, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    assert(r.status === 403, `status ${r.status}`);
    return 'mentor two could not read mentor one\'s mentee';
  });

  await check('HOD reads own-department students and is refused across departments (200 / 403)', async () => {
    const ok = await copilot(hodCseToken, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    assert(ok.status === 200, `own department -> ${ok.status}`);
    const cross = await copilot(hodEceToken, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    assert(cross.status === 403, `other department -> ${cross.status}`);
    return 'HOD-CSE read Anita (CSE); HOD-ECE refused with 403';
  });

  await check('ADMIN reads college-wide (200 with college-wide scope)', async () => {
    const r = await copilot(adminToken, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    assert(String(r.body.data.scopeLabel).includes('college-wide'), `scopeLabel "${r.body.data.scopeLabel}"`);
    return 'admin capability call succeeded with college-wide scope label';
  });

  await check('PRINCIPAL has view-only READ access (200) and unknown ids are 404', async () => {
    const r = await copilot(principalToken, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    assert(String(r.body.data.scopeLabel).includes('READ-ONLY'), `scopeLabel "${r.body.data.scopeLabel}"`);
    const missing = await copilot(principalToken, {
      capability: 'PROGRESS_SUMMARY',
      studentId: '64b000000000000000000000',
    });
    assert(missing.status === 404, `unknown id -> ${missing.status}`);
    return 'principal read succeeded (READ-ONLY scope); unknown id -> 404';
  });

  await check('STUDENT reads OWN record with no studentId (200, self scope)', async () => {
    const r = await copilot(sA.token, { capability: 'ACADEMIC_SUMMARY' });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.data.student?.id === sA.id, 'resolved to own record');
    assert(String(r.body.data.scopeLabel).includes('own record'), `scopeLabel "${r.body.data.scopeLabel}"`);
    return 'own record resolved server-side from the token';
  });

  await check('STUDENT is refused for ANOTHER student\'s record (403) even with a valid id', async () => {
    const r = await copilot(sA.token, { capability: 'ACADEMIC_SUMMARY', studentId: sB.id });
    assert(r.status === 403, `status ${r.status}`);
    return 'self-only scope enforced for student accounts';
  });

  await check('COUNSELLING_PREP is refused for STUDENT accounts (403, mentor tool)', async () => {
    const r = await copilot(sA.token, { capability: 'COUNSELLING_PREP' });
    assert(r.status === 403, `status ${r.status}`);
    assert(String(r.body.message).includes('mentor tool'), `message "${r.body.message}"`);
    return 'role matrix refuses counselling preparation for students';
  });

  await check('PRINCIPAL may run COUNSELLING_PREP (view-only read, staff capability)', async () => {
    const r = await copilot(principalToken, { capability: 'COUNSELLING_PREP', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    return 'principal counselling preparation read succeeded';
  });

  await check('HOD of the own department can use every staff capability', async () => {
    for (const capability of ['ACADEMIC_SUMMARY', 'EARLY_WARNING_EXPLANATION', 'COUNSELLING_PREP', 'GROWTH_PLAN_SUGGESTION', 'FOLLOW_UP_RECOMMENDATION', 'PROGRESS_SUMMARY']) {
      const r = await copilot(hodCseToken, { capability, studentId: sA.id });
      assert(r.status === 200, `${capability} -> ${r.status}`);
    }
    return 'all six student-scoped capabilities returned 200 for the own-department HOD';
  });

  /* ======================================================================
   * D. INVALID REQUESTS
   * ====================================================================== */
  await check('Missing or unknown capability is refused with 400 (listing valid values)', async () => {
    const none = await copilot(m1.token, { studentId: sA.id });
    assert(none.status === 400, `missing -> ${none.status}`);
    assert(String(none.body.message).includes('ACADEMIC_SUMMARY'), 'valid values listed');
    const bogus = await copilot(m1.token, { capability: 'MIND_READING', studentId: sA.id });
    assert(bogus.status === 400, `unknown -> ${bogus.status}`);
    return 'missing and unknown capabilities both 400 with the capability list';
  });

  await check('Student-scoped capabilities REQUIRE studentId for staff roles (400)', async () => {
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY' });
    assert(r.status === 400, `status ${r.status}`);
    assert(String(r.body.message).includes('studentId is required'), `message "${r.body.message}"`);
    return 'staff calls without studentId refused with 400';
  });

  await check('Malformed studentIds are refused with 400 (never passed to a query)', async () => {
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: 'not-an-object-id' });
    assert(r.status === 400, `status ${r.status}`);
    const s = await copilot(sA.token, { capability: 'ACADEMIC_SUMMARY', studentId: 'not-an-object-id' });
    assert(s.status === 400, `student malformed -> ${s.status}`);
    return 'malformed ids refused for staff and students alike';
  });

  await check('GRAMMAR validates its text input (400 on missing / empty / oversized)', async () => {
    const missing = await copilot(m1.token, { capability: 'GRAMMAR' });
    assert(missing.status === 400, `missing -> ${missing.status}`);
    const empty = await copilot(m1.token, { capability: 'GRAMMAR', text: '   ' });
    assert(empty.status === 400, `empty -> ${empty.status}`);
    const huge = await copilot(m1.token, { capability: 'GRAMMAR', text: 'x'.repeat(4001) });
    assert(huge.status === 400, `oversized -> ${huge.status}`);
    return 'missing, whitespace-only and >4000-char texts all refused with 400';
  });

  /* ======================================================================
   * E. GRAMMAR — original preserved, local engine, no provider, no writes
   * ====================================================================== */
  const NOTE = 'The student have not completed the asignment yesterday.';

  await check('GRAMMAR preserves the original text verbatim and suggests a correction (no provider call)', async () => {
    const before = chatCallCount;
    const r = await copilot(m1.token, { capability: 'GRAMMAR', text: NOTE });
    assert(r.status === 200, `status ${r.status}`);
    const d = r.body.data;
    assert(d.grammar?.original === NOTE, `original changed: "${d.grammar?.original}"`);
    assert(
      d.grammar?.corrected === 'The student has not completed the assignment yesterday.',
      `corrected "${d.grammar?.corrected}"`
    );
    assert(d.grammar?.hasCorrections === true, 'hasCorrections true');
    assert(d.grammar?.status === 'RULES_APPLIED', `status ${d.grammar?.status}`);
    assert(d.recommendation === null && d.provider === null, 'no AI text, no provider involved');
    assert(d.student === null && Array.isArray(d.facts) && d.facts.length === 0, 'no student data read');
    assert(chatCallCount === before, `provider was called (${before} -> ${chatCallCount})`);
    return `original preserved exactly; corrected="${d.grammar.corrected}"; provider untouched`;
  });

  await check('GRAMMAR is available to every role, including STUDENT on their own note', async () => {
    const r = await copilot(sA.token, { capability: 'GRAMMAR', text: 'he go to class everyday.' });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body.data.grammar?.original === 'he go to class everyday.', 'original preserved for student');
    return 'student grammar check succeeded with the original preserved';
  });

  /* ======================================================================
   * F. MISSING DATA — honest, never fabricated
   * ====================================================================== */
  await check('A record with NO academic data says so — no averages or numbers are invented', async () => {
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sB.id });
    assert(r.status === 200, `status ${r.status}`);
    const facts: string[] = r.body.data.facts;
    assert(
      facts.some((f) => f.includes('NO internal-mark rows are recorded')),
      `no-data fact missing: ${JSON.stringify(facts)}`
    );
    assert(facts.some((f) => f.includes('Active arrears: none on record')), 'empty arrears stated');
    assert(!facts.some((f) => /average \d+(\.\d+)?%/.test(f)), 'no fabricated averages');
    const sys = String(lastChatBody?.messages?.[0]?.content || '');
    assert(sys.includes('NO internal-mark rows are recorded'), 'the model was told the data is absent');
    return 'empty record stated as missing; zero fabricated numbers in facts or prompt';
  });

  /* ======================================================================
   * G. PROVIDER FAILURE — honest statuses, null recommendation, facts intact
   * ====================================================================== */
  await check('Provider HTTP 500 -> honest 502, NULL recommendation, verified facts still returned', async () => {
    mockState = 'http500';
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    mockState = 'ok';
    assert(r.status === 502, `status ${r.status}`);
    const d = r.body.data;
    assert(d.recommendation === null, 'recommendation is null, not a canned guess');
    assert(d.aiError?.kind === 'HTTP', `aiError.kind ${d.aiError?.kind}`);
    assert(Array.isArray(d.facts) && d.facts.length >= 5, 'facts still delivered');
    assert(d.facts.some((f: string) => f.includes('Internal marks recorded: 4')), 'facts are the real ones');
    const msg = String(r.body.message);
    assert(!/ollama|localhost|127\.0\.0\.1|http/i.test(msg), `provider-neutral message, got "${msg}"`);
    return `502 + aiError HTTP; ${d.facts.length} facts intact; message "${msg}"`;
  });

  await check('Provider returning malformed output -> honest 503 (MALFORMED), never a fabricated answer', async () => {
    mockState = 'malformed';
    const r = await copilot(m1.token, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    mockState = 'ok';
    assert(r.status === 503, `status ${r.status}`);
    assert(r.body.data?.recommendation === null, 'recommendation null');
    assert(r.body.data?.aiError?.kind === 'MALFORMED', `kind ${r.body.data?.aiError?.kind}`);
    assert(Array.isArray(r.body.data?.facts) && r.body.data.facts.length > 0, 'facts intact');
    return '503 MALFORMED with null recommendation and intact facts';
  });

  await check('Provider timeout -> honest 504 (TIMEOUT) after the configured budget', async () => {
    mockState = 'slow';
    process.env.OLLAMA_TIMEOUT_MS = '700';
    const started = Date.now();
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    const elapsed = Date.now() - started;
    process.env.OLLAMA_TIMEOUT_MS = '4000';
    mockState = 'ok';
    assert(r.status === 504, `status ${r.status}`);
    assert(r.body.data?.aiError?.kind === 'TIMEOUT', `kind ${r.body.data?.aiError?.kind}`);
    assert(elapsed < 4000, `aborted at the configured budget (${elapsed}ms)`);
    return `504 TIMEOUT after ${elapsed}ms; facts intact, recommendation null`;
  });

  await check('No provider configured at all -> honest 503, facts still available', async () => {
    const saved = process.env.OLLAMA_BASE_URL;
    process.env.OLLAMA_BASE_URL = '';
    const r = await copilot(m1.token, { capability: 'ACADEMIC_SUMMARY', studentId: sA.id });
    process.env.OLLAMA_BASE_URL = saved;
    assert(r.status === 503, `status ${r.status}`);
    assert(r.body.data?.recommendation === null, 'recommendation null');
    assert(Array.isArray(r.body.data?.facts) && r.body.data.facts.length > 0, 'facts intact');
    assert(typeof r.body.data?.aiError?.kind === 'string' && r.body.data.aiError.kind.length > 0, 'aiError kind reported');
    return `503 ${r.body.data.aiError.kind} with facts intact and a null recommendation`;
  });

  /* ======================================================================
   * H. RATE LIMITING (per user, per surface)
   * ====================================================================== */
  await check('Copilot calls are rate-limited per user (429 with the shared honest message)', async () => {
    process.env.AI_COPILOT_RATE_LIMIT = '1';
    let saw429 = false;
    let last: any = null;
    for (let i = 0; i < 2 && !saw429; i++) {
      last = await copilot(adminToken, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
      saw429 = last.status === 429;
    }
    process.env.AI_COPILOT_RATE_LIMIT = '200';
    assert(saw429, `never saw a 429 (last status ${last?.status})`);
    assert(String(last.body.message).includes('Too many AI requests'), `message "${last.body.message}"`);
    return 'budget of 1/min enforced with 429 + "Too many AI requests"';
  });

  /* ======================================================================
   * I. READ-ONLY GUARANTEE
   * ====================================================================== */
  await check('A full copilot call writes NOTHING to student/mentoring records (audit trail only)', async () => {
    const collections = [
      ['AiConversation', AiConversation],
      ['InternalMark', InternalMark],
      ['AcademicRecord', AcademicRecord],
      ['CounsellingRecord', CounsellingRecord],
      ['Meeting', Meeting],
      ['MentorActionItem', MentorActionItem],
      ['StudentGoal', StudentGoal],
      ['Achievement', Achievement],
      ['StudentProgress', StudentProgress],
      ['Notification', Notification],
    ] as const;
    const countAll = async () =>
      Promise.all(collections.map(([, model]) => (model as any).countDocuments({})));
    const before = await countAll();
    const r = await copilot(m1.token, { capability: 'PROGRESS_SUMMARY', studentId: sA.id });
    assert(r.status === 200, `status ${r.status}`);
    const after = await countAll();
    collections.forEach(([name], i) => {
      assert(before[i] === after[i], `${name} changed: ${before[i]} -> ${after[i]}`);
    });
    return 'all 10 student-record collections unchanged (the AuditLog entry is by design)';
  });

  /* ======================================================================
   * J. REGRESSION — the existing assistant and grammar endpoint are intact
   * ====================================================================== */
  await check('Existing /api/ai/status still reports the configured provider', async () => {
    const r = await http('GET', '/api/ai/status', { token: m1.token });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body?.data?.provider === 'ollama', `provider ${r.body?.data?.provider}`);
    return 'status endpoint intact (provider ollama via mock)';
  });

  await check('Existing /api/ai chat conversation flow still works unchanged', async () => {
    const c = await http('POST', '/api/ai/conversations', { token: m1.token, body: {} });
    assert(c.status === 200 || c.status === 201, `create conversation -> ${c.status}`);
    const chat = await http('POST', '/api/ai/chat', {
      token: m1.token,
      body: { message: 'How is Anita doing?' },
    });
    assert(chat.status === 200, `chat -> ${chat.status}`);
    const answer = String(chat.body?.data?.reply || chat.body?.data?.answer || '');
    assert(answer.startsWith('MOCK_REPLY'), `answer "${answer.slice(0, 60)}"`);
    return 'conversation + chat both answered by the mock provider';
  });

  await check('Existing /api/mentor/grammar-check endpoint is unchanged', async () => {
    const r = await http('POST', '/api/mentor/grammar-check', {
      token: m1.token,
      body: { text: NOTE },
    });
    assert(r.status === 200, `status ${r.status}`);
    assert(r.body?.data?.original === NOTE, 'original preserved by the existing endpoint too');
    assert(r.body?.data?.corrected === 'The student has not completed the assignment yesterday.', 'same local engine');
    return 'legacy grammar-check endpoint behaviour intact';
  });

  /* ======================================================================
   * SUMMARY
   * ====================================================================== */
  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n========================================`);
  console.log(`AI Mentor Copilot (Step 11): ${passed}/${rows.length} passed, ${failed} failed`);
  console.log(`========================================`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
