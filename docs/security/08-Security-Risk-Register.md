# 08 - Security Risk Register
**Project:** Digital Mentor–Mentee Management System  
**Date:** 2025-10-23  
**Status:** Active

## Legend
- **Likelihood:** Low / Medium / High
- **Impact:** Low / Medium / High / Critical
- **Risk = Likelihood × Impact** (see matrix)
- **Status:** OPEN | MITIGATED | ACCEPTED | FIXED — RETESTED | NEEDS TESTING

### Risk Matrix
| Likelihood \ Impact | Low | Medium | High | Critical |
|---------------------|-----|--------|------|----------|
| High | Medium | High | Critical | Critical |
| Medium | Low | Medium | High | Critical |
| Low | Low | Low | Medium | High |

## Evidence-Based Risks (confirmed by audit)

| Risk ID | Asset/Component | Threat | Vulnerability | Likelihood | Impact | Risk | Existing Controls | Treatment | Owner | Status |
|---------|-----------------|--------|---------------|------------|--------|------|-------------------|-----------|-------|--------|
| RISK-001 | Backend PDF (jspdf/dompurify) | XSS via HTML sanitization bypass | VULN-001: DOMPurify advisories | Medium | High | High | Input is server-generated; no user HTML passed to jspdf observed | Upgrade jspdf (breaking) after regression validation | Backend Lead | OPEN |
| RISK-002 | Backend image processing (sharp) | DoS/memory corruption via crafted image | VULN-002: libvips/libheif/librsvg CVEs | Low | High | Medium | Upload MIME + magic-byte validation; size cap 10MB | Upgrade sharp (breaking) after regression validation | Backend Lead | OPEN |
| RISK-003 | Backend Excel (exceljs/uuid) | Buffer bounds issue | VULN-003: uuid advisory | Low | Low | Low | exceljs does not pass attacker-controlled `buf` | Accept / monitor | Backend Lead | ACCEPTED |
| RISK-004 | API CORS | Cross-origin data access | VULN-004: wildcard when CLIENT_URL unset | Medium | High | High | Allowlist supported; render.yaml documents CLIENT_URL | Require CLIENT_URL in production | DevOps | OPEN |
| RISK-005 | Authentication | Stolen/leaked token reuse | VULN-005: no server-side revocation | Medium | Medium | Medium | Short-ish session; client clear on 401 | Implement revocation; shorten expiry | Backend Lead | OPEN |
| RISK-006 | Session storage | Token theft via XSS | localStorage token | Low | Medium | Low | 0 `innerHTML` usage; React escaping | Consider httpOnly cookies or CSP | Frontend Lead | OPEN |
| RISK-007 | Data persistence | Total data loss | Ephemeral filesystem | Medium | Critical | Critical | Warnings in code/docs; persistent-disk instructions | Attach persistent disk + backups | DevOps | OPEN |
| RISK-008 | Login/API | Credential brute force / abuse | In-process rate limit only | Low | Medium | Low | Login throttle verified; AI chat limiter | Distributed limiter (e.g. Redis) for scale-out | Backend Lead | ACCEPTED |
| RISK-009 | Frontend build tooling | Dev-server advisories | Vite/source-map-js | Low | Low | Low | Dev-only, not shipped | `npm audit fix` | Frontend Lead | OPEN |

## Theoretical / Untested Risks (not confirmed by testing)

| Risk ID | Component | Threat | Likelihood | Impact | Risk | Status |
|---------|-----------|--------|------------|--------|------|--------|
| RISK-T01 | Input validation coverage | Malformed input corruption | Low | Medium | Low | NEEDS TESTING |
| RISK-T02 | Concurrent file writes | Data corruption | Low | Medium | Low | NEEDS TESTING |
| RISK-T03 | `/api/schools` public search | PII exposure | Low | Low | Low | NEEDS TESTING |
| RISK-T04 | Log data | Sensitive data in logs | Low | Medium | Low | NEEDS TESTING |
| RISK-T05 | SSRF via AI provider URL | Outbound request abuse | Low | Low | Low | NOT TESTED |

## Treatment Summary
- **Upgrade-dependency risks (RISK-001, RISK-002):** require breaking changes; deferred pending regression validation.
- **Configuration risks (RISK-004):** deployment must set `CLIENT_URL`.
- **Architectural risks (RISK-005, RISK-007):** require design/deployment changes.
- **Accepted risks (RISK-003, RISK-008):** low practical exploitability in current deployment model.
