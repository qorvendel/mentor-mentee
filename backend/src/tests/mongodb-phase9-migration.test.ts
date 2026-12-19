/**
 * PHASE 9 — MIGRATION TOOLING, DRY-RUN, RESUME & ROLLBACK TESTS
 * ============================================================================
 * Exercises all Phase 9 migration engine capabilities completely offline on
 * isolated copied/synthetic test stores (`useTemporaryLocalStore`):
 *   1. Default dry-run safety (never writes target or modifies source JSONs)
 *   2. Topological order verification across all 45 MongoDB models
 *   3. Deterministic non-hex string ID -> ObjectId conversion & populated ref unwrap
 *   4. Duplicate _id and unique constraint key detection
 *   5. Orphan detection (skip & quarantine) + dangling optional ref cleanup
 *   6. End-to-end isolated batch migration into in-memory target adapter
 *   7. Interrupted migration -> atomic checkpoint -> exact resume (0 duplicates)
 *   8. Reverse-dependency rollback preserving pre-existing target rows
 *
 * Run: npm run test:mongodb-migration
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Types } from 'mongoose';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';
import {
  MIGRATION_PIPELINE,
  deterministicObjectIdHex,
  formatMigrationReportMarkdown,
  rollbackMigration,
  runOfflineMigration,
  verifyDependencyOrder,
  type MigrationTargetAdapter,
} from '../mongodb/migration.service.js';
import { mongoModels } from '../mongodb/index.js';

const store = useTemporaryLocalStore('mongodb-phase9-migration');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;
process.env.NODE_ENV = 'development';

const checks: Array<{ name: string; ok: boolean; detail?: string }> = [];

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    checks.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    checks.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  }
}

class InMemoryTargetAdapter implements MigrationTargetAdapter {
  readonly name = 'InMemoryMigrationTarget';
  readonly db = new Map<string, Map<string, Record<string, any>>>();

  seed(collection: string, doc: Record<string, any>): void {
    const col = this.ensureCol(collection);
    col.set(String(doc._id), JSON.parse(JSON.stringify(doc)));
  }

  private ensureCol(collection: string): Map<string, Record<string, any>> {
    let col = this.db.get(collection);
    if (!col) {
      col = new Map();
      this.db.set(collection, col);
    }
    return col;
  }

  async insertBatch(collectionName: string, docs: Array<Record<string, any>>): Promise<{ insertedIds: string[] }> {
    const col = this.ensureCol(collectionName);
    const insertedIds: string[] = [];
    for (const doc of docs) {
      const idStr = String(doc._id);
      if (col.has(idStr)) {
        throw new Error(`Duplicate insert attempted in ${collectionName} for _id=${idStr}`);
      }
      col.set(idStr, doc);
      insertedIds.push(idStr);
    }
    return { insertedIds };
  }

  async deleteByIds(collectionName: string, ids: string[]): Promise<{ deletedCount: number }> {
    const col = this.ensureCol(collectionName);
    let deletedCount = 0;
    for (const id of ids) {
      if (col.delete(String(id))) deletedCount++;
    }
    return { deletedCount };
  }

  count(collectionName: string): number {
    return this.db.get(collectionName)?.size ?? 0;
  }
}

function writeCollection(dir: string, file: string, rows: any[]): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, file), JSON.stringify(rows, null, 2), 'utf8');
}

function oidHex(seed: string): string {
  return deterministicObjectIdHex(seed);
}

function buildFixtureDataset(dir: string) {
  const pwHash = bcrypt.hashSync('TestPass@123', 4);
  const deptId = oidHex('dept-cse');
  const batchId = oidHex('batch-2024-2028');
  const userFac = oidHex('user-fac-1');
  const userStu1 = oidHex('user-stu-1');
  const userStu2 = oidHex('user-stu-2');
  const facId = oidHex('fac-1');
  const stu1Id = oidHex('stu-1');
  const stu2Id = oidHex('stu-2');
  const docId = oidHex('doc-1');

  // Legacy custom non-hex ID for School to verify deterministic ObjectId mapping
  const legacySchoolId = 'LEGACY_SCHOOL_KSR_01';

  writeCollection(dir, 'schools.json', [
    {
      _id: legacySchoolId,
      schoolName: 'KSR Matric HSS',
      city: 'Tiruchengode',
      district: 'Namakkal',
      displayName: 'KSR Matric HSS, Tiruchengode',
    },
  ]);

  writeCollection(dir, 'system_settings.json', [
    { _id: oidHex('set-1'), key: 'saturday_meeting_day', value: 'Saturday' },
    // Duplicate unique key on purpose:
    { _id: oidHex('set-dup-key'), key: 'saturday_meeting_day', value: 'Sunday' },
  ]);

  writeCollection(dir, 'departments.json', [
    { _id: deptId, name: 'Computer Science and Engineering', code: 'CSE', isActive: true },
  ]);

  writeCollection(dir, 'batches.json', [
    { _id: batchId, name: '2024-2028', startYear: 2024, endYear: 2028, isActive: true },
  ]);

  writeCollection(dir, 'users.json', [
    {
      _id: userFac,
      username: 'mentor.cse1',
      email: 'mentor.cse1@ksrce.test',
      passwordHash: pwHash,
      fullName: 'Dr. Mentor One',
      role: 'FACULTY',
      department: { _id: deptId, code: 'CSE' }, // populated ref unwrap test
      isActive: true,
    },
    {
      _id: userStu1,
      username: '24csr001',
      email: '24csr001@ksrce.test',
      passwordHash: pwHash,
      fullName: 'Student One',
      role: 'STUDENT',
      department: deptId,
      isActive: true,
    },
    {
      _id: userStu2,
      username: '24csr002',
      email: '24csr002@ksrce.test',
      passwordHash: pwHash,
      fullName: 'Student Two',
      role: 'STUDENT',
      department: deptId,
      isActive: true,
    },
  ]);

  writeCollection(dir, 'token_revocations.json', [
    {
      _id: oidHex('rev-1'),
      jtiHash: crypto.createHash('sha256').update('session-1').digest('hex'),
      userId: userStu1,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      reason: 'logout',
    },
  ]);

  writeCollection(dir, 'faculties.json', [
    {
      _id: facId,
      user: userFac,
      employeeId: 'EMP001',
      department: deptId,
      designation: 'Professor',
      isActive: true,
    },
  ]);

  writeCollection(dir, 'students.json', [
    {
      _id: stu1Id,
      user: { _id: userStu1 }, // populated ref unwrap test
      registerNumber: '24CSR001',
      fullName: 'Student One',
      department: deptId,
      batch: batchId,
      year: 2,
      section: 'A',
      residentialType: 'DAY_SCHOLAR',
      school: { tenthSchoolId: legacySchoolId },
      isActive: true,
    },
    {
      _id: stu2Id,
      user: userStu2,
      registerNumber: '24CSR002',
      fullName: 'Student Two',
      department: deptId,
      batch: batchId,
      year: 2,
      section: 'A',
      residentialType: 'HOSTELLER',
      isActive: true,
    },
  ]);

  // Multiple semesters across 2 students -> 5 records so batchSize=2 exercises multi-batch + interrupt/resume
  writeCollection(dir, 'academic_records.json', [
    { _id: oidHex('ar-1'), student: stu1Id, semesterNumber: 1, cgpa: 8.1, sgpa: 8.1 },
    { _id: oidHex('ar-2'), student: stu1Id, semesterNumber: 2, cgpa: 8.2, sgpa: 8.3 },
    { _id: oidHex('ar-3'), student: stu1Id, semesterNumber: 3, cgpa: 8.4, sgpa: 8.6 },
    { _id: oidHex('ar-4'), student: stu2Id, semesterNumber: 1, cgpa: 7.5, sgpa: 7.5 },
    { _id: oidHex('ar-5'), student: stu2Id, semesterNumber: 2, cgpa: 7.7, sgpa: 7.9 },
    // Orphan row with non-existent student ref:
    { _id: oidHex('ar-orphan'), student: oidHex('missing-student'), semesterNumber: 1, cgpa: 6.0, sgpa: 6.0 },
  ]);

  writeCollection(dir, 'internal_marks.json', [
    {
      _id: oidHex('im-1'),
      student: stu1Id,
      registerNumber: '24CSR001',
      semesterNumber: 1,
      subjectCode: 'CS101',
      subjectName: 'Programming',
      ia1: 44,
      ia2: 46,
      endSem: 90,
    },
  ]);

  writeCollection(dir, 'student_documents.json', [
    {
      _id: docId,
      studentId: stu1Id,
      departmentId: oidHex('missing-optional-dept'), // dangling optional ref -> cleared without dropping
      documentType: 'student_details_form',
      isPrimary: true,
      fileName: 'details.pdf',
      fileUrl: '/uploads/documents/details.pdf',
      category: 'Other',
      renderVersion: 'v3',
    },
  ]);

  writeCollection(dir, 'academic_edit_requests.json', [
    {
      _id: oidHex('aer-1'),
      student: stu1Id,
      registerNumber: '24CSR001',
      studentName: 'Student One',
      semesterNumber: 1,
      currentCgpa: 8.1,
      currentSgpa: 8.1,
      requestedCgpa: 8.2,
      requestedSgpa: 8.2,
      reason: 'Revaluation',
      supportingDocument: docId,
    },
  ]);

  return { legacySchoolId, deptId, stu1Id, docId };
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('PHASE 9 — OFFLINE MIGRATION, RESUME & ROLLBACK SUITE');
  console.log('================================================================\n');

  await check('1. Pipeline covers all 45 registered models with valid topological dependency order', () => {
    const violations = verifyDependencyOrder(MIGRATION_PIPELINE);
    assert.deepEqual(violations, []);
    assert.equal(MIGRATION_PIPELINE.length, 45);
    const uniqueMongoKeys = new Set(MIGRATION_PIPELINE.map((s) => s.mongoModelKey));
    assert.equal(uniqueMongoKeys.size, 45);
    const uniqueModelKeys = Object.keys(mongoModels).filter((k) => k !== 'Mentor');
    assert.equal(uniqueModelKeys.length, 45);
  });

  const storeRoot = path.dirname(store.dataDir);
  const fixtureDir = path.join(storeRoot, 'fixture-data');
  const { legacySchoolId, stu1Id, docId } = buildFixtureDataset(fixtureDir);

  const sourceHashesBefore = fs.readdirSync(fixtureDir).map((f) => {
    const buf = fs.readFileSync(path.join(fixtureDir, f));
    return `${f}:${crypto.createHash('sha256').update(buf).digest('hex')}`;
  });

  await check('2. Dry-run defaults to read-only, leaves target untouched, and detects duplicates/orphans', async () => {
    const target = new InMemoryTargetAdapter();
    const report = await runOfflineMigration({
      dataDir: fixtureDir,
      targetAdapter: target,
      orphanPolicy: 'quarantine',
    });

    assert.equal(report.dryRun, true);
    assert.equal(report.totalMigratedRecords, 0);
    assert.equal(target.count('students'), 0);
    assert.equal(target.count('academic_records'), 0);
    assert.equal(report.totalDuplicates, 1); // duplicate setting key
    assert.equal(report.totalOrphansSkipped, 1); // ar-orphan
    // student_documents: dangling optional departmentId + domain-mapping default uploadedFile -> missing uploaded_files row
    assert.equal(report.totalOptionalRefNullified, 2);
    assert.ok(report.anomalies.some((a) => a.kind === 'ORPHAN_REQUIRED_REF' && a.quarantined?._id));
    assert.ok(report.anomalies.some((a) => a.kind === 'ORPHAN_OPTIONAL_REF' && a.detail.includes('departmentId')));
    assert.ok(report.anomalies.some((a) => a.kind === 'ORPHAN_OPTIONAL_REF' && a.detail.includes('uploadedFile')));

    const md = formatMigrationReportMarkdown(report);
    assert.ok(md.includes('DRY_RUN (no target writes)'));
    assert.ok(md.includes('academic_records'));

    // Verify source JSON bytes untouched
    const sourceHashesAfter = fs.readdirSync(fixtureDir).map((f) => {
      const buf = fs.readFileSync(path.join(fixtureDir, f));
      return `${f}:${crypto.createHash('sha256').update(buf).digest('hex')}`;
    });
    assert.deepEqual(sourceHashesAfter, sourceHashesBefore);
  });

  await check('3. Isolated execution writes all valid batches, maps legacy non-hex IDs, and converts ObjectIds', async () => {
    const target = new InMemoryTargetAdapter();
    const cpPath = path.join(storeRoot, 'cp-full.json');
    const report = await runOfflineMigration({
      dataDir: fixtureDir,
      dryRun: false,
      batchSize: 2,
      targetAdapter: target,
      checkpointPath: cpPath,
    });

    assert.equal(report.dryRun, false);
    assert.equal(report.status, 'COMPLETED');
    assert.equal(report.totalValidRecords, report.totalMigratedRecords);
    assert.equal(target.count('schools'), 1);
    assert.equal(target.count('system_settings'), 1);
    assert.equal(target.count('users'), 3);
    assert.equal(target.count('students'), 2);
    assert.equal(target.count('academic_records'), 5);
    assert.equal(target.count('internal_marks'), 1);
    assert.equal(target.count('student_documents'), 1);
    assert.equal(target.count('academic_edit_requests'), 1);

    const mappedSchoolHex = deterministicObjectIdHex(legacySchoolId);
    assert.ok(Types.ObjectId.isValid(mappedSchoolHex));
    const migratedStudent = target.db.get('students')?.get(stu1Id);
    assert.ok(migratedStudent, 'Student 1 should be migrated');
    assert.equal(String(migratedStudent?.school?.tenthSchoolId), mappedSchoolHex);
    const migratedEditReq = target.db.get('academic_edit_requests')?.get(oidHex('aer-1'));
    assert.equal(String(migratedEditReq?.supportingDocument), docId);
  });

  await check('4. Interrupted migration resumes cleanly from saved checkpoint with zero duplicate inserts', async () => {
    const target = new InMemoryTargetAdapter();
    const cpPath = path.join(storeRoot, 'cp-resume.json');

    let interruptError: Error | null = null;
    try {
      await runOfflineMigration({
        dataDir: fixtureDir,
        dryRun: false,
        batchSize: 2,
        targetAdapter: target,
        checkpointPath: cpPath,
        onAfterBatch: ({ collection, batchIndex }) => {
          // Simulate power/network crash right after batch 1 of academic_records (2 of 5 records)
          if (collection === 'academic_records' && batchIndex === 1) {
            throw new Error('SIMULATED_NETWORK_INTERRUPT');
          }
        },
      });
    } catch (err: any) {
      interruptError = err;
    }

    assert.ok(interruptError?.message.includes('SIMULATED_NETWORK_INTERRUPT'));
    assert.equal(target.count('academic_records'), 2);
    const cp = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
    assert.equal(cp.status, 'INTERRUPTED');
    assert.equal(cp.currentCollection, 'academic_records');
    assert.equal(cp.nextOffset, 2);

    const resumed = await runOfflineMigration({
      dataDir: fixtureDir,
      dryRun: false,
      batchSize: 2,
      targetAdapter: target,
      checkpointPath: cpPath,
      resume: true,
    });

    assert.equal(resumed.resumedFromCheckpoint, true);
    assert.equal(resumed.status, 'COMPLETED');
    assert.equal(target.count('academic_records'), 5);
    assert.equal(target.count('academic_edit_requests'), 1);
  });

  await check('5. Reverse-order rollback deletes only migrated run records and preserves pre-existing target data', async () => {
    const target = new InMemoryTargetAdapter();
    const cpPath = path.join(storeRoot, 'cp-rollback.json');
    const preExistingDeptId = oidHex('pre-existing-dept');
    target.seed('departments', { _id: preExistingDeptId, name: 'ECE', code: 'ECE', isActive: true });

    await runOfflineMigration({
      dataDir: fixtureDir,
      dryRun: false,
      batchSize: 2,
      targetAdapter: target,
      checkpointPath: cpPath,
    });

    assert.equal(target.count('departments'), 2);
    assert.equal(target.count('academic_records'), 5);

    const rb = await rollbackMigration(target, cpPath);
    assert.ok(rb.totalDeleted > 0);
    assert.equal(target.count('academic_records'), 0);
    assert.equal(target.count('students'), 0);
    assert.equal(target.count('users'), 0);
    assert.equal(target.count('departments'), 1);
    assert.ok(target.db.get('departments')?.has(preExistingDeptId), 'Pre-existing target record preserved');

    const cpAfter = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
    assert.equal(cpAfter.status, 'ROLLED_BACK');
  });

  await store.teardown();

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.`);
  if (failed.length > 0) {
    console.error(`FAILED: ${failed.map((c) => c.name).join('; ')}`);
    process.exit(1);
  }
  console.log('All Phase 9 migration tooling checks passed.');
  process.exit(0);
}

main().catch(async (err) => {
  console.error('\nPhase 9 suite error:', err);
  try {
    await store.teardown();
  } catch {
    /* ignore */
  }
  process.exit(1);
});
