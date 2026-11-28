# 05 - API Security Audit
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Method:** Route inventory from source + authorization middleware review

## 1. API Architecture

- **Framework:** Express.js (TypeScript, compiled to CommonJS)
- **Base path:** `/api/*`
- **Auth mechanism:** JWT bearer token in `Authorization: Bearer <token>` header
- **Global middleware order (index.ts):**
  1. `helmet()` — security headers
  2. `cors(buildCorsOptions(CLIENT_URL))` — configurable CORS
  3. `express.json({ limit: '15mb' })` / `express.urlencoded({ limit: '15mb' })`
  4. `/uploads/*` -> `authenticate` + `serveLegacyUpload` (ownership-checked)
  5. `/api/health` — public
  6. `/api` store-availability guard (503 when store not writable)
  7. `enforcePasswordChange` — blocks all `/api` routes except allowlist when `mustChangePassword`
  8. Module routers

## 2. Authorization Model

- Router-wide `router.use(authenticate)` on nearly every module
- Per-route `authorize(ROLES.*)` for role restrictions
- Object-level authorization via `checkStudentAccess()` (access.util.ts) — ADMIN full, STUDENT self, FACULTY active-mentor, HOD own-department
- List endpoints scoped in-query via `buildScopedStudentFilter()`
- HOD routes additionally guarded by `requireHod`

## 3. Endpoint Inventory (by module)

| Module | Base Path | Auth | Role Restrictions |
|--------|-----------|------|-------------------|
| auth | `/api/auth` | mixed | login public; rest authenticated; login rate-limited |
| admin | `/api/admin` | yes | ADMIN (most); ADMIN/HOD (faculty list, students, bulk-delete, bulk-documents) |
| admin/overview | `/api/admin/overview` | yes | ADMIN, PRINCIPAL (read-only) |
| admin/subjects | `/api/admin/subjects` | yes | ADMIN (router-wide) |
| reference | `/api/reference` | yes | any authenticated |
| students | `/api/students` | yes | ADMIN/HOD/FACULTY for lists; STUDENT self; per-route role checks |
| mentorship | `/api/mentorship`, `/api/mentor` | yes | FACULTY/ADMIN/HOD; assignment ADMIN/HOD |
| meetings | `/api/meetings` | yes | create FACULTY/HOD/ADMIN |
| counselling | `/api/counselling` | yes | FACULTY/HOD/ADMIN writes; read scoped |
| hod | `/api/hod` | yes | HOD (router-wide `requireHod`) |
| progress | `/api/progress` | yes | FACULTY/HOD/ADMIN create |
| notifications | `/api/notifications` | yes | user-scoped; faculty send FACULTY |
| pdf | `/api/pdf` | yes | scoped per request |
| audit-logs | `/api/audit-logs` | yes | ADMIN |
| reports | `/api/reports` | yes | ADMIN/HOD; exports ADMIN/HOD/FACULTY |
| documents | `/api/documents` | yes | STUDENT/FACULTY/HOD/ADMIN upload; delete ADMIN; scoped read |
| certificates | `/api/certificates` | yes | authenticated, scoped |
| schools | `/api/schools` | mixed | search `optionalAuthenticate`; mutations ADMIN |
| student/progress | `/api/student/progress`, `/api/students/progress` | yes | STUDENT/ADMIN/HOD |
| marks | `/api/marks` | yes | FACULTY/HOD/ADMIN writes; ADMIN permission; scoped read |
| placements | `/api/placements` | yes | FACULTY/HOD/ADMIN |
| achievements | `/api/achievements` | yes | STUDENT/FACULTY/HOD/ADMIN; verify FACULTY/HOD/ADMIN |
| leaderboard | `/api/leaderboard` | yes | all roles (scoped) |
| early-warning | `/api/early-warning` | yes | all roles (scoped); writes ADMIN/HOD/FACULTY; settings ADMIN |
| follow-ups | `/api/follow-ups` | yes | reads all; writes ADMIN/HOD/FACULTY |
| growth-plans | `/api/growth-plans` | yes | reads all; writes ADMIN/HOD/FACULTY |
| placement-readiness | `/api/placement-readiness` | yes | reads ADMIN/PRINCIPAL/HOD/FACULTY; write ADMIN/HOD/FACULTY/STUDENT |
| growth-timeline | `/api/growth-timeline` | yes | all roles (scoped) |
| ai | `/api/ai` | yes | all roles; rate-limited |

## 4. Public Endpoints (no authentication)

| Endpoint | Method | Purpose | Security Assessment |
|----------|--------|---------|---------------------|
| `/api/health` | GET | Health check | Returns only `status` and `database` state — no sensitive data. Acceptable. |
| `/api/auth/login` | POST | Login | Rate-limited; generic error messages; no user enumeration (same message for unknown user and wrong password). Acceptable. |
| `/api/schools` | GET | School search | Uses `optionalAuthenticate`; returns school names/districts. Intentionally public for student registration lookups. **Low risk** — verify no PII beyond institution names is exposed. |
| `/api/schools/districts` | GET | District list | Same as above. |
| `/api/schools/:id` | GET | School by id | Same as above. |

## 5. Validation and Response Handling

- **Centralized response helpers** (`sendSuccess`/`sendError`) — consistent shape, no stack traces in responses
- **Error handling:** controllers catch errors and return generic 500 messages; details logged server-side only
- **Input validation:** present per-controller (e.g. password policy, email regex, settings allowlists)
- **Login regex escaping:** username/email/registerNumber lookups escape regex metacharacters before constructing `RegExp`
- **No generic validation middleware:** validation is per-handler; coverage varies — see findings

## 6. API Security Findings

| Finding ID | Endpoint/Area | Issue | Severity | Status |
|-----------|---------------|-------|----------|--------|
| API-F01 | All | CORS wildcard when `CLIENT_URL` unset | Medium | OPEN |
| API-F02 | `/api/auth/login` | Rate limiting in-process only (not distributed) | Low | OPEN (acceptable for single-instance) |
| API-F03 | `/api/*` | No global request-rate cap (only login + AI chat) | Low | OPEN |
| API-F04 | Various | Validation implemented per-handler, not uniformly | Low | OPEN |
| API-F05 | `/api/auth/*` | No server-side token revocation | Medium | OPEN |

## 7. Positive Controls Verified

- Legacy route prefixes return 404 (no stale/duplicate endpoints) — `test-admin-routes` PASS
- Route contract between client and server matches — `test-admin-routes` PASS
- Role separation verified (HOD blocked from admin surfaces) — `test-hod-scope`, `test-admin-routes` PASS
- Cross-department writes refused — `test-security-hardening` PASS
- Client cannot reach protected routes without token (401) — verified in all suites

## 8. Notes and Limitations
- Endpoint inventory derived from source `*.routes.ts` files (31 modules).
- Runtime fuzzing / oversized-payload / malformed-JSON testing against a live server was NOT performed (safety boundary: no destructive testing).
- Method-not-allowed behavior was not individually tested per route; Express default 404/405 applies.
