/**
 * Regressions for the four blocking defects found in the pre-commit review.
 *
 * Boots the REAL entrypoint over HTTP against an isolated temporary JSON store.
 * Every assertion reads the persisted local-file record, so the suite proves the
 * full Express -> file-store -> response chain without touching live data.
 */
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('department-year-fix');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5150;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_FIX_NOT_A_REAL_SECRET';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_FIX_ADMIN_LOGIN';
process.env.ADMIN_DEPT = 'CSE';

const BASE = `http://127.0.0.1:${PORT}`;
const failures: string[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  [PASS] ${name}`);
  } catch (error: any) {
    failures.push(`${name}: ${error?.message || String(error)}`);
    console.log(`  [FAIL] ${name}\n         ${error?.message || String(error)}`);
  }
}

async function http(method: string, urlPath: string, opts: { token?: string; body?: any } = {}) {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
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
  return { status: res.status, body: parsed };
}

async function waitForHealth() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(res.status === 200, `login ${username} failed: ${res.status} ${JSON.stringify(res.body)}`);
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${username} returned no token`);
  return token;
}

async function main() {
  await import('../index.js');
  await waitForHealth();

  const models: any = await import('../models/index.js');
  const bulk: any = await import('../modules/admin/bulk-upload.service.js');
  const pdf: any = await import('../modules/documents/student-details-pdf.service.js');
  const scope: any = await import('../utils/recordScope.util.js');
  const { matchesFilter }: any = await import('../services/localModel.js');
  const { newLocalId } = await import('../services/localId.js');

  const hash = bcrypt.hashSync('TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_FIX_USER_LOGIN', 10);
  const adminToken = await login('admin', 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_FIX_ADMIN_LOGIN');
  const cse: any = await models.Department.findOne({ code: 'CSE' });
  const ece: any = await models.Department.findOne({ code: 'ECE' });
  const batch: any = await models.Batch.findOne();
  const adminUser: any = await models.User.findOne({ role: 'ADMIN' });
  assert(cse && ece && batch && adminUser, 'bootstrap reference data is missing');

  async function makeUser(role: string, username: string, dept: any) {
    return models.User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username}@ksrce.test`,
      fullName: username.replace(/\./g, ' '),
      department: dept._id,
      isActive: true,
    });
  }

  async function makeStudent(reg: string, dept: any, year?: string) {
    const user: any = await makeUser('STUDENT', reg.toLowerCase(), dept);
    return models.Student.create({
      user: user._id,
      registerNumber: reg,
      fullName: reg,
      department: dept._id,
      batch: batch._id,
      residentialType: 'DAY_SCHOLAR',
      parent: {},
      siblings: [],
      school: {},
      profileCompleted: false,
      isActive: true,
      ...(year ? scope.scopeFieldsForWrite(dept, year) : {}),
    } as any);
  }

  /* --------------------------------------------------------------------- */
  /* Defect 2 — HOD department validation must be strict and fail closed.   */
  /* --------------------------------------------------------------------- */
  const hodUser: any = await makeUser('HOD', 'fix.hod.cse', cse);
  const hodToken = await login('fix.hod.cse', 'TEST_FIXTURE_ONLY_DEPARTMENT_YEAR_FIX_USER_LOGIN');

  await check('Defect 2: explicit HOD department code/id mismatch is 403; legacy alias stays pinned', async () => {
    const codeMismatch = await http('GET', '/api/documents?departmentCode=ECE', { token: hodToken });
    assert(codeMismatch.status === 403, `departmentCode mismatch -> ${codeMismatch.status}`);

    const idMismatch = await http(
      'GET',
      `/api/documents?departmentId=${String(ece._id)}`,
      { token: hodToken }
    );
    assert(idMismatch.status === 403, `departmentId mismatch -> ${idMismatch.status}`);

    const own = await http('GET', '/api/documents?departmentCode=CSE', { token: hodToken });
    assert(own.status === 200, `own department code -> ${own.status}`);

    const roleUser: any = {
      id: String(hodUser._id),
      role: 'HOD',
      departmentId: String(cse._id),
    };
    let missingRejected = false;
    try {
      await scope.resolveRecordScope(
        { ...roleUser, departmentId: String(newLocalId()) },
        { departmentCode: 'CSE' }
      );
    } catch (error: any) {
      missingRejected =
        error instanceof scope.ScopeQueryError && error.statusCode === 403;
    }
    assert(missingRejected, 'a deleted/stale HOD department must fail closed with 403');

    const legacy = await scope.resolveRecordScope(
      roleUser,
      scope.parseRecordScopeQuery({ department: String(ece._id) })
    );
    assert(
      legacy.departmentId === String(cse._id) && !legacy.departmentAlias,
      'legacy department clients must retain the silent HOD override'
    );
  });

  /* --------------------------------------------------------------------- */
  /* Defect 3 — Admin departmentId + departmentCode must intersect (AND).   */
  /* --------------------------------------------------------------------- */
  const scopeStudent: any = await makeStudent('FIXSCOPE001', cse);
  const scopeRows: any[] = [];
  const scopeVariants = [
    { suffix: 'A', departmentId: String(cse._id), departmentCode: 'CSE' },
    { suffix: 'B', departmentId: String(cse._id), departmentCode: 'ECE' },
    { suffix: 'C', departmentId: String(ece._id), departmentCode: 'CSE' },
  ];
  for (const variant of scopeVariants) {
    scopeRows.push(
      await models.StudentDocument.create({
        studentId: scopeStudent._id,
        documentType: 'certificate',
        isPrimary: false,
        fileName: `scope-${variant.suffix}.txt`,
        fileUrl: `/uploads/documents/scope-${variant.suffix}.txt`,
        fileType: 'text/plain',
        fileSize: 4,
        title: `Scope ${variant.suffix}`,
        category: 'Other',
        verificationStatus: 'Approved',
        departmentId: variant.departmentId,
        departmentCode: variant.departmentCode,
      } as any)
    );
  }

  await check('Defect 3: Admin id + code filters intersect, single filters still work', async () => {
    const base = `/api/documents?studentId=${String(scopeStudent._id)}`;
    const both = await http(
      'GET',
      `${base}&departmentId=${String(cse._id)}&departmentCode=CSE`,
      { token: adminToken }
    );
    assert(both.status === 200, `intersected query -> ${both.status}`);
    const bothRows = both.body?.data?.documents || [];
    assert(
      bothRows.length === 1 && bothRows[0].fileName === 'scope-A.txt',
      `expected only the row with BOTH values, got ${JSON.stringify(bothRows.map((r: any) => r.fileName))}`
    );

    const idOnly = await http('GET', `${base}&departmentId=${String(cse._id)}`, { token: adminToken });
    assert(idOnly.status === 200, `id-only query -> ${idOnly.status}`);
    const idRows = idOnly.body?.data?.documents || [];
    assert(idRows.length === 2, `id-only should keep CSE id rows, got ${idRows.length}`);

    const codeOnly = await http('GET', `${base}&departmentCode=CSE`, { token: adminToken });
    assert(codeOnly.status === 200, `code-only query -> ${codeOnly.status}`);
    const codeRows = codeOnly.body?.data?.documents || [];
    assert(codeRows.length === 2, `code-only should keep CSE code rows, got ${codeRows.length}`);

    const filter = scope.buildRecordScopeFilter({
      departmentId: String(cse._id),
      departmentCode: 'CSE',
    });
    assert(matchesFilter(scopeRows[0], filter) === true, 'matching row was dropped');
    assert(matchesFilter(scopeRows[1], filter) === false, 'id-only row leaked into intersection');
    assert(matchesFilter(scopeRows[2], filter) === false, 'code-only row leaked into intersection');
    assert(
      scope.matchesRecordScope(scopeRows[1], {
        departmentId: String(cse._id),
        departmentCode: 'CSE',
      }) === false,
      'in-memory matcher disagreed with the query filter'
    );
  });

  /* --------------------------------------------------------------------- */
  /* Defect 1 — per-student Admin document view must keep historical behaviour. */
  /* --------------------------------------------------------------------- */
  const docStudent: any = await makeStudent('FIXDOC001', cse, '2026-2027');
  const staleForm: any = await models.StudentDocument.create({
    studentId: docStudent._id,
    documentType: 'student_details_form',
    isPrimary: true,
    fileName: 'Student Details Form.pdf',
    fileUrl: '/uploads/documents/fix-stale-form.pdf',
    fileType: 'application/pdf',
    fileSize: 8,
    title: 'Student Details Form',
    category: 'Other',
    verificationStatus: 'Verified',
    renderVersion: 'stale-regression',
    ...scope.scopeFieldsForWrite(cse, '2026-2027'),
  } as any);
  for (let i = 0; i < 27; i += 1) {
    await models.StudentDocument.create({
      studentId: docStudent._id,
      documentType: 'certificate',
      isPrimary: false,
      fileName: `many-${i}.pdf`,
      fileUrl: `/uploads/documents/many-${i}.pdf`,
      fileType: 'application/pdf',
      fileSize: 8,
      title: `Many ${i}`,
      category: 'Other',
      verificationStatus: 'Approved',
      ...scope.scopeFieldsForWrite(cse, '2026-2027'),
    } as any);
  }
  const progressCertificate: any = await models.StudentProgress.create({
    studentId: docStudent._id,
    registerNumber: 'FIXDOC001',
    studentName: 'FIXDOC001',
    department: 'CSE',
    category: 'Event Certificate',
    activityName: 'Regression Achievement',
    organization: 'KSRCE',
    certificateUrl: '/uploads/documents/fix-achievement.pdf',
    fileName: 'fix-achievement.pdf',
    fileType: 'application/pdf',
    fileSize: 8,
    status: 'Approved',
  } as any);

  await check('Defect 1: per-student view is unpaginated, refreshes the form and merges achievements', async () => {
    const res = await http('GET', `/api/documents/student/${String(docStudent._id)}`, {
      token: adminToken,
    });
    assert(res.status === 200, `per-student documents -> ${res.status}`);
    const rows = res.body?.data || [];
    assert(
      rows.length >= 29,
      `expected all 27 documents + form + progress certificate, got ${rows.length}`
    );
    assert(
      rows.some((row: any) => row.isPrimary && row.documentType === 'student_details_form'),
      'Student Details Form was omitted'
    );
    assert(
      rows.some(
        (row: any) => row.source === 'progress' && row.id === String(progressCertificate._id)
      ),
      'StudentProgress achievement certificate was not merged'
    );

    const refreshed: any = await models.StudentDocument.findById(staleForm._id).lean();
    assert(
      refreshed?.renderVersion === pdf.STUDENT_DETAILS_FORM_RENDER_VERSION,
      `stale form was not refreshed: ${refreshed?.renderVersion}`
    );
  });

  /* --------------------------------------------------------------------- */
  /* Defect 4 — missing scope fields on four write paths.                   */
  /* --------------------------------------------------------------------- */
  await check('Defect 4a: Admin bulk faculty import writes authoritative scope only', async () => {
    const result = await bulk.executeFacultyImport(
      [
        {
          rowNumber: 1,
          identifier: 'FIXFAC001',
          name: 'Fix Faculty',
          department: 'CSE',
          status: 'VALID',
          reason: 'Prepared by regression suite',
          parsedData: {
            employeeId: 'FIXFAC001',
            fullName: 'Fix Faculty',
            email: 'fix.faculty@ksrce.test',
            departmentId: String(cse._id),
            designation: 'Assistant Professor',
            phoneNumber: '9876543210',
            cabinLocation: 'C-2',
            username: 'fix.faculty',
          },
          rawData: {},
        },
      ],
      String(adminUser._id),
      { headers: {}, ip: '127.0.0.1' } as any
    );
    assert(result.summary.imported === 1, `import summary: ${JSON.stringify(result.summary)}`);

    const faculty: any = await models.Faculty.findOne({ employeeId: 'FIXFAC001' }).lean();
    assert(faculty, 'imported faculty row was not persisted');
    assert(String(faculty.departmentId) === String(cse._id), 'faculty departmentId missing');
    assert(faculty.departmentCode === 'CSE', 'faculty departmentCode missing');
    assert(faculty.academicYear === undefined, 'faculty import invented an academic year');
  });

  await check('Defect 4b: approved academic edit writes scope on an inserted record', async () => {
    const student: any = await makeStudent('FIXACAD001', cse, '2026-2027');
    const editReq: any = await models.AcademicEditRequest.create({
      student: student._id,
      registerNumber: 'FIXACAD001',
      studentName: 'FIXACAD001',
      semesterNumber: 1,
      currentCgpa: 0,
      currentSgpa: 0,
      requestedCgpa: 8.5,
      requestedSgpa: 8.4,
      reason: 'Scope regression',
      status: 'PENDING',
    });

    const res = await http(
      'PATCH',
      `/api/students/academic-edit-request/${String(editReq._id)}/approve`,
      { token: adminToken, body: { cgpa: 8.5, sgpa: 8.4 } }
    );
    assert(res.status === 200, `academic approval -> ${res.status}: ${JSON.stringify(res.body)}`);

    const record: any = await models.AcademicRecord.findOne({
      student: student._id,
      semesterNumber: 1,
    }).lean();
    assert(record, 'approved academic record was not persisted');
    assert(String(record.departmentId) === String(cse._id), 'academic departmentId missing');
    assert(record.departmentCode === 'CSE', 'academic departmentCode missing');
    assert(record.academicYear === '2026-2027', 'academic session missing');
  });

  await check('Defect 4c: approved student department edit syncs scope onto assignments', async () => {
    const student: any = await makeStudent('FIXTRANSF001', ece);
    const mentorUser: any = await makeUser('FACULTY', 'fix.mentor.ece', ece);
    const mentor: any = await models.Faculty.create({
      user: mentorUser._id,
      employeeId: 'FIXMENTOR1',
      department: ece._id,
      designation: 'Assistant Professor',
      cabinLocation: 'E-2',
      isActive: true,
      ...scope.scopeFieldsForWrite(ece, '2026-2027'),
    } as any);
    await models.MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: ece._id,
      assignedBy: adminUser._id,
      assignedFrom: new Date('2026-07-01').toISOString(),
      status: 'ACTIVE',
      changeReason: 'Scope regression',
      ...scope.scopeFieldsForWrite(ece, '2026-2027'),
    } as any);

    const editReq: any = await models.StudentEditRequest.create({
      student: student._id,
      registerNumber: 'FIXTRANSF001',
      studentName: 'FIXTRANSF001',
      requestedFields: {
        department: cse._id,
        departmentName: 'Computer Science',
      },
      currentValues: {
        registerNumber: 'FIXTRANSF001',
        department: ece._id,
        departmentName: 'Electronics',
      },
      reason: 'Scope regression',
      status: 'PENDING',
    });

    const res = await http(
      'PUT',
      `/api/admin/identity-edit-requests/${String(editReq._id)}/review`,
      { token: adminToken, body: { action: 'APPROVE' } }
    );
    assert(res.status === 200, `identity approval -> ${res.status}: ${JSON.stringify(res.body)}`);

    const after: any = await models.Student.findById(student._id).lean();
    assert(String(after.department) === String(cse._id), 'student department was not changed');
    assert(String(after.departmentId) === String(cse._id), 'student departmentId was not synced');
    assert(after.departmentCode === 'CSE', 'student departmentCode was not synced');
    assert(after.academicYear === undefined, 'student academic year was invented');

    const assignment: any = await models.MentorAssignment.findOne({
      student: student._id,
      status: 'ACTIVE',
    }).lean();
    assert(assignment, 'active assignment disappeared');
    assert(String(assignment.departmentId) === String(cse._id), 'assignment departmentId not synced');
    assert(assignment.departmentCode === 'CSE', 'assignment departmentCode not synced');
    assert(
      assignment.academicYear === '2026-2027',
      'existing assignment session must be preserved, not overwritten'
    );
  });

  await check('Defect 4d: PDF backfill never infers a session onto an existing form', async () => {
    const legacy: any = await makeStudent('FIXPDFLEGACY1', cse);
    const oldForm: any = await models.StudentDocument.create({
      studentId: legacy._id,
      documentType: 'student_details_form',
      isPrimary: true,
      fileName: 'Student Details Form.pdf',
      fileUrl: '/uploads/documents/fix-legacy-form.pdf',
      fileType: 'application/pdf',
      fileSize: 8,
      title: 'Student Details Form',
      category: 'Other',
      verificationStatus: 'Verified',
      renderVersion: 'stale-regression',
    } as any);

    await pdf.syncStudentDetailsPdf(String(legacy._id));
    const after: any = await models.StudentDocument.findById(oldForm._id).lean();
    assert(
      after.renderVersion === pdf.STUDENT_DETAILS_FORM_RENDER_VERSION,
      'legacy form was not refreshed in place'
    );
    assert(String(after.departmentId) === String(cse._id), 'legacy form departmentId missing');
    assert(after.departmentCode === 'CSE', 'legacy form departmentCode missing');
    assert(after.academicYear === undefined, 'legacy form was given an inferred current session');

    const explicit: any = await makeStudent('FIXPDFYEAR001', cse, '2027-2028');
    const created: any = await pdf.syncStudentDetailsPdf(String(explicit._id));
    assert(created, 'new form was not created');
    assert(
      created.academicYear === '2027-2028',
      'new form must carry the student’s explicit session'
    );
  });
}

main()
  .then(async () => {
    await store.teardown();
    console.log(`\n${failures.length === 0 ? 'ALL CHECKS PASSED' : `${failures.length} CHECK(S) FAILED`}`);
    process.exit(failures.length === 0 ? 0 : 1);
  })
  .catch(async (error) => {
    console.error('Department/year fix regression test crashed:', error);
    await store.teardown();
    process.exit(1);
  });
