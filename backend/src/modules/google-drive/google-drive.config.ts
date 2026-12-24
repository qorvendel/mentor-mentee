import path from 'path';
import { isProduction } from '../../config/security.js';
import { UPLOADS_BASE } from '../../config/storage.js';

/**
 * Single source of truth for the Google Drive OAuth 2.0 routes (LOCAL DEV ONLY).
 * Both the Express router mount (`index.ts`) and the derived redirect URI read
 * from these constants so documentation and runtime can never drift apart.
 */
export const GOOGLE_DRIVE_ROUTE_PREFIX = '/api/google-drive';
export const GOOGLE_DRIVE_OAUTH_AUTHORIZE_SUBPATH = '/oauth/authorize';
export const GOOGLE_DRIVE_OAUTH_CALLBACK_SUBPATH = '/oauth/callback';
export const GOOGLE_DRIVE_CALLBACK_PATH = `${GOOGLE_DRIVE_ROUTE_PREFIX}${GOOGLE_DRIVE_OAUTH_CALLBACK_SUBPATH}`;

export const GOOGLE_DRIVE_DEFAULT_PORT = 5050;
export const GOOGLE_DRIVE_DEFAULT_SCOPES = ['https://www.googleapis.com/auth/drive.file'] as const;

export const GOOGLE_DRIVE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_DRIVE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_DRIVE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_DRIVE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,parents';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface GoogleDriveConfig {
  localDevelopmentOnly: true;
  localDevelopmentAllowed: boolean;
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  callbackPath: string;
  scopes: string[];
  folderId: string;
  envRefreshToken: string;
  tokenEncryptionSecret: string;
  tokenStoreDir: string;
  tokenFilePath: string;
  queueFilePath: string;
  timeoutMs: number;
  maxRetryAttempts: number;
  retryBaseDelayMs: number;
  maxFileBytes: number;
  missingEnvVars: string[];
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const num = Number(String(raw ?? '').trim());
  if (!Number.isSafeInteger(num) || num <= 0) return fallback;
  return num;
}

function resolvePort(env: NodeJS.ProcessEnv): number {
  const raw = Number(String(env.PORT ?? GOOGLE_DRIVE_DEFAULT_PORT).trim());
  if (!Number.isInteger(raw) || raw <= 0 || raw > 65535) return GOOGLE_DRIVE_DEFAULT_PORT;
  return raw;
}

/**
 * This integration is strictly scoped to local development. Production and
 * Render environments always refuse OAuth authorization, callbacks, and Drive
 * mutations through this module.
 */
export function isLocalDevelopmentAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProduction(env)) return false;
  const renderFlag = String(env.RENDER || '').trim().toLowerCase();
  if (renderFlag === 'true' || renderFlag === '1') return false;
  return true;
}

/**
 * Derive the exact OAuth callback URL from the mounted Express route path and
 * backend localhost port. If `GOOGLE_DRIVE_REDIRECT_URI` is explicitly set, it
 * must remain on a loopback host and match the exact implemented route path.
 */
export function deriveLocalRedirectUri(env: NodeJS.ProcessEnv = process.env): string {
  const port = resolvePort(env);
  const derived = `http://localhost:${port}${GOOGLE_DRIVE_CALLBACK_PATH}`;
  const explicit = String(env.GOOGLE_DRIVE_REDIRECT_URI || '').trim();
  if (!explicit) return derived;

  let parsed: URL;
  try {
    parsed = new URL(explicit);
  } catch {
    throw new Error('GOOGLE_DRIVE_REDIRECT_URI must be a valid HTTP URL targeting localhost.');
  }

  if (parsed.protocol !== 'http:') {
    throw new Error(
      `GOOGLE_DRIVE_REDIRECT_URI must use http:// for local development (expected ${derived}).`
    );
  }

  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      `GOOGLE_DRIVE_REDIRECT_URI must target a loopback host for local development (expected ${derived}).`
    );
  }

  if (parsed.pathname !== GOOGLE_DRIVE_CALLBACK_PATH) {
    throw new Error(
      `GOOGLE_DRIVE_REDIRECT_URI path must match the implemented callback route '${GOOGLE_DRIVE_CALLBACK_PATH}' (expected ${derived}).`
    );
  }

  if (parsed.search || parsed.hash) {
    throw new Error('GOOGLE_DRIVE_REDIRECT_URI must not contain query parameters or fragments.');
  }

  return parsed.toString();
}

function parseScopes(raw: string | undefined): string[] {
  const cleaned = String(raw || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return cleaned.length > 0 ? [...new Set(cleaned)] : [...GOOGLE_DRIVE_DEFAULT_SCOPES];
}

function resolveStoreDir(env: NodeJS.ProcessEnv): string {
  const explicit = String(env.GOOGLE_DRIVE_STORE_DIR || '').trim();
  if (explicit) return path.resolve(explicit);
  return path.join(path.dirname(UPLOADS_BASE), 'google-drive');
}

export function readGoogleDriveConfig(env: NodeJS.ProcessEnv = process.env): GoogleDriveConfig {
  const localDevelopmentAllowed = isLocalDevelopmentAllowed(env);
  const enabled = String(env.GOOGLE_DRIVE_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
  const clientId = String(env.GOOGLE_DRIVE_CLIENT_ID || '').trim();
  const clientSecret = String(env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim();
  const envRefreshToken = String(env.GOOGLE_DRIVE_REFRESH_TOKEN || '').trim();
  const folderId = String(env.GOOGLE_DRIVE_FOLDER_ID || '').trim();
  const tokenEncryptionSecret = String(
    env.GOOGLE_DRIVE_TOKEN_SECRET || env.JWT_SECRET || ''
  ).trim();
  const redirectUri = deriveLocalRedirectUri(env);
  const tokenStoreDir = resolveStoreDir(env);

  const missingEnvVars: string[] = [];
  if (!clientId) missingEnvVars.push('GOOGLE_DRIVE_CLIENT_ID');
  if (!clientSecret) missingEnvVars.push('GOOGLE_DRIVE_CLIENT_SECRET');

  return {
    localDevelopmentOnly: true,
    localDevelopmentAllowed,
    enabled,
    clientId,
    clientSecret,
    redirectUri,
    callbackPath: GOOGLE_DRIVE_CALLBACK_PATH,
    scopes: parseScopes(env.GOOGLE_DRIVE_SCOPES),
    folderId,
    envRefreshToken,
    tokenEncryptionSecret,
    tokenStoreDir,
    tokenFilePath: path.join(tokenStoreDir, 'tokens.enc.json'),
    queueFilePath: path.join(tokenStoreDir, 'upload-queue.json'),
    timeoutMs: parsePositiveInt(env.GOOGLE_DRIVE_TIMEOUT_MS, 30_000),
    maxRetryAttempts: parsePositiveInt(env.GOOGLE_DRIVE_MAX_RETRY_ATTEMPTS, 5),
    retryBaseDelayMs: parsePositiveInt(env.GOOGLE_DRIVE_RETRY_BASE_DELAY_MS, 30_000),
    maxFileBytes: parsePositiveInt(env.GOOGLE_DRIVE_MAX_FILE_BYTES, 10 * 1024 * 1024),
    missingEnvVars,
  };
}
