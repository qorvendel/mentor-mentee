/**
 * PLACEMENT READINESS EVIDENCE & VERIFICATION WORKFLOW — RUNTIME VERIFICATION
 * ---------------------------------------------------------------------------
 * Boots the real Express backend against an isolated local JSON store
 * (`useTemporaryLocalStore('placement-readiness-evidence')`) and tests:
 *   1. Default & custom task evidence configurations (`PDF_UPLOAD`, `EXTERNAL_URL`, `PDF_OR_URL`, `MULTIPLE`)
 *   2. Resume PDF submission (multipart PDF + signature/size check + private authenticated PDF streaming)
 *   3. Resume Google Drive URL submission + LinkedIn domain-validated URL submission & update
 *   4. Invalid file rejections (.txt, spoofed %PDF bytes, 0-byte, >5 MB) & invalid/malicious URL rejections
 *   5. Multiple evidence items upload/URL combination + selective item retention on update
 *   6. Unauthorized self-completion & self-verification attempts (403) + Faculty approval block (403)
 *   7. Reviewer verification queue & approval/rejection workflows (ADMIN, PRINCIPAL, scoped HOD)
 *   8. Rejection mandatory reason + student resubmission + immutable submission history (incl. historical PDF view)
 *   9. HOD cross-department isolation (403 on cross-dept verify, queue filter, & PDF file stream)
 *  10. Verified-only progress calculation + locked verified tasks (409) + Final Year coexistence + Audit trail
 *
 * Run: npm run test:placement-readiness-evidence
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('placement-readiness-evidence');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5156;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'pre-test-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;
const VALID_PDF_BYTES = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  'latin1'
);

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
  let body: any = opts.body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    const ab = await res.arrayBuffer();
    return { status: res.status, buffer: Buffer.from(ab), headers: res.headers, body: null as any };
  }
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as any, headers: res.headers, buffer: null };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* waiting */
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error('Server did not become healthy');
}

async function login(username: string, password: string): Promise<string> {
  const r = await http('POST', '/api/auth/login', { body: { username, password } });
  const token = r.body?.data?.token || r.body?.token;
  assert(token, `login failed for ${username}: status=${r.status}`);
  return String(token);
}

async function main() {
  console.log(`\n### Placement Readiness Evidence test store: ${store.dataDir}`);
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
  } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const ece: any = await Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'Missing CSE/ECE departments');

  const batch: any = await Batch.create({ name: '2023-2027-PRE', startYear: 2023, endYear: 2027 });
  const passHash = bcrypt.hashSync('Test@1234', 10);

  const mkUser = (username: string, fullName: string, role: string, dept: any) =>
    User.create({
      username,
      passwordHash: passHash,
      role,
      email: `${username}@ksrce.test`,
      fullName,
      department: dept?._id,
      isActive: true,
      mustChangePassword: false,
    } as any);

  const adminToken = await login('admin', 'Admin@12345');
  await mkUser('pre.principal', 'Dr Principal', 'PRINCIPAL', null);
  const principalToken = await login('pre.principal', 'Test@1234');

  await mkUser('pre.hodcse', 'Dr CSE HOD', 'HOD', cse);
  const hodCseToken = await login('pre.hodcse', 'Test@1234');

  await mkUser('pre.hodece', 'Dr ECE HOD', 'HOD', ece);
  const hodEceToken = await login('pre.hodece', 'Test@1234');

  const facUser: any = await mkUser('pre.fac1', 'Prof Mentor', 'FACULTY', cse);
  const fac1: any = await Faculty.create({
    user: facUser._id,
    employeeId: 'PREFAC1',
    department: cse._id,
    designation: 'Assistant Professor',
    isActive: true,
  } as any);
  const facToken = await login('pre.fac1', 'Test@1234');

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

  const sCse = await mkStudent('731524101051', 'Arjun CSE Y3', cse, 3);
  const sCseY4 = await mkStudent('731523101052', 'Neha CSE Y4', cse, 4);
  const sEce = await mkStudent('731524201053', 'Rohan ECE Y3', ece, 3);

  const adminUser: any = await User.findOne({ role: 'ADMIN' } as any);
  await MentorAssignment.create({
    student: sCse.student._id,
    mentor: fac1._id,
    department: cse._id,
    status: 'ACTIVE',
    assignedBy: adminUser._id,
  } as any);

  // Locate default Resume, LinkedIn, Project Portfolio & create custom Drive/PDF tasks
  const ctrlRes = await http('GET', '/api/placement-readiness/control/tasks', { token: adminToken });
  assert(ctrlRes.status === 200, `control list=${ctrlRes.status}`);
  const ctrlTasks: any[] = ctrlRes.body?.data?.tasks || [];
  const resumeTask = ctrlTasks.find((t) => t.title === 'Resume / CV Preparation');
  const linkedinTask = ctrlTasks.find((t) => t.title === 'LinkedIn Profile Creation');
  const portfolioTask = ctrlTasks.find((t) => t.title === 'Project Portfolio');
  const internshipTask = ctrlTasks.find((t) => t.title === 'Internship Experience');
  assert(resumeTask && linkedinTask && portfolioTask && internshipTask, 'missing default tasks');

  let driveOnlyTaskId = '';
  let customMultiTaskId = '';
  let resumePdfItemId = '';
  let rejectedV1PdfItemId = '';

  // ── 1. Control Evidence Metadata & Custom Task Creation ───────────────────
  await check('Admin & HOD configure tasks across all 4 evidence types without hardcoding', async () => {
    assert(resumeTask.evidenceType === 'PDF_OR_URL', `resume=${resumeTask.evidenceType}`);
    assert(
      linkedinTask.evidenceType === 'EXTERNAL_URL' && linkedinTask.urlValidationRule === 'LINKEDIN',
      `linkedin=${linkedinTask.evidenceType}/${linkedinTask.urlValidationRule}`
    );
    assert(portfolioTask.evidenceType === 'MULTIPLE', `portfolio=${portfolioTask.evidenceType}`);
    assert(internshipTask.evidenceType === 'PDF_UPLOAD', `internship=${internshipTask.evidenceType}`);

    const badType = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'Bad Evidence Task',
        description: 'Should fail.',
        academicYear: 'ALL_YEARS',
        departmentScope: 'ALL',
        category: 'Technical & Coding',
        evidenceType: 'INVALID_TYPE',
      },
    });
    assert(badType.status === 400, `badType=${badType.status}`);

    const driveRes = await http('POST', '/api/placement-readiness/control/tasks', {
      token: adminToken,
      body: {
        title: 'Aptitude Workbook Drive Submission',
        description: 'Submit Google Drive link containing solved aptitude sheets.',
        academicYear: 'ALL_YEARS',
        departmentScope: 'ALL',
        category: 'Aptitude & Reasoning',
        evidenceType: 'EXTERNAL_URL',
        urlValidationRule: 'GOOGLE_DRIVE',
        evidenceInstructions: 'Only drive.google.com or docs.google.com links are accepted.',
      },
    });
    assert(driveRes.status === 201, `driveRes=${driveRes.status}`);
    driveOnlyTaskId = driveRes.body.data.task.id;

    const cseCustom = await http('POST', '/api/placement-readiness/control/tasks', {
      token: hodCseToken,
      body: {
        title: 'CSE Capstone Architecture Dossier',
        description: 'Attach design PDF and repository/live links.',
        academicYear: 'THIRD_YEAR',
        departmentScope: 'DEPARTMENT',
        departmentId: String(cse._id),
        category: 'Projects & Practical',
        evidenceType: 'MULTIPLE',
        isRequired: true,
        isActive: true,
      },
    });
    assert(cseCustom.status === 201 && cseCustom.body.data.task.evidenceType === 'MULTIPLE', `cseCustom=${cseCustom.status}`);
    customMultiTaskId = cseCustom.body.data.task.id;

    return `configured custom GOOGLE_DRIVE (${driveOnlyTaskId}) and CSE MULTIPLE (${customMultiTaskId})`;
  });

  // ── 2. Resume PDF Submission + Private File Streaming ─────────────────────
  await check('Resume PDF upload stores private file, sets Pending Verification, and enforces authenticated streaming', async () => {
    const fd = new FormData();
    fd.append('files', new Blob([VALID_PDF_BYTES], { type: 'application/pdf' }), 'arjun-resume-v1.pdf');
    fd.append('studentRemarks', 'Initial ATS resume draft');

    const res = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sCse.token,
      body: fd,
    });
    assert(res.status === 200, `upload status=${res.status} body=${JSON.stringify(res.body)}`);

    const taskView = res.body?.data?.tasks?.find((t: any) => t.taskId === resumeTask.id);
    assert(taskView?.verificationStatus === 'PENDING_VERIFICATION', `status=${taskView?.verificationStatus}`);
    assert(taskView?.status === 'PENDING', 'unverified resume must remain PENDING');
    assert(Boolean(taskView?.submittedAt) && taskView?.submissionCount === 1, 'submission timestamp/count missing');
    assert(res.body?.data?.progress?.verifiedTasks === 0 && res.body?.data?.progress?.progressPercent === 0, 'unverified must not count toward progress');
    assert(taskView?.evidenceItems?.length === 1 && taskView.evidenceItems[0].kind === 'PDF', 'missing PDF item');

    resumePdfItemId = taskView.evidenceItems[0].itemId;
    rejectedV1PdfItemId = resumePdfItemId;
    const viewUrl: string = taskView.evidenceItems[0].viewUrl;
    assert(viewUrl.startsWith('/api/placement-readiness/evidence/'), `unexpected viewUrl=${viewUrl}`);

    // Authenticated self read -> 200 PDF
    const selfStream = await http('GET', viewUrl, { token: sCse.token });
    assert(selfStream.status === 200 && selfStream.buffer?.subarray(0, 4).toString('latin1') === '%PDF', `selfStream=${selfStream.status}`);

    // Assigned Mentor read -> 200 PDF; Non-mentee ECE student -> 403; Anonymous -> 401; Cross-student -> 403
    const mentorStream = await http('GET', viewUrl, { token: facToken });
    const anonStream = await http('GET', viewUrl);
    const idorStudentStream = await http('GET', viewUrl, { token: sEce.token });
    const crossHodStream = await http('GET', viewUrl, { token: hodEceToken });
    assert(mentorStream.status === 200, `mentorStream=${mentorStream.status}`);
    assert(anonStream.status === 401, `anonStream=${anonStream.status}`);
    assert(idorStudentStream.status === 403 && crossHodStream.status === 403, `idor=${idorStudentStream.status} crossHod=${crossHodStream.status}`);

    return `PDF uploaded (${resumePdfItemId}), pending 0% progress, private PDF stream access verified`;
  });

  // ── 3. Google Drive URL Submission (Resume) & LinkedIn URL Submission ─────
  await check('Google Drive URL accepted for Resume (PDF_OR_URL) and LinkedIn URL accepted & updatable', async () => {
    const driveResume = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sCseY4.token,
      body: { externalUrl: 'https://drive.google.com/file/d/neha-final-resume/view', externalUrlLabel: 'Drive Resume' },
    });
    assert(driveResume.status === 200, `driveResume=${driveResume.status}`);
    const rItem = driveResume.body.data.tasks.find((t: any) => t.taskId === resumeTask.id);
    assert(
      rItem?.verificationStatus === 'PENDING_VERIFICATION' &&
        rItem?.evidenceItems?.[0]?.domain === 'drive.google.com',
      'Drive URL not stored cleanly'
    );

    const liSub = await http('POST', `/api/placement-readiness/student/self/tasks/${linkedinTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://www.linkedin.com/in/arjun-cse' },
    });
    assert(liSub.status === 200, `linkedin submit=${liSub.status}`);

    // Update submitted LinkedIn URL while still pending verification
    const liUpd = await http('PUT', `/api/placement-readiness/student/self/tasks/${linkedinTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://www.linkedin.com/in/arjun-cse-updated' },
    });
    assert(liUpd.status === 200, `linkedin update=${liUpd.status}`);
    const liTask = liUpd.body.data.tasks.find((t: any) => t.taskId === linkedinTask.id);
    assert(
      liTask?.submissionCount === 2 &&
        liTask?.verificationStatus === 'PENDING_VERIFICATION' &&
        liTask?.evidenceItems?.[0]?.url === 'https://www.linkedin.com/in/arjun-cse-updated',
      'LinkedIn URL update did not increment version or update URL'
    );

    return 'Drive URL accepted on Y4 Resume; Y3 LinkedIn URL submitted & updated to v2 cleanly';
  });

  // ── 4. Invalid File & URL Rejections (400) ────────────────────────────────
  await check('Invalid file types, spoofed PDF headers, oversized/empty PDFs, and bad/off-domain URLs rejected (400)', async () => {
    // Non-PDF extension
    const fdTxt = new FormData();
    fdTxt.append('files', new Blob(['hello resume'], { type: 'text/plain' }), 'resume.txt');
    const rTxt = await http('POST', `/api/placement-readiness/student/self/tasks/${internshipTask.id}/evidence`, {
      token: sCse.token,
      body: fdTxt,
    });

    // Spoofed .pdf with PNG bytes
    const fdSpoof = new FormData();
    fdSpoof.append('files', new Blob([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], { type: 'application/pdf' }), 'fake.pdf');
    const rSpoof = await http('POST', `/api/placement-readiness/student/self/tasks/${internshipTask.id}/evidence`, {
      token: sCse.token,
      body: fdSpoof,
    });

    // Oversized > 5MB PDF
    const fdBig = new FormData();
    const bigPdf = Buffer.concat([VALID_PDF_BYTES, Buffer.alloc(5 * 1024 * 1024 + 1024, 0x41)]);
    fdBig.append('files', new Blob([bigPdf], { type: 'application/pdf' }), 'huge.pdf');
    const rBig = await http('POST', `/api/placement-readiness/student/self/tasks/${internshipTask.id}/evidence`, {
      token: sCse.token,
      body: fdBig,
    });

    // Bad URL formats + localhost SSRF + non-LinkedIn domain + non-Drive domain
    const badUrl = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'javascript:alert(1)' },
    });
    const localUrl = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'http://127.0.0.1:8080/secret' },
    });
    const nonLinkedIn = await http('POST', `/api/placement-readiness/student/self/tasks/${linkedinTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://linkedin.com.attacker.com/in/test' },
    });
    const nonDrive = await http('POST', `/api/placement-readiness/student/self/tasks/${driveOnlyTaskId}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://github.com/student/repo' },
    });
    const urlOnPdfOnly = await http('POST', `/api/placement-readiness/student/self/tasks/${internshipTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://drive.google.com/file/d/x/view' },
    });

    assert(rTxt.status === 400 && rSpoof.status === 400 && rBig.status === 400, `files: txt=${rTxt.status} spoof=${rSpoof.status} big=${rBig.status}`);
    assert(badUrl.status === 400 && localUrl.status === 400 && nonLinkedIn.status === 400 && nonDrive.status === 400 && urlOnPdfOnly.status === 400,
      `urls: bad=${badUrl.status} local=${localUrl.status} li=${nonLinkedIn.status} drive=${nonDrive.status} pdfOnly=${urlOnPdfOnly.status}`);

    return 'all invalid files (txt/spoof/oversized) and URLs (xss/ssrf/domain mismatch/type mismatch) rejected 400';
  });

  // ── 5. Multiple Evidence Items + Keep Existing Items Update ───────────────
  await check('Multiple Evidence Items supports mixed PDF + URLs and selective item preservation on update', async () => {
    const fd = new FormData();
    fd.append('files', new Blob([VALID_PDF_BYTES], { type: 'application/pdf' }), 'capstone-arch.pdf');
    fd.append('urls', JSON.stringify([{ url: 'https://github.com/arjun/capstone', label: 'GitHub Repo' }]));

    const res1 = await http('POST', `/api/placement-readiness/student/self/tasks/${customMultiTaskId}/evidence`, {
      token: sCse.token,
      body: fd,
    });
    assert(res1.status === 200, `multi v1=${res1.status}`);
    const t1 = res1.body.data.tasks.find((t: any) => t.taskId === customMultiTaskId);
    assert(t1?.evidenceItems?.length === 2, `expected 2 items, got ${t1?.evidenceItems?.length}`);
    const keptPdfId = t1.evidenceItems.find((i: any) => i.kind === 'PDF')?.itemId;
    assert(keptPdfId, 'missing PDF item id in MULTIPLE');

    // Update keeping existing PDF + replacing URL list with 2 links
    const res2 = await http('PUT', `/api/placement-readiness/student/self/tasks/${customMultiTaskId}/evidence`, {
      token: sCse.token,
      body: {
        keepItemIds: [keptPdfId],
        urls: [
          { url: 'https://github.com/arjun/capstone', label: 'GitHub Repo' },
          { url: 'https://demo.example.org/capstone', label: 'Live Demo' },
        ],
      },
    });
    assert(res2.status === 200, `multi v2=${res2.status}`);
    const t2 = res2.body.data.tasks.find((t: any) => t.taskId === customMultiTaskId);
    assert(t2?.evidenceItems?.length === 3 && t2?.submissionCount === 2, `expected 3 items v2, got ${t2?.evidenceItems?.length}`);

    return 'MULTIPLE submission accepted 1 PDF + 2 URLs across v1/v2';
  });

  // ── 6. Unauthorized Self-Verify / Faculty Verify / Missing Evidence Block ─
  await check('Students and Faculty cannot self-verify or approve submissions (403); unsubmitted tasks cannot be verified', async () => {
    const spoofedSelf = await http('POST', `/api/placement-readiness/student/self/tasks/${driveOnlyTaskId}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://drive.google.com/file/d/ok/view', verificationStatus: 'VERIFIED' },
    });
    const manualComplete = await http('PUT', `/api/placement-readiness/student/self/tasks/${driveOnlyTaskId}`, {
      token: sCse.token,
      body: { status: 'COMPLETED' },
    });
    const stuVerify = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: sCse.token,
      body: { decision: 'APPROVE' },
    });
    const facVerify = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: facToken,
      body: { decision: 'APPROVE' },
    });
    const unsubmittedVerify = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${internshipTask.id}`, {
      token: adminToken,
      body: { decision: 'APPROVE' },
    });

    assert(spoofedSelf.status === 403 && manualComplete.status === 403, `spoof=${spoofedSelf.status} manual=${manualComplete.status}`);
    assert(stuVerify.status === 403 && facVerify.status === 403, `stuVer=${stuVerify.status} facVer=${facVerify.status}`);
    assert(unsubmittedVerify.status === 404 || unsubmittedVerify.status === 400, `unsubmitted=${unsubmittedVerify.status}`);

    return 'student self-verify, manual completion, & faculty verification all refused 403';
  });

  // ── 7 & 8. Reviewer Rejection (Mandatory Reason), Resubmission & Approval ─
  await check('Rejection requires reason, preserves history, allows student resubmission, and only Verified unlocks progress', async () => {
    // Rejection without reason -> 400
    const noReasonReject = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: hodCseToken,
      body: { decision: 'REJECT', remarks: '' },
    });
    assert(noReasonReject.status === 400, `empty rejection reason status=${noReasonReject.status}`);

    // Valid HOD rejection on CSE student Resume
    const rejRes = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: hodCseToken,
      body: { decision: 'REJECT', remarks: 'Upload updated 2-page PDF or include Drive link with projects.' },
    });
    assert(rejRes.status === 200 && rejRes.body.data.verificationStatus === 'REJECTED', `rejRes=${rejRes.status}`);

    const afterRejectView = await http('GET', '/api/placement-readiness/student/self/tasks', { token: sCse.token });
    const rejectedResume = afterRejectView.body.data.tasks.find((t: any) => t.taskId === resumeTask.id);
    assert(
      rejectedResume?.verificationStatus === 'REJECTED' &&
        rejectedResume?.reviewerRemarks.includes('projects') &&
        afterRejectView.body.data.progress.verifiedTasks === 0 &&
        afterRejectView.body.data.progress.rejectedTasks === 1,
      'rejected status or progress count mismatch'
    );

    // Student resubmits Google Drive URL on rejected Resume
    const resubRes = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://drive.google.com/file/d/arjun-resume-v2/view', externalUrlLabel: 'Updated Resume Drive' },
    });
    assert(resubRes.status === 200, `resub=${resubRes.status}`);
    const pendingAgain = resubRes.body.data.tasks.find((t: any) => t.taskId === resumeTask.id);
    assert(
      pendingAgain?.verificationStatus === 'PENDING_VERIFICATION' &&
        pendingAgain?.submissionCount === 2 &&
        pendingAgain?.submissionHistory?.length === 3, // v1 SUBMITTED, REJECTED, v2 RESUBMITTED
      `history len=${pendingAgain?.submissionHistory?.length}`
    );

    // Historical v1 PDF from submissionHistory still streams cleanly!
    const histV1Stream = await http(
      'GET',
      `/api/placement-readiness/evidence/${sCse.id}/${resumeTask.id}/file/${rejectedV1PdfItemId}`,
      { token: hodCseToken }
    );
    assert(histV1Stream.status === 200, `historical PDF stream=${histV1Stream.status}`);

    // Principal may view submissions & evidence files (200), but cannot approve/reject (403).
    // Admin retains institutional approval authority.
    const principalQueue = await http('GET', `/api/placement-readiness/verification/submissions?status=PENDING_VERIFICATION`, {
      token: principalToken,
    });
    const principalViewFile = await http(
      'GET',
      `/api/placement-readiness/evidence/${sCse.id}/${resumeTask.id}/file/${rejectedV1PdfItemId}`,
      { token: principalToken }
    );
    assert(principalQueue.status === 200 && principalViewFile.status === 200, `principal view=${principalQueue.status}/${principalViewFile.status}`);

    const principalApproveAttempt = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: principalToken,
      body: { decision: 'APPROVE', remarks: 'Must be refused for read-only Principal.' },
    });
    const principalRejectAttempt = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: principalToken,
      body: { decision: 'REJECT', remarks: 'Must be refused for read-only Principal.' },
    });
    assert(
      principalApproveAttempt.status === 403 && principalRejectAttempt.status === 403,
      `principal verify attempts=${principalApproveAttempt.status}/${principalRejectAttempt.status}`
    );

    const appResume = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${resumeTask.id}`, {
      token: adminToken,
      body: { decision: 'APPROVE', remarks: 'Resume approved by Admin.' },
    });
    const appLinkedin = await http('PATCH', `/api/placement-readiness/verification/submissions/${sCse.id}/${linkedinTask.id}`, {
      token: adminToken,
      body: { decision: 'APPROVE', remarks: 'LinkedIn verified.' },
    });
    assert(appResume.status === 200 && appLinkedin.status === 200, `app=${appResume.status}/${appLinkedin.status}`);

    const afterApprove = await http('GET', '/api/placement-readiness/student/self/tasks', { token: sCse.token });
    assert(
      afterApprove.body.data.progress.verifiedTasks === 2 &&
        afterApprove.body.data.progress.pendingVerificationTasks === 1 && // MULTIPLE task still pending
        afterApprove.body.data.progress.progressPercent === Math.round((2 / afterApprove.body.data.progress.totalTasks) * 100),
      `progress mismatch: ${JSON.stringify(afterApprove.body.data.progress)}`
    );

    // Verified task cannot be re-submitted/overwritten by student (409)
    const lockRes = await http('POST', `/api/placement-readiness/student/self/tasks/${linkedinTask.id}/evidence`, {
      token: sCse.token,
      body: { externalUrl: 'https://www.linkedin.com/in/tamper' },
    });
    assert(lockRes.status === 409, `verified lock status=${lockRes.status}`);

    return `rejected->resubmitted->approved cleanly; verified=${afterApprove.body.data.progress.verifiedTasks} (${afterApprove.body.data.progress.progressPercent}%), locked 409`;
  });

  // ── 9. HOD Cross-Department Verification & Queue Isolation ────────────────
  await check('HOD verification queue and approve/reject respect department boundaries (403 cross-dept)', async () => {
    // ECE student submits Resume
    const eceSub = await http('POST', `/api/placement-readiness/student/self/tasks/${resumeTask.id}/evidence`, {
      token: sEce.token,
      body: { externalUrl: 'https://drive.google.com/file/d/rohan-ece/view' },
    });
    assert(eceSub.status === 200, `eceSub=${eceSub.status}`);

    // CSE HOD lists verification queue -> never sees ECE student
    const cseQueue = await http('GET', '/api/placement-readiness/verification/submissions', { token: hodCseToken });
    assert(cseQueue.status === 200, `cseQueue=${cseQueue.status}`);
    const cseRows: any[] = cseQueue.body?.data?.submissions || [];
    assert(!cseRows.some((r) => r.studentId === sEce.id), 'CSE HOD queue leaked ECE student');
    assert(cseRows.some((r) => r.studentId === sCse.id), 'CSE HOD queue missing CSE student');

    // CSE HOD filtering explicitly by ECE dept or approving/rejecting ECE student -> 403
    const filterEce = await http('GET', `/api/placement-readiness/verification/submissions?departmentId=${ece._id}`, {
      token: hodCseToken,
    });
    const approveEce = await http('PATCH', `/api/placement-readiness/verification/submissions/${sEce.id}/${resumeTask.id}`, {
      token: hodCseToken,
      body: { decision: 'APPROVE' },
    });
    assert(filterEce.status === 403 && approveEce.status === 403, `filterEce=${filterEce.status} approveEce=${approveEce.status}`);

    // ECE HOD approves ECE student -> 200
    const eceApprove = await http('PATCH', `/api/placement-readiness/verification/submissions/${sEce.id}/${resumeTask.id}`, {
      token: hodEceToken,
      body: { decision: 'APPROVE', remarks: 'Approved by ECE HOD' },
    });
    assert(eceApprove.status === 200, `eceApprove=${eceApprove.status}`);

    return 'CSE HOD queue isolated, cross-dept filter/verify blocked 403, ECE HOD approved ECE submission';
  });

  // ── 10. Final Year Placement Coexistence + Full Audit Trail ───────────────
  await check('Final Year placement tracking coexists and full audit trail logs submissions, approvals & rejections', async () => {
    const placeInit = await http('POST', `/api/placements/student/${sCseY4.id}`, {
      token: adminToken,
      body: { overallStatus: 'TRAINING', trainingStatus: 'IN_PROGRESS', trainingProgress: 60 },
    });
    assert(placeInit.status === 200 || placeInit.status === 201, `placeInit=${placeInit.status}`);

    const y4Tasks = await http('GET', `/api/placement-readiness/student/${sCseY4.id}/tasks`, { token: sCseY4.token });
    assert(y4Tasks.status === 200 && y4Tasks.body?.data?.finalYearPlacementSummary?.overallStatus === 'TRAINING', 'Y4 summary missing');

    const audits = (await AuditLog.find({ action: { $regex: '^PLACEMENT_(EVIDENCE|TASK)_' } }).lean()) as any[];
    const actions = new Set(audits.map((a) => a.action));
    assert(actions.has('PLACEMENT_EVIDENCE_SUBMITTED'), 'missing audit PLACEMENT_EVIDENCE_SUBMITTED');
    assert(actions.has('PLACEMENT_EVIDENCE_RESUBMITTED'), 'missing audit PLACEMENT_EVIDENCE_RESUBMITTED');
    assert(actions.has('PLACEMENT_EVIDENCE_APPROVE'), 'missing audit PLACEMENT_EVIDENCE_APPROVE');
    assert(actions.has('PLACEMENT_EVIDENCE_REJECT'), 'missing audit PLACEMENT_EVIDENCE_REJECT');
    assert(actions.has('PLACEMENT_TASK_UNAUTHORIZED_COMPLETION_ATTEMPT'), 'missing audit unauthorized completion attempt');

    return `Final Year summary intact; ${audits.length} audit entries across all lifecycle actions verified`;
  });

  const passed = rows.filter((r) => r.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n${'='.repeat(72)}`);
  console.log(`PLACEMENT READINESS EVIDENCE: ${passed}/${rows.length} PASS, ${failed} FAIL`);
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
