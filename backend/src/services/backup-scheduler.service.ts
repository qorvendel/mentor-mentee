/**
 * Scheduled, off-host backup runner for the JSON file store.
 *
 * The application still has no database. This module does NOT change the store:
 * it takes a point-in-time snapshot under the existing write barrier, verifies
 * every SHA-256 checksum, then uploads the snapshot to an S3-compatible bucket
 * with AWS Signature Version 4. It never restores, never touches live records
 * and never deletes a live upload. Only environment variable NAMES are logged.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  createBackup,
  loadBackupManifest,
  verifyBackup,
  type BackupResult,
  type VerifyReport,
} from '../scripts/backup-restore.js';
import { UPLOADS_BASE } from '../config/storage.js';
import { dataDir, withPausedWrites } from './localStorage.service.js';

export interface BackupConfig {
  intervalMinutes: number;
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  prefix: string;
  localDir: string;
  localRetentionCount: number;
  maxObjectBytes: number;
}

export interface BackupUploadReport {
  objects: number;
  bytes: number;
  verifiedWithHead: number;
}

export interface BackupRunReport {
  backupDir: string;
  collectionCount: number;
  uploadCount: number;
  bytes: number;
  verifiedFiles: number;
  upload: BackupUploadReport;
  localBackupsRemoved: number;
  startedAt: string;
  finishedAt: string;
}

type FetchResponse = {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
};
type FetchLike = (url: string, init: Record<string, unknown>) => Promise<FetchResponse>;

const REQUIRED = [
  'BACKUP_S3_ENDPOINT',
  'BACKUP_S3_BUCKET',
  'BACKUP_S3_REGION',
  'BACKUP_S3_ACCESS_KEY_ID',
  'BACKUP_S3_SECRET_ACCESS_KEY',
] as const;

function positiveInteger(name: string, raw: string | undefined, fallback: number): number {
  if (raw === undefined || String(raw).trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer when scheduled backups are enabled.`);
  }
  return value;
}

/**
 * Resolve uploads at backup time, not module-import time. Production sets
 * UPLOADS_DIR explicitly; the import-time constant is only a fallback for
 * environments that rely on the storage module's default candidate.
 */
function currentUploadsDir(): string {
  const explicit = String(process.env.UPLOADS_DIR || '').trim();
  return explicit ? path.resolve(explicit) : UPLOADS_BASE;
}

function safePrefix(raw: string | undefined): string {
  const cleaned = String(raw || 'mentor-mentee')
    .split('/')
    .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, '-'))
    .filter(Boolean)
    .join('/');
  return cleaned || 'mentor-mentee';
}

/** Read backup settings from environment variable NAMES only. */
export function readBackupConfig(env: NodeJS.ProcessEnv = process.env): BackupConfig | null {
  const intervalRaw = String(env.BACKUP_INTERVAL_MINUTES || '').trim();
  if (!intervalRaw) return null;

  const intervalMinutes = positiveInteger('BACKUP_INTERVAL_MINUTES', intervalRaw, 0);
  const missing = REQUIRED.filter((name) => !String(env[name] || '').trim());
  if (missing.length > 0) {
    throw new Error(`Scheduled backups are enabled but missing: ${missing.join(', ')}.`);
  }

  return {
    intervalMinutes,
    endpoint: String(env.BACKUP_S3_ENDPOINT || '').replace(/\/+$/, ''),
    bucket: String(env.BACKUP_S3_BUCKET || ''),
    region: String(env.BACKUP_S3_REGION || ''),
    accessKeyId: String(env.BACKUP_S3_ACCESS_KEY_ID || ''),
    secretAccessKey: String(env.BACKUP_S3_SECRET_ACCESS_KEY || ''),
    sessionToken: String(env.BACKUP_S3_SESSION_TOKEN || '').trim() || undefined,
    prefix: safePrefix(env.BACKUP_S3_PREFIX),
    localDir: path.resolve(String(env.BACKUP_LOCAL_DIR || path.join(path.dirname(dataDir()), 'backups'))),
    localRetentionCount: positiveInteger('BACKUP_LOCAL_RETENTION_COUNT', env.BACKUP_LOCAL_RETENTION_COUNT, 7),
    maxObjectBytes: positiveInteger('BACKUP_MAX_OBJECT_BYTES', env.BACKUP_MAX_OBJECT_BYTES, 512 * 1024 * 1024),
  };
}

function hmac(key: Buffer | string, value: string): Buffer {
  return crypto.createHmac('sha256', key).update(value, 'utf8').digest();
}

function sha256Hex(value: Buffer | string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function rfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function canonicalUri(url: URL): string {
  const segments = url.pathname.split('/').map((segment) => rfc3986(decodeURIComponent(segment)));
  return segments.join('/') || '/';
}

function canonicalQuery(url: URL): string {
  return [...url.searchParams.entries()]
    .map(([key, value]) => [rfc3986(key), rfc3986(value)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
}

export interface S3SignInput {
  method: 'PUT' | 'GET' | 'HEAD';
  url: string;
  body?: Buffer;
  config: BackupConfig;
  contentType?: string;
  checksumSha256?: string;
  now?: Date;
}

/** Build an AWS SigV4-authorised request. Exported for deterministic testing. */
export function signS3Request(input: S3SignInput): { url: string; headers: Record<string, string> } {
  const url = new URL(input.url);
  const now = input.now || new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const body = input.body || Buffer.alloc(0);
  const payloadHash = sha256Hex(body);

  const headers: Record<string, string> = {
    host: url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (input.contentType) headers['content-type'] = input.contentType;
  if (input.checksumSha256) headers['x-amz-checksum-sha256'] = input.checksumSha256;
  if (input.config.sessionToken) headers['x-amz-security-token'] = input.config.sessionToken;

  const headerNames = Object.keys(headers).sort();
  const canonicalHeaders = headerNames.map((name) => `${name}:${headers[name].trim()}\n`).join('');
  const signedHeaders = headerNames.join(';');
  const scope = `${dateStamp}/${input.config.region}/s3/aws4_request`;
  const canonicalRequest = [
    input.method,
    canonicalUri(url),
    canonicalQuery(url),
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${input.config.secretAccessKey}`, dateStamp), input.config.region), 's3'),
    'aws4_request'
  );
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  headers.authorization =
    `AWS4-HMAC-SHA256 Credential=${input.config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return { url: url.toString(), headers };
}

function s3ObjectUrl(config: BackupConfig, key: string): string {
  // Path-style addressing works on AWS S3 and S3-compatible providers (R2,
  // MinIO). Keeping one addressing mode makes the signature deterministic.
  return `${config.endpoint}/${encodeURIComponent(config.bucket)}/${key}`;
}

function objectKey(config: BackupConfig, backupName: string, relative: string): string {
  return `${config.prefix}/${backupName}/${relative}`;
}

function contentTypeFor(file: string): string {
  if (file.endsWith('.json')) return 'application/json';
  if (/\.(png|jpe?g|gif|webp)$/i.test(file)) return 'application/octet-stream';
  if (/\.pdf$/i.test(file)) return 'application/pdf';
  return 'application/octet-stream';
}

async function checkedFetch(fetchImpl: FetchLike, url: string, init: Record<string, unknown>): Promise<FetchResponse> {
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch is unavailable; Node 18+ is required for scheduled backups.');
  }
  return fetchImpl(url, init);
}

/** Upload a verified backup directory. `manifest.json` is uploaded last. */
export async function uploadBackupToS3(
  config: BackupConfig,
  backupDir: string,
  deps: { fetchImpl?: FetchLike } = {}
): Promise<BackupUploadReport> {
  verifyBackup(backupDir);
  const { directory, manifest } = loadBackupManifest(backupDir);
  const backupName = path.basename(directory);
  const fetchImpl = deps.fetchImpl || ((globalThis as any).fetch as FetchLike | undefined);
  if (typeof fetchImpl !== 'function') {
    throw new Error('Global fetch is unavailable; Node 18+ is required for scheduled backups.');
  }
  const ordered = [
    ...manifest.files.filter((entry) => entry.path !== 'manifest.json'),
    { path: 'manifest.json', bytes: fs.statSync(path.join(directory, 'manifest.json')).size, sha256: '' },
  ];

  let uploadedBytes = 0;
  for (const entry of ordered) {
    if (entry.bytes > config.maxObjectBytes) {
      throw new Error(`Backup object ${entry.path} exceeds BACKUP_MAX_OBJECT_BYTES; nothing was deleted.`);
    }
    const absolute = path.join(directory, entry.path);
    if (!absolute.startsWith(directory + path.sep)) {
      throw new Error(`Refusing to upload a path outside the backup directory: ${entry.path}`);
    }
    const body = fs.readFileSync(absolute);
    const checksum = crypto.createHash('sha256').update(body).digest('base64');
    const key = objectKey(config, backupName, entry.path);
    const signed = signS3Request({
      method: 'PUT',
      url: s3ObjectUrl(config, key),
      body,
      config,
      contentType: contentTypeFor(entry.path),
      checksumSha256: checksum,
    });
    const put = await checkedFetch(fetchImpl, signed.url, { method: 'PUT', headers: signed.headers, body });
    if (!put.ok) {
      const detail = (await put.text().catch(() => '')).slice(0, 200);
      throw new Error(`Off-host backup PUT failed for ${entry.path} with HTTP ${put.status}: ${detail}`);
    }

    const head = signS3Request({ method: 'HEAD', url: s3ObjectUrl(config, key), config });
    const verified = await checkedFetch(fetchImpl, head.url, { method: 'HEAD', headers: head.headers });
    if (!verified.ok || Number(verified.headers.get('content-length')) !== body.length) {
      throw new Error(`Off-host backup verification failed for ${entry.path} with HTTP ${verified.status}.`);
    }
    uploadedBytes += body.length;
  }

  return { objects: ordered.length, bytes: uploadedBytes, verifiedWithHead: ordered.length };
}

/** Keep only the newest local snapshots. This never touches DATA_DIR or uploads. */
export function pruneLocalBackups(root: string, keepCount: number, now: number = Date.now()): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (err: any) {
    if (err?.code === 'ENOENT') return [];
    throw err;
  }
  const candidates = entries
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(root, entry.name, 'manifest.json')))
    .map((entry) => ({ name: entry.name, mtime: fs.statSync(path.join(root, entry.name)).mtimeMs }))
    .filter((entry) => entry.mtime <= now)
    .sort((a, b) => b.mtime - a.mtime);

  const removed: string[] = [];
  for (const stale of candidates.slice(keepCount)) {
    fs.rmSync(path.join(root, stale.name), { recursive: true, force: true });
    removed.push(stale.name);
  }
  return removed;
}

/** Create, verify, upload and prune one snapshot. Never restores anything. */
export async function runScheduledBackup(
  config: BackupConfig,
  deps: { fetchImpl?: FetchLike; now?: () => Date } = {}
): Promise<BackupRunReport> {
  const startedAt = new Date();
  const snapshot: { result: BackupResult; verification: VerifyReport } = await withPausedWrites(async () => {
    const result = createBackup({
      dataDir: dataDir(),
      uploadsDir: currentUploadsDir(),
      outputRoot: config.localDir,
      label: 'scheduled',
    });
    return { result, verification: verifyBackup(result.directory) };
  });

  const upload = await uploadBackupToS3(config, snapshot.result.directory, deps);
  const removedNames = pruneLocalBackups(config.localDir, config.localRetentionCount);
  const localBackupsRemoved = removedNames.length;
  const finishedAt = new Date();
  return {
    backupDir: snapshot.result.directory,
    collectionCount: snapshot.result.collectionCount,
    uploadCount: snapshot.result.uploadCount,
    bytes: snapshot.result.bytes,
    verifiedFiles: snapshot.verification.checkedFiles,
    upload,
    localBackupsRemoved,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
  };
}

let backupTimer: NodeJS.Timeout | null = null;
let backupRunning = false;

/** Arm the scheduler from server startup. Returns false when backups are disabled. */
export function startBackupScheduler(env: NodeJS.ProcessEnv = process.env): boolean {
  const config = readBackupConfig(env);
  if (!config) return false;
  if (backupTimer) return true;

  backupTimer = setInterval(() => {
    if (backupRunning) {
      console.warn('[backup] Previous scheduled backup is still running; skipping this interval.');
      return;
    }
    backupRunning = true;
    void runScheduledBackup(config)
      .then((report) => {
        console.log(
          `[backup] Completed snapshot ${path.basename(report.backupDir)}: ` +
            `${report.collectionCount} collections, ${report.uploadCount} uploads, ` +
            `${report.verifiedFiles} verified files, ${report.upload.objects} off-host objects.`
        );
      })
      .catch((err: any) => {
        // Never print the error object wholesale: signed URLs/headers must not
        // reach logs. The message from this module contains names/paths only.
        console.error(`[backup] Scheduled backup failed: ${err?.message || String(err)}`);
      })
      .finally(() => {
        backupRunning = false;
      });
  }, config.intervalMinutes * 60_000);
  backupTimer.unref();
  console.log(
    `[backup] Scheduled off-host backups armed every ${config.intervalMinutes} minute(s); ` +
      'destination configured from BACKUP_S3_* names.'
  );
  return true;
}

/** Stop the scheduler (used by graceful shutdown and tests). */
export function stopBackupScheduler(): void {
  if (backupTimer) clearInterval(backupTimer);
  backupTimer = null;
}
