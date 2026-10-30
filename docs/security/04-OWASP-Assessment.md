# 04 - OWASP Assessment
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Frameworks:** OWASP Top 10 (2021), OWASP API Security Top 10 (2023)

## Framework Versions
- OWASP Top 10 for Web Application Security: 2021
- OWASP API Security Top 10: 2023

## OWASP Top 10 (2021) Mapping

| ID | Category | Status | Evidence / Notes |
|----|----------|--------|------------------|
| A01:2021 | Broken Access Control | Tested — no issue identified in tested scope | Centralized `checkStudentAccess` (access.util.ts) enforces ADMIN/STUDENT/FACULTY/HOD rules. HOD cross-department writes refused (test-security-hardening). HOD/admin surfaces separated (test-hod-scope, test-admin-routes). Object-level authz verified. |
| A02:2021 | Cryptographic Failures | Tested — no issue identified in tested scope | bcrypt password hashing (cost 10). JWT signing with env-driven secret, no hardcoded fallback. No secrets in tracked files (only `.env.example`). |
| A03:2021 | Injection | Partially tested | 0 `dangerouslySetInnerHTML`/`innerHTML` in frontend (XSS). Login username regex-escaped. Path traversal rejected in storage resolver. No SQL (JSON file store). Runtime injection payload testing NOT performed. |
| A04:2021 | Insecure Design | Tested — no issue identified in tested scope | Defense-in-depth: server-side RBAC, department scoping, record state machine, mandatory password change gate. |
| A05:2021 | Security Misconfiguration | Finding identified (low/medium) | CORS wildcard fallback when `CLIENT_URL` unset (VULN-004). Helmet applied; trust proxy configurable; TRUST_PROXY=1 in render.yaml. |
| A06:2021 | Vulnerable and Outdated Components | Finding identified | 6 backend dependency vulnerabilities (1 critical, 3 high, 2 moderate). Frontend production clean; 2 high in dev-only stack. See `07-Dependency-Security-Report.md`. |
| A07:2021 | Identification and Authentication Failures | Partially tested | JWT auth, password policy, login throttling (verified 429 test), mandatory password change. No server-side token revocation (VULN-005). 30-day default expiry. |
| A08:2021 | Software and Data Integrity Failures | Partially tested | Content-identity file recovery (sha256); upload magic-byte verification. No signed update mechanism (N/A for this app). |
| A09:2021 | Security Logging and Monitoring Failures | Partially tested | Audit logging on auth/profile events (logAudit). No centralized monitoring/alerting verified. |
| A10:2021 | Server-Side Request Forgery (SSRF) | Not tested | Ollama/Gemini integration uses configured env URLs, not user-supplied URLs. No user-controlled fetch identified. Not actively tested. |

## OWASP API Security Top 10 (2023) Mapping

| ID | Category | Status | Evidence / Notes |
|----|----------|--------|------------------|
| API1:2023 | Broken Object Level Authorization | Tested — no issue identified in tested scope | Object-level checks via checkStudentAccess; HOD/Faculty/Student scoping verified; cross-department write refused. |
| API2:2023 | Broken Authentication | Partially tested | JWT + throttling verified. Token revocation absent (VULN-005). |
| API3:2023 | Broken Object Property Level Authorization | Tested — no issue identified in tested scope | updateProfile field-by-field; no role/id mass assignment; preferences whitelisted. |
| API4:2023 | Unrestricted Resource Consumption | Finding identified (low/medium) | Login throttling works but in-process only. Body limit 15mb. AI chat rate-limit configurable (AI_CHAT_RATE_LIMIT). No global request cap. |
| API5:2023 | Broken Function Level Authorization | Tested — no issue identified in tested scope | Role-based route guards; HOD cannot reach admin/audit surfaces (403 verified); Principal read-only. |
| API6:2023 | Unrestricted Access to Sensitive Business Flows | Partially tested | Record state machine enforces transitions; mark-entry window server-authoritative. |
| API7:2023 | Server Side Request Forgery | Not tested | See A10. |
| API8:2023 | Security Misconfiguration | Finding identified | CORS wildcard fallback (VULN-004). |
| API9:2023 | Improper Inventory Management | Tested — no issue identified in tested scope | Legacy route prefixes return 404 (verified); no duplicate routes. |
| API10:2023 | Unsafe Consumption of APIs | Not applicable | AI provider consumed via official SDK with timeouts; no third-party user-body APIs. |

## Tested / Untested Summary

| Status | Count | Categories |
|--------|-------|-----------|
| Tested — no issue identified in tested scope | 8 | A01, A02, A04, API1, API3, API5, API9, (partial A08) |
| Finding identified | 4 | A05, A06, API4, API8 |
| Partially tested | 6 | A03, A07, A08, A09, API2, API6 |
| Not tested | 2 | A10, API7 |
| Not applicable | 1 | API10 |

## Important Caveat
A category is marked "Tested — no issue identified in tested scope" **only** where at least one concrete check was executed or a specific control was code-reviewed and verified. Categories with no obvious issue found but without a concrete test are marked "Partially tested" or "Not tested" rather than assumed secure.
