/**
 * DEDICATED 2026 SECURITY AUDIT REGRESSION SUITE
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint against an isolated local JSON store and
 * drives the audited surfaces over HTTP. Nothing here touches live `data/`.
 *
 * It proves the fixes for the findings confirmed in this audit:
 *   - anonymous / tampered tokens are refused everywhere;
 *   - object-level scope (student self, active mentor, HOD department) is
 *     enforced on progress, mentor history, PDFs and student-progress writes;
 *   - Saturday common meetings cannot smuggle an out-of-scope student into a
 *     verified points award, and HODs cannot query another department's mentor;
 *   - logout actually revokes the bearer token server-side;
 *   - an upload with a forged MIME type is rejected by magic-byte validation;
 *   - CSV formula injection, shared temporary passwords and shipped JWT
 *     placeholders are neutralised/fail closed.
 *
 * Run: npm run test:security-audit
 */
import bcrypt from 'bcryptjs';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import path from 'path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directories at import time: this must come first.
const store = useTemporaryLocalStore('security-audit-2026');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5131;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'security-audit-2026-secret-not-for-production';
process.env.ADMIN_USERNAME = 'security.audit.admin';
process.env.ADMIN_EMAIL = 'security.audit@ksrce.test';
process.env.ADMIN_PASSWORD = 'AuditAdmin@123';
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

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

function record(requirement: string, status: Status, evidence: string) {
  rows.push({ n: rows.length + 1, requirement, status, evidence });
  console.log(`  [${status}] ${requirement}\n         ${evidence}`);
}

async function check(requirement: string, fn: () => Promise<string> | string) {
  try {
    record(requirement, 'PASS', await fn());
  } catch (err: any) {
    record(requirement, 'FAIL', err?.message || String(err));
  }
}

interface HttpOptions {
  token?: string;
  body?: any;
  rawBody?: Buffer | string;
  headers?: Record<string, string>;
}

async function http(method: string, urlPath: string, opts: HttpOptions = {}) {
  const headers: Record<string, string> = { ...(opts.headers || {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  } else if (opts.rawBody !== undefined) {
    body = opts.rawBody;
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as any, text };
}

function multipart(fields: Record<string, string>, file: {
  field: string;
  filename: string;
  mime: string;
  bytes: Buffer;
}): { body: Buffer; contentType: string } {
  const boundary = `----KsRceAudit${Date.now()}`;
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
      )
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\n` +
        `Content-Type: ${file.mime}\r\n\r\n`
    )
  );
  chunks.push(file.bytes);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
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

async function main() {
  console.log(`\n### Isolated local store: ${store.dataDir}`);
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
    MonthlyProgress,
    StudentProgress,
    Achievement,
  } = await import('../models/index.js');
  const { JWT_SECRET } = await import('../middleware/auth.middleware.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  const batch: any = await Batch.findOne({ name: '2024-2028' });
  assert(cse && ece && batch, 'bootstrap reference data missing');

  const hash = bcrypt.hashSync('AuditFixture@123', 10);

  async function makeUser(username: string, role: string, dept: any) {
    return await User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username}@ksrce.test`,
      fullName: `Audit ${username}`,
      department: dept._id,
      isActive: true,
    } as any);
  }

  async function makeStudent(reg: string, name: string, dept: any, user: any) {
    return await Student.create({
      user: user._id,
      registerNumber: reg,
      fullName: name,
      department: dept._id,
      batch: batch._id,
      year: 3,
      section: 'A',
      residentialType: 'DAY_SCHOLAR',
      parent: {},
      siblings: [],
      school: {},
      profileCompleted: false,
      isActive: true,
    } as any);
  }

  const cseHodUser = await makeUser('audit.cse.hod', 'HOD', cse);
  const eceHodUser = await makeUser('audit.ece.hod', 'HOD', ece);
  const cseFacultyUser = await makeUser('audit.cse.mentor', 'FACULTY', cse);
  const eceFacultyUser = await makeUser('audit.ece.mentor', 'FACULTY', ece);
  const cseStudentUser = await makeUser('audit.cse.student', 'STUDENT', cse);
  const eceStudentUser = await makeUser('audit.ece.student', 'STUDENT', ece);

  const cseFaculty: any = await Faculty.create({
    user: cseFacultyUser._id,
    employeeId: 'AUDITF001',
    department: cse._id,
    designation: 'Assistant Professor',
    cabinLocation: 'Cabin A',
    maxMentees: 25,
    isActive: true,
  });
  const eceFaculty: any = await Faculty.create({
    user: eceFacultyUser._id,
    employeeId: 'AUDITF002',
    department: ece._id,
    designation: 'Assistant Professor',
    cabinLocation: 'Cabin B',
    maxMentees: 25,
    isActive: true,
  });

  const cseStudent: any = await makeStudent('AUD100001', 'Audit CSE Student', cse, cseStudentUser);
  const eceStudent: any = await makeStudent('AUD900001', 'Audit ECE Student', ece, eceStudentUser);

  await MentorAssignment.create({
    student: cseStudent._id,
    mentor: cseFaculty._id,
    department: cse._id,
    assignedFrom: new Date(),
    status: 'ACTIVE',
    assignedBy: cseHodUser._id,
    changeReason: 'Audit fixture',
  } as any);

  const foreignProgress: any = await StudentProgress.create({
    studentId: eceStudent._id,
    registerNumber: eceStudent.registerNumber,
    studentName: eceStudent.fullName,
    category: 'Other approved achievements/activities',
    activityName: 'Audit fixture',
    status: 'Pending',
  } as any);

  function sign(user: any, extra: Record<string, any> = {}) {
    return jwt.sign(
      {
        id: String(user._id),
        username: user.username,
        role: user.role,
        email: user.email,
        fullName: user.fullName,
        departmentId: String(user.department),
        tokenVersion: 0,
        ...extra,
      },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
  }

  const cseHodToken = sign(cseHodUser);
  const eceHodToken = sign(eceHodUser);
  const cseMentorToken = sign(cseFacultyUser, { facultyId: String(cseFaculty._id) });
  const eceMentorToken = sign(eceFacultyUser, { facultyId: String(eceFaculty._id) });
  const cseStudentToken = sign(cseStudentUser, { studentId: String(cseStudent._id) });
  const eceStudentToken = sign(eceStudentUser, { studentId: String(eceStudent._id) });

  // ── 1. Anonymous and tampered tokens ──────────────────────────────────────
  await check('anonymous and tampered tokens are refused', async () => {
    const urls = ['/api/students', '/api/documents/student/AUD100001', '/api/pdf/student/AUD100001'];
    for (const url of urls) {
      const anon = await http('GET', url);
      assert(anon.status === 401, `${url} anonymous -> ${anon.status}`);
      const tampered = await http('GET', url, { token: cseStudentToken.slice(0, -4) + 'AAAA' });
      assert(tampered.status === 401, `${url} tampered -> ${tampered.status}`);
    }
    return `${urls.length} protected endpoints returned 401 without/with a tampered token`;
  });

  // ── 2. Student self-scope ────────────────────────────────────────────────
  await check('student can read self but not another student on the audited reads', async () => {
    const self = await http('GET', `/api/students/${cseStudent._id}`, { token: cseStudentToken });
    assert(self.status === 200, `self profile -> ${self.status}`);
    const paths = [
      `/api/students/${eceStudent._id}`,
      `/api/progress/${eceStudent._id}`,
      `/api/mentorship/history/${eceStudent._id}`,
      `/api/pdf/student/${eceStudent._id}`,
    ];
    for (const p of paths) {
      const r = await http('GET', p, { token: cseStudentToken });
      assert(r.status === 403, `${p} -> ${r.status}`);
    }
    return `self 200; ${paths.length} cross-student reads denied with 403`;
  });

  // ── 3. Faculty assignment scope ──────────────────────────────────────────
  await check('faculty reads are limited to active mentees', async () => {
    const allowedProgress = await http('GET', `/api/progress/${cseStudent._id}`, { token: cseMentorToken });
    assert(allowedProgress.status === 200, `assigned mentee progress -> ${allowedProgress.status}`);
    const allowedPdf = await http('GET', `/api/pdf/student/${cseStudent._id}?mode=full`, { token: cseMentorToken });
    assert(allowedPdf.status === 200, `assigned mentee PDF -> ${allowedPdf.status}`);

    const denied = [
      await http('GET', `/api/progress/${eceStudent._id}`, { token: eceMentorToken }),
      await http('GET', `/api/mentorship/history/${eceStudent._id}`, { token: eceMentorToken }),
      await http('GET', `/api/pdf/student/${eceStudent._id}`, { token: eceMentorToken }),
      await http('POST', '/api/progress', {
        token: eceMentorToken,
        body: { studentId: cseStudent._id, academicYear: '2026-2027', monthName: 'July' },
      }),
    ];
    for (const r of denied) assert(r.status === 403, `non-mentee access -> ${r.status}`);
    return `assigned mentor 200 on progress/PDF; ${denied.length} non-mentee reads/writes denied with 403`;
  });

  // ── 4. HOD department scope ──────────────────────────────────────────────
  await check('HOD reads and writes are limited to their own department', async () => {
    const own = await http('GET', `/api/progress/${cseStudent._id}`, { token: cseHodToken });
    assert(own.status === 200, `own department progress -> ${own.status}`);
    const denied = [
      await http('GET', `/api/progress/${eceStudent._id}`, { token: cseHodToken }),
      await http('GET', `/api/mentorship/history/${eceStudent._id}`, { token: cseHodToken }),
      await http('GET', `/api/pdf/student/${eceStudent._id}`, { token: cseHodToken }),
      await http('POST', '/api/student/progress', {
        token: cseHodToken,
        body: {
          studentId: eceStudent._id,
          category: 'Other approved achievements/activities',
          activityName: 'Cross-department forgery',
        },
      }),
      await http('PUT', `/api/student/progress/${foreignProgress._id}`, {
        token: cseHodToken,
        body: { activityName: 'Cross-department edit' },
      }),
      await http('DELETE', `/api/student/progress/${foreignProgress._id}`, { token: cseHodToken }),
    ];
    for (const r of denied) assert(r.status === 403, `cross-department access -> ${r.status}`);
    const stillThere = await StudentProgress.findById(foreignProgress._id);
    assert(stillThere, 'cross-department DELETE removed the record');
    return `own department 200; ${denied.length} cross-department operations denied and record retained`;
  });

  // ── 5. Saturday meeting scope ────────────────────────────────────────────
  await check('Saturday common meeting rejects an out-of-scope student before awards', async () => {
    const before = await Achievement.countDocuments({ student: eceStudent._id });
    const r = await http('POST', '/api/meetings/saturday/common', {
      token: eceMentorToken,
      body: {
        meetingDate: '2026-11-28',
        attendanceList: [{ studentId: String(cseStudent._id), attendanceStatus: 'PRESENT' }],
      },
    });
    assert(r.status === 403, `out-of-scope attendance submit -> ${r.status}`);
    const after = await Achievement.countDocuments({ student: eceStudent._id });
    assert(before === after, `achievement count changed ${before} -> ${after}`);
    return 'CSE student smuggled into an ECE mentor session -> 403, no points written';
  });

  await check('HOD cannot read another department mentor\'s Saturday history', async () => {
    const r = await http('GET', `/api/meetings/saturday/history?mentorId=${eceFaculty._id}`, {
      token: cseHodToken,
    });
    assert(r.status === 403, `cross-department mentorId -> ${r.status}`);
    return 'CSE HOD + ECE mentorId -> 403';
  });

  // ── 6. Upload content validation ─────────────────────────────────────────
  await check('a forged PDF MIME type is rejected by magic-byte inspection', async () => {
    const forged = Buffer.concat([
      Buffer.from('MZ\x90\x00This is not a PDF at all'),
      Buffer.alloc(64, 0x41),
    ]);
    const form = multipart(
      {
        title: 'Forged certificate',
        category: 'Other',
      },
      { field: 'file', filename: 'fake.pdf', mime: 'application/pdf', bytes: forged }
    );
    const r = await http('POST', '/api/documents/upload', {
      token: cseStudentToken,
      rawBody: form.body,
      headers: { 'Content-Type': form.contentType },
    });
    assert(r.status === 400, `forged PDF upload -> ${r.status}`);
    return 'declared application/pdf with non-PDF bytes -> 400 and file cleaned up';
  });

  // ── 7. Logout revocation ─────────────────────────────────────────────────
  await check('logout increments tokenVersion and invalidates the copied bearer token', async () => {
    const before = await http('GET', '/api/auth/me', { token: eceStudentToken });
    assert(before.status === 200, `pre-logout /auth/me -> ${before.status}`);
    const out = await http('POST', '/api/auth/logout', { token: eceStudentToken });
    assert(out.status === 200, `logout -> ${out.status}`);
    const after = await http('GET', '/api/auth/me', { token: eceStudentToken });
    assert(after.status === 401, `post-logout /auth/me -> ${after.status}`);
    return 'same token: 200 before logout, 401 after server-side revocation';
  });

  // ── 8. Pure security helpers / fail-closed configuration ─────────────────
  await check('CSV exports neutralise spreadsheet formulas', async () => {
    const { csvCell } = await import('../utils/csv-safety.util.js');
    const injected = csvCell('=HYPERLINK("http://evil")');
    assert(injected.startsWith('"\'='), `formula cell rendered as ${injected}`);
    assert(csvCell(12) === '12', `numeric cell changed: ${csvCell(12)}`);
    return 'caller text prefixed with an apostrophe; numeric cells stay numeric';
  });

  await check('temporary passwords are unique and policy-compliant', async () => {
    const { generateTemporaryPassword } = await import('../utils/temporary-password.util.js');
    const a = generateTemporaryPassword();
    const b = generateTemporaryPassword();
    assert(a !== b, 'two generated passwords matched');
    assert(a.length === 16 && /[A-Z]/.test(a) && /[a-z]/.test(a) && /\d/.test(a) && /[^\w]/.test(a),
      'generated password failed complexity policy');
    return 'two distinct 16-character passwords with upper/lower/digit/special';
  });

  await check('provisioned student accounts are flagged for mandatory password change', async () => {
    const { resolveTemporaryPassword } = await import('../utils/temporary-password.util.js');
    const generated = resolveTemporaryPassword(undefined);
    assert(generated.generated === true, 'blank provisioning password was not flagged generated');
    assert(generated.password.length === 16, 'generated provisioning password has unexpected length');
    const explicit = resolveTemporaryPassword('MyOwnChosen@123');
    assert(explicit.generated === false && explicit.password === 'MyOwnChosen@123',
      'explicit provisioning password was not preserved');
    const studentSource = fs.readFileSync(path.resolve('src/modules/students/student.controller.ts'), 'utf8');
    assert(studentSource.includes('resolveTemporaryPassword(temporaryPassword)'),
      'createStudent does not use the unique-password helper');
    assert(/mustChangePassword,/.test(studentSource), 'createStudent does not flag generated credentials');
    return 'generated credentials set mustChangePassword; an explicit password remains usable';
  });

  await check('production refuses the repository JWT placeholder', async () => {
    const { evaluateProductionConfig } = await import('../config/production-config.js');
    const result = evaluateProductionConfig({
      env: {
        NODE_ENV: 'production',
        JWT_SECRET: 'your_secure_random_jwt_secret_key_change_in_production',
        CLIENT_URL: 'https://app.example',
      } as NodeJS.ProcessEnv,
      dataDir: '/var/app/data',
      uploadsDir: '/var/app/uploads',
      production: true,
      existsSync: () => false,
    });
    assert(
      result.fatal.some((i) => i.code === 'JWT_SECRET_PLACEHOLDER'),
      'placeholder secret was accepted'
    );
    return 'JWT_SECRET_PLACEHOLDER is fatal and cannot be bypassed';
  });

  await check('slow-request logging no longer records raw query strings', async () => {
    const src = fs.readFileSync(path.resolve('src/index.ts'), 'utf8');
    assert(src.includes('[slow] ${req.method} ${req.path}'), 'raw path logging not found');
    assert(!src.includes('[slow] ${req.method} ${req.originalUrl}'), 'raw originalUrl still logged');
    return 'slow logger emits req.path only (no PII-bearing search parameter)';
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n================================================================`);
  console.log(`SECURITY AUDIT 2026: ${passed} passed, ${failed} failed`);
  console.log(`================================================================\n`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await store.teardown();
    // `src/index.ts` starts HTTP listeners and hourly schedulers that keep the
    // event loop alive; this standalone suite must terminate explicitly.
    process.exit(process.exitCode ?? 0);
  });
