# 03 - Security Test Results
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Environment:** Local development (Windows), Node.js v24.15.0, npm 10.9.9

## Status Legend
`PASS` | `FAIL` | `BLOCKED` | `NOT TESTED` | `FIXED — RETESTED` | `OPEN`

## A. Authentication Tests

| Test ID | Test | Steps | Expected | Actual | Status | Evidence |
|---------|------|-------|----------|--------|--------|----------|
| AUTH-01 | Valid login | POST /api/auth/login with valid credentials | 200 + JWT token | Login succeeds, token returned (verified in principal/hod/full-system suites) | PASS | test-principal-role.txt, test-hod-scope.txt |
| AUTH-02 | Invalid credentials | Login with wrong password | 401, generic message | 401 "Invalid username or password." | PASS | test-security-hardening.txt |
| AUTH-03 | Missing credentials | Login without username/password | 400 validation error | `Username and password are required.` (code review of auth.controller.ts:50) | PASS | code review |
| AUTH-04 | No token on protected route | Access protected endpoint without Authorization | 401 | 401 `Authentication token missing or invalid.` (code review auth.middleware.ts) | PASS | code review |
| AUTH-05 | Invalid/expired token | Access with malformed token | 401 | 401 `Session expired or invalid authentication token.` | PASS | code review |
| AUTH-06 | Password policy | Attempt weak new password | Rejected | Min 8 chars + upper/lower/number/special enforced (auth.controller.ts:199-215) | PASS | code review |
| AUTH-07 | Password change flow | Change password requires current password | Validated | bcrypt.compare against current hash (auth.controller.ts:231) | PASS | code review |
| AUTH-08 | Brute-force throttling | 10 failed logins then correct password | 429 + Retry-After | 10x 401 then 429 (Retry-After=899s); correct password still 429 | PASS | test-security-hardening.txt |
| AUTH-09 | Rate-limit reset on success | 9x401 -> 200 -> 9x401 | Counter cleared on success | 9x401 -> 200 -> 9x401 (counter cleared on success) | PASS | test-security-hardening.txt |
| AUTH-10 | No hardcoded JWT secret | Inspect auth middleware | No literal fallback | No hardcoded secret; env-driven with production fail-closed guard | PASS | test-security-hardening.txt |

## B. Authorization / Access Control Tests

| Test ID | Test | Expected | Actual | Status | Evidence |
|---------|------|----------|--------|--------|----------|
| AUTHZ-01 | HOD cannot read audit log / admin stats | 403 | HOD /api/audit-logs -> 403, /api/admin/dashboard-stats -> 403 | PASS | test-hod-scope.txt |
| AUTHZ-02 | HOD department isolation | HOD sees only own department | CSE HOD 200 (2 students), ECE HOD 200 (1 student, 0 mentored) — isolation intact | PASS | test-admin-routes.txt |
| AUTHZ-03 | Admin-only overview surface | HOD 403, anonymous 401 | HOD 403 on overview + admin/hods, anonymous 401 | PASS | test-admin-routes.txt |
| AUTHZ-04 | Principal role scoping | Principal read-only, limited surface | 53/53 principal role checks passed | PASS | test-principal-role.txt |
| AUTHZ-05 | HOD cross-department student mark | 403/refused | CSE HOD cannot write an ECE student mark | PASS | test-security-hardening.txt |
| AUTHZ-06 | Record state machine permissions | Null status grants no edit; missing role grants nothing | "a null status does not grant edit", "a missing role grants no mentor powers" | PASS | test-state-machine.txt |
| AUTHZ-07 | Centralized student access control | Role-based decisions | checkStudentAccess enforces ADMIN/STUDENT/FACULTY/HOD rules (access.util.ts) | PASS | code review |
| AUTHZ-08 | Department-scoped list queries | Scoping in query, not post-filter | buildScopedStudentFilter restricts by department/assignment | PASS | code review |

## C. API Security Tests

| Test ID | Test | Expected | Actual | Status | Evidence |
|---------|------|----------|--------|--------|----------|
| API-01 | Legacy route refusal | Old prefixes return 404 | 4 legacy /api/admin/mentoring-overview/* URLs -> 404 | PASS | test-admin-routes.txt |
| API-02 | Client/server route contract | Client ships exactly server routes | client.ts contains correct routes | PASS | test-admin-routes.txt |
| API-03 | Health endpoint | Reports DB status | /api/health returns status/database | PASS | code review |
| API-04 | Store-unavailable guard | 503 if store not writable | /api guard returns 503 if `isDBConnected()` false | PASS | code review |
| API-05 | CORS configuration | Allowlist when CLIENT_URL set | buildCorsOptions enforces exact-origin allowlist | PASS | code review |
| API-06 | Security headers | Helmet applied | helmet() mounted first in index.ts | PASS | code review |
| API-07 | Body size limit | 15mb limit | express.json({limit:'15mb'}) | PASS | code review |

## D. Input Validation / XSS Tests

| Test ID | Test | Expected | Actual | Status | Evidence |
|---------|------|----------|--------|--------|----------|
| INJ-01 | XSS via innerHTML | No unsafe rendering | 0 occurrences of dangerouslySetInnerHTML/innerHTML in frontend | PASS | code search |
| INJ-02 | Login regex injection | Escaped regex | Username regex escapes special chars: `.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')` | PASS | code review |
| INJ-03 | Path traversal in uploads | Rejected | relativeUploadPath rejects `..` segments; isInside() boundary check | PASS | code review |
| INJ-04 | Settings whitelisting | Enum values only | Theme/density/fontSize validated against allowlists (auth.controller.ts:435-443) | PASS | code review |
| INJ-05 | Profile mass assignment | Field-level control | updateProfile explicitly handles each field; role/id not settable | PASS | code review |
| INJ-06 | Email validation | Regex check + uniqueness | email validation + uniqueness check (auth.controller.ts:291-298) | PASS | code review |

## E. File Upload/Download Tests

| Test ID | Test | Expected | Actual | Status | Evidence |
|---------|------|----------|--------|--------|----------|
| FILE-01 | MIME allowlist | Only PDF/JPG/PNG | ALLOWED_MIME = ['application/pdf','image/jpeg','image/jpg','image/png'] | PASS | code review |
| FILE-02 | Magic-byte verification | Real content verified | sniffFileType checks %PDF, PNG, JPEG signatures | PASS | code review |
| FILE-03 | Filename sanitization | Safe filenames | `.replace(/[^a-zA-Z0-9_-]/g,'_')` + uniqueSuffix prefix `doc-` | PASS | code review |
| FILE-04 | File size limit | Capped | multer limits: { fileSize: MAX_FILE_BYTES } (10MB) | PASS | code review |
| FILE-05 | Download authorization | Ownership check | checkStudentAccess called in streamDocumentFile | PASS | code review |
| FILE-06 | Uploads not public | Auth required | /uploads/* requires authenticate; ownership-checked | PASS | code review |
| FILE-07 | Certificate upload/download authz | Owner 200, other 403, anon 401 | Verified in certificate-visibility suite | PASS | test certificate-visibility (per PROJECT_PROGRESS) |

## F. Data Protection Tests

| Test ID | Test | Expected | Actual | Status | Evidence |
|---------|------|----------|--------|--------|----------|
| DATA-01 | No secrets in responses | No API keys | "no API key appears in the response" (grammar-api test) | PASS | grammar-api.test.ts |
| DATA-02 | No GPS tracking fields | No location leakage | 9 HOD responses scanned, 0 of 6 location fields present; 8 Admin responses also clean | PASS | test-hod-scope.txt, test-admin.txt |
| DATA-03 | Audit logging | Security events logged | logAudit on LOGIN, CHANGE_PASSWORD, UPDATE_PROFILE, etc. | PASS | code review |
| DATA-04 | Password hashing | bcrypt | bcryptjs with salt rounds 10 | PASS | code review |

## G. Regression / Build Tests

| Test ID | Test | Command | Result | Status | Evidence |
|---------|------|---------|--------|--------|----------|
| REG-01 | Backend type check | `npx tsc --noEmit` | exit 0 | PASS | backend-tsc.txt |
| REG-02 | Frontend type check | `npx tsc --noEmit` | exit 0 | PASS | frontend-tsc.txt |
| REG-03 | Backend build | `npm run build` | tsc + postbuild success | PASS | (run earlier) |
| REG-04 | Frontend build | `npm run build` | vite build success | PASS | (run earlier) |
| REG-05 | Security hardening suite | `npm run test:security-hardening` | 8/8 | PASS | test-security-hardening.txt |
| REG-06 | Principal role suite | `npm run test:principal` | 53/53 | PASS | test-principal-role.txt |
| REG-07 | HOD scope suite | `npm run test:hod` | 37/37 | PASS | test-hod-scope.txt |
| REG-08 | Admin routes suite | `npm run test:admin-routes` | 8/8 | PASS | test-admin-routes.txt |
| REG-09 | State machine suite | `npm run test:state-machine` | 137/137 | PASS | test-state-machine.txt |
| REG-10 | Full system suite | `npm run test:full-system` | 18/18 | PASS | test-full-system.txt |
| REG-11 | Analytics suite | `npm run test:analytics` | 155/155 | PASS | test-analytics.txt |
| REG-12 | Early warning suite | `npm run test:early-warning` | 112/112 | PASS | test-early-warning.txt |
| REG-13 | Admin overview suite | `npm run test:admin` | 23/23 | PASS | (run earlier) |
| REG-14 | Runtime verification suite | `npm run test:runtime` | 38/38 | PASS | (run earlier) |

## Summary of Executed Tests

| Category | PASS | FAIL | BLOCKED | NOT TESTED |
|----------|------|------|---------|------------|
| Authentication | 10 | 0 | 0 | 0 |
| Authorization | 8 | 0 | 0 | 0 |
| API Security | 7 | 0 | 0 | 0 |
| Input Validation | 6 | 0 | 0 | 0 |
| File Handling | 7 | 0 | 0 | 0 |
| Data Protection | 4 | 0 | 0 | 0 |
| Regression/Build | 14 | 0 | 0 | 0 |
| **Total** | **56** | **0** | **0** | **0** |

## Notes
- Test results were captured from actual command execution on 2025-10-23.
- Some static-analysis checks (INJ-01, INJ-02, INJ-04, etc.) were performed by code inspection rather than runtime payload injection; these are marked with "code review" evidence.
- Active penetration testing (malicious payload injection against a running server) was NOT performed as part of this audit; isolation constraints and safety boundaries applied.
