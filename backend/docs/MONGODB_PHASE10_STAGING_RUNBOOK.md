# MongoDB Phase 10 — Staging Integration Runbook & Checklist (Preflight)

**Phase:** 10.A (Offline Preflight only)  
**Date:** 2026-12-17  
**Status:** PREPARED — **NOT EXECUTED** (no staging connection, no credentials, no DB access)

> This runbook prepares Phase 10. It does **not** authorize or perform any MongoDB connection, migration, or persistence enablement. Phase 10.B+ may begin only after explicit authorization and staging credentials are provided through a secret manager/environment.

---

## 1. Preconditions (must all be true before Phase 10.B)

- [ ] Phase 9 accepted: `backend/docs/MONGODB_PHASE9_MIGRATION_REPORT.md` reviewed.
- [ ] Explicit user authorization received for Phase 10.B staging integration.
- [ ] Staging MongoDB target confirmed as **non-production** (separate cluster/project/host and DB name).
- [ ] Staging credentials available only in secret manager/env (never in repo/chat/logs).
- [ ] Local JSON/file storage remains authoritative (`MONGODB_PERSISTENCE_ENABLED=false`).
- [ ] Current working tree reviewed; no unrelated changes overwritten.
- [ ] Backup/restore owner identified and rollback window agreed.
- [ ] Network path to staging MongoDB confirmed (operator machine/CI/server/VPN).

## 2. Required staging environment variables (names only — NO VALUES)

Set via secret manager / deployment environment. Do not commit `.env` values.

| Variable | Required | Purpose / rule |
|---|---:|---|
| `MONGODB_URI` | Yes (or Atlas/local equivalent) | Staging MongoDB URI. Secret. Must point to staging only. |
| `MONGODB_DB_NAME` | Yes | Exact staging database name; must be in allowlist. |
| `MONGODB_STAGING_MODE` | Yes | Must be `true` for any remote/non-local Phase 10 connection. |
| `MONGODB_ALLOWED_HOSTS` | Yes for remote | Comma-separated exact staging host(s) allowed to connect. |
| `MONGODB_ALLOWED_DB_NAMES` | Yes for remote | Comma-separated exact staging DB name(s) allowed. |
| `MONGODB_PERSISTENCE_ENABLED` | Yes (keep `false`) | Default `false`. Do not enable until explicitly authorized for staged hybrid smoke tests. |
| `MONGODB_PERSISTENCE_STRICT` | Recommended `false` | Keep non-fatal during staging validation. |
| `MONGODB_ALLOW_REMOTE_IN_PRODUCTION` | Keep `false` | Remote Mongo blocked when `NODE_ENV=production` unless explicitly set true and allowlists match. |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | Optional | Connection timeout (default 10000). |
| `MONGODB_MAX_POOL_SIZE` | Optional | Pool size (default 10). |
| `MONGODB_HEALTH_PING_TIMEOUT_MS` | Optional | Health ping timeout (default 3000). |

**Forbidden:** production MongoDB URI/credentials, production DB name, production record access, enabling persistence by default, committing secrets.

## 3. Staging-target safety guards (implemented in code)

Implemented in `backend/src/mongodb/connection.ts` (`getMongoTargetSafety` / `assertMongoTargetSafe`, enforced by `connectMongo()`):

- No remote/non-local Mongo target unless `MONGODB_STAGING_MODE=true`.
- Remote targets require `MONGODB_ALLOWED_HOSTS` and `MONGODB_ALLOWED_DB_NAMES`; target host/db must match allowlist.
- `MONGODB_PERSISTENCE_ENABLED=true` is blocked unless `MONGODB_STAGING_MODE=true`.
- When `NODE_ENV=production`, remote Mongo is blocked unless `MONGODB_ALLOW_REMOTE_IN_PRODUCTION=true` and allowlists match.
- Local loopback targets (`127.0.0.1`, `localhost`, `::1`) are allowed for local development; allowlists still apply if configured.
- Error messages use redacted URI/db/source only (no credentials).

## 4. Phase 10.B execution checklist (only after authorization)

- [ ] Confirm staging secrets are loaded in env/secret manager (do not print values).
- [ ] Confirm `MONGODB_PERSISTENCE_ENABLED=false`.
- [ ] Start backend and verify `/api/health` remains healthy (local store authoritative).
- [ ] Verify `/api/health/mongodb` shows configured/connected/healthy for staging target (redacted URI only).
- [ ] Verify connection failure path is non-fatal to local JSON store (staging-safe simulation only).
- [ ] Run `npm run mongodb:verify` and `npm run test:mongodb-schemas` (offline).
- [ ] Run staging index sync/schema validation only on staging DB.
- [ ] Run staged CRUD/reference/serialization/parity checks per mapped collection (staging-only test namespace/DB).
- [ ] Verify concurrency/duplicate prevention on staging.
- [ ] Record evidence in `PROJECT_PROGRESS.md`.

## 5. Backup / restore / rollback / stop conditions

### Backup (before any staging write/index/CRUD test)
- Confirm staging DB name and environment.
- Export staging DB snapshot (MongoDB-native dump) to a secure, access-controlled location before first write test.
- Record backup timestamp, operator, DB name (redacted host), and checksum/manifest if available.
- Do not back up or modify production data.

### Restore (staging only)
- Restore only into the same authorized staging DB/namespace after explicit confirmation.
- Use dry-run/preview where supported; verify restored counts/indexes before continuing.
- Never restore into production. Never overwrite local JSON source data.

### Rollback
- For staging CRUD smoke tests: use disposable test DB/namespace and drop only that namespace after verification.
- For migration-execution rehearsal (Phase 11 only): use checkpoint + `rollbackMigration` adapter path; delete only checkpoint-recorded inserted IDs in reverse dependency order.
- If unexpected writes occur: stop immediately, disable Mongo connection/persistence, preserve logs/report, restore staging snapshot.

### Stop conditions (must stop and escalate)
- Any indication target is production or host/db allowlist does not match.
- Credentials exposed in logs/chat/repo.
- `MONGODB_PERSISTENCE_ENABLED` unexpectedly true.
- Source JSON/upload files changed.
- Migration `--execute`/write path used without Phase 10/11 authorization.
- Duplicate/orphan/validation anomalies exceed approved handling plan.
- Data corruption, missing refs after write, or index build errors on staging.

## 6. Phase 10 exit criteria (for later sign-off)

- Staging connection/health verified (redacted evidence).
- Indexes/schema validation verified on staging for 45 collections.
- CRUD/ref/serialization/parity/concurrency checks pass for mapped collections.
- No production data/credentials used; local JSON authoritative; persistence disabled by default.
- Evidence recorded in `PROJECT_PROGRESS.md`.

## 7. Explicit non-actions (Phase 10.A)

- No MongoDB connection attempted.
- No credentials requested/stored.
- No staging/prod DB access.
- No source JSON/uploads modified.
- No persistence enabled.
- No Phase 11 migration executed.
