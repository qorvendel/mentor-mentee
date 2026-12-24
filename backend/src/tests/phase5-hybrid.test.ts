/**
 * PHASE 5 — HYBRID MONGODB ADAPTER + DOMAIN PROJECTIONS
 * ============================================================================
 * Uses in-memory doubles for the canonical Mongoose models so the Mongo path is
 * exercised without a live Atlas/local server. It proves Mongo-primary reads,
 * union counts, Mongo-only aggregation, local fallback, one-id certificate
 * projections, metadata-only file rows and append-only reset history.
 *
 * Run: npm run test:phase5-hybrid
 */
import assert from 'assert';
import fs from 'node:fs';
import path from 'node:path';
import { Types } from 'mongoose';
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('phase5-hybrid');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;
process.env.NODE_ENV = 'development';

const checks: Array<{ name: string; ok: boolean }> = [];
function check(name: string, ok: boolean): void {
  checks.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
}

function key(value: any): string {
  if (value instanceof Types.ObjectId) return value.toString();
  return String(value);
}

function plain(value: any): any {
  if (value instanceof Types.ObjectId) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object' && typeof value.toObject === 'function') return plain(value.toObject());
  if (value && typeof value === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(value)) if (k !== '__v') out[k] = plain(v);
    return out;
  }
  return value;
}

function matches(row: any, filter: any): boolean {
  if (!filter || typeof filter !== 'object') return true;
  for (const [field, condition] of Object.entries(filter)) {
    const actual = field === '_id' ? key(row._id) : row[field];
    if (condition instanceof RegExp) {
      if (!condition.test(String(actual ?? ''))) return false;
    } else if (condition && typeof condition === 'object' && !Array.isArray(condition)) {
      const ops: any = condition;
      for (const [op, operand] of Object.entries(ops)) {
        if (op === '$in' && !(Array.isArray(operand) && operand.some((item: any) => key(item) === key(actual)))) return false;
        if (op === '$ne' && key(operand) === key(actual)) return false;
        if (op === '$exists' && Boolean(operand) !== (actual !== undefined)) return false;
      }
    } else if (key(condition) !== key(actual)) {
      return false;
    }
  }
  return true;
}

class FakeQuery {
  private rows: any[];
  private mode: 'many' | 'one' | 'update' | 'upsert';

  constructor(
    rows: any[],
    mode: 'many' | 'one' | 'update' | 'upsert',
    private model: FakeMongoModel,
    private filter: any = {},
    private update: any = {}
  ) {
    this.rows = rows;
    this.mode = mode;
  }

  select(): this { return this; }
  sort(spec: any): this {
    const entry = Object.entries(spec || {})[0];
    if (entry) {
      const [field, direction] = entry as [string, any];
      this.rows = [...this.rows].sort((a, b) =>
        String(a[field] ?? '').localeCompare(String(b[field] ?? '')) * (Number(direction) === -1 ? -1 : 1)
      );
    }
    return this;
  }
  skip(value: number): this { this.rows = this.rows.slice(Math.max(0, value)); return this; }
  limit(value: number): this { this.rows = this.rows.slice(0, Math.max(0, value)); return this; }
  lean(): this { return this; }

  then<T1 = any, T2 = never>(onfulfilled?: any, onrejected?: any): Promise<any> {
    return this.exec().then(onfulfilled, onrejected);
  }

  async exec(): Promise<any> {
    if (this.mode === 'many') return plain(this.rows);
    if (this.mode === 'one') return plain(this.rows[0] ?? null);
    const existing = this.rows[0] ?? null;
    if (existing && this.mode === 'update') {
      const changes = this.update.$set ?? Object.fromEntries(
        Object.entries(this.update).filter(([name]) => !name.startsWith('$'))
      );
      Object.assign(existing, plain(changes));
      return plain(existing);
    }
    if (this.mode === 'upsert') {
      const created = plain({
        _id: this.filter._id ?? new Types.ObjectId(),
        ...(this.update.$setOnInsert || {}),
        ...(this.update.$set || {}),
      });
      this.model.rows.push(created);
      return created;
    }
    return null;
  }
}

class FakeMongoModel {
  rows: any[] = [];
  modelName: string;
  schema: any;

  constructor(modelName: string) {
    this.modelName = modelName;
  }

  async create(input: any): Promise<any> {
    const doc = plain({ ...input, _id: input._id ?? new Types.ObjectId() });
    this.rows.push(doc);
    return { ...doc };
  }
  async insertMany(inputs: any[]): Promise<any[]> {
    return Promise.all(inputs.map((input) => this.create(input)));
  }
  find(filter: any = {}): FakeQuery {
    return new FakeQuery(this.rows.filter((row) => matches(row, filter)), 'many', this, filter);
  }
  findOne(filter: any = {}): FakeQuery {
    return new FakeQuery(this.rows.filter((row) => matches(row, filter)), 'one', this, filter);
  }
  findOneAndUpdate(filter: any, update: any, options: any = {}): FakeQuery {
    const found = this.rows.filter((row) => matches(row, filter));
    if (!found.length && options.upsert) {
      return new FakeQuery([], 'upsert', this, filter, update);
    }
    return new FakeQuery(found, 'update', this, filter, update);
  }
  deleteMany(filter: any): { then: (fn: any) => Promise<any> } {
    const keep = this.rows.filter((row) => !matches(row, filter));
    const removed = this.rows.length - keep.length;
    this.rows = keep;
    return { then: (fn: any) => Promise.resolve(fn({ deletedCount: removed })) };
  }
  async updateOne(filter: any, update: any): Promise<any> {
    const row = this.rows.find((item) => matches(item, filter));
    if (row) Object.assign(row, update.$set || update);
    return { modifiedCount: row ? 1 : 0 };
  }
  async updateMany(filter: any, update: any): Promise<any> {
    const rows = this.rows.filter((item) => matches(item, filter));
    rows.forEach((row) => Object.assign(row, update.$set || update));
    return { modifiedCount: rows.length };
  }
  async countDocuments(filter: any = {}): Promise<number> {
    return this.rows.filter((row) => matches(row, filter)).length;
  }
  async distinct(field: string, filter: any = {}): Promise<any[]> {
    return [...new Set(this.rows.filter((row) => matches(row, filter)).map((row) => row[field]))];
  }
  async aggregate(pipeline: any[]): Promise<any[]> {
    let rows = plain(this.rows);
    for (const stage of pipeline) {
      if (stage.$match) rows = rows.filter((row: any) => matches(row, stage.$match));
      if (stage.$group) {
        const grouped = new Map<string, any>();
        for (const row of rows) {
          const id = key(plain(row[stage.$group._id.replace(/^\$/, '')]));
          const bucket = grouped.get(id) || { _id: id };
          for (const [name, expression] of Object.entries(stage.$group)) {
            if (name === '_id') continue;
            if ((expression as any)?.$sum === 1) bucket[name] = (bucket[name] || 0) + 1;
          }
          grouped.set(id, bucket);
        }
        rows = [...grouped.values()];
      }
    }
    return rows;
  }
}

async function run(): Promise<void> {
  console.log('================================================================');
  console.log('PHASE 5 — HYBRID ADAPTER / PROJECTIONS');
  console.log('================================================================\n');

  const hybrid = await import('../services/mongoHybrid.js');
  const { defineModel, Schema } = await import('../services/localModel.js') as any;
  const domain = await import('../services/mongoDomain.service.js');

  const localSchema = new Schema({
    title: { type: String, required: true },
    category: { type: String },
    status: { type: String },
  });
  const localModel = defineModel('Phase5HybridRow', localSchema);
  const fakeMain = new FakeMongoModel('MongoPhase5HybridRow');
  const Phase5HybridRow = hybrid.defineHybridModel<any>('Phase5HybridRow', localModel, fakeMain);

  const fakeCertificate = new FakeMongoModel('MongoCertificate');
  const fakeFile = new FakeMongoModel('MongoUploadedFile');
  const fakeHistory = new FakeMongoModel('MongoPasswordResetHistory');
  hybrid.setHybridMongoOverrides(new Map<string, any>([
    ['Phase5HybridRow', fakeMain],
    ['Certificate', fakeCertificate],
    ['UploadedFileMetadata', fakeFile],
    ['PasswordResetHistory', fakeHistory],
  ]));

  // ── Hybrid CRUD and Mongo-primary reads ───────────────────────────────────
  const created: any = await Phase5HybridRow.create({
    _id: '65b100000000000000000001',
    title: 'Local title',
    category: 'LOCAL',
    status: 'ACTIVE',
  });
  check('create writes local JSON and mirrors to Mongo',
    Boolean(created?._id) && fakeMain.rows.length === 1 &&
    Boolean(await localModel.findById('65b100000000000000000001')));

  fakeMain.rows[0].title = 'Mongo authoritative title';
  const found: any = await Phase5HybridRow.findById('65b100000000000000000001');
  check('Mongo wins on read when persistence is active',
    String(found?.title) === 'Mongo authoritative title');

  await Phase5HybridRow.findByIdAndUpdate('65b100000000000000000001', { $set: { category: 'UPDATED' } });
  check('updates are written through to Mongo',
    fakeMain.rows[0].category === 'UPDATED');


  // ── Union counts and Mongo-only aggregation ───────────────────────────────
  await localModel.create({ _id: '65b100000000000000000002', title: 'Local only', status: 'ACTIVE' });
  const unionCount = await Phase5HybridRow.countDocuments({});
  check('countDocuments counts the union, not each store twice', unionCount === 2);

  await fakeMain.create({ _id: '65b100000000000000000003', title: 'Mongo only', category: 'REMOTE', status: 'ACTIVE' });
  check('union count includes Mongo-only rows',
    (await Phase5HybridRow.countDocuments({})) === 3);

  const grouped = await Phase5HybridRow.aggregate([
    { $match: { status: 'ACTIVE' } },
    { $group: { _id: '$category', total: { $sum: 1 } } },
  ]);
  const totals = new Map(grouped.map((row: any) => [String(row._id), row.total]));
  check('aggregation reads Mongo only when active (no local double-count)',
    totals.get('UPDATED') === 1 && totals.get('REMOTE') === 1 && !totals.has('LOCAL'));

  hybrid.setHybridMongoOverrides(new Map<string, any>([
    ['Certificate', fakeCertificate],
    ['UploadedFileMetadata', fakeFile],
    ['PasswordResetHistory', fakeHistory],
  ]));
  const fallback: any = await Phase5HybridRow.findById('65b100000000000000000001');
  check('local JSON remains the fallback when the adapter has no Mongo pair',
    String(fallback?.title) === 'Local title');

  // ── Certificate + file metadata projections ───────────────────────────────
  const { UPLOADS_BASE } = await import('../config/storage.js');
  const storedFile = path.join(UPLOADS_BASE, 'documents', 'mongo-certificate.pdf');
  fs.mkdirSync(path.dirname(storedFile), { recursive: true });
  fs.writeFileSync(storedFile, 'phase-5-certificate-bytes');

  const progress = {
    _id: '65b200000000000000000001',
    studentId: '65b200000000000000000002',
    activityName: 'Mongo certificate',
    category: 'Achievement',
    organization: 'KSRCE',
    certificateUrl: '/uploads/documents/mongo-certificate.pdf',
    fileName: 'mongo-certificate.pdf',
    fileType: 'application/pdf',
    fileSize: 2048,
    registerNumber: 'P5CERT001',
    verificationStatus: 'PENDING',
  };
  await domain.syncProgressProjection(progress, '65b200000000000000000003');
  await domain.syncProgressProjection(progress, '65b200000000000000000003');

  check('one progress record maps to one certificate projection',
    fakeCertificate.rows.length === 1 &&
    key(fakeCertificate.rows[0]._id) === progress._id &&
    key(fakeCertificate.rows[0].student) === progress.studentId);
  check('file bytes are not copied into Mongo metadata',
    fakeFile.rows.length === 1 &&
    key(fakeFile.rows[0]._id) === progress._id &&
    fakeFile.rows[0].storageProvider === 'LOCAL' &&
    fakeFile.rows[0].storageKey === 'documents/mongo-certificate.pdf' &&
    !('bytes' in fakeFile.rows[0]) && !('data' in fakeFile.rows[0]));
  check('file metadata carries relationship fields',
    fakeFile.rows[0].metadata?.sourceModel === 'StudentProgress' &&
    key(fakeFile.rows[0].ownerId) === progress._id &&
    fakeFile.rows[0].metadata?.registerNumber === progress.registerNumber);

  await domain.removeCertificateProjection(progress);
  check('deleting a source certificate removes its Mongo projection and retires file metadata',
    fakeCertificate.rows.length === 0 && fakeFile.rows[0].status === 'DELETED');


  // ── Append-only password reset history ────────────────────────────────────
  await domain.appendPasswordResetHistory({
    requestId: '65b300000000000000000001',
    studentId: '65b300000000000000000002',
    studentName: 'Phase Five Student',
    registerNumber: 'p5rst001',
    action: 'COMPLETED',
    status: 'COMPLETED',
    requestedAt: new Date().toISOString(),
    actor: '65b300000000000000000003',
    actorRole: 'ADMIN',
    processedBy: '65b300000000000000000003',
    processedByName: 'Phase Five Admin',
    temporaryPasswordDelivered: true,
    forcePasswordChangeAtNextLogin: true,
  });
  const historyRow = fakeHistory.rows[0];
  check('reset history is append-only and never accepts a password',
    fakeHistory.rows.length === 1 &&
    historyRow.status === 'COMPLETED' &&
    historyRow.registerNumber === 'P5RST001' &&
    Boolean(historyRow.completedAt) &&
    !('passwordHash' in historyRow) && !('password' in historyRow) &&
    !('temporaryPassword' in historyRow));

  hybrid.setHybridMongoOverrides(null);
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
    console.log('All Phase 5 hybrid checks passed.');
    process.exit(0);
  })
  .catch(async (error) => {
    console.error('\nSuite error:', error);
    try { await store.teardown(); } catch { /* ignore */ }
    process.exit(1);
  });
