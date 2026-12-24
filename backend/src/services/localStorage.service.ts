/**
 * ============================================================================
 * TEMPORARY LOCAL FILE STORAGE
 * ============================================================================
 * Replace with a persistent database/storage implementation before production
 * deployment.
 *
 * This is the ONE shared, low-level persistence layer for the whole backend.
 * Nothing else in `src/` opens, reads or writes a data file directly: every
 * controller, service and script reaches stored data through the exports below,
 * which is what keeps a single writer per file and a single definition of "what
 * a record looks like on disk".
 *
 * It replaces MongoDB + Mongoose for development. Layout:
 *
 *     backend/data/<collection>.json      structured records, one array per file
 *     backend/storage/uploads/...         uploaded file BYTES (never base64'd
 *                                         into JSON -- see config/storage.ts)
 *
 * ── Why the data directory is anchored on the module, not the cwd ────────────
 * `npm --prefix backend run dev` runs with cwd=`backend`, `node backend/dist/
 * index.js` runs with cwd=the repository root, and a bare `npx tsx backend/src/
 * index.ts` runs from anywhere. Deriving the directory from `process.cwd()`
 * would silently split the dataset in two, so the root is resolved from this
 * file's own location, exactly as `config/storage.ts` does for uploads.
 *
 * ── Durability ───────────────────────────────────────────────────────────────
 * Every mutation is written through to disk before the call resolves, so data
 * survives a process restart, a backend reload and an ordinary development
 * session. Writes are atomic (temp file + rename) and serialised per collection,
 * so an interrupted write can never leave a half-written JSON array behind.
 *
 * ── Deliberately NOT production grade ────────────────────────────────────────
 * The whole dataset is held in memory and rewritten on change. That is fine for
 * a development dataset and wrong for production: there is no concurrency
 * control across processes, no indexing, and a host with an ephemeral disk (any
 * free-tier container, Render included) loses everything on redeploy.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

/**
 * Runtime health of the JSON store. `/api/health` uses this instead of trusting
 * the one-off writability probe performed at boot: a disk that later becomes
 * read-only or full must make the service unhealthy, not just write 500s.
 */
export interface StorageHealth {
  healthy: boolean;
  dataDir: string;
  issues: string[];
  lastWriteErrorAt?: string;
  /** Which process currently owns the single-writer lock (never a secret). */
  writer?: {
    held: boolean;
    instanceId?: string;
    heartbeatAt?: string;
  };
}

interface LastWriteError {
  at: string;
  message: string;
}

let lastWriteError: LastWriteError | null = null;

/**
 * Online-backup barrier. When a backup holds this, every write scheduled after
 * the barrier is taken waits until the snapshot is complete.
 */
interface WriteBarrier {
  promise: Promise<void>;
  release: () => void;
}
let writeBarrier: WriteBarrier | null = null;

// ---------------------------------------------------------------------------
// Data directory resolution
// ---------------------------------------------------------------------------

/** Absolute path of the backend package, derived from this module's location. */
const BACKEND_DIR = (() => {
  try {
    if (typeof __dirname === 'string' && __dirname.length > 0) {
      // src/services/ and dist/services/ both sit two levels below the package root.
      return path.resolve(__dirname, '..', '..');
    }
  } catch {
    // Fall through to the cwd-relative anchor.
  }
  return null;
})();

/**
 * Absolute directory that holds the JSON collections.
 *
 * `DATA_DIR` overrides the default, which is how tests point at a throwaway
 * directory. On Render Free neither the project directory nor a stale
 * stale persistent-disk value is writable, so an unusable explicit value falls
 * back to a subdirectory of `process.env.TMPDIR` (or `/tmp`). Existing JSON files are
 * never moved or deleted to make that decision.
 *
 * Resolved LAZILY, on first use, and re-resolved if `DATA_DIR` changes. It used to
 * be an eagerly-evaluated `const`, which made the directory depend on module
 * import order: importing `services/localId.ts` (which re-exports the id helpers
 * from this file) before calling the test helper silently pinned the whole suite
 * to the real `backend/data/`, so a "sandboxed" run wrote live records. Anything
 * that reaches this module -- even transitively -- can now arrive first.
 */
let resolvedDataDir: string | undefined;
let resolvedFrom: string | undefined;

function uniqueDirs(entries: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (!entry || String(entry).trim() === '') continue;
    const abs = path.resolve(entry);
    const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(abs);
  }
  return out;
}

/** Writable temporary roots, in priority order, with an OS-agnostic last resort. */
function temporaryDataDirs(): string[] {
  const configured = String(process.env.TMPDIR || '').trim();
  return uniqueDirs([
    configured ? path.join(path.resolve(configured), 'ksrce-mentor-data') : null,
    process.platform === 'win32' ? null : path.join('/tmp', 'ksrce-mentor-data'),
    path.join(os.tmpdir(), 'ksrce-mentor-data'),
  ]);
}

/** Create a directory (if absent) and prove it accepts a private probe file. */
function ensureWritableDir(dir: string): boolean {
  let probe = '';
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    probe = path.join(dir, `.write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok', { mode: 0o600 });
    fs.unlinkSync(probe);
    return true;
  } catch {
    try {
      if (probe) fs.unlinkSync(probe);
    } catch {
      // The original failure is the useful one; ignore cleanup errors.
    }
    return false;
  }
}

export function dataDir(): string {
  const explicit = process.env.DATA_DIR;
  if (resolvedDataDir !== undefined && resolvedFrom === explicit) return resolvedDataDir;

  const candidates = uniqueDirs(
    explicit
      ? // An explicit operator choice never silently falls back to another
        // project directory; only to the writable temporary location.
        [path.resolve(explicit), ...temporaryDataDirs()]
      : [
          BACKEND_DIR ? path.join(BACKEND_DIR, 'data') : null,
          path.join(process.cwd(), 'data'),
          ...temporaryDataDirs(),
        ]
  );

  let chosen = candidates[candidates.length - 1];
  for (const dir of candidates) {
    if (ensureWritableDir(dir)) {
      chosen = dir;
      break;
    }
  }

  if (explicit && chosen !== path.resolve(explicit)) {
    console.warn(
      `[localStorage] DATA_DIR "${path.resolve(explicit)}" is not writable; using "${chosen}" instead. ` +
        'Existing JSON files were not moved or deleted.'
    );
  }

  // A cached collection still holds parsed records read from the previous
  // directory, so drop them rather than mixing two stores in one process.
  if (resolvedDataDir !== undefined && resolvedDataDir !== chosen) {
    collections.clear();
  }

  resolvedFrom = explicit;
  resolvedDataDir = chosen;
  return chosen;
}

/**
 * Reject anything that could escape DATA_DIR.
 *
 * Collection names are developer-authored constants, never request input, but
 * they are still concatenated into a filesystem path, so the shape is validated
 * once here rather than trusted at each of the ~30 call sites.
 */
function assertSafeCollectionName(collection: string): string {
  if (typeof collection !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(collection)) {
    throw new Error(`[localStorage] Refusing unsafe collection name: ${JSON.stringify(collection)}`);
  }
  return collection;
}

export function collectionFile(collection: string): string {
  const safe = assertSafeCollectionName(collection);
  const dir = dataDir();
  const file = path.resolve(dir, `${safe}.json`);
  if (file !== path.join(dir, `${safe}.json`)) {
    throw new Error(`[localStorage] Collection "${safe}" resolves outside the data directory.`);
  }
  return file;
}

// ---------------------------------------------------------------------------
// Identifier generation
// ---------------------------------------------------------------------------

/**
 * A 12-byte ObjectId-compatible identifier, rendered as 24 lowercase hex chars:
 * 4-byte Unix seconds | 5-byte per-process random | 3-byte incrementing counter.
 *
 * The layout is deliberately identical to MongoDB's ObjectId so that the existing
 * API contract is unchanged -- ids stay 24 hex characters, still sort by creation
 * time, and every `isValid()` check and regex in the frontend keeps working. It
 * is a plain string everywhere, so nothing depends on an ObjectId *class*; and it
 * is derived from a monotonic counter plus the wall clock, so ids are never
 * re-randomised by a restart the way `Math.random()` alone would be.
 */
const OID_RANDOM = crypto.randomBytes(5);
let oidCounter = crypto.randomBytes(3).readUIntBE(0, 3);

export function newLocalId(): string {
  const buf = Buffer.alloc(12);
  buf.writeUInt32BE(Math.floor(Date.now() / 1000) >>> 0, 0);
  OID_RANDOM.copy(buf, 4);
  oidCounter = (oidCounter + 1) % 0xffffff;
  buf.writeUIntBE(oidCounter, 9, 3);
  return buf.toString('hex');
}

/**
 * True when `value` is a well-formed local id.
 *
 * Strictly 24 hex characters. This replaces `mongoose.Types.ObjectId.isValid`,
 * which additionally accepted 12-character strings and bare integers; the strict
 * shape is what every call site here actually relies on (a 24-hex id, or an
 * employee/register code that must fall through to the non-id lookup).
 */
export function isValidLocalId(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  return /^[0-9a-fA-F]{24}$/.test(value);
}

/**
 * Coerce a caller-supplied value into a local id string, or throw.
 *
 * Replaces `new mongoose.Types.ObjectId(x)`. Only accepts a value that is
 * already a valid id, so a business code such as `KSRCEFAC001` can never be
 * silently turned into a fabricated record reference.
 */
export function toLocalId(value: unknown): string {
  const asString = value instanceof Object && (value as any)?._id ? String((value as any)._id) : String(value);
  if (!isValidLocalId(asString)) {
    throw new Error(`"${asString}" is not a valid local record identifier.`);
  }
  return asString.toLowerCase();
}

/** Loose variant: returns null instead of throwing, for "is this an id?" probes. */
export function toLocalIdOrNull(value: unknown): string | null {
  const asString = value instanceof Object && (value as any)?._id ? String((value as any)._id) : String(value);
  return isValidLocalId(asString) ? asString.toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// Record shape
// ---------------------------------------------------------------------------

export type LocalRecord = Record<string, any>;

export interface LocalWriteResult {
  matchedCount: number;
  modifiedCount: number;
}

/**
 * A single collection: an array of records held in memory and mirrored to one
 * JSON file. Instances are cached per name so a collection is only ever read
 * from disk once per process, and every caller shares the same in-flight write
 * queue.
 */
export class LocalCollection {
  readonly name: string;
  readonly file: string;

  private records: LocalRecord[] | null = null;
  private loadError: Error | null = null;
  /** Monotonic counter bumped on every in-memory mutation so derived indexes never go stale. */
  private mutationVersion = 0;

  /**
   * Serialises mutations. Without this two interleaved read-modify-write cycles
   * (e.g. `Promise.all` of ten `create` calls) would each start from the same
   * snapshot and the loser's record would vanish from the file.
   */
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(name: string) {
    this.name = name;
    this.file = collectionFile(name);
  }

  /** Read the file once. A missing file is an empty collection, not an error. */
  private ensureLoaded(): LocalRecord[] {
    if (this.records !== null) return this.records;
    if (this.loadError) throw this.loadError;

    let parsed: unknown = [];
    try {
      const raw = fs.readFileSync(this.file, 'utf8');
      if (raw.trim().length > 0) {
        parsed = JSON.parse(raw);
      }
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        // A corrupt file must be loud and must not be silently overwritten: the
        // data in it is the only copy.
        this.loadError = new Error(
          `[localStorage] "${this.name}" could not be read (${err?.message}). ` +
            'Refusing to continue so the file is not overwritten. Repair or move it aside.'
        );
        throw this.loadError;
      }
    }

    if (!Array.isArray(parsed)) {
      this.loadError = new Error(
        `[localStorage] "${this.name}" does not contain a JSON array and cannot be used.`
      );
      throw this.loadError;
    }

    this.records = parsed.map((doc: any) => normaliseStoredRecord(doc, this.name));
    return this.records;
  }

  /**
   * Atomic write: serialise to a sibling temp file, then rename over the target.
   * `rename` is atomic on every filesystem this project targets, so a reader (or
   * a crash) never observes a truncated array.
   */
  private flush(): void {
    const records = this.records ?? [];
    const tmp = `${this.file}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const payload = JSON.stringify(records, null, 2);
    let fd: number | undefined;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
      // fsync the temp file before rename: rename alone survives a process
      // restart, but not necessarily a host crash or sudden power loss.
      fd = fs.openSync(tmp, 'wx', 0o600);
      fs.writeSync(fd, payload);
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = undefined;
      fs.renameSync(tmp, this.file);

      // Best-effort directory fsync where the platform supports it. Windows and
      // some filesystems reject fsync on directory handles; that is not a data
      // error, so it must not turn a successful write into a 500.
      try {
        const dirFd = fs.openSync(path.dirname(this.file), 'r');
        try {
          fs.fsyncSync(dirFd);
        } finally {
          fs.closeSync(dirFd);
        }
      } catch (dirErr: any) {
        if (!['EINVAL', 'EPERM', 'ENOTSUP', 'EISDIR'].includes(dirErr?.code)) throw dirErr;
      }
      lastWriteError = null;
    } catch (err: any) {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch {
          /* best effort */
        }
      }
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        /* best effort */
      }
      lastWriteError = { at: new Date().toISOString(), message: err?.message || String(err) };
      throw new Error(`[localStorage] failed to persist "${this.name}": ${err?.message}`);
    }
  }

  /** Wait for this collection's queued mutations to finish (graceful shutdown). */
  drain(): Promise<void> {
    return this.writeQueue.then(() => undefined);
  }

  /** Report a cached corruption/load failure without rethrowing it. */
  loadIssue(): string | null {
    return this.loadError ? this.loadError.message : null;
  }

  /** Run `mutator` against the live array, then persist it, in exclusive order. */
  private mutate<T>(mutator: (records: LocalRecord[]) => T): Promise<T> {
    // Capture the barrier at scheduling time. Writes already queued before an
    // online backup starts must be allowed to drain; writes scheduled after it
    // must wait so the snapshot is consistent across collections.
    const barrier = writeBarrier?.promise ?? null;
    const run = async (): Promise<T> => {
      if (barrier) await barrier;
      const records = this.ensureLoaded();
      const result = mutator(records);
      this.mutationVersion += 1;
      this.flush();
      return result;
    };
    const next = this.writeQueue.then(run, run);
    // Keep the queue alive even when a mutation rejects.
    this.writeQueue = next.catch(() => undefined);
    return next;
  }

  // -- read ------------------------------------------------------------------

  /** Every record, as a defensive copy so a caller cannot corrupt the cache. */
  all(): Promise<LocalRecord[]> {
    return Promise.resolve(this.ensureLoaded().map(cloneRecord));
  }

  /**
   * The live, in-memory records WITHOUT a defensive copy.
   *
   * Internal use only, by the model/query layer (`localModel.ts`). A `find`,
   * `countDocuments`, `exists` or populate resolves against this so it does not
   * deep-clone an entire collection (via `JSON.parse(JSON.stringify())` per
   * record) just to filter or count it. Every record that actually leaves the
   * query layer is still cloned in `materialise()` / `applyPopulate()`, so no
   * external caller ever receives -- or can corrupt -- a live reference.
   *
   * The returned array and its records are strictly read-only and must not be
   * retained past a synchronous caller: the write queue mutates them in place.
   * Reading them synchronously inside one filter/count pass is safe because
   * JavaScript never interleaves a write in the middle of that pass.
   */
  snapshot(): LocalRecord[] {
    return this.ensureLoaded();
  }

  /** Monotonic mutation version for invalidating derived read-only indexes. */
  version(): number {
    return this.mutationVersion;
  }

  byId(id: string): Promise<LocalRecord | null> {
    const target = String(id);
    const found = this.ensureLoaded().find((r) => String(r._id) === target);
    return Promise.resolve(found ? cloneRecord(found) : null);
  }

  count(): Promise<number> {
    return Promise.resolve(this.ensureLoaded().length);
  }

  // -- write -----------------------------------------------------------------

  /** Insert one record, assigning `_id` and `createdAt`/`updatedAt` stamps. */
  insert(input: LocalRecord, options: { createdAtField?: string; updatedAtField?: string } = {}): Promise<LocalRecord> {
    return this.mutate((records) => {
      const record = normaliseNewRecord(input);
      records.push(record);
      return cloneRecord(record);
    });
  }

  /** Insert many records in one atomic file write. */
  insertMany(inputs: LocalRecord[]): Promise<LocalRecord[]> {
    return this.mutate((records) => {
      const created = inputs.map((input) => {
        const record = normaliseNewRecord(input);
        records.push(record);
        return cloneRecord(record);
      });
      return created;
    });
  }

  /** Apply a mutation to every record matching `predicate`. */
  updateMatching(
    predicate: (record: LocalRecord) => boolean,
    apply: (record: LocalRecord) => LocalRecord | void
  ): Promise<LocalWriteResult> {
    return this.mutate((records) => {
      let matchedCount = 0;
      let modifiedCount = 0;
      for (const record of records) {
        if (!predicate(record)) continue;
        matchedCount++;
        const before = JSON.stringify(record);
        const returned = apply(record);
        if (returned) Object.assign(record, returned);
        if (JSON.stringify(record) !== before) modifiedCount++;
      }
      return { matchedCount, modifiedCount };
    });
  }

  /** Remove every record matching `predicate`. */
  deleteMatching(predicate: (record: LocalRecord) => boolean): Promise<number> {
    return this.mutate((records) => {
      const kept: LocalRecord[] = [];
      let removed = 0;
      for (const record of records) {
        if (predicate(record)) removed++;
        else kept.push(record);
      }
      records.length = 0;
      records.push(...kept);
      return removed;
    });
  }

  /** Drop every record (used by the demo-data cleaner only). */
  truncate(): Promise<number> {
    return this.mutate((records) => {
      const removed = records.length;
      records.length = 0;
      return removed;
    });
  }

  /** Overwrite one record wholesale, preserving its `_id`. */
  replaceById(id: string, record: LocalRecord): Promise<void> {
    return this.mutate((records) => {
      const index = records.findIndex((existing) => String(existing._id) === String(id));
      if (index === -1) throw new Error(`[localStorage] Cannot replace "${this.name}" ${id}: it does not exist.`);
      const next = record as LocalRecord;
      next._id = String(id);
      records[index] = next;
    });
  }

  /** A fresh id, allocated by the service so ids stay in one place. */
  generateId(): string {
    return newLocalId();
  }

  /** Replace the entire contents in one atomic write. */
  replaceAll(records: LocalRecord[]): Promise<number> {
    return this.mutate((live) => {
      const prepared = records.map((r) => normaliseStoredRecord(r, this.name));
      live.length = 0;
      live.push(...prepared);
      return live.length;
    });
  }
}

// ---------------------------------------------------------------------------
// Record helpers
// ---------------------------------------------------------------------------

function cloneRecord(record: LocalRecord): LocalRecord {
  return record === null || record === undefined ? record : (JSON.parse(JSON.stringify(record)) as LocalRecord);
}

/**
 * Guarantee an `_id` on a record read from disk.
 *
 * A hand-edited or partially written file can contain a record with no `_id`;
 * rather than letting it become invisible to every `findById`, one is minted
 * here, on read, and written back on the next mutation.
 */
function normaliseStoredRecord(doc: any, collection: string): LocalRecord {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new Error(`[localStorage] "${collection}" contains an entry that is not an object.`);
  }
  if (doc._id === undefined || doc._id === null || doc._id === '') {
    doc._id = newLocalId();
  } else {
    doc._id = String(doc._id);
  }

  // Heal files written before the model layer stopped leaking its own internals.
  // `model` is never a real field: a serialised `LocalModel` (with the whole
  // schema definition nested inside it) would overwrite a document's live model
  // on the next read and make every later `save()` throw.
  if (doc.model !== undefined) delete doc.model;

  return doc;
}

/**
 * Prepare an input document for insertion: clone it, force `_id`, and drop keys
 * whose value is `undefined` (which `JSON.stringify` would omit anyway, but
 * doing it explicitly keeps the in-memory copy identical to the file).
 */
function normaliseNewRecord(input: LocalRecord): LocalRecord {
  const record = cloneRecord(input ?? {});
  record._id = input?._id === undefined || input?._id === null ? newLocalId() : String(input._id);
  for (const key of Object.keys(record)) {
    if (record[key] === undefined) delete record[key];
  }
  return record;
}

// ---------------------------------------------------------------------------
// Public service API
// ---------------------------------------------------------------------------

const collections = new Map<string, LocalCollection>();

/** The handle for one collection. Repeated calls return the same instance. */
export function collection(name: string): LocalCollection {
  const existing = collections.get(name);
  if (existing) return existing;
  const created = new LocalCollection(name);
  collections.set(name, created);
  return created;
}

// The generic operations named in the storage contract. These are what a caller
// reaches for directly; the model layer (`services/localModel.ts`) builds the
// query API on top of them, so controllers never touch these either.
export function read<T = LocalRecord>(name: string): Promise<T[]> {
  return collection(name).all() as Promise<T[]>;
}

export function write(name: string, records: LocalRecord[]): Promise<number> {
  return collection(name).replaceAll(records);
}

export function find(name: string, predicate: (record: LocalRecord) => boolean): Promise<LocalRecord[]> {
  return collection(name).all().then((records) => records.filter(predicate));
}

export function findOne(
  name: string,
  predicate: (record: LocalRecord) => boolean
): Promise<LocalRecord | null> {
  return collection(name).all().then((records) => records.find(predicate) ?? null);
}

export function create(name: string, record: LocalRecord): Promise<LocalRecord> {
  return collection(name).insert(record);
}

export function update(
  name: string,
  id: string,
  changes: LocalRecord
): Promise<LocalRecord | null> {
  return collection(name)
    .updateMatching(
      (record) => String(record._id) === String(id),
      (record) => {
        Object.assign(record, changes);
        record._id = record._id;
      }
    )
    .then(async () => collection(name).byId(id));
}

export function remove(name: string, id: string): Promise<boolean> {
  return collection(name)
    .deleteMatching((record) => String(record._id) === String(id))
    .then((removed) => removed > 0);
}

/** Absolute path of the active data directory (for logs and diagnostics). */
export function describeDataDir(): string {
  return dataDir();
}

// ---------------------------------------------------------------------------
// Single-writer lock, stale temp cleanup and runtime health
// ---------------------------------------------------------------------------

interface WriterLockData {
  version: 2;
  token: string;
  pid: number;
  host: string;
  instanceId: string;
  startedAt: string;
  heartbeatAt: number;
}

type ParsedWriterLock =
  | { kind: 'v2'; data: WriterLockData }
  | { kind: 'legacy'; pid: number }
  | { kind: 'unknown' };

/** Token per data directory, so shutdown never removes another instance's lock. */
const writerLocks = new Map<string, string>();
const WRITER_LOCK_HEARTBEAT_MS = 10_000;
const WRITER_LOCK_STALE_MS = 30_000;
let writerHeartbeatTimer: NodeJS.Timeout | null = null;

function isPidAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err: any) {
    // EPERM means the process exists but is owned by another user.
    return err?.code === 'EPERM';
  }
}

function parseWriterLock(raw: string): ParsedWriterLock {
  if (/^\d+$/.test(raw)) return { kind: 'legacy', pid: Number(raw) };
  try {
    const data = JSON.parse(raw);
    if (
      data?.version === 2 &&
      typeof data.token === 'string' &&
      typeof data.pid === 'number' &&
      typeof data.instanceId === 'string' &&
      typeof data.heartbeatAt === 'number'
    ) {
      return { kind: 'v2', data: data as WriterLockData };
    }
  } catch {
    /* handled below as an unknown lock */
  }
  return { kind: 'unknown' };
}

function describeLockHolder(lock: ParsedWriterLock): string {
  if (lock.kind === 'legacy') return `legacy PID ${lock.pid}`;
  if (lock.kind === 'v2') return `${lock.data.host}/${lock.data.instanceId} (PID ${lock.data.pid})`;
  return 'an unrecognised lock';
}

function refreshWriterHeartbeats(): void {
  if (writerHeartbeatTimer || writerLocks.size === 0) return;
  writerHeartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const [dir, token] of writerLocks) {
      const lockFile = path.join(dir, '.writer.lock');
      try {
        const parsed = parseWriterLock(fs.readFileSync(lockFile, 'utf8').trim());
        // Never overwrite a lock that another process took over after ours went stale.
        if (parsed.kind !== 'v2' || parsed.data.token !== token) {
          writerLocks.delete(dir);
          continue;
        }
        fs.writeFileSync(lockFile, JSON.stringify({ ...parsed.data, heartbeatAt: now }), {
          mode: 0o600,
        });
      } catch {
        // A transient heartbeat failure is reported by the next health probe;
        // it must not crash the writer.
      }
    }
    if (writerLocks.size === 0 && writerHeartbeatTimer) {
      clearInterval(writerHeartbeatTimer);
      writerHeartbeatTimer = null;
    }
  }, WRITER_LOCK_HEARTBEAT_MS);
  writerHeartbeatTimer.unref();
}

function writeWriterLock(lockFile: string, data: WriterLockData): void {
  fs.writeFileSync(lockFile, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
}

/**
 * Fail fast if another live writer is using the same JSON data directory.
 *
 * The lock now carries a token, host and heartbeat, not just a PID. That matters
 * on a shared volume: a PID from a different host is *not* proof that the lock is
 * stale, so taking over solely because the PID is not visible locally could let
 * two writers rewrite whole collections from stale snapshots. A v2 lock is only
 * considered stale after `WRITER_LOCK_STALE_MS` without a heartbeat.
 *
 * This is still an advisory lock, not a database transaction. Operators must run
 * exactly one backend instance (declared explicitly in `render.yaml` and checked
 * by the production config guard). It prevents a second process from silently
 * writing; it does not make multi-instance operation safe.
 */
export function acquireWriterLock(dir: string): void {
  const normalized = path.resolve(dir);
  if (writerLocks.has(normalized)) return;
  fs.mkdirSync(normalized, { recursive: true, mode: 0o700 });
  const lockFile = path.join(normalized, '.writer.lock');

  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: string | null = null;
    try {
      raw = fs.readFileSync(lockFile, 'utf8').trim();
    } catch (err: any) {
      if (err?.code !== 'ENOENT') throw err;
    }

    if (raw !== null) {
      const parsed = parseWriterLock(raw);
      const liveHolder =
        parsed.kind === 'v2'
          ? Date.now() - parsed.data.heartbeatAt < WRITER_LOCK_STALE_MS
          : parsed.kind === 'legacy' && isPidAlive(parsed.pid);

      if (liveHolder) {
        throw new Error(
          `[localStorage] Another live writer (${describeLockHolder(parsed)}) holds the lock for this data directory. ` +
            'JSON storage supports one backend instance; do not scale this service horizontally.'
        );
      }
      if (parsed.kind === 'unknown') {
        throw new Error(
          `[localStorage] Refusing to start: "${lockFile}" contains an unrecognised writer lock. ` +
            'Inspect it manually before starting another backend process.'
        );
      }
      // Stale lock: only remove it after the heartbeat window has elapsed.
      try {
        fs.unlinkSync(lockFile);
      } catch (err: any) {
        if (err?.code !== 'ENOENT') throw err;
      }
    }

    const now = Date.now();
    const token = crypto.randomUUID();
    const data: WriterLockData = {
      version: 2,
      token,
      pid: process.pid,
      host: os.hostname(),
      instanceId: String(process.env.RENDER_INSTANCE_ID || `local-${process.pid}`),
      startedAt: new Date(now).toISOString(),
      heartbeatAt: now,
    };
    try {
      writeWriterLock(lockFile, data);
      writerLocks.set(normalized, token);
      refreshWriterHeartbeats();
      return;
    } catch (err: any) {
      if (err?.code !== 'EEXIST' || attempt > 0) throw err;
    }
  }
}

/** Informational view of the active lock for `/api/health`. No secret is included. */
export function getWriterLockInfo(dir: string = dataDir()): {
  held: boolean;
  instanceId?: string;
  heartbeatAt?: string;
} {
  try {
    const parsed = parseWriterLock(fs.readFileSync(path.join(path.resolve(dir), '.writer.lock'), 'utf8').trim());
    if (parsed.kind === 'v2') {
      return {
        held: true,
        instanceId: parsed.data.instanceId,
        heartbeatAt: new Date(parsed.data.heartbeatAt).toISOString(),
      };
    }
    if (parsed.kind === 'legacy') return { held: true, instanceId: `legacy-${parsed.pid}` };
  } catch {
    /* no readable lock */
  }
  return { held: false };
}

/** Release this process's writer lock, optionally for one data directory. */
export function releaseWriterLock(dir?: string): void {
  const targets = dir ? [path.resolve(dir)] : [...writerLocks.keys()];
  for (const target of targets) {
    const token = writerLocks.get(target);
    const lockFile = path.join(target, '.writer.lock');
    try {
      const raw = fs.readFileSync(lockFile, 'utf8').trim();
      const parsed = parseWriterLock(raw);
      if (
        (parsed.kind === 'v2' && parsed.data.token === token) ||
        (parsed.kind === 'legacy' && parsed.pid === process.pid)
      ) {
        fs.unlinkSync(lockFile);
      }
    } catch {
      /* best effort: never turn shutdown into a failure */
    }
    writerLocks.delete(target);
  }
  if (writerLocks.size === 0 && writerHeartbeatTimer) {
    clearInterval(writerHeartbeatTimer);
    writerHeartbeatTimer = null;
  }
}

/**
 * Remove temp files left behind by a process that died mid-write. Only files
 * matching this service's temp pattern whose canonical JSON file still parses
 * as an array are removed; everything else is left for operator inspection.
 */
export function cleanupStaleTempFiles(): number {
  const dir = dataDir();
  let removed = 0;
  for (const entry of fs.readdirSync(dir)) {
    const match = entry.match(/^(.+\.json)\.\d+\.\d+(?:\.[0-9a-f]+)?\.tmp$/);
    if (!match) continue;
    const canonical = path.join(dir, match[1]);
    if (!fs.existsSync(canonical)) continue;
    try {
      if (!Array.isArray(JSON.parse(fs.readFileSync(canonical, 'utf8')))) continue;
    } catch {
      continue;
    }
    try {
      fs.unlinkSync(path.join(dir, entry));
      removed++;
    } catch {
      /* best effort */
    }
  }
  return removed;
}

const HEALTH_PROBE_INTERVAL_MS = 5_000;
let lastHealthProbeAt = 0;
let healthProbeIssue: string | null = null;

/**
 * Re-probe writability periodically. The boot probe alone goes stale when a
 * disk fills or a volume turns read-only after start-up; health must notice that
 * without waiting for an unrelated request to fail a real write.
 */
export function probeStorageWritable(dir: string): string | null {
  const probe = path.join(dir, `.health-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  let fd: number | undefined;
  try {
    fd = fs.openSync(probe, 'wx', 0o600);
    fs.writeSync(fd, 'ok');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.unlinkSync(probe);
    return null;
  } catch (err: any) {
    return `write probe failed: ${err?.message || String(err)}`;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* best effort */
      }
    }
    try {
      if (fs.existsSync(probe)) fs.unlinkSync(probe);
    } catch {
      /* best effort */
    }
  }
}

/** Cheap, non-destructive runtime health for `/api/health`. */
export function getStorageHealth(): StorageHealth {
  const dir = dataDir();
  const now = Date.now();
  if (now - lastHealthProbeAt >= HEALTH_PROBE_INTERVAL_MS) {
    healthProbeIssue = probeStorageWritable(dir);
    lastHealthProbeAt = now;
  }

  const issues: string[] = [];
  for (const c of collections.values()) {
    const issue = c.loadIssue();
    if (issue) issues.push(issue);
  }
  if (healthProbeIssue) issues.push(healthProbeIssue);
  if (lastWriteError) {
    issues.push(`last write failed at ${lastWriteError.at}: ${lastWriteError.message}`);
  }
  return {
    healthy: issues.length === 0,
    dataDir: dir,
    issues,
    ...(lastWriteError ? { lastWriteErrorAt: lastWriteError.at } : {}),
    writer: getWriterLockInfo(dir),
  };
}

/** Wait for all queued collection writes before shutting down. */
export async function drainWrites(): Promise<void> {
  await Promise.all([...collections.values()].map((c) => c.drain()));
}

/**
 * Pause new mutations while an online backup reads the collection files.
 * Already queued writes are drained first, so the snapshot has a single logical
 * point in time even though the store has no database transactions.
 */
export async function withPausedWrites<T>(work: () => Promise<T>): Promise<T> {
  if (writeBarrier) {
    await writeBarrier.promise;
    return withPausedWrites(work);
  }
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  writeBarrier = { promise, release };
  try {
    await drainWrites();
    return await work();
  } finally {
    writeBarrier?.release();
    writeBarrier = null;
  }
}

/**
 * Drop every cached collection so the next read comes from disk.
 * Only tests need this -- production holds one long-lived cache by design.
 */
export function reloadAll(): Promise<void> {
  collections.clear();
  return Promise.resolve();
}