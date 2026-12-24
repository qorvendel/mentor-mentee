/**
 * GOOGLE DRIVE OAUTH 2.0 (LOCAL DEVELOPMENT ONLY) VERIFICATION
 * ============================================================
 * Fully offline suite using isolated temporary directories and injected fetch.
 * Never touches real backend/data, backend/storage/uploads, or live Google APIs.
 *
 * Run: npm run test:google-drive
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type http from 'http';
import type { Router } from 'express';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ksrce-gdrive-test-'));
const tempDataDir = path.join(tempRoot, 'data');
const tempUploadsDir = path.join(tempRoot, 'uploads');
const tempStoreDir = path.join(tempRoot, 'gdrive-store');
fs.mkdirSync(tempDataDir, { recursive: true });
fs.mkdirSync(tempUploadsDir, { recursive: true });
fs.mkdirSync(tempStoreDir, { recursive: true });

const TEST_JWT_SECRET = 'test-jwt-secret-for-google-drive-oauth-0123456789abcdef';
const TEST_TOKEN_SECRET = 'test-token-encryption-secret-abcdef0123456789';
const TEST_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const TEST_CLIENT_SECRET = 'test-client-secret-SHOULD-NEVER-LEAK';
const TEST_REFRESH_TOKEN = '1//test-refresh-token-SHOULD-NEVER-LEAK';
const TEST_ACCESS_TOKEN = 'ya29.test-access-token-SHOULD-NEVER-LEAK';
const TEST_ENV_REFRESH_TOKEN = '1//env-refresh-token-SHOULD-NEVER-LEAK';

const ORIGINAL_ENV = { ...process.env };
process.env.NODE_ENV = 'test';
process.env.PORT = '5050';
process.env.DATA_DIR = tempDataDir;
process.env.UPLOADS_DIR = tempUploadsDir;
process.env.GOOGLE_DRIVE_STORE_DIR = tempStoreDir;
process.env.JWT_SECRET = TEST_JWT_SECRET;
process.env.GOOGLE_DRIVE_TOKEN_SECRET = TEST_TOKEN_SECRET;
process.env.GOOGLE_DRIVE_CLIENT_ID = TEST_CLIENT_ID;
process.env.GOOGLE_DRIVE_CLIENT_SECRET = TEST_CLIENT_SECRET;
process.env.GOOGLE_DRIVE_ENABLED = 'true';
delete process.env.GOOGLE_DRIVE_REDIRECT_URI;
delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
delete process.env.RENDER;

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Google Drive OAuth 2.0 local-development module', () => {
  let configMod: typeof import('../modules/google-drive/google-drive.config.js');
  let storeMod: typeof import('../modules/google-drive/google-drive-token-store.service.js');
  let serviceMod: typeof import('../modules/google-drive/google-drive.service.js');
  let queueMod: typeof import('../modules/google-drive/google-drive-queue.service.js');
  let server: http.Server;
  let baseUrl = '';
  let adminToken = '';
  let studentToken = '';
  let facultyToken = '';
  let hodToken = '';
  let principalToken = '';
  let directorToken = '';
  let guestToken = '';

  before(async () => {
    const expressMod = await import('express');
    const express = expressMod.default;
    const jwtMod = await import('jsonwebtoken');
    const jwt = jwtMod.default;
    const { connectDB } = await import('../config/database.js');
    const { User } = await import('../models/index.js');
    const { ROLES } = await import('../config/constants.js');
    configMod = await import('../modules/google-drive/google-drive.config.js');
    storeMod = await import('../modules/google-drive/google-drive-token-store.service.js');
    serviceMod = await import('../modules/google-drive/google-drive.service.js');
    queueMod = await import('../modules/google-drive/google-drive-queue.service.js');
    const routesMod = await import('../modules/google-drive/google-drive.routes.js');
    const googleDriveRoutes = ((routesMod as unknown as { default?: Router }).default ??
      (routesMod as unknown as Router));

    await connectDB();

    async function seedUser(role: string, suffix: string) {
      const user = await User.create({
        username: `gdrive_${suffix}`,
        email: `gdrive_${suffix}@ksrce.local`,
        passwordHash: 'not-used-in-jwt-test',
        fullName: `Drive Test ${role}`,
        role,
        isActive: true,
        tokenVersion: 0,
      });
      const token = jwt.sign(
        {
          id: user._id.toString(),
          username: user.username,
          role,
          email: user.email,
          fullName: user.fullName,
          departmentId: null,
          tokenVersion: 0,
          jti: crypto.randomUUID(),
        },
        TEST_JWT_SECRET
      );
      return token;
    }

    adminToken = await seedUser(ROLES.ADMIN, 'admin');
    studentToken = await seedUser(ROLES.STUDENT, 'student');
    facultyToken = await seedUser(ROLES.FACULTY, 'faculty');
    hodToken = await seedUser(ROLES.HOD, 'hod');
    principalToken = await seedUser(ROLES.PRINCIPAL, 'principal');
    directorToken = await seedUser(ROLES.DIRECTOR, 'director');
    guestToken = await seedUser(ROLES.GUEST, 'guest');

    const app = express();
    app.use(express.json());
    app.use(configMod.GOOGLE_DRIVE_ROUTE_PREFIX, googleDriveRoutes);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr !== 'string') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  beforeEach(() => {
    serviceMod.resetGoogleDriveRuntimeStateForTests();
    serviceMod.setGoogleDriveFetchForTests(null);
    process.env.NODE_ENV = 'test';
    process.env.PORT = '5050';
    process.env.GOOGLE_DRIVE_CLIENT_ID = TEST_CLIENT_ID;
    process.env.GOOGLE_DRIVE_CLIENT_SECRET = TEST_CLIENT_SECRET;
    process.env.GOOGLE_DRIVE_TOKEN_SECRET = TEST_TOKEN_SECRET;
    process.env.GOOGLE_DRIVE_ENABLED = 'true';
    delete process.env.GOOGLE_DRIVE_REDIRECT_URI;
    delete process.env.GOOGLE_DRIVE_REFRESH_TOKEN;
    delete process.env.RENDER;
    for (const file of fs.readdirSync(tempStoreDir)) {
      fs.rmSync(path.join(tempStoreDir, file), { force: true });
    }
  });

  after(async () => {
    serviceMod?.setGoogleDriveFetchForTests(null);
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    const { disconnectDB } = await import('../config/database.js');
    await disconnectDB();
    process.env = { ...ORIGINAL_ENV };
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('derives the exact callback URL from the mounted backend route and port 5050', () => {
    const uri = configMod.deriveLocalRedirectUri(process.env);
    assert.equal(configMod.GOOGLE_DRIVE_ROUTE_PREFIX, '/api/google-drive');
    assert.equal(configMod.GOOGLE_DRIVE_CALLBACK_PATH, '/api/google-drive/oauth/callback');
    assert.equal(uri, 'http://localhost:5050/api/google-drive/oauth/callback');

    assert.throws(
      () =>
        configMod.deriveLocalRedirectUri({
          ...process.env,
          GOOGLE_DRIVE_REDIRECT_URI: 'https://example.com/api/google-drive/oauth/callback',
        }),
      /http:\/\/|loopback/i
    );

    assert.throws(
      () =>
        configMod.deriveLocalRedirectUri({
          ...process.env,
          GOOGLE_DRIVE_REDIRECT_URI: 'http://localhost:5050/wrong/callback',
        }),
      /must match the implemented callback route/i
    );

    assert.equal(
      configMod.deriveLocalRedirectUri({
        ...process.env,
        GOOGLE_DRIVE_REDIRECT_URI: 'http://127.0.0.1:5050/api/google-drive/oauth/callback',
      }),
      'http://127.0.0.1:5050/api/google-drive/oauth/callback'
    );
  });

  it('enforces Admin-exact RBAC across management endpoints', async () => {
    const unauth = await fetch(`${baseUrl}/api/google-drive/status`);
    assert.equal(unauth.status, 401);

    for (const [label, token] of [
      ['STUDENT', studentToken],
      ['FACULTY', facultyToken],
      ['HOD', hodToken],
      ['PRINCIPAL', principalToken],
      ['DIRECTOR', directorToken],
      ['GUEST', guestToken],
    ] as const) {
      const res = await fetch(`${baseUrl}/api/google-drive/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 403, `${label} must be refused on /api/google-drive/status`);
    }

    const adminRes = await fetch(`${baseUrl}/api/google-drive/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminRes.status, 200);
    const body = (await adminRes.json()) as any;
    assert.equal(body.data.redirectUri, 'http://localhost:5050/api/google-drive/oauth/callback');
    assert.equal(body.data.localDevelopmentOnly, true);
    assert.equal(body.data.hasRefreshToken, false);
    assert.ok(!JSON.stringify(body).includes(TEST_CLIENT_SECRET));
  });

  it('fails closed outside local development (NODE_ENV=production or RENDER=true)', async () => {
    process.env.NODE_ENV = 'production';
    const prodStatus = await fetch(`${baseUrl}/api/google-drive/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(prodStatus.status, 403);

    const prodCallback = await fetch(
      `${baseUrl}/api/google-drive/oauth/callback?code=abc&state=xyz`,
      { headers: { Accept: 'application/json' } }
    );
    assert.equal(prodCallback.status, 403);

    process.env.NODE_ENV = 'test';
    process.env.RENDER = 'true';
    const renderAuth = await fetch(`${baseUrl}/api/google-drive/oauth/authorize`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(renderAuth.status, 403);
  });

  it('completes OAuth authorize + callback with PKCE, single-use state, and AES-256-GCM encrypted token storage', async () => {
    let tokenRequestBody = '';
    serviceMod.setGoogleDriveFetchForTests(async (url, init) => {
      if (url === configMod.GOOGLE_DRIVE_TOKEN_ENDPOINT) {
        tokenRequestBody = String(init?.body || '');
        return makeJsonResponse({
          access_token: TEST_ACCESS_TOKEN,
          refresh_token: TEST_REFRESH_TOKEN,
          expires_in: 3600,
          scope: 'https://www.googleapis.com/auth/drive.file',
          token_type: 'Bearer',
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const authRes = await fetch(`${baseUrl}/api/google-drive/oauth/authorize`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(authRes.status, 200);
    const authJson = (await authRes.json()) as any;
    const authUrl = new URL(authJson.data.authorizationUrl);

    assert.equal(authUrl.origin + authUrl.pathname, configMod.GOOGLE_DRIVE_AUTH_ENDPOINT);
    assert.equal(authUrl.searchParams.get('client_id'), TEST_CLIENT_ID);
    assert.equal(
      authUrl.searchParams.get('redirect_uri'),
      'http://localhost:5050/api/google-drive/oauth/callback'
    );
    assert.equal(authUrl.searchParams.get('access_type'), 'offline');
    assert.equal(authUrl.searchParams.get('prompt'), 'consent');
    assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
    const state = authUrl.searchParams.get('state') || '';
    const challenge = authUrl.searchParams.get('code_challenge') || '';
    assert.ok(state.length >= 64);
    assert.ok(challenge.length > 20);

    // Invalid state must fail
    const badState = await fetch(
      `${baseUrl}/api/google-drive/oauth/callback?code=auth-code&state=bad-state`,
      { headers: { Accept: 'application/json' } }
    );
    assert.equal(badState.status, 400);

    // Valid callback succeeds and NEVER returns tokens
    const cbRes = await fetch(
      `${baseUrl}/api/google-drive/oauth/callback?code=valid-auth-code&state=${encodeURIComponent(state)}`,
      { headers: { Accept: 'application/json' } }
    );
    assert.equal(cbRes.status, 200);
    assert.equal(cbRes.headers.get('cache-control'), 'no-store');
    const cbText = await cbRes.text();
    assert.ok(!cbText.includes(TEST_REFRESH_TOKEN));
    assert.ok(!cbText.includes(TEST_ACCESS_TOKEN));
    assert.ok(!cbText.includes(TEST_CLIENT_SECRET));
    const cbJson = JSON.parse(cbText);
    assert.equal(cbJson.data.connected, true);
    assert.equal(cbJson.data.hasRefreshToken, true);

    // Confirm PKCE verifier and exact redirect URI were sent to Google
    const sentParams = new URLSearchParams(tokenRequestBody);
    assert.equal(sentParams.get('grant_type'), 'authorization_code');
    assert.equal(sentParams.get('code'), 'valid-auth-code');
    assert.equal(
      sentParams.get('redirect_uri'),
      'http://localhost:5050/api/google-drive/oauth/callback'
    );
    const verifier = sentParams.get('code_verifier') || '';
    const recomputed = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    assert.equal(recomputed, challenge);

    // Replaying the same state must fail
    const replay = await fetch(
      `${baseUrl}/api/google-drive/oauth/callback?code=valid-auth-code&state=${encodeURIComponent(state)}`,
      { headers: { Accept: 'application/json' } }
    );
    assert.equal(replay.status, 400);

    // Verify encrypted store file does NOT contain plaintext tokens
    const cfg = configMod.readGoogleDriveConfig(process.env);
    const rawStore = fs.readFileSync(cfg.tokenFilePath, 'utf8');
    assert.ok(!rawStore.includes(TEST_REFRESH_TOKEN));
    assert.ok(!rawStore.includes(TEST_ACCESS_TOKEN));
    const envelope = JSON.parse(rawStore);
    assert.equal(envelope.algorithm, 'aes-256-gcm');

    // Wrong decryption secret must fail
    assert.throws(
      () =>
        storeMod.loadStoredTokens({
          ...cfg,
          tokenEncryptionSecret: 'wrong-secret',
        }),
      /Unable to decrypt/i
    );

    // Status exposes metadata only
    const statusRes = await fetch(`${baseUrl}/api/google-drive/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const statusText = await statusRes.text();
    assert.ok(!statusText.includes(TEST_REFRESH_TOKEN));
    assert.ok(!statusText.includes(TEST_ACCESS_TOKEN));
    const statusJson = JSON.parse(statusText);
    assert.equal(statusJson.data.tokenSource, 'store');
    assert.equal(statusJson.data.hasRefreshToken, true);
  });

  it('escapes HTML error messages in browser OAuth callbacks', async () => {
    const res = await fetch(
      `${baseUrl}/api/google-drive/oauth/callback?error=access_denied&error_description=${encodeURIComponent('<script>alert(1)</script>')}`,
      { headers: { Accept: 'text/html' } }
    );
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    const html = await res.text();
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  });

  it('prefers GOOGLE_DRIVE_REFRESH_TOKEN env var over local store without exposing it', async () => {
    const cfg = configMod.readGoogleDriveConfig(process.env);
    storeMod.saveStoredTokens(cfg, {
      refreshToken: TEST_REFRESH_TOKEN,
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    process.env.GOOGLE_DRIVE_REFRESH_TOKEN = TEST_ENV_REFRESH_TOKEN;
    const statusRes = await fetch(`${baseUrl}/api/google-drive/status`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const statusText = await statusRes.text();
    assert.ok(!statusText.includes(TEST_ENV_REFRESH_TOKEN));
    assert.ok(!statusText.includes(TEST_REFRESH_TOKEN));
    assert.equal(JSON.parse(statusText).data.tokenSource, 'env');
  });

  it('preserves local file on upload failure, sanitizes errors, retries cleanly, and supports retry-all', async () => {
    const docsDir = path.join(tempUploadsDir, 'documents');
    fs.mkdirSync(docsDir, { recursive: true });
    const sampleBytes = Buffer.from('%PDF-1.4\n%local preservation test\n', 'utf8');
    const sampleSha = crypto.createHash('sha256').update(sampleBytes).digest('hex');
    const samplePath = path.join(docsDir, 'sample-preserve.pdf');
    fs.writeFileSync(samplePath, sampleBytes);

    // Seed stored token
    const cfg = configMod.readGoogleDriveConfig(process.env);
    storeMod.saveStoredTokens(cfg, {
      refreshToken: TEST_REFRESH_TOKEN,
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    let uploadCallCount = 0;
    let refreshCallCount = 0;
    let shouldFail = true;

    serviceMod.setGoogleDriveFetchForTests(async (url) => {
      if (url === configMod.GOOGLE_DRIVE_TOKEN_ENDPOINT) {
        refreshCallCount++;
        return makeJsonResponse({
          access_token: `${TEST_ACCESS_TOKEN}-${refreshCallCount}`,
          expires_in: 3600,
        });
      }
      if (url === configMod.GOOGLE_DRIVE_UPLOAD_ENDPOINT) {
        uploadCallCount++;
        if (shouldFail) {
          return makeJsonResponse(
            {
              error: {
                message: `Transient Drive error with secret ${TEST_REFRESH_TOKEN} and Bearer ${TEST_ACCESS_TOKEN}`,
              },
            },
            503
          );
        }
        return makeJsonResponse({
          id: `drive-file-${uploadCallCount}`,
          name: 'sample-preserve.pdf',
          webViewLink: `https://drive.google.com/file/d/drive-file-${uploadCallCount}/view`,
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    // 1. Failing upload must return 202 and preserve local file verbatim
    const failRes = await fetch(`${baseUrl}/api/google-drive/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localPath: samplePath, fileName: 'sample-preserve.pdf' }),
    });
    assert.equal(failRes.status, 202);
    const failText = await failRes.text();
    assert.ok(!failText.includes(TEST_REFRESH_TOKEN));
    assert.ok(!failText.includes(TEST_ACCESS_TOKEN));
    const failJson = JSON.parse(failText);
    assert.equal(failJson.data.uploaded, false);
    assert.equal(failJson.data.localFilePreserved, true);
    assert.equal(failJson.data.queueItem.status, 'failed');
    assert.equal(failJson.data.queueItem.attempts, 1);
    assert.equal(failJson.data.queueItem.sha256, sampleSha);
    assert.ok(fs.existsSync(samplePath));
    assert.deepEqual(fs.readFileSync(samplePath), sampleBytes);

    const jobId = failJson.data.queueItem.id;

    // 2. Retry single job after Drive recovers
    shouldFail = false;
    const retryRes = await fetch(`${baseUrl}/api/google-drive/queue/${jobId}/retry`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(retryRes.status, 200);
    const retryJson = (await retryRes.json()) as any;
    assert.equal(retryJson.data.uploaded, true);
    assert.equal(retryJson.data.localFilePreserved, true);
    assert.equal(retryJson.data.queueItem.status, 'uploaded');
    assert.equal(retryJson.data.queueItem.attempts, 2);
    assert.ok(String(retryJson.data.queueItem.driveFileId).startsWith('drive-file-'));
    assert.ok(fs.existsSync(samplePath));
    assert.deepEqual(fs.readFileSync(samplePath), sampleBytes);

    // 3. Queue retry-all handles remaining failed jobs cleanly
    shouldFail = true;
    const fail2 = await fetch(`${baseUrl}/api/google-drive/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fileUrl: '/uploads/documents/sample-preserve.pdf' }),
    });
    assert.equal(fail2.status, 202);

    shouldFail = false;
    const retryAllRes = await fetch(`${baseUrl}/api/google-drive/queue/retry-all`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(retryAllRes.status, 200);
    const retryAllJson = (await retryAllRes.json()) as any;
    assert.equal(retryAllJson.data.attempted, 1);
    assert.equal(retryAllJson.data.succeeded, 1);
    assert.equal(retryAllJson.data.failed, 0);

    const queueList = await queueMod.listQueueItems(cfg, 'uploaded');
    assert.equal(queueList.length, 2);
  });

  it('refreshes access token once on HTTP 401 during upload and supports multipart upload with local retention', async () => {
    const cfg = configMod.readGoogleDriveConfig(process.env);
    storeMod.saveStoredTokens(cfg, {
      refreshToken: TEST_REFRESH_TOKEN,
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    let refreshCount = 0;
    let uploadAttempts = 0;
    serviceMod.setGoogleDriveFetchForTests(async (url) => {
      if (url === configMod.GOOGLE_DRIVE_TOKEN_ENDPOINT) {
        refreshCount++;
        return makeJsonResponse({
          access_token: `${TEST_ACCESS_TOKEN}-v${refreshCount}`,
          expires_in: 3600,
        });
      }
      if (url === configMod.GOOGLE_DRIVE_UPLOAD_ENDPOINT) {
        uploadAttempts++;
        if (uploadAttempts === 1) {
          return makeJsonResponse({ error: { message: 'Invalid Credentials' } }, 401);
        }
        return makeJsonResponse({ id: 'drive-after-refresh', name: 'multipart.txt' });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const form = new FormData();
    form.append('file', new Blob(['hello google drive'], { type: 'text/plain' }), 'multipart.txt');

    const res = await fetch(`${baseUrl}/api/google-drive/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });
    assert.equal(res.status, 201);
    const json = (await res.json()) as any;
    assert.equal(json.data.uploaded, true);
    assert.equal(json.data.localFilePreserved, true);
    assert.equal(json.data.queueItem.driveFileId, 'drive-after-refresh');
    assert.equal(json.data.queueItem.localFileExists, true);
    assert.equal(refreshCount, 2);
    assert.equal(uploadAttempts, 2);
  });

  it('rejects path traversal outside UPLOAD_ROOTS', async () => {
    const outsideFile = path.join(tempRoot, 'outside-secret.txt');
    fs.writeFileSync(outsideFile, 'must-not-read');

    const res = await fetch(`${baseUrl}/api/google-drive/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ localPath: outsideFile }),
    });
    assert.equal(res.status, 400);
  });

  it('revokes and removes encrypted local token store on disconnect', async () => {
    const cfg = configMod.readGoogleDriveConfig(process.env);
    storeMod.saveStoredTokens(cfg, {
      refreshToken: TEST_REFRESH_TOKEN,
      connectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    let revokedUrl = '';
    serviceMod.setGoogleDriveFetchForTests(async (url) => {
      revokedUrl = url;
      return new Response('', { status: 200 });
    });

    const res = await fetch(`${baseUrl}/api/google-drive/disconnect`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(res.status, 200);
    const json = (await res.json()) as any;
    assert.equal(json.data.disconnected, true);
    assert.equal(json.data.storeFileRemoved, true);
    assert.equal(json.data.revokedRemote, true);
    assert.equal(revokedUrl, configMod.GOOGLE_DRIVE_REVOKE_ENDPOINT);
    assert.equal(fs.existsSync(cfg.tokenFilePath), false);
  });
});
