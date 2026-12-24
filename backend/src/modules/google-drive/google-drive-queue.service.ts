import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { GoogleDriveConfig } from './google-drive.config.js';

export type DriveQueueStatus = 'pending' | 'failed' | 'uploaded';

export interface DriveQueueItem {
  id: string;
  status: DriveQueueStatus;
  localPath: string;
  fileUrl?: string;
  documentId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  folderId?: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
  nextRetryAt?: string;
}

export interface PublicDriveQueueItem {
  id: string;
  status: DriveQueueStatus;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  fileUrl?: string;
  documentId?: string;
  folderId?: string;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  driveFileId?: string;
  driveWebViewLink?: string;
  localFileExists: boolean;
  localFilePreserved: true;
  createdAt: string;
  updatedAt: string;
  lastAttemptAt?: string;
  nextRetryAt?: string;
}

interface QueueFileShape {
  version: 1;
  items: DriveQueueItem[];
}

const lockChains = new Map<string, Promise<void>>();

async function withQueueLock<T>(queueFilePath: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(queueFilePath).toLowerCase();
  const previous = lockChains.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  lockChains.set(key, previous.then(() => current));

  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (lockChains.get(key) === current) {
      lockChains.delete(key);
    }
  }
}

function readQueueUnsafe(queueFilePath: string): DriveQueueItem[] {
  if (!fs.existsSync(queueFilePath)) return [];
  const raw = fs.readFileSync(queueFilePath, 'utf8');
  if (!raw.trim()) return [];
  const parsed = JSON.parse(raw) as QueueFileShape;
  return Array.isArray(parsed?.items) ? parsed.items : [];
}

function writeQueueUnsafe(queueFilePath: string, items: DriveQueueItem[]): void {
  const dir = path.dirname(queueFilePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmpPath = path.join(
    dir,
    `.${path.basename(queueFilePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`
  );
  const payload: QueueFileShape = { version: 1, items };
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(payload, null, 2), 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, queueFilePath);
  try {
    fs.chmodSync(queueFilePath, 0o600);
  } catch {
    // Windows NTFS ignores POSIX mode bits.
  }
}

export function computeNextRetryIso(attempts: number, baseDelayMs: number, nowMs: number = Date.now()): string {
  const exp = Math.max(0, attempts - 1);
  const delayMs = Math.min(baseDelayMs * Math.pow(2, exp), 60 * 60 * 1000);
  return new Date(nowMs + delayMs).toISOString();
}

export async function listQueueItems(
  config: GoogleDriveConfig,
  statusFilter?: DriveQueueStatus
): Promise<DriveQueueItem[]> {
  return withQueueLock(config.queueFilePath, async () => {
    const items = readQueueUnsafe(config.queueFilePath);
    if (!statusFilter) return items;
    return items.filter((item) => item.status === statusFilter);
  });
}

export async function getQueueItem(
  config: GoogleDriveConfig,
  jobId: string
): Promise<DriveQueueItem | null> {
  return withQueueLock(config.queueFilePath, async () => {
    const items = readQueueUnsafe(config.queueFilePath);
    return items.find((item) => item.id === jobId) || null;
  });
}

export async function createQueueItem(
  config: GoogleDriveConfig,
  input: Omit<DriveQueueItem, 'id' | 'attempts' | 'maxAttempts' | 'createdAt' | 'updatedAt'>
): Promise<DriveQueueItem> {
  return withQueueLock(config.queueFilePath, async () => {
    const items = readQueueUnsafe(config.queueFilePath);
    const now = new Date().toISOString();
    const record: DriveQueueItem = {
      ...input,
      id: `gdrive_${crypto.randomBytes(12).toString('hex')}`,
      attempts: 0,
      maxAttempts: config.maxRetryAttempts,
      createdAt: now,
      updatedAt: now,
    };
    items.unshift(record);
    writeQueueUnsafe(config.queueFilePath, items);
    return record;
  });
}

export async function updateQueueItem(
  config: GoogleDriveConfig,
  jobId: string,
  updater: (existing: DriveQueueItem) => DriveQueueItem
): Promise<DriveQueueItem | null> {
  return withQueueLock(config.queueFilePath, async () => {
    const items = readQueueUnsafe(config.queueFilePath);
    const idx = items.findIndex((item) => item.id === jobId);
    if (idx === -1) return null;
    const updated = {
      ...updater(items[idx]),
      updatedAt: new Date().toISOString(),
    };
    items[idx] = updated;
    writeQueueUnsafe(config.queueFilePath, items);
    return updated;
  });
}

export function toPublicQueueItem(item: DriveQueueItem): PublicDriveQueueItem {
  return {
    id: item.id,
    status: item.status,
    fileName: item.fileName,
    mimeType: item.mimeType,
    sizeBytes: item.sizeBytes,
    sha256: item.sha256,
    ...(item.fileUrl ? { fileUrl: item.fileUrl } : {}),
    ...(item.documentId ? { documentId: item.documentId } : {}),
    ...(item.folderId ? { folderId: item.folderId } : {}),
    attempts: item.attempts,
    maxAttempts: item.maxAttempts,
    ...(item.lastError ? { lastError: item.lastError } : {}),
    ...(item.driveFileId ? { driveFileId: item.driveFileId } : {}),
    ...(item.driveWebViewLink ? { driveWebViewLink: item.driveWebViewLink } : {}),
    localFileExists: fs.existsSync(item.localPath),
    localFilePreserved: true,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...(item.lastAttemptAt ? { lastAttemptAt: item.lastAttemptAt } : {}),
    ...(item.nextRetryAt ? { nextRetryAt: item.nextRetryAt } : {}),
  };
}
