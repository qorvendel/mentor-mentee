/**
 * PROFILE SETTINGS & RBAC TEST SUITE
 * ============================================================================
 * Boots the real server against a temporary local file store and verifies:
 * 1. GET /api/auth/me returns profile, preferences, phoneNumber, address.
 * 2. PUT /api/auth/profile self-service updates:
 *    - Updates permitted personal fields.
 *    - Rejects invalid emails or duplicate emails.
 *    - Student personal details sync with Student model.
 *    - Institution-controlled fields (role, registerNumber, department) are protected.
 * 3. PUT /api/auth/preferences:
 *    - Updates theme, density, animations, and notifications.
 *    - Persists across requests.
 * 4. POST /api/auth/change-password:
 *    - Rejects passwords < 8 chars.
 *    - Rejects passwords missing required character classes.
 *    - Rejects current password mismatch.
 *    - Valid password change succeeds and fresh token is issued.
 */
import assert from 'assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('profile-settings-suite');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5098;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.JWT_SECRET = 'profile-settings-secret-test-key';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_EMAIL = 'admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'Admin@12345';
process.env.ADMIN_DEPT = 'Administration';

const BASE = `http://127.0.0.1:${PORT}`;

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

async function waitForHealth(): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {
      /* wait */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('server never became healthy');
}

async function run(): Promise<void> {
  console.log('================================================================');
  console.log('PROFILE SETTINGS & RBAC TEST SUITE');
  console.log('================================================================\n');

  await import('../index.js');
  await waitForHealth();
  console.log(`Server listening on ${BASE}\n`);

  const { User, Student, Department, Batch } = await import('../models/index.js');

  // 1. Authenticate as Admin
  const adminLogin = await http('POST', '/api/auth/login', {
    body: { username: 'admin', password: 'Admin@12345' },
  });
  check('admin login succeeds (200)', adminLogin.status === 200);
  const adminToken = adminLogin.body?.data?.token;
  assert(adminToken, 'missing admin token');

  // 2. GET /api/auth/me returns profile & preferences
  const meRes = await http('GET', '/api/auth/me', { token: adminToken });
  check('GET /api/auth/me succeeds (200)', meRes.status === 200);
  check('me returns user object', meRes.body?.data?.id !== undefined);
  check('me returns preferences object with defaults', meRes.body?.data?.preferences?.theme !== undefined);

  // 3. Unauthenticated calls rejected
  const anonProfile = await http('PUT', '/api/auth/profile', { body: { fullName: 'Hacker' } });
  check('PUT /api/auth/profile requires auth (401)', anonProfile.status === 401);

  const anonPrefs = await http('PUT', '/api/auth/preferences', { body: { theme: 'dark' } });
  check('PUT /api/auth/preferences requires auth (401)', anonPrefs.status === 401);

  // 4. Update Profile (Admin)
  const updateAdmin = await http('PUT', '/api/auth/profile', {
    token: adminToken,
    body: {
      fullName: 'System Administrator Super',
      phoneNumber: '9876543210',
      address: 'Admin Office, KSRCE Campus',
    },
  });
  check('admin profile update succeeds (200)', updateAdmin.status === 200);
  check('fullName updated in response', updateAdmin.body?.data?.fullName === 'System Administrator Super');
  check('phoneNumber updated in response', updateAdmin.body?.data?.phoneNumber === '9876543210');
  check('address updated in response', updateAdmin.body?.data?.address === 'Admin Office, KSRCE Campus');

  // Verify persistence in DB
  const dbAdmin = await User.findOne({ role: 'ADMIN' });
  check('admin fullName persisted in store', dbAdmin?.fullName === 'System Administrator Super');
  check('admin phoneNumber persisted in store', dbAdmin?.phoneNumber === '9876543210');

  // 5. Update Preferences
  const updatePrefsRes = await http('PUT', '/api/auth/preferences', {
    token: adminToken,
    body: {
      theme: 'dark',
      density: 'compact',
      reduceAnimations: true,
      notifications: {
        email: false,
        inApp: true,
        counselling: true,
        announcements: false,
        achievements: true,
      },
    },
  });
  check('PUT /api/auth/preferences succeeds (200)', updatePrefsRes.status === 200);
  check('theme updated to dark', updatePrefsRes.body?.data?.theme === 'dark');
  check('density updated to compact', updatePrefsRes.body?.data?.density === 'compact');
  check('reduceAnimations updated to true', updatePrefsRes.body?.data?.reduceAnimations === true);
  check('email notifications updated to false', updatePrefsRes.body?.data?.notifications?.email === false);

  // Verify preferences retrieved via GET /auth/me
  const meAfterPrefs = await http('GET', '/api/auth/me', { token: adminToken });
  check('GET /auth/me reflects updated theme', meAfterPrefs.body?.data?.preferences?.theme === 'dark');
  check('GET /auth/me reflects updated density', meAfterPrefs.body?.data?.preferences?.density === 'compact');

  // 6. Test Student Role Profile Updates & RBAC
  const itDept: any = await Department.findOne({ code: 'IT' });
  const batch: any = await Batch.findOne({});

  const studentUser = new User({
    username: 'stu202201',
    passwordHash: await bcrypt.hash('Student@123', 10),
    role: 'STUDENT',
    email: 'stu202201@ksrce.test',
    fullName: 'Arun Kumar S',
    department: itDept._id,
    isActive: true,
  });
  await studentUser.save();

  const studentDoc = new Student({
    user: studentUser._id,
    registerNumber: '731522IT001',
    fullName: 'Arun Kumar S',
    department: itDept._id,
    batch: batch._id,
    dob: '2004-05-15',
    bloodGroup: 'O+',
    residentialType: 'DAY_SCHOLAR',
    mobileNumber: '9988776655',
    address: '123 College Road',
    parent: {
      fatherName: 'Senthil',
      fatherContact: '9988776600',
    },
    profileCompleted: true,
    isActive: true,
  });
  await studentDoc.save();

  const studentLogin = await http('POST', '/api/auth/login', {
    body: { username: 'stu202201', password: 'Student@123' },
  });
  check('student login succeeds (200)', studentLogin.status === 200);
  const studentToken = studentLogin.body?.data?.token;

  // Attempt to modify institutional identity / restricted fields from PUT /api/auth/profile MUST be rejected (403)
  const studentIdentityBypass = await http('PUT', '/api/auth/profile', {
    token: studentToken,
    body: {
      fullName: 'Arun Kumar Senthil',
      registerNumber: 'HACKED999',
      department: '600000000000000000000000',
    },
  });
  check('student fullName/identity modification rejected (403)', studentIdentityBypass.status === 403);

  const studentUnknownField = await http('PUT', '/api/auth/profile', {
    token: studentToken,
    body: { unknownInjectedKey: 'bad' },
  });
  check('student unknown/mass-assignment field rejected (400)', studentUnknownField.status === 400);

  // Student updates ONLY permitted personal & contact information
  const studentProfileUpdate = await http('PUT', '/api/auth/profile', {
    token: studentToken,
    body: {
      mobileNumber: '9123456789',
      dob: '2004-06-20',
      bloodGroup: 'A1+',
      residentialType: 'HOSTELLER',
      address: '456 Hosteller Block B',
      parent: {
        fatherName: 'Senthil Nathan',
        fatherContact: '9842100000',
      },
    },
  });
  check('student personal profile update succeeds (200)', studentProfileUpdate.status === 200);
  check('student fullName remains institution-controlled', studentProfileUpdate.body?.data?.fullName === 'Arun Kumar S');

  // Verify Student model in DB has updated personal fields & untouched identity fields
  const updatedStuDoc = await Student.findOne({ user: studentUser._id });
  check('student dob updated in DB', updatedStuDoc?.dob === '2004-06-20');
  check('student bloodGroup updated to A1+ in DB', updatedStuDoc?.bloodGroup === 'A1+');
  check('student residentialType updated to HOSTELLER in DB', updatedStuDoc?.residentialType === 'HOSTELLER');
  check('student parent fatherName updated in DB', updatedStuDoc?.parent?.fatherName === 'Senthil Nathan');
  check('institution field fullName NOT changed by student', updatedStuDoc?.fullName === 'Arun Kumar S');
  check('institution field registerNumber NOT changed by student', updatedStuDoc?.registerNumber === '731522IT001');

  // Duplicate email check
  const dupEmailUpdate = await http('PUT', '/api/auth/profile', {
    token: studentToken,
    body: { email: 'admin@ksrce.test' },
  });
  check('duplicate email rejected with 400', dupEmailUpdate.status === 400);

  // 7. Password Change Validation
  // Too short
  const tooShort = await http('POST', '/api/auth/change-password', {
    token: studentToken,
    body: { currentPassword: 'Student@123', newPassword: 'short', confirmPassword: 'short' },
  });
  check('password shorter than 8 chars rejected (400)', tooShort.status === 400);

  // Missing special char / number
  const weakPwd = await http('POST', '/api/auth/change-password', {
    token: studentToken,
    body: { currentPassword: 'Student@123', newPassword: 'SimplePassword', confirmPassword: 'SimplePassword' },
  });
  check('password missing number or special char rejected (400)', weakPwd.status === 400);

  // Confirmation mismatch
  const mismatchPwd = await http('POST', '/api/auth/change-password', {
    token: studentToken,
    body: { currentPassword: 'Student@123', newPassword: 'StrongPass@123', confirmPassword: 'DifferentPass@123' },
  });
  check('password confirmation mismatch rejected (400)', mismatchPwd.status === 400);

  // Wrong current password
  const wrongCurrent = await http('POST', '/api/auth/change-password', {
    token: studentToken,
    body: { currentPassword: 'WrongPassword@999', newPassword: 'StrongPass@123', confirmPassword: 'StrongPass@123' },
  });
  check('wrong current password rejected (400)', wrongCurrent.status === 400);

  // Valid password change
  const validChange = await http('POST', '/api/auth/change-password', {
    token: studentToken,
    body: { currentPassword: 'Student@123', newPassword: 'StrongPass@123', confirmPassword: 'StrongPass@123' },
  });
  check('valid strong password change succeeds (200)', validChange.status === 200);
  const freshToken = validChange.body?.data?.token || validChange.body?.token;
  assert(freshToken, 'missing fresh token after password change');

  // Verify old password fails
  const oldLogin = await http('POST', '/api/auth/login', {
    body: { username: 'stu202201', password: 'Student@123' },
  });
  check('old password fails to login (401)', oldLogin.status === 401);

  // Verify new password logs in
  const newLogin = await http('POST', '/api/auth/login', {
    body: { username: 'stu202201', password: 'StrongPass@123' },
  });
  check('new password logs in successfully (200)', newLogin.status === 200);

  // Summary
  console.log('\n================================================================');
  const failed = checks.filter((c) => !c.ok);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.length} checks failed`);
    process.exit(1);
  } else {
    console.log(`ALL ${checks.length} CHECKS PASSED.`);
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('Test run error:', err);
  process.exit(1);
});
