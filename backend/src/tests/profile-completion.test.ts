/**
 * PROFILE COMPLETION — CONTRACT + REGRESSION TEST
 * ---------------------------------------------------------------------------
 * The Student Dashboard's "Profile Completion" card regressed to a permanent
 * "Incomplete" TWICE, for the same reason:
 *
 *   `GET /api/students/:id` reports completion as snake_case
 *   (`profile_completed: 0|1`, plus `profile_completion_percentage` and
 *   `profile_completion_missing`). It has NEVER returned a camelCase
 *   `profileCompleted` key. Any UI that reads `profile.profileCompleted` is
 *   therefore always `undefined` -> "Incomplete", even for a completed profile.
 *
 * The shared calculation lives in `utils/profile-completion.util.ts` and is the
 * ONLY place the four required buckets are defined. This suite pins:
 *
 *   Part A  the calculation itself (buckets, the authoritative wizard flag,
 *           whitespace / null / undefined normalisation, optional fields)
 *   Part B  the live HTTP contract of `GET /api/students/:id` (real server on a
 *           throwaway store) + agreement with the directory listing
 *   Part C  the frontend invariant that the dashboard consumes the shared
 *           helper instead of the non-existent camelCase key
 *
 * Run: npx tsx src/tests/profile-completion.test.ts
 */
import assert from 'assert';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// TEMPORARY LOCAL FILE STORAGE — the store resolves DATA_DIR at import time, so
// this must run before any application module is imported (all app imports below
// are dynamic for that reason).
const store = useTemporaryLocalStore('profile-completion');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5099;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'profile-completion-secret-do-not-use-in-prod';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;
// The backend package is CommonJS (no "type": "module"), so `import.meta` does
// not type-check here; `__dirname` is the CJS-safe equivalent and works under tsx.
const HERE = __dirname;
const REPO_ROOT = path.resolve(HERE, '..', '..', '..');

// ── result recording ────────────────────────────────────────────────────────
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

async function check(requirement: string, fn: () => Promise<string> | string) {
  try {
    record(requirement, 'PASS', await fn());
  } catch (err: any) {
    record(requirement, 'FAIL', err?.message || String(err));
  }
}

function assertEqual(actual: unknown, expected: unknown, msg: string) {
  assert.deepStrictEqual(actual, expected, `${msg} (actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)})`);
}

// ── HTTP plumbing ───────────────────────────────────────────────────────────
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

/** A student record that satisfies ALL four required buckets. */
const FULL_BUCKETS = {
  fullName: 'Complete Bucket Student',
  registerNumber: '731523199001',
  mobileNumber: '9876543210',
  email: 'complete.bucket@ksrce.test',
  dob: '2004-05-10',
  parent: { fatherName: 'Bucket Father' },
  school: { tenthMark: 480 },
};

async function main() {
  const { calculateProfileCompletion } = await import('../utils/profile-completion.util.js');

  console.log('\n### Profile completion — contract & regression suite');
  console.log(`### Throwaway store: ${store.dataDir}\n`);

  // ══════════════════════════════════════════════════════════════════════════
  // PART A — the shared calculation
  // ══════════════════════════════════════════════════════════════════════════
  console.log('--- Part A: shared calculation ------------------------------------');

  await check('Wizard flag is authoritative: profileCompleted=true forces 100 / no missing buckets', () => {
    const r = calculateProfileCompletion({ profileCompleted: true });
    assertEqual(r.percentage, 100, 'percentage');
    assertEqual(r.missing, [], 'missing');
    assert.strictEqual(r.completed, true, 'completed flag');
    return `profileCompleted=true -> ${r.percentage}%, missing=[${r.missing.join(', ')}]`;
  });

  await check('All four buckets filled (flag false) -> 100% with no missing buckets', () => {
    const r = calculateProfileCompletion({ ...FULL_BUCKETS, profileCompleted: false });
    assertEqual(r.percentage, 100, 'percentage');
    assertEqual(r.missing, [], 'missing');
    assert.strictEqual(r.completed, false, 'the stored wizard flag is still false');
    return `4/4 buckets -> ${r.percentage}%, missing=[], completed=${r.completed}`;
  });

  for (const [label, override, missingLabel] of [
    ['Identity', { fullName: '' }, 'Personal details'],
    ['Contact', { dob: '' }, 'Contact details'],
    ['Family', { parent: {} }, 'Family details'],
    ['School', { school: { tenthMark: 0 } }, 'School details'],
  ] as const) {
    await check(`Missing the ${label} bucket -> 75% and reports "${missingLabel}"`, () => {
      const r = calculateProfileCompletion({ ...FULL_BUCKETS, ...override, profileCompleted: false });
      assertEqual(r.percentage, 75, 'percentage');
      assertEqual(r.missing, [missingLabel], 'missing');
      return `missing ${label} -> ${r.percentage}%, missing=[${r.missing.join(', ')}]`;
    });
  }

  await check('Whitespace-only strings are treated as MISSING (never as filled)', () => {
    const r = calculateProfileCompletion({
      ...FULL_BUCKETS,
      fullName: '   ',
      mobileNumber: '\t ',
      dob: '  ',
      parent: { fatherName: '   ' },
      profileCompleted: false,
    });
    assertEqual(r.percentage, 25, 'only the (numeric) School bucket survives');
    assertEqual(r.missing, ['Personal details', 'Contact details', 'Family details'], 'missing');
    return `blank strings -> ${r.percentage}%, missing=[${r.missing.join(', ')}]`;
  });

  await check('null / undefined fields are treated as MISSING', () => {
    const r = calculateProfileCompletion({
      fullName: 'Only A Name',
      registerNumber: null,
      mobileNumber: undefined,
      email: null,
      dob: undefined,
      parent: null,
      school: undefined,
      profileCompleted: false,
    });
    assertEqual(r.percentage, 0, 'percentage');
    assertEqual(r.missing.length, 4, 'all four buckets missing');
    return `null/undefined everywhere -> ${r.percentage}%, missing=[${r.missing.join(', ')}]`;
  });

  await check('Optional fields never block completion (address, blood group, occupations, siblings)', () => {
    const r = calculateProfileCompletion({ ...FULL_BUCKETS, profileCompleted: false });
    assertEqual(r.percentage, 100, 'percentage');
    assertEqual(r.missing, [], 'missing');
    return 'a record with only the four required buckets reports 100% — optional fields absent change nothing';
  });

  await check('Percentage is always one of 0/25/50/75/100 and `missing` tracks it exactly', () => {
    const cases: any[] = [
      {},
      { fullName: 'A', registerNumber: 'R' },
      { fullName: 'A', registerNumber: 'R', mobileNumber: '9', email: 'a@b.c', dob: '2004-01-01' },
      { fullName: 'A', registerNumber: 'R', mobileNumber: '9', email: 'a@b.c', dob: '2004-01-01', parent: { motherName: 'M' } },
      { ...FULL_BUCKETS },
    ];
    const seen = cases.map((c) => {
      const r = calculateProfileCompletion({ ...c, profileCompleted: false });
      assert([0, 25, 50, 75, 100].includes(r.percentage), `bad percentage ${r.percentage}`);
      assert.strictEqual(r.missing.length, 4 - r.percentage / 25, `missing count ${r.missing.length} disagrees with ${r.percentage}%`);
      return r.percentage;
    });
    assertEqual(seen, [0, 25, 50, 75, 100], 'increments');
    return `0/25/50/75/100 with matching missing counts (${seen.join('/')})`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  // PART B — the live HTTP contract the dashboard consumes
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- Part B: live GET /api/students/:id contract -------------------');

  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  const { User, Student, Department, Batch } = await import('../models/index.js');

  const cse: any = await Department.findOne({ code: 'CSE' });
  const batch: any = await Batch.findOne({ name: '2023-2027' });
  assert(cse && batch, 'bootstrap did not create the expected reference data');

  const hash = bcrypt.hashSync('Student@123', 4);
  const seedStudent = async (regNo: string, fields: Record<string, any>) => {
    const user: any = await User.create({
      username: regNo,
      passwordHash: hash,
      role: 'STUDENT',
      email: `${regNo}@ksrce.test`,
      fullName: fields.fullName || 'Seed Student',
      department: cse._id,
      isActive: true,
    });
    return Student.create({
      user: user._id,
      department: cse._id,
      batch: batch._id,
      section: 'A',
      year: 2,
      residentialType: 'DAY_SCHOLAR',
      isActive: true,
      ...fields,
    } as any);
  };

  // (1) all four buckets satisfied, wizard flag still false
  const complete: any = await seedStudent('731523199001', { ...FULL_BUCKETS, profileCompleted: false });
  // (2) only identity + school are filled
  const incomplete: any = await seedStudent('731523199002', {
    fullName: 'Partial Student', registerNumber: '731523199002',
    parent: {}, school: { tenthMark: 470 }, profileCompleted: false,
  });
  // (3) wizard submitted but the record itself is sparse
  const flagged: any = await seedStudent('731523199003', {
    fullName: 'Wizard Student', registerNumber: '731523199003', profileCompleted: true,
  });
  // (4) contact fields exist but only as whitespace
  const blank: any = await seedStudent('731523199004', {
    ...FULL_BUCKETS, registerNumber: '731523199004',
    email: 'blank.contact@ksrce.test', mobileNumber: '   ', dob: '   ',
    profileCompleted: false,
  });

  const login = await http('POST', '/api/auth/login', {
    body: { username: 'admin', password: process.env.ADMIN_PASSWORD },
  });
  assert(login.status === 200, `admin login failed: ${login.status}`);
  const adminToken: string = login.body?.data?.token || login.body?.token;
  assert(adminToken, 'admin login returned no token');

  const detail = async (reg: string) => {
    const r = await http('GET', `/api/students/${reg}`, { token: adminToken });
    assert(r.status === 200, `GET /api/students/${reg} -> ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return r.body.data;
  };

  await check('Detail endpoint exposes the completion contract keys (snake_case, as the dashboard reads them)', async () => {
    const d = await detail('731523199001');
    for (const key of ['profile_completed', 'profile_completion_percentage', 'profile_completion_missing']) {
      assert(key in d, `response is missing "${key}"`);
    }
    assertEqual(d.profile_completed, 0, 'profile_completed');
    assertEqual(d.profile_completion_percentage, 100, 'profile_completion_percentage');
    assertEqual(d.profile_completion_missing, [], 'profile_completion_missing');
    return `keys present; profile_completed=${d.profile_completed} percentage=${d.profile_completion_percentage} missing=${JSON.stringify(d.profile_completion_missing)}`;
  });

  await check('ACCEPTANCE: a record satisfying every required field reports 100% (i.e. "Complete") even without the wizard flag', async () => {
    const d = await detail('731523199001');
    assertEqual(d.profile_completed, 0, 'the wizard flag is legitimately still 0');
    assertEqual(d.profile_completion_percentage, 100, 'percentage must be 100');
    assertEqual(d.profile_completion_missing, [], 'nothing may be reported missing');
    // The dashboard's rule: complete === (profile_completed === 1 || percentage === 100)
    assert(d.profile_completed === 1 || d.profile_completion_percentage === 100, 'derived state must be Complete');
    return `profile_completed=0 but percentage=100 & missing=[] -> dashboard renders "Complete"`;
  });

  await check('ACCEPTANCE: a genuinely incomplete record is < 100% and names the missing buckets', async () => {
    const d = await detail('731523199002');
    assertEqual(d.profile_completed, 0, 'profile_completed');
    assert(d.profile_completion_percentage < 100, `expected < 100, got ${d.profile_completion_percentage}`);
    assertEqual(d.profile_completion_percentage, 50, 'identity + school = 50%');
    assertEqual(d.profile_completion_missing, ['Contact details', 'Family details'], 'missing buckets');
    return `percentage=${d.profile_completion_percentage} missing=${JSON.stringify(d.profile_completion_missing)} -> "Incomplete"`;
  });

  await check('A submitted wizard is authoritative: profile_completed=1 and 100% regardless of sparse fields', async () => {
    const d = await detail('731523199003');
    assertEqual(d.profile_completed, 1, 'profile_completed');
    assertEqual(d.profile_completion_percentage, 100, 'percentage');
    assertEqual(d.profile_completion_missing, [], 'missing');
    return `profile_completed=${d.profile_completed} percentage=${d.profile_completion_percentage} missing=${JSON.stringify(d.profile_completion_missing)}`;
  });

  await check('Whitespace-only saved values never make a profile look complete', async () => {
    const d = await detail('731523199004');
    assertEqual(d.profile_completion_percentage, 75, 'contact bucket must stay missing');
    assertEqual(d.profile_completion_missing, ['Contact details'], 'missing buckets');
    return `blank mobile/dob -> ${d.profile_completion_percentage}% missing=${JSON.stringify(d.profile_completion_missing)}`;
  });

  await check('No drift: the directory row and the detail endpoint report the SAME percentage', async () => {
    const dir = await http('GET', '/api/students?limit=250', { token: adminToken });
    assert(dir.status === 200, `GET /api/students -> ${dir.status}`);
    const byReg: Record<string, any> = {};
    for (const row of dir.body.data.students) byReg[row.register_number] = row;
    for (const reg of ['731523199001', '731523199002', '731523199003', '731523199004']) {
      const d = await detail(reg);
      const row = byReg[reg];
      assert(row, `directory row for ${reg} missing`);
      assertEqual(row.profile_completion_percentage, d.profile_completion_percentage, `percentage drift for ${reg}`);
      assertEqual(row.profile_completed, d.profile_completed, `flag drift for ${reg}`);
    }
    return 'directory + detail agree on profile_completed & profile_completion_percentage for all 4 seeded records';
  });

  await check('RBAC preserved: a STUDENT token cannot read another student’s detail', async () => {
    const otherLogin = await http('POST', '/api/auth/login', {
      body: { username: '731523199002', password: 'Student@123' },
    });
    const studentToken: string = otherLogin.body?.data?.token || otherLogin.body?.token;
    assert(studentToken, 'student login returned no token');
    const own = await http('GET', '/api/students/731523199002', { token: studentToken });
    assert(own.status === 200, `student fetching own record -> ${own.status}`);
    const foreign = await http('GET', '/api/students/731523199001', { token: studentToken });
    assert(foreign.status === 403, `student fetching another record expected 403, got ${foreign.status}`);
    return `own record 200; another student's record ${foreign.status}`;
  });

  // Auth payloads drive the onboarding gate. Without the derived percentage a
  // student whose four buckets are complete but who never submitted the wizard
  // is trapped in the wizard forever.
  const studentAuth = async (reg: string) => {
    const r = await http('POST', '/api/auth/login', {
      body: { username: reg, password: 'Student@123' },
    });
    assert(r.status === 200, `login for ${reg} -> ${r.status}`);
    const token: string = r.body?.data?.token || r.body?.token;
    assert(token, `login for ${reg} returned no token`);
    const me = await http('GET', '/api/auth/me', { token });
    assert(me.status === 200, `GET /api/auth/me for ${reg} -> ${me.status}`);
    return { loginUser: r.body.data.user, meUser: me.body.data };
  };

  await check('Auth login payload carries the derived completion contract (the wizard flag alone is not enough)', async () => {
    const { loginUser } = await studentAuth('731523199001');
    assertEqual(loginUser.profile_completed, 0, 'stored wizard flag');
    assertEqual(loginUser.profile_completion_percentage, 100, 'derived percentage');
    assertEqual(loginUser.profile_completion_missing, [], 'missing buckets');
    return `login user: flag=0 percentage=100 missing=[] -> gate must let this student through`;
  });

  await check('GET /api/auth/me carries the same derived completion keys and values', async () => {
    const { meUser } = await studentAuth('731523199001');
    for (const key of ['profile_completed', 'profile_completion_percentage', 'profile_completion_missing']) {
      assert(key in meUser, `/auth/me is missing "${key}"`);
    }
    assertEqual(meUser.profile_completion_percentage, 100, 'derived percentage');
    assertEqual(meUser.profile_completion_missing, [], 'missing buckets');
    return `/auth/me: percentage=100 missing=[]`;
  });

  await check('Auth payloads of a genuinely incomplete student stay below 100 and name the missing buckets', async () => {
    const { loginUser, meUser } = await studentAuth('731523199002');
    assertEqual(loginUser.profile_completion_percentage, 50, 'login percentage');
    assertEqual(meUser.profile_completion_percentage, 50, '/auth/me percentage');
    assertEqual(meUser.profile_completion_missing, ['Contact details', 'Family details'], 'missing buckets');
    return `flag=0 percentage=50 missing=[Contact details, Family details] -> gate correctly keeps wizard`;
  });

  // ══════════════════════════════════════════════════════════════════════════
  // PART C — frontend invariant (the exact regression)
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- Part C: frontend contract guard -------------------------------');

  const readFrontend = (rel: string) => {
    const p = path.join(REPO_ROOT, 'frontend', 'src', rel);
    assert(fs.existsSync(p), `frontend file not found: ${p}`);
    return fs.readFileSync(p, 'utf8');
  };

  await check('Student dashboard reads completion through the shared helper, never the non-existent camelCase key', () => {
    const src = readFrontend('pages/student/StudentDashboard.tsx');
    assert(src.includes('getProfileCompletion('), 'StudentDashboard.tsx does not call getProfileCompletion');
    assert(!/\bprofile(\.|\?\.)\s*profileCompleted\b/.test(src), 'StudentDashboard.tsx still reads the camelCase `profileCompleted` key that the endpoint never returns');
    assert(src.includes("'Complete'") && src.includes("'Incomplete'"), 'the card must render Complete / Incomplete');
    return 'uses getProfileCompletion(); no `profile.profileCompleted` reference; renders Complete/Incomplete';
  });

  await check('Faculty dashboard reuses the same helper (no duplicated/fabricated percentage)', () => {
    const src = readFrontend('pages/faculty/FacultyDashboard.tsx');
    assert(src.includes('getProfileCompletion('), 'FacultyDashboard.tsx does not call getProfileCompletion');
    assert(!/profile_completion_percentage\s*\?\?/.test(src), 'FacultyDashboard.tsx still has a local fallback expression');
    assert(!/\?\s*100\s*:\s*40/.test(src), 'the fabricated `? 100 : 40` fallback is still present');
    return 'uses getProfileCompletion(); no `?? (… ? 100 : 40)` fallback remains';
  });

  await check('The student onboarding gate consumes the derived percentage, not just the wizard flag', () => {
    const src = readFrontend('App.tsx');
    assert(src.includes('getProfileCompletion('), 'App.tsx does not use the shared helper');
    assert(src.includes('profile_completion_percentage'), 'App.tsx ignores the server-derived percentage');
    assert(src.includes('profile_completion_missing'), 'App.tsx ignores the server-derived missing buckets');
    return 'App.tsx passes profile_completed + percentage + missing through getProfileCompletion()';
  });

  await check('The completion helper exposes the normalised view (complete/percent/hasPercent/missing)', () => {
    const src = readFrontend('utils/profileCompletion.ts');
    for (const token of ['export const getProfileCompletion', 'complete', 'percent', 'hasPercent', 'missing']) {
      assert(src.includes(token), `profileCompletion.ts is missing "${token}"`);
    }
    return 'helper exports getProfileCompletion with complete/percent/hasPercent/missing';
  });

  // ── REPORT ───────────────────────────────────────────────────────────────
  const pass = rows.filter((r) => r.status === 'PASS').length;
  const fail = rows.filter((r) => r.status === 'FAIL').length;
  console.log('\n\n========== PROFILE COMPLETION VERIFICATION ==========\n');
  console.log('| # | Requirement | Status | Evidence |');
  console.log('|---|-------------|--------|----------|');
  for (const r of rows) {
    console.log(`| ${r.n} | ${r.requirement} | ${r.status} | ${r.evidence.replace(/\|/g, '/')} |`);
  }
  console.log(`\nTOTAL ${rows.length}  PASS ${pass}  FAIL ${fail}`);
  if (fail > 0) {
    console.log('FAILURES:');
    for (const r of rows.filter((x) => x.status !== 'PASS')) console.log(`  - ${r.requirement}: ${r.evidence}`);
  }

  await store.teardown();
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('HARNESS ERROR:', err);
  process.exit(1);
});
