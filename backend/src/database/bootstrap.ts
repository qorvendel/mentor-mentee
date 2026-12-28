import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import {
  Department,
  Batch,
  User,
  SystemSetting,
  School,
} from '../models/index.js';
import { runMigrations } from './migrate.js';
import { FEEDER_SCHOOLS } from './feeder-schools.data.js';
import { ensureDefaultPlacementReadinessTasks } from '../modules/placement-readiness/placement-readiness-control.service.js';
import { ROLES } from '../config/constants.js';
import { isProduction } from '../config/security.js';
import { invalidateAllSessions } from '../services/session-security.service.js';

/**
 * Clean Institutional System Bootstrap
 * Initializes ONLY schema indexes, essential institutional lookups (departments, batches, Saturday meeting settings),
 * and the configurable primary Administrator account.
 *
 * ABSOLUTELY NO DEMO/SAMPLE STUDENTS, FACULTY, COUNSELLING, OR DOCUMENTS ARE INSERTED.
 */
export async function ensureSystemBootstrap(): Promise<void> {
  // 1. Ensure all collections, schemas, and indexes are synchronized
  await runMigrations();

  console.log('Ensuring clean institutional configuration in the local file store...');

  // 2. Institutional Master Lookups: Academic Departments (if not existing)
  const institutionalDepartments = [
    { code: 'AUTO', name: 'Automobile Engineering' },
    { code: 'BME', name: 'Biomedical Engineering' },
    { code: 'CSE', name: 'Computer Science and Engineering' },
    { code: 'CIVIL', name: 'Civil Engineering' },
    { code: 'CSD', name: 'Computer Science and Design' },
    { code: 'CSE_IOT', name: 'Computer Science and Engineering (IOT)' },
    { code: 'CSE_CS', name: 'Computer Science and Engineering (Cyber Security)' },
    { code: 'ECE', name: 'Electronics and Communication Engineering' },
    { code: 'EEE', name: 'Electrical and Electronics Engineering' },
    { code: 'MECH', name: 'Mechanical Engineering' },
    { code: 'IT', name: 'Information Technology' },
    { code: 'SFE', name: 'Safety and Fire Engineering' },
    { code: 'MCA', name: 'Master of Computer Applications (MCA)' },
    { code: 'MBA', name: 'Management Studies (MBA)' },
    { code: 'AIDS', name: 'Artificial Intelligence and Data Science' },
  ];

  for (const dept of institutionalDepartments) {
    const existing = await Department.findOne({ code: dept.code });
    if (!existing) {
      await Department.create(dept);
      console.log(`[Bootstrap] Created institutional department: ${dept.code} - ${dept.name}`);
    }
  }

  // 3. Institutional Master Lookups: Academic Batches (if not existing)
  const institutionalBatches = [
    { name: '2022-2026', startYear: 2022, endYear: 2026 },
    { name: '2023-2027', startYear: 2023, endYear: 2027 },
    { name: '2024-2028', startYear: 2024, endYear: 2028 },
    { name: '2025-2029', startYear: 2025, endYear: 2029 },
  ];

  for (const b of institutionalBatches) {
    const existing = await Batch.findOne({ name: b.name });
    if (!existing) {
      await Batch.create(b);
      console.log(`[Bootstrap] Created institutional batch: ${b.name}`);
    }
  }

  // 4. Institutional Master Lookups: Fixed Saturday Mentoring Settings (if not existing)
  const settingsData = [
    { key: 'saturday_meeting_day', value: 'Saturday', description: 'Institutional fixed meeting day' },
    { key: 'saturday_meeting_time', value: '10:30 AM', description: 'Institutionally configured Saturday meeting time' },
    { key: 'saturday_meeting_location', value: 'Faculty Cabin / Mentoring Room', description: 'Default institutional meeting venue' },
    { key: 'saturday_meeting_frequency', value: 'Weekly', description: 'Weekly Saturday frequency' },
    {
      key: 'five_domain_mentoring_enabled',
      value: 'DISABLED',
      description: 'Admin-controlled 5-Domain Mentoring visibility (default disabled)',
    },
    {
      key: 'maintenance_mode_enabled',
      value: 'DISABLED',
      description: 'Admin-controlled maintenance mode. When ENABLED, non-admin access to business APIs is refused with HTTP 503.',
    },
  ];

  for (const s of settingsData) {
    const existing = await SystemSetting.findOne({ key: s.key });
    if (!existing) {
      await SystemSetting.create(s);
    }
  }

  // 5. Configurable Administrator Account from Environment Variables
  const adminUsername = (process.env.ADMIN_USERNAME || 'Ksrce@admin').trim();
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@ksrce.ac.in').trim();
  const rawAdminPassword = (process.env.ADMIN_PASSWORD || '').trim();

  if (!rawAdminPassword) {
    throw new Error('ADMIN_PASSWORD environment variable must be set in .env');
  }

  const adminDeptCode = (process.env.ADMIN_DEPT || 'IT').toUpperCase().trim();
  const adminDept = (await Department.findOne({ code: adminDeptCode })) || (await Department.findOne({ code: 'IT' })) || (await Department.findOne({ code: 'CSE' }));

  // Check if an Admin account already exists (by role 'ADMIN', configured username, or legacy 'admin')
  let adminUser = await User.findOne({
    $or: [
      { role: 'ADMIN' },
      { username: { $regex: new RegExp(`^${adminUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      { username: 'admin' },
    ],
  });

  const saltRounds = 10;
  const passwordHash = await bcrypt.hash(rawAdminPassword, saltRounds);

  if (!adminUser) {
    adminUser = await User.create({
      username: adminUsername,
      email: adminEmail || 'admin@ksrce.ac.in',
      passwordHash,
      role: 'ADMIN',
      fullName: 'System admin',
      department: adminDept?._id,
      isActive: true,
    });
    console.log(`[Bootstrap] Initialized primary Administrator account (${adminUsername}).`);
  } else {
    // An administrator already exists. PRESERVE the account and, critically, the
    // stored password.
    //
    // The previous behaviour re-hashed ADMIN_PASSWORD and wrote it over the stored
    // hash on EVERY startup. If the admin had changed their password in the app, or
    // ADMIN_PASSWORD had drifted from what was actually stored, the next restart
    // silently reverted the credential and the password the user actually held was
    // rejected with HTTP 401. Bootstrap must be able to re-create a missing admin,
    // but it must never overwrite one that already exists.
    //
    // A deliberate, explicit reset remains available: set
    // ADMIN_FORCE_PASSWORD_RESET=true together with ADMIN_PASSWORD to re-apply the
    // configured password once.
    const forcePasswordReset = ['1', 'true', 'yes', 'on'].includes(
      (process.env.ADMIN_FORCE_PASSWORD_RESET || '').trim().toLowerCase()
    );

    if (forcePasswordReset) {
      adminUser.passwordHash = passwordHash;
      console.log('[Bootstrap] ADMIN_FORCE_PASSWORD_RESET is set - resetting the Administrator password from ADMIN_PASSWORD.');
    }

    // Keep the account usable as the system administrator, but never clobber the
    // identity/credential fields an operator or the admin themselves may have set.
    if (adminUser.role !== 'ADMIN') {
      adminUser.role = 'ADMIN';
    }
    if (adminUser.isActive !== true) {
      adminUser.isActive = true;
    }

    await adminUser.save();
    console.log(
      forcePasswordReset
        ? `[Bootstrap] Administrator password reset for (${adminUser.username}); account preserved.`
        : `[Bootstrap] Existing Administrator (${adminUser.username}) preserved (password unchanged). Set ADMIN_FORCE_PASSWORD_RESET=true to reset it.`
    );
  }

  // 5b. Default Principal account (college-wide, READ-ONLY role).
  //
  // Provisioned once, from environment overrides that fall back to the shipped
  // defaults outside production, and marked `mustChangePassword` so the first
  // login is forced through a password change. Once any Principal exists, ALL
  // existing Principal accounts are preserved byte-for-byte: passwords,
  // `mustChangePassword`, role and active status are never rewritten. That is
  // what lets an Administrator create, deactivate and manage multiple
  // independent Principals without a restart silently undoing the change. In
  // production PRINCIPAL_PASSWORD is mandatory; the value is never logged.
  const principalUsername = (process.env.PRINCIPAL_USERNAME || 'Principal').trim();
  const principalEmail = (process.env.PRINCIPAL_EMAIL || 'Principal@ksrce.ac.in').trim();
  const principalPasswordRequired = isProduction();
  const rawPrincipalPassword = (process.env.PRINCIPAL_PASSWORD || '').trim();

  if (principalPasswordRequired && !rawPrincipalPassword) {
    throw new Error('PRINCIPAL_PASSWORD environment variable must be set in production');
  }
  // Never auto-provision a Principal with a known fallback password outside
  // production either: account creation requires an operator-supplied secret.
  if (!rawPrincipalPassword) {
    console.warn(
      '[Bootstrap] PRINCIPAL_PASSWORD is not set. Principal account will not be auto-provisioned. '
        + 'Set PRINCIPAL_PASSWORD before the first start, or create Principal accounts through the Admin UI.'
    );
  }

  // Only provision a Principal when an operator has supplied a password.
  if (rawPrincipalPassword) {
    const principalUser = await User.findOne({
      $or: [
        { role: 'PRINCIPAL' },
        { username: { $regex: new RegExp(`^${principalUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
        { email: { $regex: new RegExp(`^${principalEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!principalUser) {
      await User.create({
        username: principalUsername,
        email: principalEmail,
        passwordHash: await bcrypt.hash(rawPrincipalPassword, saltRounds),
        role: 'PRINCIPAL',
        fullName: 'Principal',
        isActive: true,
        mustChangePassword: true,
      });
      // Never log the credential itself.
      console.log(
        `[Bootstrap] Initialized default Principal account (${principalUsername}). First login requires a password change.`
      );
    } else if (principalUser.role === 'PRINCIPAL') {
      // No save at all: an Admin-managed deactivation or mandatory-change flag
      // must survive every restart. Additional Principals are untouched too.
      console.log(
        `[Bootstrap] Existing Principal account (${principalUser.username}) preserved (password, status and change flag unchanged).`
      );
    } else {
      // Never convert an existing non-Principal account into a Principal just
      // because it happens to use the configured identifier.
      console.warn(
        `[Bootstrap] Configured Principal identifier belongs to a ${principalUser.role} account (${principalUser.username}); leaving it unchanged. Principal accounts can be managed by an Administrator.`
      );
    }
  }

  // 5c. Dedicated public Guest demo account (READ-ONLY, isolated demo data only).
  // The guest account is created once from a random CSPRNG password hash that is
  // never logged and never known to anyone. `/api/auth/guest-login` resolves the
  // GUEST role account directly and never checks a password, so the stored hash
  // exists only to keep the account record valid. The account is preserved on
  // restart: an Administrator may deactivate it and that decision is honored.
  const guestUsername = 'guest';
  const guestEmail = 'guest@ksrce.demo';
  let guestUser = await User.findOne({
    $or: [
      { role: 'GUEST' },
      { username: { $regex: /^guest$/i } },
      { email: { $regex: /^guest@ksrce\.demo$/i } },
    ],
  });
  if (!guestUser) {
    const randomGuestPassword = crypto.randomBytes(32).toString('base64url');
    await User.create({
      username: guestUsername,
      email: guestEmail,
      passwordHash: await bcrypt.hash(randomGuestPassword, saltRounds),
      role: 'GUEST',
      fullName: 'Guest Visitor',
      isActive: true,
      mustChangePassword: false,
    });
    console.log('[Bootstrap] Initialized dedicated Guest demo account (read-only).');
  } else if (guestUser.role === 'GUEST') {
    // Honor admin deactivation: never force isActive back to true, never
    // rewrite the password hash, never touch identity fields.
    console.log('[Bootstrap] Existing Guest demo account preserved (read-only).');
  } else {
    console.warn(`[Bootstrap] Identifier "guest" belongs to a ${guestUser.role} account; leaving unchanged.`);
  }

  // 5d. Qorvendel Platform Developer account.
  //
  // Configured from PLATFORM_DEVELOPER_INITIAL_PASSWORD in the server
  // environment. The password is hashed with bcrypt and only the hash is
  // stored. If the account does not exist it is created from the configured
  // secret; if it exists, the password is NOT rewritten on every restart
  // (an operator-initiated change must survive a reboot). When the configured
  // password is deliberately applied to an existing account, all sessions are
  // invalidated so the developer must re-authenticate.
  const devUsername = 'platform.owner';
  const devEmail = 'qorvendel@gmail.com';
  const rawDevPassword = (process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD || '').trim();
  let devUser = await User.findOne({
    $or: [
      { role: ROLES.PLATFORM_DEVELOPER },
      { username: { $regex: /^platform\.owner$/i } },
      { email: { $regex: /^qorvendel@gmail\.com$/i } },
    ],
  });

  if (rawDevPassword) {
    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(rawDevPassword, saltRounds);

    if (!devUser) {
      await User.create({
        username: devUsername,
        email: devEmail,
        passwordHash,
        role: ROLES.PLATFORM_DEVELOPER,
        fullName: 'Qorvendel Platform Developer',
        isActive: true,
        mustChangePassword: false,
      });
      console.log(
        '[Bootstrap] Qorvendel Platform Developer account (platform.owner) provisioned.'
      );
    } else if (devUser.role === ROLES.PLATFORM_DEVELOPER) {
      // Only overwrite when the configured password actually differs from the
      // stored hash, and always revoke sessions on an explicit reset.
      const matches = await bcrypt.compare(rawDevPassword, devUser.passwordHash);
      if (!matches) {
        devUser.passwordHash = passwordHash;
        devUser.mustChangePassword = false;
        await devUser.save();
        await invalidateAllSessions(String(devUser._id));
        console.log(
          `[Bootstrap] Qorvendel Platform Developer account (${devUser.username}) password updated from configuration; all sessions revoked.`
        );
      } else {
        console.log(
          `[Bootstrap] Existing Platform Developer account (${devUser.username}) preserved (password unchanged).`
        );
      }
    } else {
      console.warn(
        `[Bootstrap] Platform Developer identifier belongs to a ${devUser.role} account (${devUser.username}); leaving unchanged.`
      );
    }
  } else {
    if (!devUser) {
      console.warn(
        '[Bootstrap] PLATFORM_DEVELOPER_INITIAL_PASSWORD is not set. Platform Developer account '
          + 'will not be provisioned. Set it before the first production start.'
      );
    } else if (devUser.role === ROLES.PLATFORM_DEVELOPER) {
      console.log(
        `[Bootstrap] Existing Platform Developer account (${devUser.username}) preserved (password unchanged).`
      );
    }
  }

  // 6. Institutional Master Lookups: Standard Feeder Schools (if empty)
  const schoolCount = await School.countDocuments();
  if (schoolCount === 0) {
    console.log('[Bootstrap] Initializing institutional feeder schools directory...');
    await School.insertMany(FEEDER_SCHOOLS);
    console.log(`[Bootstrap] Seeded ${FEEDER_SCHOOLS.length} feeder schools across Tamil Nadu.`);
  } else {
    console.log(`[Bootstrap] Feeder schools already present (${schoolCount} schools in database).`);
  }

  // 7. Default Placement Readiness Control tasks (~20 standard tasks seeded once if empty)
  const seededTasksCount = await ensureDefaultPlacementReadinessTasks();
  if (seededTasksCount > 0) {
    console.log(`[Bootstrap] Seeded ${seededTasksCount} standard Placement Readiness tasks.`);
  }

  // NOTE: Existing student, faculty, mentorship, academic, and counselling data are strictly preserved.
  // No deletion or clearing operations are ever performed during bootstrap or server startup.
  console.log('✓ Institutional bootstrap completed: System configuration and indexes verified.');
}

if (process.argv[1]?.endsWith('bootstrap.ts')) {
  ensureSystemBootstrap()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Bootstrap error:', err);
      process.exit(1);
    });
}
