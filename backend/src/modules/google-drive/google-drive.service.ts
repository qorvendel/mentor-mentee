import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  GOOGLE_DRIVE_AUTH_ENDPOINT,
  GOOGLE_DRIVE_REVOKE_ENDPOINT,
  GOOGLE_DRIVE_TOKEN_ENDPOINT,
  GOOGLE_DRIVE_UPLOAD_ENDPOINT,
  readGoogleDriveConfig,
  type GoogleDriveConfig,
} from './google-drive.config.js';
import {
  deleteStoredTokens,
  loadStoredTokens,
  resolveEffectiveRefreshToken,
  saveStoredTokens,
} from './google-drive-token-store.service.js';
import {
  computeNextRetryIso,
  createQueueItem,
  getQueueItem,
  listQueueItems,
  toPublicQueueItem,
  updateQueueItem,
  type DriveQueueItem,
  type PublicDriveQueueItem,
} from './google-drive-queue.service.js';

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

let fetchImpl: FetchLike = (input, init) => fetch(input, init);

/** Test hook: inject a mocked fetch implementation. Pass null to restore native fetch. */
export function setGoogleDriveFetchForTests(fn: FetchLike | null): void {
  fetchImpl = fn || ((input, init) => fetch(input, init));
}

interface PendingOAuthState {
  userId: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
  expiresAt: number;
}

const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 50;
const pendingStates = new Map<string, PendingOAuthState>();

interface CachedAccessToken {
  cacheKey: string;
  accessToken: string;
  expiresAt: number;
}

let cachedAccessToken: CachedAccessToken | null = null;

/** Test helper: clear in-memory OAuth state and cached access tokens. */
export function resetGoogleDriveRuntimeStateForTests(): void {
  pendingStates.clear();
  cachedAccessToken = null;
}

function pruneExpiredStates(now: number = Date.now()): void {
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) {
      pendingStates.delete(key);
    }
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
}

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = toBase64Url(crypto.randomBytes(48));
  const codeChallenge = toBase64Url(crypto.createHash('sha256').update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function sanitizeGoogleDriveError(raw: unknown, config?: GoogleDriveConfig): string {
  let msg =
    raw instanceof Error ? raw.message : typeof raw === 'string' ? raw : 'Google Drive operation failed.';

  const secrets = [
    config?.clientSecret,
    config?.envRefreshToken,
    config?.tokenEncryptionSecret,
    cachedAccessToken?.accessToken,
  ].filter((v): v is string => Boolean(v && v.length >= 6));

  for (const secret of secrets) {
    msg = msg.split(secret).join('[REDACTED]');
  }

  msg = msg
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/ya29\.[A-Za-z0-9\-._]+/g, '[REDACTED]')
    .replace(/1\/\/[A-Za-z0-9\-._]+/g, '[REDACTED]')
    .replace(/(refresh_token|access_token|client_secret)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/[\r\n]+/g, ' ')
    .trim();

  return msg.slice(0, 400) || 'Google Drive operation failed.';
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface GoogleDrivePublicStatus {
  localDevelopmentOnly: true;
  localDevelopmentAllowed: boolean;
  enabled: boolean;
  configured: boolean;
  missingEnvVars: string[];
  redirectUri: string;
  callbackPath: string;
  scopes: string[];
  folderIdConfigured: boolean;
  tokenSource: 'env' | 'store' | 'none';
  hasRefreshToken: boolean;
  tokenStoreEncryptionConfigured: boolean;
  connectedAt?: string;
  updatedAt?: string;
  tokenStoreError?: string;
  queue: {
    pending: number;
    failed: number;
    uploaded: number;
  };
}

export async function getGoogleDrivePublicStatus(
  config: GoogleDriveConfig = readGoogleDriveConfig()
): Promise<GoogleDrivePublicStatus> {
  let tokenSource: 'env' | 'store' | 'none' = 'none';
  let hasRefreshToken = false;
  let connectedAt: string | undefined;
  let updatedAt: string | undefined;
  let tokenStoreError: string | undefined;

  try {
    const resolved = resolveEffectiveRefreshToken(config);
    tokenSource = resolved.source;
    hasRefreshToken = Boolean(resolved.refreshToken);
    connectedAt = resolved.connectedAt;
    updatedAt = resolved.updatedAt;
  } catch (err) {
    tokenStoreError = sanitizeGoogleDriveError(err, config);
  }

  let queueCounts = { pending: 0, failed: 0, uploaded: 0 };
  try {
    const items = await listQueueItems(config);
    queueCounts = {
      pending: items.filter((i) => i.status === 'pending').length,
      failed: items.filter((i) => i.status === 'failed').length,
      uploaded: items.filter((i) => i.status === 'uploaded').length,
    };
  } catch {
    // Queue metadata errors must not hide connection status.
  }

  return {
    localDevelopmentOnly: true,
    localDevelopmentAllowed: config.localDevelopmentAllowed,
    enabled: config.enabled,
    configured: config.missingEnvVars.length === 0,
    missingEnvVars: config.missingEnvVars,
    redirectUri: config.redirectUri,
    callbackPath: config.callbackPath,
    scopes: config.scopes,
    folderIdConfigured: Boolean(config.folderId),
    tokenSource,
    hasRefreshToken,
    tokenStoreEncryptionConfigured: Boolean(config.tokenEncryptionSecret),
    ...(connectedAt ? { connectedAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(tokenStoreError ? { tokenStoreError } : {}),
    queue: queueCounts,
  };
}

export function createAuthorizationRequest(
  userId: string,
  config: GoogleDriveConfig = readGoogleDriveConfig()
): { authorizationUrl: string; redirectUri: string; callbackPath: string; stateExpiresAt: string } {
  if (!config.localDevelopmentAllowed) {
    throw new Error('Google Drive OAuth integration is restricted to local development only.');
  }
  if (!config.enabled) {
    throw new Error('Google Drive integration is disabled (GOOGLE_DRIVE_ENABLED=false).');
  }
  if (config.missingEnvVars.length > 0) {
    throw new Error(
      `Google Drive OAuth is not configured. Missing environment variables: ${config.missingEnvVars.join(', ')}.`
    );
  }

  const now = Date.now();
  pruneExpiredStates(now);

  const state = crypto.randomBytes(32).toString('hex');
  const { codeVerifier, codeChallenge } = createPkcePair();
  const expiresAt = now + OAUTH_STATE_TTL_MS;

  pendingStates.set(state, {
    userId,
    codeVerifier,
    redirectUri: config.redirectUri,
    createdAt: now,
    expiresAt,
  });

  const url = new URL(GOOGLE_DRIVE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', config.scopes.join(' '));
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');

  return {
    authorizationUrl: url.toString(),
    redirectUri: config.redirectUri,
    callbackPath: config.callbackPath,
    stateExpiresAt: new Date(expiresAt).toISOString(),
  };
}

function consumeOAuthState(incomingState: string): PendingOAuthState | null {
  const now = Date.now();
  pruneExpiredStates(now);
  if (!incomingState) return null;

  for (const [storedState, entry] of pendingStates.entries()) {
    if (safeEqualStrings(storedState, incomingState)) {
      pendingStates.delete(storedState);
      return entry.expiresAt > now ? entry : null;
    }
  }
  return null;
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeAuthorizationCode(
  params: { code: string; state: string },
  config: GoogleDriveConfig = readGoogleDriveConfig()
): Promise<{ connected: true; hasRefreshToken: true; scope: string; connectedByUserId: string; redirectUri: string }> {
  if (!config.localDevelopmentAllowed) {
    throw new Error('Google Drive OAuth integration is restricted to local development only.');
  }
  if (config.missingEnvVars.length > 0) {
    throw new Error(
      `Google Drive OAuth is not configured. Missing environment variables: ${config.missingEnvVars.join(', ')}.`
    );
  }
  if (!config.tokenEncryptionSecret) {
    throw new Error(
      'Cannot store Google Drive refresh token securely without GOOGLE_DRIVE_TOKEN_SECRET or JWT_SECRET.'
    );
  }

  const stateEntry = consumeOAuthState(params.state);
  if (!stateEntry) {
    throw new Error('Invalid or expired OAuth state parameter. Start authorization again.');
  }

  const body = new URLSearchParams({
    code: params.code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: stateEntry.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: stateEntry.codeVerifier,
  });

  const resp = await fetchWithTimeout(
    GOOGLE_DRIVE_TOKEN_ENDPOINT,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    config.timeoutMs
  );

  const payload = (await resp.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!resp.ok || !payload.access_token) {
    const errText = payload.error_description || payload.error || `HTTP ${resp.status}`;
    throw new Error(sanitizeGoogleDriveError(`Token exchange failed: ${errText}`, config));
  }

  const existing = loadStoredTokens(config);
  const refreshToken = payload.refresh_token || existing?.refreshToken || '';
  if (!refreshToken) {
    throw new Error(
      'Google did not return a refresh token. Re-authorize with consent enabled or revoke prior access in your Google Account permissions.'
    );
  }

  const nowIso = new Date().toISOString();
  const expiresAt = Date.now() + Number(payload.expires_in || 3600) * 1000;
  const scope = payload.scope || config.scopes.join(' ');

  saveStoredTokens(config, {
    refreshToken,
    accessToken: payload.access_token,
    expiresAt,
    scope,
    tokenType: payload.token_type || 'Bearer',
    connectedAt: existing?.connectedAt || nowIso,
    updatedAt: nowIso,
    connectedByUserId: stateEntry.userId,
  });

  cachedAccessToken = {
    cacheKey: `${config.tokenFilePath}:${refreshToken.slice(-8)}`,
    accessToken: payload.access_token,
    expiresAt,
  };

  return {
    connected: true,
    hasRefreshToken: true,
    scope,
    connectedByUserId: stateEntry.userId,
    redirectUri: stateEntry.redirectUri,
  };
}

export async function getAccessToken(
  config: GoogleDriveConfig = readGoogleDriveConfig(),
  forceRefresh: boolean = false
): Promise<string> {
  if (config.missingEnvVars.length > 0) {
    throw new Error(
      `Google Drive OAuth is not configured. Missing environment variables: ${config.missingEnvVars.join(', ')}.`
    );
  }

  const resolved = resolveEffectiveRefreshToken(config);
  if (!resolved.refreshToken) {
    throw new Error(
      'Google Drive is not connected. Complete local OAuth authorization or set GOOGLE_DRIVE_REFRESH_TOKEN.'
    );
  }

  const cacheKey = `${resolved.source}:${config.tokenFilePath}:${crypto
    .createHash('sha256')
    .update(resolved.refreshToken)
    .digest('hex')
    .slice(0, 12)}`;

  if (
    !forceRefresh &&
    cachedAccessToken &&
    cachedAccessToken.cacheKey === cacheKey &&
    cachedAccessToken.expiresAt - 60_000 > Date.now()
  ) {
    return cachedAccessToken.accessToken;
  }

  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: resolved.refreshToken,
    grant_type: 'refresh_token',
  });

  const resp = await fetchWithTimeout(
    GOOGLE_DRIVE_TOKEN_ENDPOINT,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    config.timeoutMs
  );

  const payload = (await resp.json().catch(() => ({}))) as GoogleTokenResponse;
  if (!resp.ok || !payload.access_token) {
    const errText = payload.error_description || payload.error || `HTTP ${resp.status}`;
    throw new Error(sanitizeGoogleDriveError(`Access token refresh failed: ${errText}`, config));
  }

  const expiresAt = Date.now() + Number(payload.expires_in || 3600) * 1000;
  cachedAccessToken = {
    cacheKey,
    accessToken: payload.access_token,
    expiresAt,
  };

  if (resolved.source === 'store' && payload.refresh_token && config.tokenEncryptionSecret) {
    const existing = loadStoredTokens(config);
    if (existing) {
      saveStoredTokens(config, {
        ...existing,
        refreshToken: payload.refresh_token,
        accessToken: payload.access_token,
        expiresAt,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return payload.access_token;
}

export async function disconnectGoogleDrive(
  config: GoogleDriveConfig = readGoogleDriveConfig()
): Promise<{
  disconnected: true;
  storeFileRemoved: boolean;
  revokedRemote: boolean;
  envRefreshTokenPresent: boolean;
}> {
  let revokedRemote = false;
  let storedToken: string | null = null;

  try {
    storedToken = loadStoredTokens(config)?.refreshToken || null;
  } catch {
    storedToken = null;
  }

  if (storedToken) {
    try {
      const body = new URLSearchParams({ token: storedToken });
      const resp = await fetchWithTimeout(
        GOOGLE_DRIVE_REVOKE_ENDPOINT,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        },
        config.timeoutMs
      );
      revokedRemote = resp.ok;
    } catch {
      revokedRemote = false;
    }
  }

  const storeFileRemoved = deleteStoredTokens(config);
  cachedAccessToken = null;

  return {
    disconnected: true,
    storeFileRemoved,
    revokedRemote,
    envRefreshTokenPresent: Boolean(config.envRefreshToken),
  };
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  fileBytes: Buffer,
  mimeType: string
): { contentType: string; body: Buffer } {
  const boundary = `ksrce_drive_${crypto.randomBytes(12).toString('hex')}`;
  const safeMimeType = String(mimeType || 'application/octet-stream').replace(/[\r\n]/g, '').trim() || 'application/octet-stream';
  const headerPart = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${safeMimeType}\r\n\r\n`,
    'utf8'
  );
  const footerPart = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body: Buffer.concat([headerPart, fileBytes, footerPart]),
  };
}

function computeFileSha256(filePath: string): { sha256: string; sizeBytes: number; buffer: Buffer } {
  const buffer = fs.readFileSync(filePath);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { sha256, sizeBytes: buffer.length, buffer };
}

interface DriveUploadApiResponse {
  id?: string;
  name?: string;
  webViewLink?: string;
  error?: { message?: string };
}

async function performDriveMultipartUpload(
  item: DriveQueueItem,
  config: GoogleDriveConfig
): Promise<{ driveFileId: string; driveWebViewLink?: string }> {
  if (!fs.existsSync(item.localPath)) {
    throw new Error('Local file is missing on disk and cannot be uploaded.');
  }

  const { buffer } = computeFileSha256(item.localPath);
  const metadata: Record<string, unknown> = {
    name: item.fileName,
    ...(item.folderId ? { parents: [item.folderId] } : {}),
  };

  const { contentType, body } = buildMultipartBody(metadata, buffer, item.mimeType);

  let accessToken = await getAccessToken(config, false);
  let resp = await fetchWithTimeout(
    GOOGLE_DRIVE_UPLOAD_ENDPOINT,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': contentType,
      },
      body: new Uint8Array(body),
    },
    config.timeoutMs
  );

  if (resp.status === 401) {
    accessToken = await getAccessToken(config, true);
    resp = await fetchWithTimeout(
      GOOGLE_DRIVE_UPLOAD_ENDPOINT,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': contentType,
        },
        body: new Uint8Array(body),
      },
      config.timeoutMs
    );
  }

  const payload = (await resp.json().catch(() => ({}))) as DriveUploadApiResponse;
  if (!resp.ok || !payload.id) {
    const errText = payload?.error?.message || `HTTP ${resp.status}`;
    throw new Error(sanitizeGoogleDriveError(`Google Drive upload failed: ${errText}`, config));
  }

  return {
    driveFileId: payload.id,
    ...(payload.webViewLink ? { driveWebViewLink: payload.webViewLink } : {}),
  };
}

async function attemptQueueUpload(
  jobId: string,
  config: GoogleDriveConfig
): Promise<{ uploaded: boolean; localFilePreserved: boolean; queueItem: PublicDriveQueueItem }> {
  const existing = await getQueueItem(config, jobId);
  if (!existing) {
    throw new Error('Google Drive upload queue job not found.');
  }

  const localFilePreserved = fs.existsSync(existing.localPath);
  if (existing.status === 'uploaded') {
    return {
      uploaded: true,
      localFilePreserved,
      queueItem: toPublicQueueItem(existing),
    };
  }

  const attemptNumber = existing.attempts + 1;
  const attemptedAt = new Date().toISOString();

  try {
    const uploaded = await performDriveMultipartUpload(existing, config);
    const updated = await updateQueueItem(config, jobId, (prev) => ({
      ...prev,
      status: 'uploaded',
      attempts: attemptNumber,
      lastAttemptAt: attemptedAt,
      lastError: undefined,
      nextRetryAt: undefined,
      driveFileId: uploaded.driveFileId,
      driveWebViewLink: uploaded.driveWebViewLink,
    }));
    return {
      uploaded: true,
      localFilePreserved: fs.existsSync(existing.localPath),
      queueItem: toPublicQueueItem(updated!),
    };
  } catch (err) {
    const safeError = sanitizeGoogleDriveError(err, config);
    const updated = await updateQueueItem(config, jobId, (prev) => ({
      ...prev,
      status: 'failed',
      attempts: attemptNumber,
      lastAttemptAt: attemptedAt,
      lastError: safeError,
      nextRetryAt:
        attemptNumber < prev.maxAttempts
          ? computeNextRetryIso(attemptNumber, config.retryBaseDelayMs)
          : undefined,
    }));
    return {
      uploaded: false,
      localFilePreserved: fs.existsSync(existing.localPath),
      queueItem: toPublicQueueItem(updated!),
    };
  }
}

export async function uploadLocalFileToDrive(
  input: {
    localPath: string;
    fileName?: string;
    mimeType?: string;
    fileUrl?: string;
    documentId?: string;
    folderId?: string;
  },
  config: GoogleDriveConfig = readGoogleDriveConfig()
): Promise<{ uploaded: boolean; localFilePreserved: boolean; queueItem: PublicDriveQueueItem }> {
  if (!config.localDevelopmentAllowed) {
    throw new Error('Google Drive OAuth integration is restricted to local development only.');
  }

  const resolvedPath = path.resolve(input.localPath);
  if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
    throw new Error('Local file does not exist.');
  }

  const { sha256, sizeBytes } = computeFileSha256(resolvedPath);
  if (sizeBytes > config.maxFileBytes) {
    throw new Error(`File exceeds maximum Google Drive upload size (${config.maxFileBytes} bytes).`);
  }

  const fileName = (input.fileName || path.basename(resolvedPath)).slice(0, 200);
  const mimeType = input.mimeType || 'application/octet-stream';
  const folderId = String(input.folderId || config.folderId || '').trim() || undefined;

  const job = await createQueueItem(config, {
    status: 'pending',
    localPath: resolvedPath,
    fileUrl: input.fileUrl,
    documentId: input.documentId,
    fileName,
    mimeType,
    sizeBytes,
    sha256,
    folderId,
  });

  return attemptQueueUpload(job.id, config);
}

export async function retryDriveUploadJob(
  jobId: string,
  config: GoogleDriveConfig = readGoogleDriveConfig()
): Promise<{ uploaded: boolean; localFilePreserved: boolean; queueItem: PublicDriveQueueItem }> {
  if (!config.localDevelopmentAllowed) {
    throw new Error('Google Drive OAuth integration is restricted to local development only.');
  }
  return attemptQueueUpload(jobId, config);
}

export async function retryAllFailedDriveUploads(
  config: GoogleDriveConfig = readGoogleDriveConfig(),
  limit: number = 25
): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
  results: Array<{ uploaded: boolean; localFilePreserved: boolean; queueItem: PublicDriveQueueItem }>;
}> {
  if (!config.localDevelopmentAllowed) {
    throw new Error('Google Drive OAuth integration is restricted to local development only.');
  }

  const items = await listQueueItems(config);
  const eligible = items
    .filter((item) => item.status === 'failed' || item.status === 'pending')
    .slice(0, Math.max(1, Math.min(limit, 100)));

  const results: Array<{ uploaded: boolean; localFilePreserved: boolean; queueItem: PublicDriveQueueItem }> = [];
  let succeeded = 0;
  let failed = 0;

  for (const item of eligible) {
    const res = await attemptQueueUpload(item.id, config);
    results.push(res);
    if (res.uploaded) succeeded++;
    else failed++;
  }

  return {
    attempted: results.length,
    succeeded,
    failed,
    results,
  };
}
