# 09 - Remediation and Retest Report
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Status:** Complete for this audit cycle

## 1. Remediations Applied During This Audit

**No code changes were made during this audit.** The audit was performed in read-only assessment mode. All findings are documented with evidence; remediation actions are recommended but not applied, per the safety boundary of not modifying security controls or dependencies without explicit approval and full regression validation.

The project had already received substantial security hardening in prior work (documented in `PROJECT_PROGRESS.md`), including:
- Removal of hardcoded JWT secret fallback
- Strengthened password policy
- CORS allowlist support
- Login brute-force throttling
- Mandatory first-login password change
- Removal of public `/uploads` static mount (replaced with authenticated handler)
- Removal of hardcoded personal-name rewrite

## 2. Previously Applied Fixes (verified still present)

| Fix | File | Verification | Status |
|-----|------|--------------|--------|
| Security config module (CORS/JWT/trust-proxy) | backend/src/config/security.ts | code review + test-security-hardening | VERIFIED PRESENT |
| Login rate limiting | backend/src/middleware/login-rate-limit.middleware.ts | test-security-hardening 8/8 | VERIFIED PRESENT |
| No hardcoded JWT secret | backend/src/middleware/auth.middleware.ts | test-security-hardening | VERIFIED PRESENT |
| 401 session reset (frontend) | frontend/src/api/client.ts, AuthContext.tsx | code review | VERIFIED PRESENT |
| Password policy | backend/src/modules/auth/auth.controller.ts | code review | VERIFIED PRESENT |
| App-wide CORS config | backend/src/index.ts | code review | VERIFIED PRESENT |
| Authenticated uploads (no public static) | backend/src/index.ts | code review | VERIFIED PRESENT |

## 3. Recommended Remediations (Not Applied)

| Finding | Recommended Fix | Files to Change | Risk of Fix | Test Required |
|---------|-----------------|-----------------|-------------|---------------|
| VULN-001 (dompurify/jspdf) | Upgrade jspdf 2.5.2->4.2.1, jspdf-autotable 3.8.4->5.0.9 | backend/package.json | Breaking API changes to legacy PDF fallback | Record-book PDF regression suites |
| VULN-002 (sharp) | Upgrade sharp 0.34.5->0.35.5 | backend/package.json | Native binary behaviour change | Watermark/document suites |
| VULN-003 (uuid/exceljs) | Upgrade exceljs; or pin uuid >=11.1.1 | backend/package.json | Breaking exceljs change | Excel export suites |
| VULN-004 (CORS) | Require CLIENT_URL in production (fail-closed) | backend/src/config/security.ts | Breaks deployments without the var | security-config tests |
| VULN-005 (revocation) | Add token versioning / denylist; shorten expiry | auth middleware + controller | Session-handling change | Full auth suites |
| Frontend dev advisories | `npm audit fix` in frontend | frontend/package-lock.json | Low | build + type check |

## 4. Retest Status of Applied Fixes

No new fixes were applied, so no new retests were required. Existing suites were re-run to confirm the current security controls still pass:

| Suite | Result | Date |
|-------|--------|------|
| test:security-hardening | 8/8 PASS | 2025-10-23 |
| test:principal | 53/53 PASS | 2025-10-23 |
| test:hod | 37/37 PASS | 2025-10-23 |
| test:admin-routes | 8/8 PASS | 2025-10-23 |
| test:state-machine | 137/137 PASS | 2025-10-23 |
| test:full-system | 18/18 PASS | 2025-10-23 |
| test:analytics | 155/155 PASS | 2025-10-23 |
| test:early-warning | 112/112 PASS | 2025-10-23 |
| backend tsc --noEmit | exit 0 | 2025-10-23 |
| frontend tsc --noEmit | exit 0 | 2025-10-23 |

## 5. Remaining Issues

| ID | Issue | Severity | Status |
|----|-------|----------|--------|
| VULN-001 | dompurify XSS via jspdf | High | OPEN |
| VULN-002 | sharp native library CVEs | High | OPEN |
| VULN-003 | uuid buffer bounds | Medium | OPEN / ACCEPTED |
| VULN-004 | CORS wildcard fallback | Medium | OPEN |
| VULN-005 | No JWT revocation | Medium | OPEN |
| RISK-007 | Ephemeral storage | Critical (deployment) | OPEN |

## 6. Notes
- All applied fixes pre-date this audit and were verified as present and passing.
- No security control was weakened.
- No dependency was upgraded as part of this audit.
- No files were modified.
