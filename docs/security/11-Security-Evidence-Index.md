# 11 - Security Evidence Index
**Project:** Digital Mentor–Mentee Management System  
**Audit Date:** 2025-10-23  
**Evidence Location:** `docs/security/evidence/`

All evidence files are **sanitized**: they contain no credentials, API keys, tokens, passwords, or unnecessary personal information. Test fixtures referenced in some outputs use clearly-dummy values (e.g. `Mentor@123`, `Ksrce@1234`) that are non-production test data.

## Evidence Register

| Evidence ID | File | Produced By | Supports | Redaction |
|-------------|------|-------------|----------|-----------|
| EVD-01 | `npm-audit-backend.txt` | `cd backend && npm audit` | VULN-001/002/003; `07-Dependency-Security-Report.md` | No secrets present |
| EVD-02 | `npm-audit-backend.json` | `cd backend && npm audit --json` | Machine-readable audit detail | No secrets present |
| EVD-03 | `npm-audit-frontend.txt` | `cd frontend && npm audit` | Frontend dev-only advisories | No secrets present |
| EVD-04 | `npm-audit-frontend.json` | `cd frontend && npm audit --json` | Machine-readable audit detail | No secrets present |
| EVD-05 | `npm-audit-frontend-production.txt` | `cd frontend && npm audit --omit=dev` | Frontend production deps clean (0 vulns) | No secrets present |
| EVD-06 | `dependency-audit-summary.md` | Manual summary of audits | Consolidated dependency findings | No secrets present |
| EVD-07 | `backend-tsc.txt` | `cd backend && npx tsc --noEmit` | REG-01 type-check pass (exit 0) | No secrets present |
| EVD-08 | `frontend-tsc.txt` | `cd frontend && npx tsc --noEmit` | REG-02 type-check pass (exit 0) | No secrets present |
| EVD-09 | `test-security-hardening.txt` | `npm run test:security-hardening` | AUTH-08/09/10, AUTHZ-05; 8/8 PASS | No secrets present |
| EVD-10 | `test-principal-role.txt` | `npm run test:principal` | AUTHZ-04; 53/53 PASS | No secrets present |
| EVD-11 | `test-hod-scope.txt` | `npm run test:hod` | AUTHZ-01/02, DATA-02; 37/37 PASS | No secrets present |
| EVD-12 | `test-admin-routes.txt` | `npm run test:admin-routes` | AUTHZ-02/03, API-01/02; 8/8 PASS | No secrets present |
| EVD-13 | `test-state-machine.txt` | `npx tsx src/tests/record-permission-state.test.ts` | AUTHZ-06; 137/137 PASS | No secrets present |
| EVD-14 | `test-full-system.txt` | `npx tsx src/tests/full-system.test.ts` | REG-10; 18/18 PASS | No secrets present |
| EVD-15 | `test-analytics.txt` | `npx tsx src/tests/analytics.test.ts` | REG-11; 155/155 PASS | No secrets present |
| EVD-16 | `test-early-warning.txt` | `npx tsx src/tests/early-warning.test.ts` | REG-12; 112/112 PASS | No secrets present |

## Command Transcripts Referenced (not stored as files)

The following results were observed during the audit and are cited in the reports. They are reproducible with the listed commands. Where output was not persisted to a file, the command and exit code are recorded here.

| Evidence ID | Command | Observed Result |
|-------------|---------|-----------------|
| EVD-17 | `cd backend && npm run build` | Build success (tsc + postbuild) |
| EVD-18 | `cd frontend && npm run build` | Vite build success (~6.31s) |
| EVD-19 | `npm run test:admin` (backend) | 23/23 PASS |
| EVD-20 | `npm run test:runtime` (backend) | 38/38 PASS |
| EVD-21 | `frontend/src/**` search for `dangerouslySetInnerHTML`/`innerHTML` | 0 matches |
| EVD-22 | `git ls-files` filtered for `.env` | Only `.env.example` files tracked |
| EVD-23 | Static review `config/security.ts`, `middleware/*`, `utils/access.util.ts`, `config/storage.ts` | Code-review findings cited inline |

## Evidence-to-Finding Traceability

| Finding | Severity | Primary Evidence |
|---------|----------|-----------------|
| VULN-001 dompurify via jspdf | High | EVD-01, EVD-02, EVD-06 |
| VULN-002 sharp | High | EVD-01, EVD-02, EVD-06 |
| VULN-003 uuid via exceljs | Medium | EVD-01, EVD-02, EVD-06 |
| VULN-004 CORS wildcard fallback | Medium | EVD-23 |
| VULN-005 No JWT revocation | Medium | EVD-23 |
| AUTH-F02 30-day token | Low | EVD-23 |
| AUTH-F03 localStorage token | Low | EVD-21, EVD-23 |
| RISK-007 Ephemeral storage | Critical (deploy) | EVD-23 |

## Reproducing the Evidence

```bash
# Dependency audits
cd backend  && npm audit && npm audit --json
cd frontend && npm audit && npm audit --omit=dev

# Type checks
cd backend  && npx tsc --noEmit
cd frontend && npx tsc --noEmit

# Security-relevant suites (backend)
npm run test:security-hardening
npm run test:principal
npm run test:hod
npm run test:admin-routes
npm run test:admin
npm run test:state-machine
npm run test:full-system
npm run test:analytics
npm run test:early-warning
npm run test:runtime
```

## Evidence Integrity Notes
- All test suites run against isolated stores under `backend/.test-data/`; the live `backend/data` production store was not modified.
- No destructive, fuzzing, or active-exploit testing was performed against a live server (documented safety boundary).
- Timestamps of capture: 2025-10-23.
