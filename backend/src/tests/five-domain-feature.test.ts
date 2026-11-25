/**
 * 5-DOMAIN MENTORING ADMIN SWITCH — full-stack runtime + static UI verification.
 * ---------------------------------------------------------------------------
 * Boots the REAL production entrypoint against an isolated local JSON store and
 * proves that the Administrator-controlled feature flag:
 *
 *   1. defaults to DISABLED when the setting row is absent (fail closed);
 *   2. hides/blocks every formal 5-domain record API for EVERY role while off;
 *   3. can be enabled/disabled only through the Admin settings API;
 *   4. restores authorised access immediately when enabled, without deleting or
 *      altering a single historical record;
 *   5. never touches Saturday Meetings, which keep working while the switch is
 *      off;
 *   6. is mirrored by frontend source-level guards so no role sees the hidden
 *      navigation/tabs/modals while the server says DISABLED.
 *
 * Nothing is stubbed. The API calls go over HTTP to the real Express app and the
 * stored record is read back out of the real local JSON store.
 *
 * Run: npx tsx src/tests/five-domain-feature.test.ts
 */
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// The store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('five-domain-feature');

const PORT = 5094;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'five-domain-feature-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'five.domain.admin';
process.env.ADMIN_EMAIL = 'five.domain.admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@123';

const BASE = `http://127.0.0.1:${PORT}`;
const SETTING_KEY = 'five_domain_mentoring_enabled';
const DISABLED_MESSAGE = '5-Domain Mentoring is currently disabled by Administrator.';

let pass = 0;
let fail = 0;
const failures: string[] = [];

function check(requirement: string, condition: boolean, evidence = '') {
  if (condition) {
    pass++;
    console.log(`  [PASS] ${requirement}`);
  } else {
    fail++;
    failures.push(requirement);
    console.log(`  [FAIL] ${requirement}${evidence ? `\n         evidence: ${evidence}` : ''}`);
  }
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function http(
  method: string,
  urlPath: string,
  opts: { token?: string; body?: any } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: any;
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${BASE}${urlPath}`, { method, headers, body });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* plain text body */
  }
  return { status: res.status, body: parsed };
}

async function waitForHealth() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not become healthy in time');
}

async function loginAs(username: string, password: string): Promise<string> {
  const res = await http('POST', '/api/auth/login', { body: { username, password } });
  assert(
    res.status === 200,
    `login ${username} failed: ${res.status} ${JSON.stringify(res.body)}`
  );
  const token = res.body?.data?.token || res.body?.token;
  assert(token, `login ${username} returned no token: ${JSON.stringify(res.body)}`);
  return token;
}

/** The four formal 5-domain record endpoints the Admin switch must lock. */
async function probeFormalApis(token: string, studentId: string, recordId: string) {
  return {
    list: await http('GET', `/api/counselling/${studentId}`, { token }),
    create: await http('POST', '/api/counselling', {
      token,
      body: {
        studentId,
        counsellingDate: '2026-10-03',
        categories: ['Academic Development'],
        discussionWith: ['student'],
        concernReason: 'Switch probe.',
        discussionObservation: 'Switch probe.',
        actionPlan: 'Switch probe.',
      },
    }),
    update: await http('PUT', `/api/counselling/${recordId}`, {
      token,
      body: { discussionObservation: 'Switch probe update.' },
    }),
    removeEvidence: await http('DELETE', `/api/counselling/${recordId}/evidence`, {
      token,
      body: { evidenceIds: [] },
    }),
  };
}

function expectDisabled(probes: Awaited<ReturnType<typeof probeFormalApis>>, role: string) {
  for (const [name, res] of Object.entries(probes)) {
    check(
      `${role}: ${name} is refused while disabled`,
      res.status === 403 && res.body?.message === DISABLED_MESSAGE,
      `status=${res.status} message=${res.body?.message}`
    );
  }
}

async function main() {
  const { connectDB } = await import('../config/database.js');
  await connectDB();

  const {
    Faculty,
    Department,
    Batch,
    Student,
    User,
    MentorAssignment,
    SystemSetting,
    CounsellingRecord,
    Meeting,
  } = await import('../models/index.js');

  const hash = bcrypt.hashSync('Switch@123', 10);
  const dept: any = await Department.create({ name: 'Information Technology', code: 'IT' });
  const batch: any = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  const makeUser = (username: string, fullName: string, role: string, email: string) =>
    User.create({
      username,
      passwordHash: hash,
      role,
      email,
      fullName,
      department: dept._id,
      isActive: true,
    });

  const facultyUser: any = await makeUser(
    'switch.mentor',
    'Dr Switch Mentor',
    'FACULTY',
    'switch.mentor@ksrce.test'
  );
  const faculty: any = await Faculty.create({
    user: facultyUser._id,
    employeeId: 'FAC-SW1',
    designation: 'Assistant Professor',
    cabinLocation: 'FAC-201',
    department: dept._id,
    isActive: true,
  });

  await makeUser('switch.hod', 'Dr Switch HOD', 'HOD', 'switch.hod@ksrce.test');
  await makeUser('switch.principal', 'Dr Switch Principal', 'PRINCIPAL', 'switch.principal@ksrce.test');

  const studentUser: any = await makeUser(
    '731523209001',
    'Switch Student',
    'STUDENT',
    'switch.student@ksrce.test'
  );
  const student: any = await Student.create({
    user: studentUser._id,
    fullName: 'Switch Student',
    registerNumber: '731523209001',
    email: 'switch.student@ksrce.test',
    mobileNumber: '9876500901',
    department: dept._id,
    section: 'A',
    year: 3,
    batch: batch._id,
    profileCompleted: true,
    isActive: true,
  });

  await MentorAssignment.create({
    student: student._id,
    mentor: faculty._id,
    department: dept._id,
    status: 'ACTIVE',
    assignedBy: facultyUser._id,
  });

  console.log('\n=== 5-Domain Mentoring switch: full-stack runtime ===\n');
  console.log('  booting src/index.ts ...');
  await import('../index.js');
  await waitForHealth();

  const adminToken = await loginAs('five.domain.admin', 'Admin@123');
  const mentorToken = await loginAs('switch.mentor', 'Switch@123');
  const hodToken = await loginAs('switch.hod', 'Switch@123');
  const principalToken = await loginAs('switch.principal', 'Switch@123');
  const studentToken = await loginAs('731523209001', 'Switch@123');
  const tokens: Record<string, string> = {
    ADMIN: adminToken,
    FACULTY: mentorToken,
    HOD: hodToken,
    PRINCIPAL: principalToken,
    STUDENT: studentToken,
  };
  check('all five roles authenticate through the real endpoint', true);

  // ---------------------------------------------------------------------------
  console.log('\nA. Default is DISABLED (and a missing row fails closed)');
  // ---------------------------------------------------------------------------
  await SystemSetting.deleteOne({ key: SETTING_KEY });
  const statusMissing: Record<string, any> = {};
  for (const [role, token] of Object.entries(tokens)) {
    statusMissing[role] = await http('GET', '/api/counselling/status', { token });
    check(
      `${role}: status endpoint reports disabled when setting is absent`,
      statusMissing[role].status === 200 && statusMissing[role].body?.data?.enabled === false,
      `status=${statusMissing[role].status} body=${JSON.stringify(statusMissing[role].body)}`
    );
  }

  const noSettingProbe = await probeFormalApis(mentorToken, String(student._id), '000000000000000000000000');
  expectDisabled(noSettingProbe, 'mentor (missing setting)');

  await import('../database/bootstrap.js').then((m) => m.ensureSystemBootstrap());
  const seeded: any = await SystemSetting.findOne({ key: SETTING_KEY });
  check('bootstrap creates exactly one default DISABLED setting row', String(seeded?.value) === 'DISABLED');

  const settingsGet = await http('GET', '/api/admin/settings', { token: adminToken });
  check(
    'Admin settings GET exposes the default DISABLED key',
    settingsGet.status === 200 && settingsGet.body?.data?.map?.[SETTING_KEY] === 'DISABLED',
    `status=${settingsGet.status} map=${JSON.stringify(settingsGet.body?.data?.map)}`
  );

  const nonAdminToggle = await http('PUT', '/api/admin/settings', {
    token: hodToken,
    body: { fiveDomainMentoringEnabled: true },
  });
  check('a non-Admin cannot change the switch', nonAdminToggle.status === 403, `status=${nonAdminToggle.status}`);

  // ---------------------------------------------------------------------------
  console.log('\nB. Disabled hides and blocks every formal 5-domain surface');
  // ---------------------------------------------------------------------------
  for (const [role, token] of Object.entries(tokens)) {
    const status = await http('GET', '/api/counselling/status', { token });
    check(
      `${role}: status is still DISABLED after bootstrap`,
      status.status === 200 && status.body?.data?.enabled === false,
      JSON.stringify(status.body)
    );
    expectDisabled(await probeFormalApis(token, String(student._id), '000000000000000000000000'), role);
  }

  // Saturday Meetings are deliberately NOT gated. A real meeting is created and
  // read back while the 5-domain switch is off.
  const saturdayCreate = await http('POST', '/api/meetings', {
    token: mentorToken,
    body: {
      studentId: String(student._id),
      meetingDate: '2026-10-03',
      attendanceStatus: 'PRESENT',
      meetingStatus: 'COMPLETED',
      challengesDiscussed: 'Saturday switch independence check.',
      mentorRemarks: 'Meeting still works while 5-domain mentoring is hidden.',
    },
  });
  check(
    'Saturday Meeting creation still works while 5-domain mentoring is disabled',
    saturdayCreate.status === 200 || saturdayCreate.status === 201,
    `status=${saturdayCreate.status} body=${JSON.stringify(saturdayCreate.body)}`
  );
  const saturdayList = await http('GET', '/api/meetings', { token: mentorToken });
  const meetingRows: any[] = Array.isArray(saturdayList.body?.data)
    ? saturdayList.body.data
    : saturdayList.body?.data?.meetings || [];
  check(
    'Saturday Meeting remains visible while 5-domain mentoring is disabled',
    saturdayList.status === 200 &&
      meetingRows.some((m) =>
        /Saturday switch independence check/.test(m.challengesDiscussed || m.challenges_discussed || '')
      ),
    `status=${saturdayList.status} rows=${meetingRows.length}`
  );
  const storedMeetings = await Meeting.countDocuments({});
  check('the Saturday Meeting was really persisted in the JSON store', storedMeetings > 0, `rows=${storedMeetings}`);

  // ---------------------------------------------------------------------------
  console.log('\nC. Admin enables the feature; authorised roles regain access');
  // ---------------------------------------------------------------------------
  const enable = await http('PUT', '/api/admin/settings', {
    token: adminToken,
    body: { fiveDomainMentoringEnabled: true },
  });
  check('Admin can enable 5-Domain Mentoring', enable.status === 200, `status=${enable.status}`);

  const enabledRow: any = await SystemSetting.findOne({ key: SETTING_KEY });
  check('the setting row stores ENABLED', String(enabledRow?.value) === 'ENABLED');
  const duplicateRows = await SystemSetting.countDocuments({ key: SETTING_KEY });
  check('the toggle updates one setting row instead of creating a duplicate', duplicateRows === 1, `rows=${duplicateRows}`);

  for (const [role, token] of Object.entries(tokens)) {
    const status = await http('GET', '/api/counselling/status', { token });
    check(
      `${role}: status endpoint reports enabled`,
      status.status === 200 && status.body?.data?.enabled === true,
      JSON.stringify(status.body)
    );
  }

  const createRecord = await http('POST', '/api/counselling', {
    token: mentorToken,
    body: {
      studentId: String(student._id),
      counsellingDate: '2026-10-05',
      categories: ['Career Development'],
      discussionWith: ['student', 'parent'],
      concernReason: 'Preserved historical mentoring concern.',
      discussionObservation: 'Preserved historical mentoring observation.',
      actionPlan: 'Preserve this record across switch changes.',
    },
  });
  check(
    'a formal 5-domain record can be created when enabled',
    createRecord.status === 200 || createRecord.status === 201,
    `status=${createRecord.status} body=${JSON.stringify(createRecord.body)}`
  );
  const recordId = String(createRecord.body?.data?._id || createRecord.body?.data?.id || '');
  assert(recordId, 'created record has no id');

  const enabledList = await http('GET', `/api/counselling/${student._id}`, { token: mentorToken });
  const enabledRows: any[] = enabledList.body?.data || [];
  check(
    'the new record is returned by the formal list API when enabled',
    enabledList.status === 200 && enabledRows.some((r) => String(r._id || r.id) === recordId),
    `status=${enabledList.status} rows=${enabledRows.length}`
  );

  // ---------------------------------------------------------------------------
  console.log('\nD. Disabling again blocks access but keeps every record intact');
  // ---------------------------------------------------------------------------
  const disable = await http('PUT', '/api/admin/settings', {
    token: adminToken,
    body: { fiveDomainMentoringEnabled: false },
  });
  check('Admin can disable 5-Domain Mentoring again', disable.status === 200, `status=${disable.status}`);

  for (const [role, token] of Object.entries(tokens)) {
    expectDisabled(await probeFormalApis(token, String(student._id), recordId), role);
  }

  const preserved: any = await CounsellingRecord.findById(recordId);
  check(
    'the historical record is still present and unchanged after disabling',
    Boolean(preserved) &&
      String(preserved.concernReason || preserved.concern_reason) === 'Preserved historical mentoring concern.' &&
      String(preserved.actionPlan || preserved.action_plan) === 'Preserve this record across switch changes.',
    JSON.stringify(preserved)
  );
  const stillOneSetting = await SystemSetting.countDocuments({ key: SETTING_KEY });
  check('disabling does not duplicate the setting row', stillOneSetting === 1, `rows=${stillOneSetting}`);

  const saturdayAfterDisable = await http('GET', '/api/meetings', { token: mentorToken });
  check(
    'Saturday Meetings remain readable after re-disabling',
    saturdayAfterDisable.status === 200 && meetingRows.length > 0,
    `status=${saturdayAfterDisable.status}`
  );

  // ---------------------------------------------------------------------------
  console.log('\nE. Re-enable restores the very same historical record');
  // ---------------------------------------------------------------------------
  const reenable = await http('PUT', '/api/admin/settings', {
    token: adminToken,
    body: { fiveDomainMentoringEnabled: 'ENABLED' },
  });
  check('Admin can re-enable using the ENABLED value too', reenable.status === 200, `status=${reenable.status}`);
  const restoredList = await http('GET', `/api/counselling/${student._id}`, { token: mentorToken });
  const restoredRows: any[] = restoredList.body?.data || [];
  check(
    'the same historical record is visible again after re-enabling',
    restoredList.status === 200 && restoredRows.some((r) => String(r._id || r.id) === recordId),
    `status=${restoredList.status} rows=${restoredRows.length}`
  );

  // ---------------------------------------------------------------------------
  console.log('\nF. Frontend source guards mirror the server contract');
  // ---------------------------------------------------------------------------
  const frontendRoot = path.resolve(process.cwd(), '..', 'frontend', 'src');
  const read = (relative: string) => fs.readFileSync(path.join(frontendRoot, relative), 'utf8');

  const flags = read('context/FeatureFlagsContext.tsx');
  check('feature-flag state starts false', /useState\(false\)/.test(flags));
  check('feature flags come from the server status API', /api\.counselling\.getStatus\(\)/.test(flags));
  check(
    'feature flags never read browser storage',
    !/localStorage\.(getItem|setItem|removeItem)|window\.localStorage/.test(flags)
  );
  check('the provider is wired into main.tsx', /<FeatureFlagsProvider>/.test(read('main.tsx')));

  const sidebar = read('components/common/Sidebar.tsx');
  check('sidebar defines the hidden 5-domain nav keys', /FIVE_DOMAIN_NAV_KEYS/.test(sidebar));
  check('sidebar filters those nav keys', /FIVE_DOMAIN_NAV_KEYS\.has/.test(sidebar));
  check('App redirects a hidden 5-domain tab', /isFiveDomainNavKey\(currentTab\)/.test(read('App.tsx')));

  const guardedFiles = [
    'pages/admin/AdminDashboard.tsx',
    'pages/faculty/FacultyDashboard.tsx',
    'pages/student/StudentDashboard.tsx',
    'pages/mentor/MentorStudentProfileView.tsx',
    'components/faculty/FacultyDetailView.tsx',
    'pages/common/AboutUsPage.tsx',
    'components/followUps/FollowUpCenter.tsx',
  ];
  for (const file of guardedFiles) {
    check(`${file} references the server flag`, /fiveDomainMentoringEnabled/.test(read(file)));
  }

  const routes = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'modules', 'counselling', 'counselling.routes.ts'),
    'utf8'
  );
  check('counselling status route exists', /router\.get\('\/status'/.test(routes));
  check(
    'exactly the four formal record routes carry the backend guard',
    (routes.match(/requireFiveDomainMentoring/g) || []).length === 5, // 1 import + 4 route uses
    `occurrences=${(routes.match(/requireFiveDomainMentoring/g) || []).length}`
  );
  check('Saturday common evidence route is still declared', /\/evidence\/saturday/.test(routes));
  check('Saturday common meeting route is still declared', /\/saturday\/common/.test(fs.readFileSync(path.resolve(process.cwd(), 'src', 'modules', 'meetings', 'meeting.routes.ts'), 'utf8')));

  await store.teardown();

  console.log(`\n=== ${pass} passed, ${fail} failed ===\n`);
  if (fail > 0) {
    console.error('FAILED:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('ALL 5-DOMAIN FEATURE SWITCH TESTS PASSED SUCCESSFULLY! (100% GREEN)\n');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
