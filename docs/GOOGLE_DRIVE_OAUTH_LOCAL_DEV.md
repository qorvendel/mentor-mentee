# Google Drive OAuth 2.0 Integration (Local Development Only)

This integration connects the backend API on `http://localhost:5050` to an existing Google Cloud project with the **Google Drive API** enabled.

> **Scope restriction:** This module is strictly for **local development only**. When `NODE_ENV=production` or `RENDER=true`, every `/api/google-drive/*` route fails closed with **HTTP 403**. It does not enable MongoDB, does not modify authentication or student records, and does not perform any deployment.

---

## Exact OAuth Callback URL

Register this exact URL under **Google Cloud Console → APIs & Services → Credentials → your OAuth 2.0 Client ID → Authorized redirect URIs**:

```text
http://localhost:5050/api/google-drive/oauth/callback
```

This value is derived directly from the mounted Express route:

- Router mount (`backend/src/index.ts`): `/api/google-drive` (`GOOGLE_DRIVE_ROUTE_PREFIX`)
- Callback subpath (`backend/src/modules/google-drive/google-drive.routes.ts`): `/oauth/callback` (`GOOGLE_DRIVE_OAUTH_CALLBACK_SUBPATH`)
- Combined callback path: `/api/google-drive/oauth/callback` (`GOOGLE_DRIVE_CALLBACK_PATH`)
- Default local backend port: `5050` (`PORT`)

If `GOOGLE_DRIVE_REDIRECT_URI` is set in `backend/.env`, `deriveLocalRedirectUri()` enforces that it uses `http://`, targets a loopback host (`localhost`, `127.0.0.1`, `::1`), has no query string or fragment, and matches `/api/google-drive/oauth/callback` exactly.

---

## Environment Variables (`backend/.env`)

Never commit real credentials or tokens. Configure the values locally in `backend/.env`:

| Variable | Required | Default / Example | Notes |
| --- | --- | --- | --- |
| `GOOGLE_DRIVE_ENABLED` | No | `true` | Set `false` to disable OAuth initiation locally |
| `GOOGLE_DRIVE_CLIENT_ID` | Yes | `<oauth-client-id>` | From your existing Google Cloud project |
| `GOOGLE_DRIVE_CLIENT_SECRET` | Yes | `<oauth-client-secret>` | Backend-only secret; never exposed |
| `GOOGLE_DRIVE_REDIRECT_URI` | No | `http://localhost:5050/api/google-drive/oauth/callback` | Must match the implemented loopback callback route |
| `GOOGLE_DRIVE_SCOPES` | No | `https://www.googleapis.com/auth/drive.file` | Least-privilege scope by default |
| `GOOGLE_DRIVE_FOLDER_ID` | No | *(root Drive)* | Optional parent folder ID for uploaded files |
| `GOOGLE_DRIVE_REFRESH_TOKEN` | No | *(encrypted local store)* | Optional env refresh token (takes precedence over local store) |
| `GOOGLE_DRIVE_TOKEN_SECRET` | Recommended | *(falls back to `JWT_SECRET`)* | Secret used with `scrypt` + AES-256-GCM to encrypt the local token store |
| `GOOGLE_DRIVE_STORE_DIR` | No | `backend/storage/google-drive` | Gitignored directory for `tokens.enc.json` and `upload-queue.json` |
| `GOOGLE_DRIVE_TIMEOUT_MS` | No | `30000` | Request timeout for Google OAuth / Drive calls |
| `GOOGLE_DRIVE_MAX_RETRY_ATTEMPTS` | No | `5` | Maximum scheduled retry backoff attempts recorded per job |
| `GOOGLE_DRIVE_RETRY_BASE_DELAY_MS` | No | `30000` | Base exponential backoff delay for `nextRetryAt` |
| `GOOGLE_DRIVE_MAX_FILE_BYTES` | No | `10485760` | 10 MB upload cap |

---

## Token Storage & Security

- Refresh tokens and access tokens are **never** returned in any HTTP response, HTML callback page, audit log, queue item, or error message.
- Refresh tokens obtained through `/api/google-drive/oauth/callback` are encrypted at rest with **AES-256-GCM** (random 16-byte salt, 12-byte IV, authentication tag, `scrypt`-derived key) and written atomically (`tmp` + `fsync` + `rename`, mode `0600`) to `backend/storage/google-drive/tokens.enc.json`.
- Both `backend/.gitignore` and root `.gitignore` ignore `storage/google-drive/` / `backend/storage/google-drive/`.
- OAuth authorization uses:
  - `access_type=offline` and `prompt=consent` to obtain a refresh token
  - Single-use CSRF `state` (32 random bytes, constant-time comparison, 10-minute TTL)
  - PKCE `S256` (`code_challenge` / `code_verifier`)
- Callback responses set `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, a strict `Content-Security-Policy`, and escape all rendered text.
- Management, OAuth initiation, upload, queue, and retry endpoints enforce `authenticate` + `authorizeExact(ROLES.ADMIN)`.
- `GOOGLE_DRIVE_REFRESH_TOKEN` (if set in env) takes precedence over the local store and cannot be deleted by `/disconnect` (the endpoint reports `envRefreshTokenPresent: true`).

---

## API Endpoints

| Method | Path | Auth | Behavior |
| --- | --- | --- | --- |
| `GET` | `/api/google-drive/status` | `ADMIN` | Non-secret status, derived `redirectUri`, token source (`env` / `store` / `none`), queue counts |
| `GET` | `/api/google-drive/oauth/authorize` | `ADMIN` | Generates Google consent URL with `state` + PKCE `S256` (pass `?redirect=true` for HTTP 302) |
| `GET` | `/api/google-drive/oauth/callback` | Public browser redirect (CSRF `state` + PKCE) | Exchanges `code` server-side and stores encrypted refresh token locally |
| `POST` | `/api/google-drive/disconnect` | `ADMIN` | Revokes stored refresh token (best effort), deletes encrypted token file, clears memory cache |
| `POST` | `/api/google-drive/upload` | `ADMIN` | Uploads a multipart file (`file`) or existing local upload (`documentId`, `fileUrl`, or `localPath` inside `UPLOAD_ROOTS`) while **always preserving the local file**. Returns `201` on upload success or `202` if Drive failed and the file was queued for retry |
| `GET` | `/api/google-drive/queue` | `ADMIN` | Lists Drive upload/sync jobs (`?status=pending\|failed\|uploaded`) with `localFileExists` and `localFilePreserved: true` |
| `POST` | `/api/google-drive/queue/:jobId/retry` | `ADMIN` | Retries one failed/pending upload from the preserved local file |
| `POST` | `/api/google-drive/queue/retry-all` | `ADMIN` | Retries eligible failed/pending jobs in batch |

---

## Local File Preservation & Retry Flow

1. When uploading a new multipart file, the backend saves it first under `UPLOADS_BASE/google-drive/`. Existing local files referenced via `documentId`, `fileUrl`, or `localPath` (confined strictly to `UPLOAD_ROOTS`) are read in place.
2. The backend never moves, modifies, or deletes the local file regardless of whether the Google Drive upload succeeds or fails.
3. On failure (network outage, expired/revoked token, missing OAuth connection, 5xx, timeout), the job is recorded atomically in `backend/storage/google-drive/upload-queue.json` with `status: "failed"`, a sanitized `lastError` (tokens/secrets redacted), `attempts`, and exponential-backoff `nextRetryAt`. The API responds with HTTP `202`.
4. After resolving the connectivity or OAuth issue, call `POST /api/google-drive/queue/:jobId/retry` or `POST /api/google-drive/queue/retry-all` to re-upload the preserved local file.

---

## Offline Test Verification

```powershell
cd "A:\New folder\mini projects\New folder\backend"
npm run test:google-drive
npm run build
```

The test suite uses isolated temporary directories and mocked `fetch` responses so it never modifies real data, uploads, or live Google accounts.
