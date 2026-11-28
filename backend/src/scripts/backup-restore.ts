/**
 * JSON-native backup / verification / restore for the local file store.
 *
 * Backups are offline-consistent: stop the backend (or otherwise ensure no live
 * writer holds DATA_DIR/.writer.lock) before running `db:backup`. Restore is a
 * non-destructive overlay: it never deletes records or uploads that are not in
 * the backup, and it never overwrites an existing upload unless explicitly told
 * to. For an exact rollback, restore into an empty DATA_DIR / UPLOADS_DIR.
 *
 * Environment variable names only are logged; no secret values are read here.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { acquireWriterLock, releaseWriterLock } from '../services/localStorage.service.js';

dotenv.config();

const BACKUP_VERSION = 1;
const MAX_FILES = 50_000;

export interface BackupManifestFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface BackupManifest {
  version: number;
  createdAt: string;
  dataDir: string;
  uploadsDir: string | null;
  collections: string[];
  files: BackupManifestFile[];
  uploadCount: number;
}

export interface BackupResult {
  directory: string;
  manifestPath: string;
  collectionCount: number;
  uploadCount: number;
  bytes: number;
}

export interface VerifyReport {
  directory: string;
  manifestPath: string;
  collectionCount: number;
  uploadCount: number;
  checkedFiles: number;
  bytes: number;
}

export interface RestoreReport extends VerifyReport {
  dryRun: boolean;
  applied: boolean;
  restoredCollections: number;
  copiedUploads: number;
  skippedUploads: number;
  preBackup: BackupResult | null;
}

export interface BackupOptions {
  dataDir: string;
  uploadsDir?: string | null;
  outputRoot?: string;
  label?: string;
  includeUploads?: boolean;
}

export interface RestoreOptions {
  backupDir: string;
  dataDir: string;
  uploadsDir?: string | null;
  dryRun?: boolean;
  confirm?: boolean;
  overwriteUploads?: boolean;
}

function sha256File(file: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(64 * 1024);
    let read: number;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, read));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function isPlainJsonFile(name: string): boolean {
  return name.endsWith('.json') && !name.endsWith('.tmp');
}

function assertJsonArray(file: string, label: string): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err: any) {
    throw new Error(`${label} is not valid JSON: ${err?.message}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} does not contain a JSON array.`);
  }
}

function listUploadFiles(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string, depth: number): void => {
    if (depth > 4 || out.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= MAX_FILES) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, depth + 1);
      else if (entry.isFile() && !entry.name.endsWith('.tmp') && !entry.name.startsWith('.write-probe-')) {
        out.push(full);
      }
    }
  };
  try {
    if (fs.statSync(root).isDirectory()) walk(root, 0);
  } catch {
    /* No uploads directory on this host: back up metadata only. */
  }
  return out.sort();
}

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      /* best effort */
    }
  }
}

function safeLabel(label: string | undefined): string {
  const cleaned = String(label || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return cleaned ? `-${cleaned}` : '';
}

/** Create a timestamped snapshot of JSON collections and (optionally) uploads. */
export function createBackup(opts: BackupOptions): BackupResult {
  const dataDir = path.resolve(opts.dataDir);
  const uploadsDir = opts.uploadsDir ? path.resolve(opts.uploadsDir) : null;
  const outputRoot = path.resolve(opts.outputRoot || path.join(path.dirname(dataDir), 'backups'));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = path.join(outputRoot, `${stamp}${safeLabel(opts.label)}`);
  if (fs.existsSync(directory)) {
    throw new Error(`Backup directory already exists: ${directory}`);
  }

  const collectionFiles = fs
    .readdirSync(dataDir)
    .filter(isPlainJsonFile)
    .sort();
  // Validate every collection BEFORE writing anything, so a corrupt file cannot
  // produce a snapshot that looks complete but is not restorable.
  for (const name of collectionFiles) {
    assertJsonArray(path.join(dataDir, name), `Collection "${name}"`);
  }

  fs.mkdirSync(path.join(directory, 'data'), { recursive: true, mode: 0o700 });
  const files: BackupManifestFile[] = [];
  for (const name of collectionFiles) {
    const source = path.join(dataDir, name);
    const destination = path.join(directory, 'data', name);
    fs.copyFileSync(source, destination);
    fs.chmodSync(destination, 0o600);
    files.push({
      path: `data/${name}`,
      bytes: fs.statSync(destination).size,
      sha256: sha256File(destination),
    });
  }

  let uploadCount = 0;
  if (uploadsDir && opts.includeUploads !== false) {
    const uploadFiles = listUploadFiles(uploadsDir);
    if (uploadFiles.length >= MAX_FILES) {
      throw new Error(`Upload backup limit (${MAX_FILES} files) reached; split the backup before continuing.`);
    }
    for (const source of uploadFiles) {
      const relative = path.relative(uploadsDir, source).split(path.sep).join('/');
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error(`Refusing to back up an upload outside the upload root: ${relative}`);
      }
      const destination = path.join(directory, 'uploads', relative);
      fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
      fs.copyFileSync(source, destination);
      fs.chmodSync(destination, 0o600);
      files.push({
        path: `uploads/${relative}`,
        bytes: fs.statSync(destination).size,
        sha256: sha256File(destination),
      });
      uploadCount++;
    }
  }

  const manifest: BackupManifest = {
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    dataDir,
    uploadsDir,
    collections: collectionFiles.map((name) => name.replace(/\.json$/, '')),
    files,
    uploadCount,
  };
  const manifestPath = path.join(directory, 'manifest.json');
  writeJsonAtomic(manifestPath, manifest);

  return {
    directory,
    manifestPath,
    collectionCount: collectionFiles.length,
    uploadCount,
    bytes: files.reduce((sum, f) => sum + f.bytes, 0),
  };
}

export function loadBackupManifest(backupDir: string): { directory: string; manifestPath: string; manifest: BackupManifest } {
  const directory = path.resolve(backupDir);
  const manifestPath = path.join(directory, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
  if (manifest?.version !== BACKUP_VERSION || !Array.isArray(manifest.files)) {
    throw new Error(`Unsupported or malformed backup manifest: ${manifestPath}`);
  }
  return { directory, manifestPath, manifest };
}

/** Verify every file in a backup against its recorded checksum. Read-only. */
export function verifyBackup(backupDir: string): VerifyReport {
  const { directory, manifestPath, manifest } = loadBackupManifest(backupDir);
  for (const entry of manifest.files) {
    const relative = entry.path;
    if (!/^(data|uploads)\//.test(relative) || relative.includes('..')) {
      throw new Error(`Unsafe path in backup manifest: ${relative}`);
    }
    const file = path.join(directory, relative);
    if (!fs.existsSync(file)) throw new Error(`Backup file is missing: ${relative}`);
    if (fs.statSync(file).size !== entry.bytes) throw new Error(`Backup file size changed: ${relative}`);
    if (sha256File(file) !== entry.sha256) throw new Error(`Backup checksum mismatch: ${relative}`);
    if (relative.startsWith('data/')) assertJsonArray(file, `Backup collection "${relative}"`);
  }
  return {
    directory,
    manifestPath,
    collectionCount: manifest.collections.length,
    uploadCount: manifest.uploadCount,
    checkedFiles: manifest.files.length,
    bytes: manifest.files.reduce((sum, f) => sum + f.bytes, 0),
  };
}

/**
 * Restore a verified backup. Dry runs never write. Non-dry runs require an
 * explicit confirmation and always take a pre-restore backup first.
 */
export function restoreBackup(opts: RestoreOptions): RestoreReport {
  const verified = verifyBackup(opts.backupDir);
  const dataDir = path.resolve(opts.dataDir);
  const uploadsDir = opts.uploadsDir ? path.resolve(opts.uploadsDir) : null;
  const dryRun = opts.dryRun === true;

  if (!dryRun && opts.confirm !== true) {
    throw new Error('Refusing to restore without --confirm. Use --dry-run to inspect first.');
  }

  let preBackup: BackupResult | null = null;
  let restoredCollections = 0;
  let copiedUploads = 0;
  let skippedUploads = 0;

  if (!dryRun) {
    acquireWriterLock(dataDir);
    try {
      preBackup = createBackup({
        dataDir,
        uploadsDir,
        label: 'pre-restore',
      });
      const { manifest } = loadBackupManifest(opts.backupDir);

      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      for (const entry of manifest.files.filter((f) => f.path.startsWith('data/'))) {
        const name = path.basename(entry.path);
        const destination = path.join(dataDir, name);
        fs.copyFileSync(path.join(verified.directory, entry.path), destination);
        fs.chmodSync(destination, 0o600);
        restoredCollections++;
      }

      if (uploadsDir) {
        for (const entry of manifest.files.filter((f) => f.path.startsWith('uploads/'))) {
          const destination = path.resolve(uploadsDir, entry.path.slice('uploads/'.length));
          if (!isInside(uploadsDir, destination)) {
            throw new Error(`Refusing to restore an upload outside the upload root: ${entry.path}`);
          }
          if (fs.existsSync(destination) && !opts.overwriteUploads) {
            if (sha256File(destination) !== entry.sha256) skippedUploads++;
            continue;
          }
          fs.mkdirSync(path.dirname(destination), { recursive: true, mode: 0o700 });
          fs.copyFileSync(path.join(verified.directory, entry.path), destination);
          fs.chmodSync(destination, 0o600);
          copiedUploads++;
        }
      }
    } finally {
      releaseWriterLock(dataDir);
    }
  }

  return {
    ...verified,
    dryRun,
    applied: !dryRun,
    restoredCollections,
    copiedUploads,
    skippedUploads,
    preBackup,
  };
}

function isInside(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidate);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function defaultDataDir(): string {
  // src/scripts/ and dist/scripts/ are both two levels below the backend root.
  const backendRoot = path.resolve(__dirname, '..', '..');
  return path.resolve(process.env.DATA_DIR || path.join(backendRoot, 'data'));
}

function defaultUploadsDir(): string {
  const backendRoot = path.resolve(__dirname, '..', '..');
  return process.env.UPLOADS_DIR || path.join(backendRoot, 'storage', 'uploads');
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    if (['dry-run', 'confirm', 'overwrite-uploads', 'no-uploads'].includes(key)) {
      out[key] = true;
    } else {
      out[key] = argv[++i] || '';
    }
  }
  return out;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  const dataDir = path.resolve(String(args['data-dir'] || defaultDataDir()));
  const uploadsDir = args['uploads-dir'] ? path.resolve(String(args['uploads-dir'])) : path.resolve(defaultUploadsDir());

  if (command === 'backup') {
    acquireWriterLock(dataDir);
    try {
      const result = createBackup({
        dataDir,
        uploadsDir,
        outputRoot: args['output-root'] ? path.resolve(String(args['output-root'])) : undefined,
        label: args.label ? String(args.label) : undefined,
        includeUploads: args['no-uploads'] !== true,
      });
      console.log(`[backup] Created ${result.directory}`);
      console.log(`[backup] Collections: ${result.collectionCount}, uploads: ${result.uploadCount}, bytes: ${result.bytes}`);
    } finally {
      releaseWriterLock(dataDir);
    }
    return;
  }

  if (command === 'verify') {
    const from = String(args.from || '');
    if (!from) throw new Error('verify requires --from <backup-directory>.');
    const report = verifyBackup(from);
    console.log(`[verify] OK: ${report.checkedFiles} files, ${report.collectionCount} collections, ${report.uploadCount} uploads.`);
    return;
  }

  if (command === 'restore') {
    const from = String(args.from || '');
    if (!from) throw new Error('restore requires --from <backup-directory>.');
    const report = restoreBackup({
      backupDir: from,
      dataDir,
      uploadsDir,
      dryRun: args['dry-run'] === true,
      confirm: args.confirm === true,
      overwriteUploads: args['overwrite-uploads'] === true,
    });
    console.log(
      `[restore] ${report.dryRun ? 'Dry run complete' : 'Applied'}: ` +
        `${report.restoredCollections} collections, ${report.copiedUploads} uploads copied, ` +
        `${report.skippedUploads} existing uploads left untouched.`
    );
    if (report.preBackup) console.log(`[restore] Pre-restore backup: ${report.preBackup.directory}`);
    return;
  }

  throw new Error('Usage: backup-restore.ts <backup|verify|restore> [--from <dir>] [--confirm] [--dry-run]');
}

if (process.argv[1] && /(?:backup-restore)(?:\.ts|\.js)$/.test(process.argv[1])) {
  main().catch((err: any) => {
    console.error(`[backup-restore] ${err?.message || err}`);
    process.exit(1);
  });
}
