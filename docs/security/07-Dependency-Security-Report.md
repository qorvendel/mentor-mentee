# 07 - Dependency Security Report
**Project:** Digital Mentor–Mentee Management System  
**Date of Assessment:** 2025-10-23  
**Package Manager:** npm 10.9.9  
**Node.js:** v24.15.0

## 1. Audit Commands Executed

| Command | Scope | Result |
|---------|-------|--------|
| `cd backend && npm audit` | all backend deps | 6 vulnerabilities (2 moderate, 3 high, 1 critical) |
| `cd frontend && npm audit` | all frontend deps | 2 high (devDependencies) |
| `cd frontend && npm audit --omit=dev` | frontend production deps | **0 vulnerabilities** |

Raw output saved to `evidence/npm-audit-backend.txt`, `evidence/npm-audit-frontend.txt`, `evidence/npm-audit-frontend-production.txt`, and JSON equivalents.

## 2. Backend Vulnerabilities

| # | Package | Installed | Advisory | Severity | Direct/Transitive | Recommended Action | Status |
|---|---------|-----------|----------|----------|-------------------|--------------------|--------|
| 1 | dompurify (via jspdf) | <3.2.4 | GHSA-h8r8-wccr-v5f2 | Critical/High | Transitive | Upgrade jspdf 2.5.2 -> 4.2.1 (breaking) | OPEN |
| 2 | dompurify (via jspdf) | <3.2.4 | GHSA-55q2-fjhq-7xh7, GHSA-c2j3-45gr-mqc4, GHSA-6688-9rhm-gjv2, GHSA-mrv2-3pqr-j5jr, GHSA-c6gr-qvv4-5v3f | High | Transitive | Same as above | OPEN |
| 3 | sharp | 0.34.5 | GHSA-f88m-g3jw-g9cj (CVE-2026-33327/28/35590/35591) | High | Direct | Upgrade sharp -> 0.35.5 (breaking) | OPEN |
| 4 | sharp | 0.34.5 | GHSA-rgj7-g3m4-5g8c (libheif) | High | Direct | Same as above | OPEN |
| 5 | sharp | 0.34.5 | GHSA-wq5f-xc86-pv6w (librsvg CVE-2026-96889) | High | Direct | Same as above | OPEN |
| 6 | uuid (via exceljs) | <11.1.1 | GHSA-w5hq-g745-h8pq | Moderate | Transitive | Upgrade exceljs (breaking) or accept | OPEN |

## 3. Frontend Vulnerabilities

| Package | Installed | Advisory | Severity | Direct/Transitive | Scope | Recommended Action | Status |
|---------|-----------|----------|----------|-------------------|-------|--------------------|--------|
| vite | <=6.4.3 | GHSA-698v-4r3x-3vcv, GHSA-r825-w8mm-5pxw, GHSA-587h-7wmj-h5pm, GHSA-9jrq-w75r-8gcw, GHSA-rq7h-c2jc-7f22 | High | Dev (direct) | Build-time only | `npm audit fix` (non-breaking within range) | OPEN |
| source-map-js | 1.0.0-1.2.1 | GHSA-68fv-2mgg-jv7q | High | Dev (transitive via vite) | Build-time only | `npm audit fix` | OPEN |

**Frontend production dependencies (`--omit=dev`): 0 vulnerabilities.**

The vite/source-map-js advisories affect the **development server and build tooling** and are not deployed to production.

## 4. Analysis

### 4.1 dompurify via jspdf (highest concern)
`jspdf` 2.5.2 pins a `dompurify` version with multiple XSS advisories. jspdf is used for PDF generation, including the legacy fallback renderer for record books. **Exploitability depends on whether untrusted HTML reaches jspdf's `html()` API.** If all jspdf input is server-generated/escaped, risk is reduced. A fix requires jspdf 4.x (breaking API changes to the legacy renderer).

### 4.2 sharp
Native image library with inherited libvips/libheif/librsvg advisories. Used for image processing (likely watermarks/thumbnails). A fix requires sharp 0.35.5 (breaking; may change native binary behaviour).

### 4.3 uuid via exceljs
`exceljs` 4.4.0 depends on an older `uuid`. The advisory requires a caller to pass a `buf` to uuid v3/v5/v6 — unlikely in exceljs's usage. Low practical risk.

## 5. Remediation Status

| Action | Status | Rationale |
|--------|--------|-----------|
| Upgrade jspdf/jspdf-autotable | **NOT APPLIED** | Breaking change to the legacy PDF fallback renderer; requires regression validation of record-book PDFs. Not applied without approval. |
| Upgrade sharp | **NOT APPLIED** | Breaking major/minor bump of a native dependency; could alter image/watermark output. Requires regression run. |
| Upgrade exceljs/uuid | **NOT APPLIED** | Breaking change; low practical exploitability. Accepted-risk pending monitor. |
| Frontend `npm audit fix` (vite/source-map-js) | **NOT APPLIED** | Dev-only tooling; non-breaking but not yet run. Low priority. |

## 6. Limitations
- Audit performed against the local lockfile; results reflect advisories known to the npm registry at assessment time.
- Only npm's public advisory database queried. No SCA tool beyond `npm audit` was used.
- No external/offline vulnerability feeds consulted.
- Breaking-change upgrades were deliberately deferred to avoid regressions without full test-suite validation and explicit approval.
