# Production Deployment & Recovery Runbook

**Scope.** Digital Mentor–Mentee Management System, JSON-file persistence.
This runbook describes operator steps only. It contains **environment variable
names, not values**. No command here writes to live data unless explicitly
labelled as a production action.

> ## Honest readiness statement
>
> The application still uses **temporary local JSON/file storage**. It is safe
> only on a **single instance with a persistent disk**. It is not a database:
> there is no indexing, no distributed transaction, no shared rate-limit store
> and no multi-instance failover. Do not deploy horizontally. The production
> guard fails closed on missing/placeholder `JWT_SECRET`,
> missing/wildcard/localhost `CLIENT_URL`, ephemeral `DATA_DIR` / `UPLOADS_DIR`,
> a declared instance count other than `1`, and enabled scheduled backups
> without a complete off-host destination. Runtime verification on Render is
> `NOT VERIFIED` until an operator completes the checklist below.

---

## 1. Required environment variables

### Backend (Render web service)

| Variable | Purpose | Notes |
|---|---|---|
| `NODE_ENV` | Enables production guards | Set to `production`. |
| `JWT_SECRET` | Signs session tokens | Generate a unique strong value in the platform secret store. Missing or repository-placeholder values are fatal. Never commit or print it. |
| `JWT_EXPIRES_IN` | Token lifetime | Blueprint sets `7d`. Shorten only with a session-expiry compatibility review. |
| `CLIENT_URL` | Exact browser origin allowlist | Comma-separated full public origins. Wildcards and localhost entries are fatal in production. The blueprint derives it from the frontend service's public URL. |
| `TRUST_PROXY` | Proxy hop count | Set to `1` behind Render's TLS proxy so login throttling sees real client IPs. |
| `DATA_DIR` | JSON collections directory | Must be on the persistent disk, e.g. `/mnt/data/data`. |
| `UPLOADS_DIR` | Uploaded bytes directory | Must be on the persistent disk, e.g. `/mnt/data/uploads`. |
| `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Bootstrap Admin account | `ADMIN_PASSWORD` is operator-supplied in the dashboard, not in the blueprint. |
| `PRINCIPAL_PASSWORD` | Bootstrap Principal account | Required in production; no default exists. |
| `HEADERS_TIMEOUT_MS` | Slow-header timeout | Defaults to `10000`. |
| `REQUEST_TIMEOUT_MS` | Whole-request timeout | Defaults to `120000`; large dossier PDFs may need more. |
| `EXPECTED_BACKEND_INSTANCES` | Single-writer topology assertion | Must be exactly `1` in production. The guard is fatal and cannot be bypassed by `ALLOW_INSECURE_PRODUCTION_START=1`. `render.yaml` declares `numInstances: 1`. |
| `API_RATE_LIMIT_PER_MIN` | Per-process API budget | Defaults to `600`. Health checks are excluded. Safe only under the enforced single-instance topology; limits are not shared across replicas. |
| `PDF_MAX_CONCURRENT` | Chrome render concurrency | Defaults to `2`. Excess requests receive `429` + `Retry-After`; each render uses an isolated, auto-cleaned scratch directory. |
| `BACKUP_INTERVAL_MINUTES` | Scheduled off-host backup interval | Optional. When set, production requires all five `BACKUP_S3_*` destination variables below. Defaults to disabled; blueprint sets `360` (6 hours). |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | Off-host S3-compatible destination | All five are `sync: false` in the blueprint and must be set in the platform secret store when scheduling is enabled. `BACKUP_S3_SESSION_TOKEN` is optional for temporary credentials. Never print values. |
| `BACKUP_S3_PREFIX` | Object-key prefix | Blueprint sets `ksrce/prod`. |
| `BACKUP_LOCAL_DIR` | Staging directory for snapshots on the mounted disk | Blueprint sets `/mnt/data/backups`; never point this at `DATA_DIR` or `UPLOADS_DIR`. |
| `BACKUP_LOCAL_RETENTION_COUNT` | Number of recent local snapshots to keep | Defaults to `7`; blueprint sets `7`. Off-host retention is an operator/bucket-lifecycle decision. |
| `BACKUP_MAX_OBJECT_BYTES` | Per-object upload ceiling | Defaults to `536870912` (512 MiB); blueprint sets the same. Oversized objects abort the upload without deleting the local snapshot. |
| `ALLOW_INSECURE_PRODUCTION_START` | Auditable storage-risk escape hatch | Do **not** set in production. It never bypasses an unsafe `JWT_SECRET`, a non-`1` instance count, or an invalid backup configuration. |
| `ALLOW_LEGACY_SQLITE_IMPORT`, `LEGACY_SQLITE_FILE`, `LEGACY_IMPORT_DEFAULT_PASSWORD` | Legacy import only | Import is disabled unless all three are set **and** the CLI includes `--confirm-live-import`. |

### Frontend (Render static site)

| Variable | Purpose | Notes |
|---|---|---|
| `VITE_API_URL` | Public backend origin compiled into the bundle | Must be the browser-reachable HTTPS origin. `npm run build:production` fails if it is missing, has credentials, a path/query/fragment, or a non-HTTPS public host. The blueprint derives it from the backend service's public URL. |

---

## 2. First deployment (Render blueprint)

1. Review `render.yaml`. The backend must be a paid instance (`plan: 1c-2g`, not
   the free plan) with a disk mounted at `/mnt/data`; `DATA_DIR` and `UPLOADS_DIR`
   must be beneath that mount. The blueprint declares `numInstances: 1` and
   `maxShutdownDelaySeconds: 60` so in-flight JSON writes/PDF renders can drain;
   Render cannot scale a service with an attached persistent disk. The frontend
   is `type: web`, `runtime: static`, with an SPA rewrite to `/index.html`.
2. In the Render dashboard, set every `sync: false` environment variable from
   the organisation's secret manager, including the five `BACKUP_S3_*` values
   because the blueprint enables scheduling. Never paste secrets into a ticket,
   chat, log or this repository.
3. Confirm exactly **one backend instance** is running. `EXPECTED_BACKEND_INSTANCES`
   must be `1` or production boot fails. `connectDB()` additionally acquires a
   token/host/heartbeat `.writer.lock` and refuses to start if another live
   writer uses the same `DATA_DIR`. This is an advisory safety net, not a
   distributed lock.
4. Deploy the blueprint. The backend build is `npm ci && npm run build`; the
   frontend build is `npm ci --include=optional && npm run build:production`.
5. After deploy, verify the checklist in section 6. A green build alone is not
   proof that the disk, CORS, API URL or health endpoint are correct.

---

## 3. Runtime health

`GET /api/health` now reports:

- `status: ok` / `503`;
- `database: connected` / `disconnected`;
- `storage.healthy`, and `storage.issues` when unhealthy;
- `storage.lastWriteErrorAt` when a recent real write failed;
- `storage.writer` with `held`, `instanceId` and `heartbeatAt` (no secret), so
  an operator can confirm which process owns the single-writer lock.

The store is re-probed for writability on health requests at most once every
five seconds. A cached corrupt collection or a failed write also turns health
`503`, and the `/api` guard refuses business traffic while unhealthy. Health
requests are exempt from the API rate limiter.

**Single-writer rule.** Do not run a second backend process, a second replica,
a cron container or an ad-hoc script against the same `DATA_DIR` while the API
is live. Use the backup/restore scripts only after stopping the writer.

---

## 4. Offline backup

Backups are offline-consistent. The lock is acquired before copying, so stop the
backend first (or ensure no live process holds `.writer.lock`).

```bash
# From the backend package directory. Paths are placeholders; use the disk paths.
npm run db:backup -- --data-dir <DATA_DIR> --uploads-dir <UPLOADS_DIR> \
  --output-root <BACKUP_ROOT> --label nightly

npm run db:verify-backup -- --from <BACKUP_DIRECTORY>
```

What the tool does:

- validates every JSON collection as an array **before** copying;
- copies collections and, by default, uploaded bytes;
- writes `manifest.json` with byte sizes and SHA-256 checksums;
- uses restrictive permissions on copied files;
- refuses paths that escape the upload root;
- `--no-uploads` produces a metadata-only snapshot.

`verify` is read-only and re-hashes every recorded file. A backup that does not
verify is not a backup; treat it as a failed job.

### Scheduled off-host backups

When `BACKUP_INTERVAL_MINUTES` is set, the application arms an in-process
scheduler. Each run pauses new mutations with a write barrier (already queued
writes drain first), creates a point-in-time snapshot under the lock, verifies
every SHA-256 checksum locally, uploads each object to the configured
S3-compatible bucket with AWS SigV4 and a SHA-256 checksum header, then verifies
each upload with a `HEAD` request. `manifest.json` is uploaded last so a
discovered backup is always complete. Only variable names are logged.

```bash
# Verify a scheduled-style backup end to end without waiting for the interval:
npm run db:backup:schedule-once
```

Notes for operators:

- The scheduler never restores, deletes live records or overwrites live uploads.
  `BACKUP_LOCAL_RETENTION_COUNT` prunes only old local snapshots under
  `BACKUP_LOCAL_DIR`; configure bucket lifecycle rules for off-host retention.
- `test:backup-automation` covers config parsing, deterministic SigV4 signing
  (no secret in headers), snapshot create/verify/upload/HEAD-verify, local
  retention pruning, and the pause-writes barrier — 5/5 PASS against isolated
  `backend/.test-data/`.
- Off-host delivery is currently `NEEDS CONFIGURATION` / `NOT VERIFIED` until an
  operator supplies real credentials and observes a live run. An alternative is
  a platform cron running the offline `db:backup` command plus an external copy
  of the verified snapshot; that remains an operator responsibility.

---

## 5. Restore / recovery

Restore is a **non-destructive overlay**: it never deletes records or uploads
absent from the backup, and it never overwrites an existing upload unless
`--overwrite-uploads` is explicitly supplied. For an exact rollback, restore
into an empty `DATA_DIR` / `UPLOADS_DIR` after taking a pre-restore snapshot.

```bash
# 1. Stop the backend. Confirm the writer lock is free.
npm run db:restore -- --from <BACKUP_DIRECTORY> --data-dir <DATA_DIR> \
  --uploads-dir <UPLOADS_DIR> --dry-run

# 2. Review the dry-run output. Then apply:
npm run db:restore -- --from <BACKUP_DIRECTORY> --data-dir <DATA_DIR> \
  --uploads-dir <UPLOADS_DIR> --confirm
```

Safety behaviour:

- verification runs before any write;
- a real restore always takes a `pre-restore` backup first;
- JSON collection files are replaced atomically via copy + permissions;
- uploads with matching bytes are skipped; conflicting bytes are skipped unless
  `--overwrite-uploads` is set;
- the single-writer lock is held for the whole operation.

After restore, restart the backend and re-run section 6. Do not restore while
requests are in flight.

### Recovery scenarios

| Scenario | Action |
|---|---|
| Bad record written, disk otherwise healthy | Stop backend → dry-run restore → confirm restore → restart → verify health and affected record. |
| Corrupt JSON collection | Health will be `503` and reads refuse to continue. **Do not delete or rewrite the file.** Restore the verified collection from backup after taking a snapshot of the corrupt file. |
| Lost upload bytes only | Restore with `--overwrite-uploads` into the original upload root after stopping the backend; or restore into an empty root to avoid conflicts. |
| Disk replaced / host moved | Provision the new persistent disk at the documented mount, set the same environment variable names, restore the newest verified backup, then deploy one instance. |
| Disk fills or becomes read-only | Health turns `503` and the API guard stops business traffic. Free or replace storage, then restart; verify with the health endpoint. |
| Legacy SQLite import | Disabled by default. Requires `ALLOW_LEGACY_SQLITE_IMPORT=1`, `LEGACY_IMPORT_DEFAULT_PASSWORD`, `LEGACY_SQLITE_FILE`, and `--confirm-live-import`. Take a full JSON backup first. |

---

## 6. Post-deploy verification checklist

Record results in the change ticket. `NOT VERIFIED` must remain until an
operator actually observes each item.

- [ ] Backend `/api/health` returns `200` with `database: connected` and `storage.healthy: true`.
- [ ] Health returns `503` when the store is deliberately made unwritable in a staging test.
- [ ] Frontend loads over its public HTTPS origin and API calls reach the backend public origin.
- [ ] Browser CORS succeeds from the exact `CLIENT_URL`; a different origin is refused.
- [ ] Login succeeds; tampered/absent tokens are refused; logout invalidates a copied token.
- [ ] `PRINCIPAL_PASSWORD` was set in the secret store and no default credential works.
- [ ] `DATA_DIR` and `UPLOADS_DIR` are under `/mnt/data` and files survive a redeploy.
- [ ] Only one backend instance/replica exists; `EXPECTED_BACKEND_INSTANCES=1` and a second start is refused by the writer lock. `/api/health` shows `storage.writer.held: true` for the expected instance.
- [ ] A test upload is stored under `UPLOADS_DIR` and can be downloaded only by an authorised user.
- [ ] A test PDF renders; concurrent excess renders return `429` with `Retry-After`, and no scratch directory survives in the temp root.
- [ ] The PDF labels evidence with the saved place name and prints no raw coordinates.
- [ ] A backup completes and `db:verify-backup` passes after a real deploy.
- [ ] A scheduled off-host backup completes, objects are visible in the bucket, and no secret appears in logs.
- [ ] A restore dry-run and a restore into an **isolated** directory both succeed.
- [ ] `TRUST_PROXY=1` is set and login throttling still identifies distinct client IPs.
- [ ] Logs contain no secret values and no raw query strings with PII.

---

## 7. Known limits — do not claim full production readiness

- **Horizontal scaling: FAIL.** JSON storage is single-writer. The token/heartbeat
  writer lock and the fatal `EXPECTED_BACKEND_INSTANCES=1` guard prevent a second
  process from silently overwriting collections, but neither provides a
  distributed store or makes multi-instance operation safe.
- **Performance at 10× current data: NOT VERIFIED.** Whole-collection rewrites
  and in-memory scans remain; no load/soak test has been run at that scale.
- **Shared rate limiting: FAIL.** Production has a bounded per-process API
  budget; limits are not shared across instances and reset on restart. Adding a
  Redis/KV-backed limiter would synchronise `429`s but would *not* fix stale JSON
  writers, so it is not a substitute for the one-instance rule. The current
  per-process limiter is safe only because multi-instance deployment is blocked.
- **Async work queues: NOT IMPLEMENTED.** Bulk imports and PDF generation are
  bounded (row caps, concurrency cap, isolated temp directories, request
  timeouts) but still run inline.
- **Audit-detail redaction/retention: NOT VERIFIED.** Audit logging exists; a
  formal PII allowlist and retention policy remain an operational decision.
- **Render deployment/disk: NOT VERIFIED.** `render.yaml` is code-only until an
  operator deploys and completes section 6.

No production-readiness claim is valid while any item above remains open.
