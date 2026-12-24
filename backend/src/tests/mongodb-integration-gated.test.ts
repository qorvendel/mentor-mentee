/**
 * PHASE 10 - GATED MONGODB INTEGRATION TEST (SAFE SKIP)
 * ======================================================
 * Runs real MongoDB integration checks ONLY when an explicit local/test database
 * is configured. Otherwise exits 0 with a SKIP message.
 *
 * Safety gates (non-negotiable):
 * - Requires MONGODB_TEST_URI (or MONGODB_URI only when MONGODB_TEST_ALLOW=true).
 * - Refuses non-local hosts unless host/db are in explicit allowlists.
 * - Refuses DB names that look production-like or do not contain "test"/"staging".
 * - Uses a disposable test DB name suffix and drops ONLY that DB after run.
 * - Never reads/writes backend/data JSON source files and never touches uploads.
 * - Never enables MONGODB_PERSISTENCE_ENABLED.
 *
 * Run: npm run test:mongodb-integration
 */
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { mongoModels } from '../mongodb/index.js';
import { deterministicObjectIdHex } from '../mongodb/migration.service.js';

type Check = { name: string; ok: boolean; detail?: string; skipped?: boolean };
const checks: Check[] = [];

function env(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return v ? v : undefined;
}

function isTruthy(name: string): boolean {
  const v = env(name)?.toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function redactMongoUri(uri: string): string {
  try {
    const u = new URL(uri);
    if (u.username || u.password) { u.username = '***'; u.password = '***'; }
    return u.toString();
  } catch { return '<invalid-mongo-uri>'; }
}

function extractHosts(uri: string): string[] {
  const withoutScheme = uri.replace(/^[a-z0-9+]+:\/\//i, '');
  const authority = withoutScheme.split('/')[0]?.split('?')[0] ?? '';
  const withoutAuth = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
  return withoutAuth.split(',').map((p) => p.trim().toLowerCase()).filter(Boolean).map((p) => {
    if (p.startsWith('[')) { const end = p.indexOf(']'); return end >= 0 ? p.slice(0, end + 1).replace(/[\[\]]/g, '') : p; }
    return p.split(':')[0];
  }).filter(Boolean);
}

function isLocalHost(host: string): boolean {
  return ['127.0.0.1', 'localhost', '::1'].includes(host);
}

function csv(name: string): string[] {
  return (env(name) || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

function allowedByGuard(uri: string, dbName: string): { ok: boolean; reason?: string } {
  const hosts = extractHosts(uri);
  if (hosts.length === 0) return { ok: false, reason: 'Could not parse Mongo host(s).' };
  const allLocal = hosts.every(isLocalHost);
  const lowerDb = dbName.toLowerCase();
  if (lowerDb.includes('prod')) return { ok: false, reason: 'DB name contains "prod" - refused.' };
  if (!lowerDb.includes('test') && !lowerDb.includes('staging')) {
    return { ok: false, reason: 'DB name must contain "test" or "staging" for gated integration runs.' };
  }
  if (allLocal) return { ok: true };
  // Remote requires explicit allowlists
  const allowedHosts = csv('MONGODB_ALLOWED_HOSTS');
  const allowedDbs = csv('MONGODB_ALLOWED_DB_NAMES');
  if (!isTruthy('MONGODB_TEST_ALLOW_REMOTE')) return { ok: false, reason: 'Remote Mongo requires MONGODB_TEST_ALLOW_REMOTE=true and allowlists.' };
  if (allowedHosts.length === 0 || allowedDbs.length === 0) return { ok: false, reason: 'Remote Mongo requires MONGODB_ALLOWED_HOSTS and MONGODB_ALLOWED_DB_NAMES.' };
  const badHost = hosts.find((h) => !allowedHosts.includes(h));
  if (badHost) return { ok: false, reason: `Host ${badHost} not in MONGODB_ALLOWED_HOSTS.` };
  if (!allowedDbs.includes(lowerDb)) return { ok: false, reason: 'DB name not in MONGODB_ALLOWED_DB_NAMES.' };
  return { ok: true };
}

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    checks.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    checks.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  }
}

async function main(): Promise<void> {
  const uri = env('MONGODB_TEST_URI') || (isTruthy('MONGODB_TEST_ALLOW') ? env('MONGODB_URI') : undefined);
  if (!uri) {
    console.log('SKIP  Phase 10 gated MongoDB integration test: MONGODB_TEST_URI not set.');
    console.log('      Set MONGODB_TEST_URI to a local/staging TEST database to run. No connection attempted.');
    process.exit(0);
  }

  const baseDb = env('MONGODB_TEST_DB_NAME') || env('MONGODB_DB_NAME') || 'ksrce_mentor_mentee_test';
  const dbName = `${baseDb.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase()}_p10_${Date.now()}`;
  const guard = allowedByGuard(uri, dbName);
  if (!guard.ok) {
    console.error(`REFUSED  ${guard.reason}`);
    console.error(`         Target=${redactMongoUri(uri)} db=${dbName}`);
    process.exit(2);
  }

  console.log('==============================================================');
  console.log('PHASE 10 - GATED MONGODB INTEGRATION TEST');
  console.log('==============================================================');
  console.log(`Target: ${redactMongoUri(uri)}`);
  console.log(`Disposable DB: ${dbName}`);
  console.log('Persistence: DISABLED (test uses direct Mongoose models only)');

  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000, connectTimeoutMS: 10000 });
  try {
    const adminPing = await mongoose.connection.db?.admin().ping();
    await check('1. Connect + ping succeeds on explicit test DB', () => {
      assert.equal(mongoose.connection.readyState, 1);
      assert.ok(adminPing && (adminPing as any).ok === 1);
    });

    await check('2. All 45 registered models are available', () => {
      const names = Object.keys(mongoModels).filter((k) => k !== 'Mentor');
      assert.equal(names.length, 45);
    });

    // Index sync on disposable DB only
    await check('3. syncIndexes succeeds for all models on disposable test DB', async () => {
      for (const [name, model] of Object.entries(mongoModels)) {
        if (name === 'Mentor') continue;
        await (model as any).syncIndexes();
      }
    });

    // Representative CRUD + ObjectId + timestamps + serialization + ref populate
    const deptId = new mongoose.Types.ObjectId();
    const batchId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const studentUserId = new mongoose.Types.ObjectId();
    const facultyUserId = new mongoose.Types.ObjectId();
    const facultyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const classId = new mongoose.Types.ObjectId();

    await check('4. CRUD + timestamps + ObjectId serialization (Department)', async () => {
      const Dept = mongoModels.Department as any;
      const created = await Dept.create({ _id: deptId, name: 'Computer Science and Engineering', code: 'CSE', isActive: true });
      assert.ok(created._id instanceof mongoose.Types.ObjectId);
      assert.ok(created.createdAt instanceof Date);
      const found = await Dept.findById(deptId).lean();
      assert.equal(found?.code, 'CSE');
      const updated = await Dept.findByIdAndUpdate(deptId, { $set: { name: 'CSE Updated' } }, { new: true }).lean();
      assert.equal(updated?.name, 'CSE Updated');
      const json = JSON.parse(JSON.stringify(found));
      assert.equal(typeof json._id, 'string');
      assert.match(json.createdAt, /^\d{4}-\d{2}-\d{2}T/);
    });

    await check('5. Unique index duplicate prevention (Department code)', async () => {
      const Dept = mongoModels.Department as any;
      await assert.rejects(() => Dept.create({ name: 'Duplicate CSE', code: 'CSE', isActive: true }));
    });

    await check('6. User + Faculty + Student CRUD with ref population and ObjectId refs', async () => {
      const User = mongoModels.User as any;
      const Faculty = mongoModels.Faculty as any;
      const Student = mongoModels.Student as any;
      const Batch = mongoModels.Batch as any;
      await Batch.create({ _id: batchId, code: 'CSE-2024-2028', name: '2024-2028', startYear: 2024, endYear: 2028, department: deptId, isActive: true });
      await User.create({ _id: userId, username: 'p10_admin', email: 'p10_admin@test.local', passwordHash: '$2a$10$abcdefghijklmnopqrstuv', fullName: 'P10 Admin', role: 'ADMIN', isActive: true });
      await User.create({ _id: facultyUserId, username: 'p10_faculty', email: 'p10_faculty@test.local', passwordHash: '$2a$10$abcdefghijklmnopqrstuv', fullName: 'P10 Faculty', role: 'FACULTY', department: deptId, isActive: true });
      await User.create({ _id: studentUserId, username: 'p10_student', email: 'p10_student@test.local', passwordHash: '$2a$10$abcdefghijklmnopqrstuv', fullName: 'P10 Student', role: 'STUDENT', department: deptId, isActive: true });
      await Faculty.create({ _id: facultyId, user: facultyUserId, employeeId: 'EMP-P10-001', department: deptId, designation: 'Professor', isActive: true });
      await Student.create({ _id: studentId, user: studentUserId, registerNumber: '7315000000001', fullName: 'P10 Student', department: deptId, batch: batchId, year: 2, section: 'A', isActive: true });
      const populated = await Student.findById(studentId).populate('user').populate('department').populate('batch').lean();
      assert.equal((populated as any).user?.username, 'p10_student');
      assert.equal((populated as any).department?.code, 'CSE');
      assert.equal((populated as any).batch?.name, '2024-2028');
    });

    await check('7. Ref integrity: invalid ObjectId cast is rejected', async () => {
      const Student = mongoModels.Student as any;
      await assert.rejects(() => Student.create({ user: 'not-an-objectid', registerNumber: 'X', fullName: 'X', department: deptId, year: 1, section: 'A' }));
    });

    await check('8. ClassSection + MentorAssignment unique/compound behavior', async () => {
      const ClassSection = mongoModels.ClassSection as any;
      const MentorAssignment = mongoModels.MentorAssignment as any;
      await ClassSection.create({ _id: classId, department: deptId, academicYear: '2026-2027', yearOfStudy: 2, section: 'A', isActive: true });
      await MentorAssignment.create({ student: studentId, mentor: facultyId, department: deptId, classSection: classId, academicYear: '2026-2027', semester: 3, status: 'ACTIVE', assignedBy: userId, isActive: true });
      // duplicate active assignment for same student+academicYear should fail
      await assert.rejects(() => MentorAssignment.create({ student: studentId, mentor: facultyId, department: deptId, academicYear: '2026-2027', semester: 3, status: 'ACTIVE', assignedBy: userId, isActive: true }));
    });

    await check('9. TokenRevocation hash-only storage and TTL/index presence', async () => {
      const TR = mongoModels.TokenRevocation as any;
      const jtiHash = deterministicObjectIdHex('p10-jti') + deterministicObjectIdHex('p10-jti-2').slice(0, 16); // 40 chars not 64; use real sha256-like length
      const crypto = await import('node:crypto');
      const realHash = crypto.createHash('sha256').update('p10-session').digest('hex');
      await TR.create({ jtiHash: realHash, userId, expiresAt: new Date(Date.now() + 3600000), reason: 'logout' });
      await assert.rejects(() => TR.create({ jtiHash: realHash, userId, expiresAt: new Date(Date.now() + 3600000), reason: 'logout' }));
      const indexes = await TR.collection.indexes();
      assert.ok(indexes.some((i: any) => i.key?.jtiHash === 1 && i.unique));
      assert.ok(indexes.some((i: any) => i.key?.expiresAt === 1 && i.expireAfterSeconds === 0));
    });

    await check('10. Cleanup: drop ONLY disposable test DB', async () => {
      const db = mongoose.connection.db;
      assert.ok(db);
      assert.equal(db.databaseName, dbName);
      await db.dropDatabase();
      const admin = db.admin();
      const dbs = await admin.listDatabases();
      const names = (dbs.databases || []).map((d: any) => d.name);
      assert.equal(names.includes(dbName), false);
    });

  } finally {
    await mongoose.disconnect().catch(() => {});
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) process.exit(1);
  console.log('Gated MongoDB integration checks passed.');
  process.exit(0);
}

main().catch((err) => {
  console.error('Gated integration test error:', err);
  process.exit(1);
});
