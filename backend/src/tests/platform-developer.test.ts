/**
 * PLATFORM DEVELOPER ACCOUNT SUITE
 * ============================================================================
 * Tests the Qorvendel Platform Developer account provisioning and
 * authorization against an isolated temporary local store.
 *
 * Verifies:
 * 1. Developer account provisioning from PLATFORM_DEVELOPER_INITIAL_PASSWORD
 * 2. Exact password verifies against bcrypt hash
 * 3. mustChangePassword is false (no forced password change)
 * 4. Duplicate account prevention
 * 5. Existing developer account password updated from configuration
 * 6. PLATFORM_DEVELOPER role is distinct from College Admin
 * 7. Missing env var fails safely
 *
 * Run: npx tsx src/tests/platform-developer.test.ts
 */
import assert from 'node:assert';
import bcrypt from 'bcryptjs';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

// Store resolves its directory at import time, so this must come first.
const store = useTemporaryLocalStore('platform-developer');

process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'platform-developer-test-secret-do-not-use-in-prod';
process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD = 'SyntheticTestFixture!Only#00';

import { ROLES } from '../config/constants.js';
import { User } from '../models/index.js';
import { provisionDeveloper } from '../modules/platform-developer/platform-developer.controller.js';

const DEV_PASSWORD = 'SyntheticTestFixture!Only#00';

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed++;
      console.log(`  PASS: ${name}`);
    })
    .catch((err: any) => {
      failed++;
      console.log(`  FAIL: ${name} — ${err.message}`);
    });
}

const mockRes: any = {
  statusCode: 200,
  _data: null,
  status(code: number) { this.statusCode = code; return this; },
  json(data: any) { this._data = data; return this; },
  send(data: any) { this._data = data; return this; },
};

const mockReq: any = {
  body: {},
  headers: { 'user-agent': 'test', 'content-type': 'application/json' },
  ip: '127.0.0.1',
};

async function main() {
  // Clean state: ensure no developer account exists.
  await User.deleteMany({ role: ROLES.PLATFORM_DEVELOPER }).then(() => undefined);
  await User.deleteMany({ username: 'platform.owner' }).then(() => undefined);
  await User.deleteMany({ email: 'qorvendel@gmail.com' }).then(() => undefined);

  await check('PLATFORM_DEVELOPER role is defined', () => {
    assert.strictEqual(ROLES.PLATFORM_DEVELOPER, 'PLATFORM_DEVELOPER');
    assert.notStrictEqual(ROLES.PLATFORM_DEVELOPER, ROLES.ADMIN);
  });

  await check('Developer account is provisioned with exact password', async () => {
    await provisionDeveloper(mockReq, mockRes);
    assert.strictEqual(mockRes.statusCode, 200);
    assert.strictEqual(mockRes._data.success, true);
    assert.strictEqual(mockRes._data.data.provisioned, true);
    assert.strictEqual(mockRes._data.data.username, 'platform.owner');
    assert.strictEqual(mockRes._data.data.email, 'qorvendel@gmail.com');
  });

  await check('Exact password verifies against bcrypt hash', async () => {
    const devUser = await User.findOne({ username: 'platform.owner' });
    assert.ok(devUser, 'Developer user should exist');
    assert.strictEqual(devUser.role, ROLES.PLATFORM_DEVELOPER);
    assert.ok(devUser.passwordHash.startsWith('$2'), 'Password hash should use bcrypt');
    assert.notStrictEqual(devUser.passwordHash, DEV_PASSWORD, 'Plaintext password must not be stored');
    const isMatch = await bcrypt.compare(DEV_PASSWORD, devUser.passwordHash);
    assert.strictEqual(isMatch, true, 'Configured password should verify against hash');
  });

  await check('Incorrect password is rejected', async () => {
    const devUser = await User.findOne({ username: 'platform.owner' });
    const isWrongMatch = await bcrypt.compare('wrong-password', devUser.passwordHash);
    assert.strictEqual(isWrongMatch, false, 'Incorrect password must not verify');
  });

  await check('mustChangePassword is false (no forced password change)', async () => {
    const devUser = await User.findOne({ username: 'platform.owner' });
    assert.strictEqual(devUser.mustChangePassword, false);
  });

  await check('Duplicate developer provisioning is prevented', async () => {
    await provisionDeveloper(mockReq, mockRes);
    assert.strictEqual(mockRes.statusCode, 200);
    assert.strictEqual(mockRes._data.data.provisioned, false);
    assert.strictEqual(mockRes._data.data.message, 'Platform Developer account password updated from configuration.');
  });

  await check('Existing developer account password is updated from configuration', async () => {
    const before = await User.findOne({ username: 'platform.owner' });
    const beforeHash = before.passwordHash;
    await provisionDeveloper(mockReq, mockRes);
    const after = await User.findOne({ username: 'platform.owner' });
    // Same password → same hash (bcrypt uses salt, so hash will differ; verify both match the password)
    assert.ok(await bcrypt.compare(DEV_PASSWORD, after.passwordHash), 'Updated password should still verify');
    assert.strictEqual(after.mustChangePassword, false, 'mustChangePassword must remain false');
  });

  await check('Developer role is distinct from College Admin', async () => {
    const devUser = await User.findOne({ username: 'platform.owner' });
    assert.notStrictEqual(devUser.role, ROLES.ADMIN);
    assert.strictEqual(devUser.role, ROLES.PLATFORM_DEVELOPER);
  });

  await check('Missing PLATFORM_DEVELOPER_INITIAL_PASSWORD fails safely', async () => {
    const origPassword = process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD;
    delete process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD;

    // Clean the existing developer first so provisioning is attempted.
    await User.deleteMany({ role: ROLES.PLATFORM_DEVELOPER }).then(() => undefined);

    try {
      await provisionDeveloper(mockReq, mockRes);
      assert.strictEqual(mockRes.statusCode, 500);
      assert.ok(mockRes._data.message.includes('PLATFORM_DEVELOPER_INITIAL_PASSWORD'));
    } finally {
      process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD = origPassword;
    }
  });

  console.log(`\n${passed} passed, ${failed} failed out of ${passed + failed} checks`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Test suite error:', err);
  process.exit(1);
});
