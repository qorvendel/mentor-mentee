import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { GoogleDriveConfig } from './google-drive.config.js';

/**
 * Encrypted local token store for Google Drive OAuth 2.0 (LOCAL DEV ONLY).
 *
 * Refresh tokens are never written in plaintext, never placed in JSON data
 * collections, and never exposed to the frontend. Ciphertext is authenticated
 * with AES-256-GCM using a key derived from `GOOGLE_DRIVE_TOKEN_SECRET` (or
 * `JWT_SECRET` when the dedicated variable is unset).
 */
export interface StoredGoogleDriveTokens {
  refreshToken: string;
  accessToken?: string;
  expiresAt?: number;
  scope?: string;
  tokenType?: string;
  connectedAt: string;
  updatedAt: string;
  connectedByUserId?: string;
}

interface EncryptedTokenEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface EffectiveRefreshToken {
  source: 'env' | 'store' | 'none';
  refreshToken: string | null;
  connectedAt?: string;
  updatedAt?: string;
  scope?: string;
}

function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function atomicWritePrivateFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  ensurePrivateDir(dir);
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`
  );
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // Windows NTFS ignores POSIX mode bits; directory permissions protect it.
  }
}

function deriveKey(secret: string, salt: Buffer): Buffer {
  return crypto.scryptSync(secret, salt, 32);
}

function requireEncryptionSecret(config: GoogleDriveConfig): string {
  if (!config.tokenEncryptionSecret) {
    throw new Error(
      'Cannot access encrypted Google Drive token store without GOOGLE_DRIVE_TOKEN_SECRET or JWT_SECRET.'
    );
  }
  return config.tokenEncryptionSecret;
}

export function saveStoredTokens(
  config: GoogleDriveConfig,
  tokens: StoredGoogleDriveTokens
): void {
  const secret = requireEncryptionSecret(config);
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(secret, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(tokens), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedTokenEnvelope = {
    version: 1,
    algorithm: 'aes-256-gcm',
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext: ciphertext.toString('base64'),
  };

  atomicWritePrivateFile(config.tokenFilePath, JSON.stringify(envelope, null, 2));
}

export function loadStoredTokens(config: GoogleDriveConfig): StoredGoogleDriveTokens | null {
  if (!fs.existsSync(config.tokenFilePath)) return null;
  const secret = requireEncryptionSecret(config);

  const raw = fs.readFileSync(config.tokenFilePath, 'utf8');
  let envelope: EncryptedTokenEnvelope;
  try {
    envelope = JSON.parse(raw) as EncryptedTokenEnvelope;
  } catch {
    throw new Error('Encrypted Google Drive token store is corrupt or unreadable.');
  }

  if (
    envelope?.version !== 1 ||
    envelope?.algorithm !== 'aes-256-gcm' ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.tag ||
    !envelope.ciphertext
  ) {
    throw new Error('Encrypted Google Drive token store has an invalid format.');
  }

  try {
    const salt = Buffer.from(envelope.salt, 'hex');
    const iv = Buffer.from(envelope.iv, 'hex');
    const tag = Buffer.from(envelope.tag, 'hex');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const key = deriveKey(secret, salt);

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as StoredGoogleDriveTokens;
    if (!parsed || typeof parsed.refreshToken !== 'string' || !parsed.refreshToken.trim()) {
      throw new Error('Stored Google Drive token payload is missing a refresh token.');
    }
    return parsed;
  } catch {
    throw new Error(
      'Unable to decrypt Google Drive token store. Verify GOOGLE_DRIVE_TOKEN_SECRET / JWT_SECRET matches the key used when connecting.'
    );
  }
}

export function deleteStoredTokens(config: GoogleDriveConfig): boolean {
  if (!fs.existsSync(config.tokenFilePath)) return false;
  fs.unlinkSync(config.tokenFilePath);
  return true;
}

export function resolveEffectiveRefreshToken(config: GoogleDriveConfig): EffectiveRefreshToken {
  if (config.envRefreshToken) {
    return {
      source: 'env',
      refreshToken: config.envRefreshToken,
    };
  }

  const stored = loadStoredTokens(config);
  if (stored?.refreshToken) {
    return {
      source: 'store',
      refreshToken: stored.refreshToken,
      connectedAt: stored.connectedAt,
      updatedAt: stored.updatedAt,
      scope: stored.scope,
    };
  }

  return {
    source: 'none',
    refreshToken: null,
  };
}
