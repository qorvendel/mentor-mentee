# 06 - Authentication and Authorization Audit
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23

## 1. Authentication Design

| Control | Implementation | File | Verified |
|---------|----------------|------|----------|
| Credential storage | bcryptjs hash (salt rounds 10) | auth.controller.ts:90, bootstrap.ts:105 | PASS (code review) |
| Token type | JWT, HS256 | auth.middleware.ts, auth.controller.ts:101 | PASS |
| Token secret | `JWT_SECRET` env; no hardcoded fallback; production fail-closed; dev random fallback | auth.middleware.ts:20-45 | PASS (test-security-hardening) |
| Token lifetime | `JWT_EXPIRES_IN` (default 30d) | config/security.ts:59-62 | PASS (code review) |
| Login throttling | Sliding-window failed-attempt limiter (per IP+username and per IP) | login-rate-limit.middleware.ts | PASS (test-security-hardening 8/8) |
| Password policy | min 8, upper/lower/number/special, ≠ current | auth.controller.ts:199-223 | PASS (code review) |
| Mandatory password change | Signed claim `mustChangePassword`; blocks all `/api` except allowlist | auth.middleware.ts:enforcePasswordChange | PASS (code review) |
| Session invalidation on 401 | Frontend event `ksrce:auth-unauthorized` clears session | client.ts:745, AuthContext.tsx | PASS (code review) |
| Logout | Client removes token; no server-side revocation | AuthContext.tsx:logout | PARTIAL (see VULN-005) |

### Authentication Flow
1. Client POSTs `{username, password}` to `/api/auth/login` (rate-limited).
2. Server looks up user by username/email/register number (regex-escaped).
3. bcrypt compares password against stored hash.
4. On success: signs JWT with claims (id, username, role, email, fullName, departmentId, facultyId/studentId, profileCompleted, mustChangePassword).
5. Audit log recorded.
6. Client stores token in `localStorage` (`ksrce_token`) and sends as Bearer token.

## 2. Role Model

| Role | Scope | Write Capability |
|------|-------|------------------|
| ADMIN | Institution-wide | Full management |
| PRINCIPAL | Institution-wide | **Read-only** (college dashboard only) |
| HOD | Own department | Department management |
| FACULTY | Assigned mentees | Mentee-scoped records |
| STUDENT | Own record | Own profile/records |

## 3. Object-Level Authorization

`checkStudentAccess(user, student)` (access.util.ts) is the central decision point:

```
ADMIN   -> full access
STUDENT -> own record only
FACULTY -> only ACTIVE MentorAssignment to this faculty
HOD     -> only students in the HOD's department
(none)  -> 401
```

List endpoints use `buildScopedStudentFilter()` so scoping is applied **in the query**, not post-filter.

## 4. Access Control Tests (Verified)

| Test | Roles Involved | Expected | Actual | Status | Evidence |
|------|----------------|----------|--------|--------|----------|
| HOD blocked from audit log | HOD -> ADMIN surface | 403 | `/api/audit-logs` -> 403 | PASS | test-hod-scope.txt |
| HOD blocked from college stats | HOD -> ADMIN surface | 403 | `/api/admin/dashboard-stats` -> 403 | PASS | test-hod-scope.txt |
| HOD department isolation | CSE vs ECE HOD | Only own dept | CSE 200 (2), ECE 200 (1) isolated | PASS | test-admin-routes.txt |
| Admin-only overview | HOD/anonymous | 403 / 401 | HOD 403, anon 401 | PASS | test-admin-routes.txt |
| Cross-department mark write | CSE HOD -> ECE student | Refused | Refused | PASS | test-security-hardening.txt |
| Principal read-only scoping | PRINCIPAL | Read-only surface | 53/53 checks passed | PASS | test-principal-role.txt |
| Record state permissions | Null status / missing role | No edit | No edit granted | PASS | test-state-machine.txt |
| Anonymous protected access | no token | 401 | 401 | PASS | all suites |
| Mandatory password gate | flagged account | 403 on non-allowlist | 403 (code + principal suite) | PASS | test-principal-role.txt |

## 5. Privilege Escalation Assessment

| Vector | Assessment | Evidence |
|--------|------------|----------|
| Modify own role in body | `updateProfile` only handles specific fields; role/id not settable | auth.controller.ts:279-311 |
| Mass assignment on preferences | Whitelisted enums + boolean coercions | auth.controller.ts:435-455 |
| Forge token | Requires JWT_SECRET; no hardcoded fallback in production | test-security-hardening |
| Reuse old token after password change | Old token keeps `mustChangePassword` flag OR remains valid (no revocation) — see VULN-005 | code review |
| Access another student by ID | `checkStudentAccess` denies non-scoped access | access.util.ts |

## 6. Findings

| ID | Finding | Severity | Status |
|----|---------|----------|--------|
| AUTH-F01 | No server-side JWT revocation (logout doesn't invalidate token) | Medium | OPEN |
| AUTH-F02 | Default token lifetime 30 days | Low | OPEN |
| AUTH-F03 | Token stored in localStorage (XSS-exposed if XSS exists) | Low | OPEN (mitigated: no innerHTML usage, CSP not set) |

## 7. Residual Risk / Limitations
- Users table stores `passwordHash`; endpoints return only non-sensitive fields (verified in getMe/updateProfile response shapes).
- No server-side revocation means a stolen token remains valid until expiry; mitigation is short-lived tokens + HTTPS (deployment-dependent).
- Active attempts to forge tokens or tamper with JWT payloads were not executed (no signing secret available to attacker; would require brute force which is out of scope).
