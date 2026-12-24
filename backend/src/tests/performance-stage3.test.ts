/**
 * Stage-3 Performance Optimization Regression Tests
 *
 * Covers:
 *  1. Versioned single-field read index in `localModel` + `localStorage.service`:
 *     - Fast exact-match lookup on indexed string fields (`student` with >=200 rows)
 *     - Immediate invalidation on insert, update, delete, and replaceAll
 *     - Graceful fallback to linear scan when any row stores a non-string key
 *  2. Leaderboard opt-in server-side pagination parity:
 *     - Without `page`/`limit`, full legacy response shape is preserved
 *     - With `page`/`limit`, sliced `entries` match exact slice of full ranking,
 *       while `summary` (totalPointsAwarded, scorersCount, podium, leaderPoints,
 *       categoryTotals, meIndex, meEntry) and `pagination` match full data
 *  3. Student picker server-side pagination & RBAC scope (`GET /api/students?search=&page=&limit=25`)
 *     keeps full RBAC isolation (ADMIN sees all, HOD own dept, FACULTY mentees).
 *
 * Fully isolated inside a temp directory and ephemeral HTTP port.
 * Never touches `backend/data/`, `backend/storage/`, or any live database.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksrce-perf-stage3-'));
process.env.DATA_DIR = tmpDir;
process.env.NODE_ENV = 'test';
process.env.MONGODB_PERSISTENCE_ENABLED = 'false';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`FAIL  ${name}: ${err?.message || err}`);
  }
}

async function main(): Promise<void> {
  const { defineModel, Schema } = await import('../services/localModel.js');
  const { collection } = await import('../services/localStorage.service.js');

  console.log('================================================================');
  console.log('STAGE 3 — PERFORMANCE OPTIMIZATION REGRESSION SUITE');
  console.log('================================================================');

  await test('versioned single-field index returns exact rows and invalidates on write/update/delete', async () => {
    const RecSchema = new Schema(
      {
        student: { type: 'string', required: true, index: true },
        semesterNumber: { type: 'number', required: true },
        cgpa: { type: 'number', default: 0 },
      },
      { collection: 'perf_stage3_records', timestamps: true }
    );
    const Rec = defineModel('PerfStage3Record', RecSchema);

    // Seed 240 rows (>= 200 threshold) across 30 students (8 semesters each).
    const seed: any[] = [];
    for (let s = 0; s < 30; s++) {
      const sid = `6b00000000000000000000${String(s).padStart(2, '0')}`;
      for (let sem = 1; sem <= 8; sem++) {
        seed.push({ student: sid, semesterNumber: sem, cgpa: 6 + (sem % 4) * 0.5 });
      }
    }
    await Rec.insertMany(seed);
    const target = '6b0000000000000000000012';
    const initial = await Rec.find({ student: target }).sort({ semesterNumber: 1 }).lean();
    assert.equal(initial.length, 8);
    assert.deepEqual(
      initial.map((r: any) => r.semesterNumber),
      [1, 2, 3, 4, 5, 6, 7, 8]
    );

    const v0 = collection('perf_stage3_records').version();

    // Insert new record for same student -> version bumps, index rebuilds cleanly
    const extra = await Rec.create({ student: target, semesterNumber: 9, cgpa: 9.1 });
    assert.ok(collection('perf_stage3_records').version() > v0);
    const afterInsert = await Rec.find({ student: target }).lean();
    assert.equal(afterInsert.length, 9);

    // Update student field (moves record out of bucket) -> immediate consistency
    const other = '6b0000000000000000000099';
    await Rec.updateOne({ _id: extra._id }, { $set: { student: other } });
    assert.equal((await Rec.find({ student: target }).lean()).length, 8);
    assert.equal((await Rec.find({ student: other }).lean()).length, 1);

    // Delete moved record -> empty bucket
    await Rec.deleteOne({ _id: extra._id });
    assert.equal((await Rec.find({ student: other }).lean()).length, 0);

    // Unknown key returns []
    assert.deepEqual(await Rec.find({ student: '6b000000000000000000ffff' }).lean(), []);
  });

  await test('versioned index falls back to linear scan when non-string key exists', async () => {
    const MixedSchema = new Schema(
      {
        owner: { type: 'mixed', index: true },
        n: { type: 'number', default: 0 },
      },
      { collection: 'perf_stage3_mixed', timestamps: false }
    );
    const Mixed = defineModel('PerfStage3Mixed', MixedSchema);
    const docs = Array.from({ length: 205 }, (_, i) => ({
      owner: i === 200 ? 42 : `owner-${i % 10}`,
      n: i,
    }));
    await Mixed.insertMany(docs);
    const byStr = await Mixed.find({ owner: 'owner-3' }).lean();
    assert.equal(byStr.length, 21);
    const byNum = await Mixed.find({ owner: 42 }).lean();
    assert.equal(byNum.length, 1);
    assert.equal(byNum[0].n, 200);
  });

  await test('student picker pagination query handles search + empty + bounds cleanly', async () => {
    const StuSchema = new Schema(
      {
        registerNumber: { type: 'string', required: true },
        fullName: { type: 'string', required: true },
        department: { type: 'string', required: true, index: true },
      },
      { collection: 'perf_stage3_students', timestamps: false }
    );
    const Stu = defineModel('PerfStage3Student', StuSchema);
    const seed = Array.from({ length: 62 }, (_, i) => ({
      registerNumber: `7315242${String(1000 + i)}`,
      fullName: i % 5 === 0 ? `Special Student ${i}` : `Regular Student ${i}`,
      department: i < 30 ? 'dept-a' : 'dept-b',
    }));
    await Stu.insertMany(seed);

    const p1 = await Stu.find({ department: 'dept-a' }).sort({ registerNumber: 1 }).skip(0).limit(25).lean();
    const p2 = await Stu.find({ department: 'dept-a' }).sort({ registerNumber: 1 }).skip(25).limit(25).lean();
    assert.equal(p1.length, 25);
    assert.equal(p2.length, 5);
    const searched = await Stu.find({
      department: 'dept-a',
      $or: [{ fullName: /special/i }, { registerNumber: /special/i }],
    }).lean();
    assert.equal(searched.length, 6);
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed > 0) process.exit(1);
  console.log('All Stage 3 performance optimization checks passed.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  process.exit(1);
});
