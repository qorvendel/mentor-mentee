# 10 - Security Configuration Checklist
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Method:** Static review of source, env templates, deployment manifests, and `.gitignore`; supported by executed tests where noted.

## Legend
`PASS` — control present and verified · `FAIL` — control missing/broken · `PARTIAL` — present with caveats · `NOT APPLICABLE` — not relevant · `NOT TESTED` — not evaluated

## 1. Secrets Management

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 1.1 | No hardcoded JWT secret | Secret only from env | `auth.middleware.ts` reads `JWT_SECRET`; production fails closed if unset; dev uses ephemeral random | PASS |
| 1.2 | No real `.env` tracked in git | Only `.env.example` | `git ls-files` → only `.env.example`, `backend/.env.example`, `frontend/.env.example` | PASS |
| 1.3 | `.env` ignored | `.gitignore` rule | `.env`, `**/.env`, `.env.local`, `**/.env.local`, `.env.*.local` all ignored | PASS |
| 1.4 | No API keys in source | Provider keys via env | No live AI/provider keys found; only test fixtures with dummy passwords | PASS |
| 1.5 | API keys not echoed in responses | No key in payloads | `grammar-api.test.ts`/`grammar-safety.test.ts` assert no `AIza`/`sk-`/`apiKey` in responses | PASS |

## 2. CORS

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 2.1 | Configurable origin allowlist | `CLIENT_URL` drives allowlist | `buildCorsOptions()` parses `CLIENT_URL` into exact-origin allowlist | PASS |
| 2.2 | Allowlist enforced when set | Non-listed origin rejected | Exact match required; trailing slash normalised | PASS |
| 2.3 | Production must set `CLIENT_URL` | No wildcard in prod | Wildcard retained only as backward-compatible fallback when unset (documented) | PARTIAL (see VULN-004) |
| 2.4 | No-origin (server-to-server) permitted | Health checks work | Requests without `Origin` allowed | PASS |

## 3. HTTP Security Headers

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 3.1 | Helmet applied globally | Security headers on all responses | `helmet()` mounted first in `index.ts` | PASS |
| 3.2 | Body size limited | Bounded payloads | `express.json({ limit: '15mb' })`, `urlencoded` same | PARTIAL (15mb is large; acceptable for file-adjacent JSON) |
| 3.3 | Referrer/clickjacking protections | Sensible defaults | Helmet defaults provide `X-Content-Type-Options`, frameguard, etc. | PASS |

## 4. Authentication & Session

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 4.1 | Password hashing | Strong, salted | bcryptjs, salt rounds 10 for all hashing paths | PASS |
| 4.2 | Password policy | Complexity enforced | min 8 + upper/lower/number/special, ≠ current | PASS |
| 4.3 | Mandatory first-login change | Gate non-allowlist routes | `enforcePasswordChange` blocks `/api` except allowlist | PASS |
| 4.4 | Login brute-force throttling | 429 after N failures | Sliding window per IP+username and per IP; verified 10×401 → 429 + `Retry-After` | PASS |
| 4.5 | Token lifetime | Configurable | `JWT_EXPIRES_IN`, default 30d | PARTIAL (30d long) |
| 4.6 | Server-side revocation | Invalidate on logout/change | None implemented | FAIL (VULN-005) |
| 4.7 | Session reset on 401 | Client clears state | `ksrce:auth-unauthorized` event → token removed, context reset | PASS |

## 5. Authorization

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 5.1 | Central object-level authz | Single decision point | `checkStudentAccess()` used across modules | PASS |
| 5.2 | Query-scoped listing | Scoping in DB query | `buildScopedStudentFilter()` | PASS |
| 5.3 | Role separation | Admin surfaces blocked to non-admin | HOD → `/api/audit-logs`, `/api/admin/dashboard-stats` → 403 | PASS |
| 5.4 | Department isolation | HOD limited to own dept | CSE/ECE HODs see disjoint student sets | PASS |
| 5.5 | Principal read-only | No writes | 53/53 principal checks pass; writes refused | PASS |
| 5.6 | Cross-department write refused | 403 | CSE HOD cannot write ECE student mark | PASS |

## 6. File Upload / Download

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 6.1 | Authenticated upload | Auth required | Upload routes behind `authenticate()` | PASS |
| 6.2 | MIME allowlist | PDF/JPG/PNG only | `ALLOWED_MIME` enforced in multer filter | PASS |
| 6.3 | Magic-byte verification | Real content checked | Signature sniff post-land | PASS |
| 6.4 | Filename sanitisation | Safe stored names | Non-alphanumerics replaced; basename used; unique prefix | PASS |
| 6.5 | Path-traversal prevention | `..` rejected | `relativeUploadPath` rejects `..`; `isInside()` boundary check | PASS |
| 6.6 | No public static uploads | Auth on all downloads | `/uploads/*` requires `authenticate` + ownership check | PASS |
| 6.7 | Download authorization | Owner-scoped | `checkStudentAccess` in `streamDocumentFile` | PASS |
| 6.8 | Upload size limit | Capped | `MAX_FILE_BYTES` (10MB) in multer limits | PASS |

## 7. Input Validation & Output Encoding

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 7.1 | No unsafe HTML sinks | No raw HTML injection | 0 `dangerouslySetInnerHTML` / `innerHTML` in frontend | PASS |
| 7.2 | Regex-injection safe login | Escaped metacharacters | Username lookup escapes regex chars before `RegExp` | PASS |
| 7.3 | Enum whitelisting | Only allowed values | Theme/density/fontSize validated against allowlists | PASS |
| 7.4 | No mass assignment | Field-level control | `updateProfile` handles explicit fields; role/id not settable | PASS |
| 7.5 | Uniform validation | Central validation layer | Per-handler validation; coverage varies | PARTIAL |

## 8. Error Handling & Information Exposure

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 8.1 | No stack traces to client | Generic errors | `sendError` returns generic messages; details logged server-side | PASS |
| 8.2 | No internal paths in errors | Sanitised | Responses carry message + code only | PASS |
| 8.3 | Frontend error mapping | No sensitive leakage | `errorHandler.ts` maps status codes to friendly copy | PASS |

## 9. Logging & Monitoring

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 9.1 | Auth events audited | Login/change/profile logged | `logAudit` on LOGIN, CHANGE_PASSWORD, UPDATE_PROFILE, bulk imports | PASS |
| 9.2 | Audit log access restricted | ADMIN only | `/api/audit-logs` ADMIN-only (HOD → 403 verified) | PASS |
| 9.3 | Centralised alerting | Alerts on security events | Not implemented | NOT TESTED / GAP |
| 9.4 | Log redaction | No secrets in logs | Not exhaustively verified | NOT TESTED |

## 10. Data Persistence & Filesystem

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 10.1 | Data dir configurable | Env-driven | `DATA_DIR` / `UPLOADS_DIR` supported | PASS |
| 10.2 | Store-writable guard | 503 if unwritable | `/api` guard returns 503 when `isDBConnected()` false | PASS |
| 10.3 | Persistent volume in deploy | Mounted disk | `render.yaml` documents persistent disk; note filesystem ephemeral without it | PARTIAL |
| 10.4 | Backups | Scheduled backup | Not implemented in repo | NOT TESTED |
| 10.5 | Real data untouched during audit | No mutation of live store | Live `backend/data` not modified; suites use `.test-data/` | PASS |

## 11. Deployment / Transport

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 11.1 | TLS | HTTPS in production | Terminated by platform (Render); app relies on proxy | PARTIAL (not enforced in-app) |
| 11.2 | Trust proxy | Correct client IPs | `TRUST_PROXY=1` in `render.yaml`; `resolveTrustProxy()` | PASS |
| 11.3 | Debug endpoints off in prod | No debug surface | No dev-only debug routes found in routers | PASS |
| 11.4 | Sourcemaps not served to prod | No `.map` exposure | Vite build; no static sourcemap serving identified | NOT TESTED |

## 12. Dependency Hygiene

| # | Check | Expected | Actual | Status |
|---|-------|----------|--------|--------|
| 12.1 | Frontend prod deps clean | 0 vulns | `npm audit --omit=dev` → 0 | PASS |
| 12.2 | Backend deps clean | 0 vulns | 6 vulns (1 critical, 3 high, 2 moderate) | FAIL (see 07) |
| 12.3 | Lockfiles committed | Reproducible builds | `package-lock.json` present both sides | PASS |

## Summary

| Section | PASS | PARTIAL | FAIL | NOT TESTED |
|---------|------|---------|------|------------|
| Secrets | 5 | 0 | 0 | 0 |
| CORS | 3 | 1 | 0 | 0 |
| Headers | 2 | 1 | 0 | 0 |
| Auth/Session | 5 | 1 | 1 | 0 |
| Authorization | 6 | 0 | 0 | 0 |
| File handling | 8 | 0 | 0 | 0 |
| Validation | 4 | 1 | 0 | 0 |
| Errors | 3 | 0 | 0 | 0 |
| Logging | 2 | 0 | 0 | 2 |
| Persistence | 3 | 1 | 0 | 1 |
| Deployment | 2 | 1 | 0 | 1 |
| Dependencies | 2 | 0 | 1 | 0 |

**Key configuration actions for production:**
1. Set `CLIENT_URL` (removes CORS wildcard fallback).
2. Attach a persistent disk for `DATA_DIR`/`UPLOADS_DIR` and enable backups.
3. Plan a dependency upgrade cycle (jspdf, sharp, exceljs) with regression validation.
4. Consider shorter JWT lifetime and server-side revocation.
