import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * ============================================================================
 * RATE-LIMIT STATE STORES (no external database)
 * ============================================================================
 * The application deliberately uses JSON files, not MongoDB/Redis. This module
 * keeps the same architecture: an in-process store for the supported single
 * instance, plus an OPTIONAL file-backed store for deployments that run more
 * than one backend process against a shared filesystem.
 *
 * Both stores use a fixed window with a monotonic reset time. `consume()` is
 * synchronous so Express middleware stays simple and two concurrent requests
 * in the same process can never race past the limit. The file store serialises
 * processes with a short-lived lock file and an atomic temp-file rename.
 *
 * If the shared file is temporarily unavailable, the request is allowed and the
 * process falls back to its own memory store: a storage hiccup must not turn
 * into a site-wide outage.
 */

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterMs: number;
  resetAt: number;
}

export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, now?: number): RateLimitDecision;
  reset(prefix?: string): void;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_KEYS = 20_000;
const LOCK_STALE_MS = 5_000;
const LOCK_RETRIES = 60;

function blocked(limit: number, resetAt: number, now: number): RateLimitDecision {
  return {
    allowed: false,
    limit,
    remaining: 0,
    retryAfterMs: Math.max(1, resetAt - now),
    resetAt,
  };
}

function prune(buckets: Record<string, Bucket>, now: number): void {
  for (const key of Object.keys(buckets)) {
    if (now >= buckets[key].resetAt) delete buckets[key];
  }
  // Bound the state even under a unique-key flood. Dropping the whole window is
  // preferable to refusing unrelated users (same policy as the API budget).
  if (Object.keys(buckets).length >= MAX_KEYS) {
    for (const key of Object.keys(buckets)) delete buckets[key];
  }
}

function consumeBucket(
  buckets: Record<string, Bucket>,
  key: string,
  limit: number,
  windowMs: number,
  now: number
): RateLimitDecision {
  let bucket = buckets[key];
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets[key] = bucket;
  }
  if (bucket.count >= limit) return blocked(limit, bucket.resetAt, now);
  bucket.count++;
  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - bucket.count),
    retryAfterMs: 0,
    resetAt: bucket.resetAt,
  };
}

/** Default: one process, one in-memory map. Keeps existing deployments unchanged. */
export class MemoryRateLimitStore implements RateLimitStore {
  private buckets: Record<string, Bucket> = Object.create(null);

  consume(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitDecision {
    prune(this.buckets, now);
    return consumeBucket(this.buckets, key, limit, windowMs, now);
  }

  reset(prefix?: string): void {
    if (!prefix) {
      this.buckets = Object.create(null);
      return;
    }
    for (const key of Object.keys(this.buckets)) {
      if (key.startsWith(prefix)) delete this.buckets[key];
    }
  }
}

/**
 * Optional shared store: one JSON document on a filesystem visible to every
 * backend instance. No new dependency, no MongoDB, no schema change.
 */
export class FileRateLimitStore implements RateLimitStore {
  private readonly file: string;
  private readonly lockFile: string;
  private warned = false;

  constructor(directory?: string) {
    const root =
      directory ||
      process.env.RATE_LIMIT_DATA_DIR ||
      process.env.DATA_DIR ||
      path.resolve(process.cwd(), 'data');
    this.file = path.join(root, 'rate-limits.json');
    this.lockFile = `${this.file}.lock`;
  }

  private warn(err: unknown): void {
    if (this.warned) return;
    this.warned = true;
    console.warn(
      `[rate-limit] shared JSON store unavailable (${err instanceof Error ? err.message : 'unknown error'}); using in-process counters until it recovers.`
    );
  }

  private sleepSync(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }

  private withLock<T>(work: () => T): T {
    let fd: number | null = null;
    for (let attempt = 0; attempt < LOCK_RETRIES; attempt++) {
      try {
        fd = fs.openSync(this.lockFile, 'wx');
        break;
      } catch (err: any) {
        if (err?.code !== 'EEXIST') throw err;
        try {
          if (Date.now() - fs.statSync(this.lockFile).mtimeMs > LOCK_STALE_MS) {
            fs.unlinkSync(this.lockFile);
          }
        } catch {
          // Lock vanished between stat and unlink; retry immediately.
        }
        this.sleepSync(4);
      }
    }
    if (fd === null) throw new Error('shared rate-limit lock is busy');

    try {
      return work();
    } finally {
      try {
        // Never remove a lock that another process recreated after we timed out.
        const ours = fs.fstatSync(fd).ino;
        fs.closeSync(fd);
        if (fs.existsSync(this.lockFile) && fs.statSync(this.lockFile).ino === ours) {
          fs.unlinkSync(this.lockFile);
        }
      } catch {
        // Best effort: the stale-lock check above clears an orphaned file.
      }
    }
  }

  private readBuckets(): Record<string, Bucket> {
    let raw: string;
    try {
      raw = fs.readFileSync(this.file, 'utf8');
    } catch (err: any) {
      if (err?.code === 'ENOENT') return {};
      throw err;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.buckets || typeof parsed.buckets !== 'object') {
        return {};
      }
      return parsed.buckets as Record<string, Bucket>;
    } catch {
      // A torn/corrupt state file starts a fresh window instead of failing shut.
      return {};
    }
  }

  private writeBuckets(buckets: Record<string, Bucket>): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({ version: 1, buckets }));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, this.file);
  }

  consume(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitDecision {
    try {
      return this.withLock(() => {
        const buckets = this.readBuckets();
        prune(buckets, now);
        const decision = consumeBucket(buckets, key, limit, windowMs, now);
        this.writeBuckets(buckets);
        return decision;
      });
    } catch (err) {
      this.warn(err);
      return SHARED_FALLBACK.consume(key, limit, windowMs, now);
    }
  }

  reset(prefix?: string): void {
    try {
      this.withLock(() => {
        if (!prefix) {
          try {
            fs.unlinkSync(this.file);
          } catch (err: any) {
            if (err?.code !== 'ENOENT') throw err;
          }
          return;
        }
        const buckets = this.readBuckets();
        for (const key of Object.keys(buckets)) {
          if (key.startsWith(prefix)) delete buckets[key];
        }
        this.writeBuckets(buckets);
      });
    } catch (err) {
      this.warn(err);
    }
    SHARED_FALLBACK.reset(prefix);
  }
}

const SHARED_FALLBACK = new MemoryRateLimitStore();
let activeStore: RateLimitStore | null = null;

function sharedStoreRequested(): boolean {
  const value = String(process.env.RATE_LIMIT_SHARED_STORE || '').toLowerCase();
  return value === '1' || value === 'true';
}

/** Lazily resolve the store so tests can set DATA_DIR/RATE_LIMIT_* before use. */
export function getRateLimitStore(): RateLimitStore {
  if (!activeStore) {
    activeStore = sharedStoreRequested() ? new FileRateLimitStore() : new MemoryRateLimitStore();
  }
  return activeStore;
}

/** Test hook: clear counters and re-read the store configuration on next use. */
export function resetRateLimitStore(): void {
  activeStore?.reset();
  activeStore = null;
  SHARED_FALLBACK.reset();
}
