/**
 * PHASE 5 — ANNOUNCEMENTS CRUD / RBAC / AUDIENCE RUNTIME
 * ============================================================================
 * Drives the real HTTP surface against an isolated local store. MongoDB is not
 * required: this proves the new facade preserves the API contract and that the
 * role/department/window rules are enforced server-side from the token.
 *
 * Run: npm run test:phase5-announcements
 */
import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('phase5-announcements');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5161;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'phase5-announcements-secret';
process.env.ADMIN_USERNAME = 'phase5.admin';
process.env.ADMIN_EMAIL = 'phase5.admin@phase5.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';
delete process.env.PRINCIPAL_USERNAME;
delete process.env.PRINCIPAL_EMAIL;
delete process.env.PRINCIPAL_PASSWORD;

const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'Test@12345';
const checks: Array<{ name: string; ok: boolean }> = [];

function check(name: string, ok: boolean): void {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const response = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  return { status: response.status, body: parsed };
}

async function waitForHealth(): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch { /* booting */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('server never became healthy');
}

async function login(username: string, password = PASSWORD): Promise<{ status: number; token?: string; body: any }> {
  const response = await http('POST', '/api/auth/login', { body: { username, password } });
  return { status: response.status, token: response.body?.data?.token, body: response.body };
}

async function createUser(models: any, username: string, role: string, department?: any) {
  const hash = bcrypt.hashSync(PASSWORD, 10);
  const user = await models.User.create({
    username,
    email: `${username}@phase5.test`,
    passwordHash: hash,
    fullName: username,
    role,
    department,
    isActive: true,
  });
  return String(user._id);
}

async function run(): Promise<void> {
  console.log('================================================================');
  console.log('PHASE 5 — ANNOUNCEMENTS CRUD / RBAC / AUDIENCE');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();

  const models = await import('../models/index.js') as any;
  const cse = await models.Department.findOne({ code: 'CSE' });
  const ece = await models.Department.findOne({ code: 'ECE' });
  assert(cse && ece, 'bootstrap departments missing');

  const adminLogin = await login('phase5.admin', 'Admin@12345');
  check('admin can authenticate', adminLogin.status === 200 && Boolean(adminLogin.token));
  const admin = adminLogin.token!;

  await createUser(models, 'phase5.director', 'DIRECTOR', cse._id);
  await createUser(models, 'phase5.principal', 'PRINCIPAL', cse._id);
  await createUser(models, 'phase5.faculty', 'FACULTY', cse._id);
  await createUser(models, 'phase5.student', 'STUDENT', cse._id);
  await createUser(models, 'phase5.hod', 'HOD', ece._id);

  const director = (await login('phase5.director')).token!;
  const principal = (await login('phase5.principal')).token!;
  const faculty = (await login('phase5.faculty')).token!;
  const student = (await login('phase5.student')).token!;
  const hod = (await login('phase5.hod')).token!;
  const anonymous = await http('GET', '/api/announcements');
  check('anonymous request is refused', anonymous.status === 401);

  const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const past = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const attachmentId = '65b0000000000000000000aa';

  const base = {
    body: 'Phase 5 announcement body.',
    category: 'Academic',
    priority: 'NORMAL',
    status: 'PUBLISHED',
  };
  const specimens: Record<string, any> = {
    all: { ...base, title: 'Campus reopening', audience: 'ALL' },
    role: { ...base, title: 'Mentor sync', audience: 'ROLES', roles: ['FACULTY'] },
    dept: { ...base, title: 'CSE placement drive', audience: 'DEPARTMENTS', departments: [String(cse._id)], attachments: [attachmentId] },
    draft: { ...base, title: 'Draft only', audience: 'ALL', status: 'DRAFT' },
    scheduled: { ...base, title: 'Future notice', audience: 'ALL', startsAt: future },
    expired: { ...base, title: 'Old notice', audience: 'ALL', endsAt: past },
  };

  const created: Record<string, string> = {};
  for (const [key, payload] of Object.entries(specimens)) {
    const response = await http('POST', '/api/announcements', { token: admin, body: payload });
    check(`admin creates ${key} announcement`, response.status === 201 && Boolean(response.body?.data?.announcement?.id));
    created[key] = response.body?.data?.announcement?.id;
  }

  const allShape = (await http('GET', `/api/announcements/${created.dept}`, { token: student })).body?.data?.announcement;
  check('single announcement keeps frontend-facing fields',
    Boolean(allShape?.id) && allShape._id === allShape.id &&
    typeof allShape.title === 'string' && typeof allShape.body === 'string' &&
    Array.isArray(allShape.roles) && Array.isArray(allShape.departments) &&
    Array.isArray(allShape.attachments) && Boolean(allShape.publishedAt));
  check('attachment relationship survives create/read', allShape.attachments[0] === attachmentId);

  const managerList = await http('GET', '/api/announcements?status=ALL&limit=100', { token: admin });
  const managerRows: any[] = managerList.body?.data?.announcements || [];
  check('admin sees every status in management view', managerRows.length === 6);
  check('list response keeps pagination and filters contract',
    managerList.body?.data?.pagination?.total === 6 &&
    managerList.body?.data?.pagination?.page === 1 &&
    managerList.body?.data?.filters?.status === 'ALL');

  const studentRows: any[] = (await http('GET', '/api/announcements?limit=100', { token: student })).body?.data?.announcements || [];
  check('student sees only published, in-window, audience-matched notices',
    studentRows.length === 2 &&
    studentRows.some((row) => row.id === created.all) &&
    studentRows.some((row) => row.id === created.dept));
  check('student cannot see drafts, other roles, scheduled or expired notices',
    !studentRows.some((row) => [created.role, created.draft, created.scheduled, created.expired].includes(row.id)));

  const facultyRows: any[] = (await http('GET', '/api/announcements?limit=100', { token: faculty })).body?.data?.announcements || [];
  check('faculty sees role-targeted notice and its own department notice',
    facultyRows.some((row) => row.id === created.role) && facultyRows.some((row) => row.id === created.dept));

  const hodRows: any[] = (await http('GET', '/api/announcements?limit=100', { token: hod })).body?.data?.announcements || [];
  check('HOD in another department cannot see the CSE notice',
    !hodRows.some((row) => row.id === created.dept));

  const directorView = await http('GET', '/api/announcements?status=ALL&limit=100', { token: director });
  check('Director has institutional management visibility', directorView.body?.data?.pagination?.total === 6);

  const hidden = await http('GET', `/api/announcements/${created.draft}`, { token: student });
  check('student cannot open an unpublished notice by id', hidden.status === 403);

  const writeDenials = await Promise.all([
    http('POST', '/api/announcements', { token: student, body: specimens.all }),
    http('PATCH', `/api/announcements/${created.all}`, { token: faculty, body: { title: 'Nope' } }),
    http('DELETE', `/api/announcements/${created.all}`, { token: hod }),
    http('POST', '/api/announcements', { token: principal, body: specimens.all }),
  ]);
  check('student, faculty, HOD and Principal cannot write announcements',
    writeDenials.every((response) => response.status === 403));

  const directorCreate = await http('POST', '/api/announcements', {
    token: director,
    body: { ...base, title: 'Director notice', audience: 'ALL' },
  });
  check('Director can create an announcement', directorCreate.status === 201);
  const directorId = directorCreate.body?.data?.announcement?.id;

  const patched = await http('PATCH', `/api/announcements/${directorId}`, {
    token: admin,
    body: { title: 'Director notice edited', priority: 'HIGH' },
  });
  check('Admin updates an announcement in place',
    patched.status === 200 &&
    patched.body?.data?.announcement?.title === 'Director notice edited' &&
    patched.body?.data?.announcement?.priority === 'HIGH');
  check('update preserves the original id and relationship fields',
    patched.body?.data?.announcement?.id === directorId &&
    Array.isArray(patched.body?.data?.announcement?.departments));

  const invalid = await http('POST', '/api/announcements', {
    token: admin,
    body: { ...base, title: 'Bad audience', audience: 'UNKNOWN' },
  });
  check('invalid audience is rejected with 400', invalid.status === 400);

  const searchPayloads = Array.from({ length: 5 }, (_, index) => ({
    ...base,
    title: `Phase5Notice ${index + 1}`,
    audience: 'ALL' as const,
  }));
  for (const payload of searchPayloads) {
    const response = await http('POST', '/api/announcements', { token: admin, body: payload });
    assert.strictEqual(response.status, 201, 'search fixture creation failed');
  }
  const searchPage = await http('GET', '/api/announcements?search=phase5notice&page=2&limit=2', { token: admin });
  const searchRows: any[] = searchPage.body?.data?.announcements || [];
  check('search + pagination return the requested page only',
    searchRows.length === 2 && searchPage.body?.data?.pagination?.total === 5 &&
    searchPage.body?.data?.pagination?.page === 2 && searchPage.body?.data?.pagination?.pages === 3);
  check('filters echo the supplied search term', searchPage.body?.data?.filters?.search === 'phase5notice');

  const deleted = await http('DELETE', `/api/announcements/${directorId}`, { token: admin });
  check('Admin deletes an announcement', deleted.status === 200 && deleted.body?.data?.id === directorId);
  check('deleted announcement is gone',
    (await http('GET', `/api/announcements/${directorId}`, { token: admin })).status === 404);

  const auditLogs: any[] = await models.AuditLog.find({ entity: 'ANNOUNCEMENT' }).lean();
  check('announcement writes are audited',
    ['CREATE_ANNOUNCEMENT', 'UPDATE_ANNOUNCEMENT', 'DELETE_ANNOUNCEMENT']
      .every((action) => auditLogs.some((log) => log.action === action)));

  await store.teardown();
}

run()
  .then(() => {
    const failed = checks.filter((entry) => !entry.ok);
    console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
    if (failed.length) {
      console.error(`\nFAILED: ${failed.map((entry) => entry.name).join('; ')}`);
      process.exit(1);
    }
    console.log('All Phase 5 announcement checks passed.');
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('\nSuite error:', error);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
