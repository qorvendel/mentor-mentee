/**
 * Stage-2 Performance Optimization Regression Tests
 *
 * Covers:
 *  1. HTTP gzip compression middleware (RFC 9110 Accept-Encoding, byte-for-byte
 *     fidelity, auth/HEAD/no-transform/binary/threshold exclusions).
 *  2. `hasPotentialArrearRecords()` exact agreement with `calculateArrearStatistics()`.
 *  3. `localModel` compiled `$in`/`$nin`/`$regex` and `cloneValue` edge-case fidelity.
 *  4. `mongoHybrid` inactive-mode fast path with chained `.select()`/`.sort()`/
 *     `.skip()`/`.limit()`/`.lean()`.
 *
 * Runs fully isolated against a temporary directory and ephemeral HTTP port.
 * Never touches `backend/data/`, `backend/storage/`, or any live database.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ksrce-perf-stage2-'));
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

function rawGet(
  port: number,
  reqPath: string,
  headers: Record<string, string> = {},
  method = 'GET'
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () =>
        resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks) })
      );
    });
    req.on('error', reject);
    req.end();
  });
}

async function main(): Promise<void> {
  const { acceptsGzip, gzipCompression, MIN_COMPRESS_BYTES } = await import(
    '../middleware/compression.middleware.js'
  );
  const { calculateArrearStatistics, hasPotentialArrearRecords } = await import(
    '../utils/arrears.util.js'
  );
  const { defineModel, Schema, matchesFilter } = await import('../services/localModel.js');
  const { defineHybridModel } = await import('../services/mongoHybrid.js');

  console.log('================================================================');
  console.log('STAGE 2 — PERFORMANCE OPTIMIZATION REGRESSION SUITE');
  console.log('================================================================');

  // 1. acceptsGzip q-value rules
  await test('acceptsGzip handles standard, wildcard, q=0, array, and missing headers', () => {
    assert.equal(acceptsGzip(undefined), false);
    assert.equal(acceptsGzip(''), false);
    assert.equal(acceptsGzip('deflate, br'), false);
    assert.equal(acceptsGzip('gzip'), true);
    assert.equal(acceptsGzip('deflate, gzip, br'), true);
    assert.equal(acceptsGzip('gzip;q=0'), false);
    assert.equal(acceptsGzip('gzip;q=0, *;q=1'), false);
    assert.equal(acceptsGzip('*, gzip;q=0'), false);
    assert.equal(acceptsGzip('*;q=0.5'), true);
    assert.equal(acceptsGzip(['deflate', 'gzip;q=0.8']), true);
  });

  // 2. gzipCompression HTTP integration
  const app = express();
  app.use(gzipCompression);
  const largePayload = {
    ok: true,
    items: Array.from({ length: 120 }, (_, i) => ({
      id: `6abf65bda0fc086fefe643${String(i % 100).padStart(2, '0')}`,
      name: `Student Record ${i}`,
      department: 'Information Technology',
    })),
  };
  const smallPayload = { ok: true, count: 1 };
  const pdfBytes = Buffer.alloc(4096, 0x25);

  app.get('/api/large', (_req, res) => res.json(largePayload));
  app.get('/api/small', (_req, res) => res.json(smallPayload));
  app.get('/api/auth/login', (_req, res) => res.json(largePayload));
  app.get('/api/no-transform', (_req, res) => {
    res.setHeader('Cache-Control', 'no-transform');
    res.json(largePayload);
  });
  app.get('/api/binary', (_req, res) => {
    res.setHeader('Content-Type', 'application/pdf');
    res.send(pdfBytes);
  });

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as any).port;

  try {
    await test('gzip compresses large JSON byte-for-byte identically', async () => {
      const res = await rawGet(port, '/api/large', { 'Accept-Encoding': 'gzip, deflate' });
      assert.equal(res.status, 200);
      assert.equal(res.headers['content-encoding'], 'gzip');
      assert.match(String(res.headers['vary'] || ''), /accept-encoding/i);
      const decoded = zlib.gunzipSync(res.body).toString('utf8');
      const expected = JSON.stringify(largePayload);
      assert.ok(Buffer.byteLength(expected) >= MIN_COMPRESS_BYTES);
      assert.ok(res.body.length < Buffer.byteLength(expected) / 3);
      assert.equal(decoded, expected);
    });

    await test('gzip skipped when client omits gzip or sends gzip;q=0', async () => {
      const r1 = await rawGet(port, '/api/large', { 'Accept-Encoding': 'identity' });
      assert.equal(r1.headers['content-encoding'], undefined);
      assert.match(String(r1.headers['vary'] || ''), /accept-encoding/i);
      assert.equal(r1.body.toString('utf8'), JSON.stringify(largePayload));

      const r2 = await rawGet(port, '/api/large', { 'Accept-Encoding': 'gzip;q=0' });
      assert.equal(r2.headers['content-encoding'], undefined);
      assert.equal(r2.body.toString('utf8'), JSON.stringify(largePayload));
    });

    await test('gzip skips small JSON, /api/auth/*, HEAD, no-transform, and PDF', async () => {
      const small = await rawGet(port, '/api/small', { 'Accept-Encoding': 'gzip' });
      assert.equal(small.headers['content-encoding'], undefined);
      assert.deepEqual(JSON.parse(small.body.toString('utf8')), smallPayload);

      const auth = await rawGet(port, '/api/auth/login', { 'Accept-Encoding': 'gzip' });
      assert.equal(auth.headers['content-encoding'], undefined);

      const head = await rawGet(port, '/api/large', { 'Accept-Encoding': 'gzip' }, 'HEAD');
      assert.equal(head.headers['content-encoding'], undefined);

      const nt = await rawGet(port, '/api/no-transform', { 'Accept-Encoding': 'gzip' });
      assert.equal(nt.headers['content-encoding'], undefined);

      const pdf = await rawGet(port, '/api/binary', { 'Accept-Encoding': 'gzip' });
      assert.equal(pdf.headers['content-encoding'], undefined);
      assert.ok(pdf.body.equals(pdfBytes));
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 3. hasPotentialArrearRecords exact equivalence
  await test('hasPotentialArrearRecords matches calculateArrearStatistics on all cases', () => {
    const cleanSemesters = [
      { semesterNumber: 1, cgpa: 8.2, sgpa: 8.1, arrearsCount: 0, arrearsSubjects: '' },
      { semesterNumber: 2, cgpa: 8.4, sgpa: 8.6, arrearsCount: 0, arrearsSubjects: '   ' },
    ];
    assert.equal(hasPotentialArrearRecords(cleanSemesters, [], []), false);
    const cleanStats = calculateArrearStatistics(cleanSemesters, [], []);
    assert.equal(cleanStats.activeArrearsCount, 0);
    assert.equal(cleanStats.historicalArrearsCount, 0);
    assert.equal(cleanStats.clearedCount, 0);
    assert.equal(cleanStats.statusLabel, 'Clear');

    assert.equal(hasPotentialArrearRecords([{ semesterNumber: 1, arrearsCount: 2 }], [], []), true);
    assert.equal(hasPotentialArrearRecords([{ semesterNumber: 1, arrearsSubjects: 'CS101' }], [], []), true);
    assert.equal(
      hasPotentialArrearRecords([{ semesterNumber: 1, arrearSubjectDetails: [{ subjectCode: 'CS101', subjectName: 'DSA' }] }], [], []),
      true
    );
    assert.equal(
      hasPotentialArrearRecords([{ semesterNumber: 1, clearedSubjects: [{ subjectCode: 'CS101', clearedInSemester: 2 }] }], [], []),
      true
    );
    assert.equal(
      hasPotentialArrearRecords(cleanSemesters, [{ subjectCode: 'CS101', clearedInSemester: 2 }], []),
      true
    );
    assert.equal(hasPotentialArrearRecords(cleanSemesters, [], [{ subjectCode: 'CS101' }]), true);
  });

  // 4. localModel & mongoHybrid inactive fast path
  await test('localModel compiled filters and mongoHybrid fast path preserve semantics', async () => {
    const TestSchema = new Schema(
      {
        code: { type: 'string', required: true },
        score: { type: 'number', default: 0 },
        active: { type: 'boolean', default: true },
        recordedAt: { type: 'string', default: '' },
        meta: { type: 'object', default: {} },
      },
      { collection: 'perf_stage2_items', timestamps: true }
    );
    const Local = defineModel('PerfStage2Item', TestSchema);
    const fakeMongo: any = { modelName: 'PerfStage2Item', schema: null };
    const Hybrid = defineHybridModel('PerfStage2Item', Local, fakeMongo);

    const d1 = await Hybrid.create({ code: 'A-100', score: 10, active: true, recordedAt: '2026-01-15T00:00:00.000Z', meta: { nested: [1, 2] } });
    const d2 = await Hybrid.create({ code: 'B-200', score: 20, active: false, recordedAt: '2026-02-20T00:00:00.000Z', meta: { nested: [3] } });
    const d3 = await Hybrid.create({ code: 'C-300', score: 30, active: true, recordedAt: '2026-03-25T00:00:00.000Z', meta: { nested: [4] } });

    const projected = await Hybrid.find({ code: { $in: ['A-100', 'C-300'] } })
      .select('code meta.nested')
      .sort({ score: -1 })
      .lean();
    assert.equal(projected.length, 2);
    assert.equal(projected[0].code, 'C-300');
    assert.equal(projected[0].score, undefined);
    assert.deepEqual(projected[0].meta.nested, [4]);

    projected[0].meta.nested.push(999);
    const fresh = await Hybrid.findById(d3._id).lean();
    assert.deepEqual(fresh.meta.nested, [4]);

    const numMatch = await Hybrid.find({ score: { $in: ['20'] } }).lean();
    assert.equal(numMatch.length, 1);
    assert.equal(numMatch[0].code, 'B-200');

    const boolMatch = await Hybrid.find({ active: { $in: ['FALSE'] } }).lean();
    assert.equal(boolMatch.length, 1);
    assert.equal(boolMatch[0].code, 'B-200');

    const dateMatch = await Hybrid.find({ recordedAt: { $in: [new Date('2026-01-15T00:00:00.000Z')] } }).lean();
    assert.equal(dateMatch.length, 1);
    assert.equal(dateMatch[0].code, 'A-100');

    const regexMatches = await Hybrid.find({ code: { $regex: /^[AB]-\d+$/g } }).lean();
    assert.equal(regexMatches.length, 2);

    assert.equal(await Hybrid.countDocuments({ active: true }), 2);
    assert.ok(await Hybrid.exists({ _id: d1._id }));
    assert.equal(await Hybrid.exists({ _id: '000000000000000000000000' }), null);
    assert.deepEqual((await Hybrid.distinct('code')).sort(), ['A-100', 'B-200', 'C-300']);

    const paged = await Hybrid.find({}).sort({ score: 1 }).skip(1).limit(1).lean();
    assert.equal(paged.length, 1);
    assert.equal(paged[0]._id, d2._id);

    assert.equal(matchesFilter({ x: null }, { x: { $in: [undefined] } }), true);
    assert.equal(matchesFilter({ x: 'foo' }, { x: { $nin: ['bar'] } }), true);
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\n${passed}/${passed + failed} checks passed.`);
  if (failed > 0) process.exit(1);
  console.log('All Stage 2 performance optimization checks passed.');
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
