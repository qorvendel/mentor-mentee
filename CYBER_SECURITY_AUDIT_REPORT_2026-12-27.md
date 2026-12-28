# Comprehensive Cyber Security Audit Report — Digital Mentor–Mentee Platform

**Audit Date:** 2026-12-27  
**Auditor Role:** Senior Application Security Engineer (Defensive / Audit-Only Assessment)  
**Target Workspace:** `a:\New folder\mini projects\New folder`  
**Git Baseline:** Branch `main`, `HEAD` commit `7a4d139` (`Polish secondary login page responsive UI`)  
**Runtime Baseline Observed:** Node.js `v24.15.0` (engines `>=24`), React `^19.0.0`, Vite `^6.4.5`, Express `^4.21.2` (backend runtime) / `@types/express ^5.0.0`  

> **Audit-Only Integrity Notice (2026-12-27 Baseline):** Zero source files, configurations, `.env` files, JSON data stores (`backend/data/`), uploaded files (`backend/storage/uploads/`), package lockfiles, or Git history were modified or committed during this assessment. Only `CYBER_SECURITY_AUDIT_REPORT_2026-12-27.md` (created) and `PROJECT_PROGRESS.md` (summary appended under `Current Status`) were written. SHA-256 verification before and after test execution confirmed `28/28` files in `backend/data/` and `92/92` files in `backend/storage/uploads/` remained byte-identical.
>
> **Phase 1 Remediation Addendum (2026-12-28):** Targeted fixes for High-severity findings **F-01**, **F-02**, and **F-03** have been implemented and verified (`FIXED`, see **Section 14** below). **F-04 (`H-3` lockfiles/dependencies)** and Medium/Low/Informational findings (**F-05–F-18**) were intentionally excluded from Phase 1 scope and remain **OPEN**. Test suites ran strictly inside isolated `backend/.test-data/` directories (`backend/storage/uploads` `92/92` files untouched since `2026-10-23`), and Git state remains un-staged/uncommitted (`0` commits/pushes).

---

## 1. Executive Summary

An evidence-based defensive cybersecurity audit was conducted across the full **K.S.R. College of Engineering (KSRCE) Digital Mentor–Mentee Management System** covering backend authentication, session management, RBAC across all eight roles (`ADMIN`, `DIRECTOR`, `PRINCIPAL`, `HOD`, `FACULTY`, `STUDENT`, `GUEST`, `PLATFORM_DEVELOPER`), object-level authorization across all 35 backend modules, file uploads/downloads, injection controls, API rate limiting, infrastructure/deployment configuration, dependency manifests/lockfiles, and the React/Vite frontend.

### Key Conclusions

1. **Application Security Controls Improved Significantly, But High/Medium Authorization & Architecture Gaps Remain Open:**
   - Prior high-impact code fixes from the `2026-12-26` defensive audit (`H-1` arrear-clearance IDOR, `H-2` HOD cross-department leaks across 5 controllers, `M-1` college branding URL validation, `M-2` developer password revocation + `jti`, `M-4` regex escaping, `M-6` notification relative-link validation, `M-7` non-SVG preview MIME filtering, `M-10` Render production flag detection, `L-1` `/uploads/*` maintenance/password-change/URI/CSP checks, `L-2` Gemini header key transport, `L-3` dot-path prototype pollution guards, `L-7` Drive MIME header sanitization, `L-8` atomic one-time edit guard) are **implemented and passing isolated tests (`test:security-remediation` 16/16)** — however, **they sit uncommitted in the working tree** above `HEAD` (`7a4d139`), creating a severe deployment drift hazard if built directly from Git `main`.
2. **Confirmed High-Severity Findings Still Open (4):**
   - **F-01 (`H-4`):** HOD accounts still have unrestricted college-wide read & export visibility across all SNH endpoints (`GET /api/snh/*`).
   - **F-02 (`M-11` Policy/RBAC Anomaly):** `PRINCIPAL` (documented in `backend/src/config/constants.ts` as strictly college-wide read-only) holds full create, edit, reorder, archive/delete, and student evidence approval/rejection authority on Placement Readiness Control (`/api/placement-readiness/control/*` and `/verification/submissions/*`).
   - **F-03:** Confidential mentor counselling narratives (`challengeObserved`, `correctiveAction`, `mentorRemarks`) are still returned to `STUDENT` and `PRINCIPAL` across three endpoints (`GET /api/students/:id`, `GET /api/counselling/:studentId` + `/records`, and `POST /api/ai/copilot` for `PROGRESS_SUMMARY` / `FOLLOW_UP_RECOMMENDATION`), bypassing the privacy rules enforced on `/api/growth-timeline`, `/api/counselling/actions`, `/api/reports/exports`, and `/api/analytics`.
   - **F-04 (`H-3`):** Dependency & lockfile integrity hazards remain open: corrupted/out-of-sync `backend/package-lock.json` containing duplicate nested relative workspace paths (`7` npm audit advisories incl. `unzipper` Zip Slip, `dompurify`, `ws`, `tar`), Express 4 runtime (`4.22.3`) vs hoisted `@types/express` 5 (`5.0.6`) type drift (masking Express 5 incompatibilities), `3` root advisories (incl. critical `vite` dev-server advisory), and a **missing `frontend/package-lock.json`** (`ENOLOCK` error on frontend `npm audit`, which also breaks `render.yaml`'s `npm ci` frontend build command).
3. **Confirmed Medium/Low Findings (13 Additional Technical/Operational Weaknesses):**
   - Identity-change workflow bypass allowing students to edit `fullName` directly via `PUT /api/auth/profile` (`F-06`); `M-8` Web Storage JWT persistence (`localStorage` for Remember Me and Guest login, `sessionStorage` otherwise) without a frontend Content Security Policy (`F-05`); missing `invalidateAllSessions` on `PUT /api/students/:id`, `PUT /api/hod/faculty/:facultyId`, `PUT /api/hod/students/:studentId`, `PUT /api/admin/hods/:hodId` status/email updates, and `PATCH /api/admin/faculty/:facultyId/department` (`F-07`); `Content-Disposition` filename injection in four HOD export/template endpoints (`F-08`); `endpointRateLimit` bypasses via double slashes (`//`), `HTTP HEAD` requests, and unclassified upload/password endpoints (`F-09`); pre-validation orphan file writes and unbounded Excel decompression / row loops in bulk & progress uploads (`F-10`); Render free-tier ephemeral `/tmp` storage wiping `token_revocations.json` on cold start/redeploy while keeping `JWT_SECRET` persistent (`F-11`); unisolated shared routes accessible by `PLATFORM_DEVELOPER` (`F-12`); hardcoded Guest/Principal non-prod defaults and boot-time password hash overwrites (`F-13`/`L-5`); `30d` fallback JWT TTL, non-fatal short `JWT_SECRET`, 15 MB global JSON limit, missing `algorithms` pinning (`F-14`/`L-10`); `13` residual HTTP 500 `err.message` leaks (`F-15`/`L-4`); incomplete URL encoding in `frontend/src/api/client.ts`, broken `/uploads/progress/...` legacy links in `/api/certificates`, and unguarded `sw.js` static caching (`F-16`/`L-9`).
4. **Test Execution & Readiness Verdict:**
   - All **55 executed checks and isolated suites passed** (`5` frontend/backend typecheck, unit-test, and production build checks + `50` backend isolated/unit suites, `0` failures among executed suites; `test:mongodb-integration` cleanly skipped with `MONGODB_TEST_URI` unset). Several non-isolated or out-of-scope suites (notably `test:internal-marks`, previously recorded in `PROJECT_PROGRESS.md` as pre-existing 69 pass / 36 fail drift, live Render/MongoDB/SMTP/Drive/Gemini external checks, and active DoS/pen-test payloads) were **NOT TESTED** or **BLOCKED**.
   - **Readiness:** **Suitable for Internal QA** (with active developer supervision); **NOT suitable for Production** (and conditionally gated for Staging QA) until High findings (`F-01`–`F-04`), uncommitted working-tree security fixes, ephemeral revocation/data storage (`F-11`), and frontend CSP/lockfile gaps are resolved.

---

## 2. Architecture and Attack-Surface Overview

| Layer | Technology & Entry Point | Trust Boundary / Persistence | Key Security Controls Observed |
|---|---|---|---|
| **Frontend SPA** | React `19`, React Router `7`, TypeScript, Vite `6.4.5` (`frontend/src/App.tsx`, `main.tsx`, `api/client.ts`) | Browser Web Storage (`sessionStorage` / `localStorage` under `ksrce_token`); cross-origin REST + `Bearer` JWT to `VITE_API_URL` | `safeHref` / `safeSameOriginActionHref`, exact raster/PDF MIME checks, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval`, 401 session wipe, production `VITE_API_URL` HTTPS validator |
| **Backend API** | Node.js `>=24`, Express `4.22.3` (`backend/src/index.ts`), 35 modules, ~340 route handlers | JSON single-writer store under `DATA_DIR` (`backend/data/`, `28` files) + local disk uploads under `UPLOADS_DIR` (`backend/storage/uploads/`, `92` files); optional opt-in MongoDB hybrid layer (`MONGODB_PERSISTENCE_ENABLED` unset/false) | Helmet headers, fail-closed prod CORS (`CLIENT_URL`), 3-tier rate limiting, `enforceMaintenance`, `enforcePasswordChange`, `enforceGuestReadOnly`, JWT + SHA-256 `jti` denylist + `User.tokenVersion`, centralized `access.util.ts` |
| **External Integrations** | Google Gemini SDK (`@google/genai`), Ollama HTTP, OpenAI/Gemini HTTPS (`counselling/ai-*.ts`), OSM Nominatim (`geocoding.service.ts`), Google Drive OAuth 2.0 (`local-dev` only), S3 SigV4 Backup (`backup-scheduler.service.ts`), SMTP (`nodemailer`) | Server-side credentials in `backend/.env` only; Google Drive tokens AES-256-GCM encrypted on local disk | SSRF-guarded Drive redirect/evidence URL checks, Drive blocked outside local dev, Gemini/API keys sent in headers rather than query strings |
| **Deployment Blueprint** | `render.yaml` (`plan: free` web service + `runtime: static` frontend) | Ephemeral `/tmp/ksrce-mentor-data` & `/tmp/ksrce-mentor-uploads`; Render `JWT_SECRET` generated persistently | Fails closed on missing/placeholder `JWT_SECRET`, missing/wildcard/localhost `CLIENT_URL`; ephemeral disk destroys data & `token_revocations.json` on restart |

**Uncommitted Working-Tree State at Audit Start:**  
Git `HEAD` (`7a4d139`) precedes `45` tracked modified files (including `27` security-remediation files in `backend/src/` from `2026-12-26`, `frontend/src/api/client.ts`, `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`, `package-lock.json`, `PROJECT_PROGRESS.md`) plus `8` pre-existing untracked entries (`backend/src/tests/security-audit-remediation-2026.test.ts`, `frontend/src/utils/safeUrl.ts`, `frontend/tests/safe-url.test.ts`, etc.). This report evaluates the **live working tree on disk**, while flagging committed vs. uncommitted drift explicitly.

---

## 3. Security Testing Methodology

- **Static Code & Configuration Review (`CODE REVIEWED`):** Exhaustive review of `backend/src/index.ts`, all 35 backend modules (routes, controllers, services), middleware (`auth`, `rbac`, `maintenance`, `login-rate-limit`, `api-rate-limit`, `endpoint-rate-limit`, `rate-limit-store`, `audit`), persistence (`localStorage.service.ts`, `localModel.ts`, `mongoHybrid.ts`), storage/upload config (`storage.ts`, `evidence-image.service.ts`, `document-watermark.service.ts`), deployment/env config (`render.yaml`, `.env.example`, `.gitignore`, non-secret key presence check on `.env`), and all frontend security surfaces (`index.html`, `public/sw.js`, `AuthContext.tsx`, `authTokenStorage.ts`, `safeUrl.ts`, `api/client.ts`, `LoginPage.tsx`, `DeveloperDashboard.tsx`, file preview components, AI views).
- **Dependency & Lockfile Inspection (`TESTED` / `CODE REVIEWED`):** Read-only execution of `npm audit --json` on root, backend (full and `--omit=dev`), and frontend, plus AST/JSON inspection of `package.json` and `backend/package-lock.json`.
- **Isolated Automated Verification (`TESTED`):** Sequential execution of typechecks (`tsc --noEmit`), production builds, frontend unit tests (`tsx --test`), and isolated backend security/regression suites running against throwaway `backend/.test-data/` directories.
- **Integrity Guardrails:** Live `backend/data/` and `backend/storage/uploads/` SHA-256 digests were snapshotted before tests and verified identical afterward (`28/28` data files and `92/92` upload files unchanged). No destructive payloads, real-credential attacks, DoS loads, external network scans, or code edits were executed.

---

## 4. Vulnerability Summary by Severity

| Severity | Confirmed Vulnerabilities | Potential Risks / Hardening | Total Listed Findings |
|---|---|---|---|
| **Critical** | `0` *(Note: root workspace Vite dev-server advisory carries Critical upstream rating `F-04`, affects dev mode only)* | `0` | `0` |
| **High** | `4` (`F-01`, `F-02`, `F-03`, `F-04`) | `0` | `4` |
| **Medium** | `7` (`F-05`, `F-06`, `F-07`, `F-08`, `F-09`, `F-10`*, `F-12`) | `1` (`F-11` deployment/git drift) | `8` |
| **Low** | `4` (`F-13`, `F-14`, `F-15`, `F-16`) | `1` (`F-17`) | `5` |
| **Informational** | `0` | `1` (`F-18`) | `1` |
| **Total** | **`15`** | **`3`** | **`18`** |

*\*Note: `F-10` combines confirmed orphan-file/missing-sniff defects with potential ZIP-bomb/pixel-amplification DoS risks under Medium.*

---

## 5. Detailed Findings with Evidence

### F-01 (`H-4`) — HOD Cross-Department Visibility Across All SNH Endpoints
- **Severity:** **High**
- **Verification Status:** `FIXED — PHASE 1 REMEDIATION (2026-12-28)` *(Originally `CONFIRMED VULNERABILITY` on `2026-12-27`; remediated & verified against `test:snh` 13/13 and `security-phase1-remediation.test.ts` Checks 1–4)*
- **Affected Files & Lines:**
  - `backend/src/modules/snh/snh.routes.ts:11-17`
  - `backend/src/modules/snh/snh.controller.ts:10-66, 143-248`
  - `backend/src/modules/snh/snh.service.ts:52-99, 230-420`
- **Vulnerable Endpoints:** `GET /api/snh/dashboard`, `GET /api/snh/mentors`, `GET /api/snh/mentors/:mentorId/mentees`, `GET /api/snh/students`, `GET /api/snh/records`, `GET /api/snh/records/:id`, `GET /api/snh/export`
- **Technical Explanation:** All seven SNH read/export endpoints admit `ROLES.HOD` via `authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD)`. Neither the controller handlers nor `snh.service.ts` checks `req.user.departmentId`, enforces single-department scoping for HOD callers, or blocks a departmentless HOD. Arbitrary `?department=...`, `:mentorId`, and `:id` parameters are accepted directly from any HOD across all departments.
- **Safe Reproduction Evidence:** Verified in code inspection and confirmed dynamically by `npm --prefix backend run test:snh` (Check 9 intentionally asserts HOD receives HTTP `200` on college-wide SNH views/records while mutations return `403`).
- **Actual Impact:** Horizontal cross-department confidentiality breach: an HOD from one department (e.g., MECH) can enumerate first-year students, faculty capacity/emails, cross-department mentor assignments, and export full SNH rosters (`GET /api/snh/export`) for every other department in the college.
- **Recommended Remediation:** Obtain an explicit institutional policy decision: either (a) restrict SNH read/export routes to `ADMIN`, `DIRECTOR`, `PRINCIPAL` (and dedicated SNH coordinator if distinct), or (b) filter all SNH service queries/exports strictly by `req.user.departmentId` when `req.user.role === ROLES.HOD` and fail closed (`403`) if `departmentId` is absent.
- **Phase 1 Fix Applied (2026-12-28 — `FIXED`):** Implemented department-scoped HOD SNH enforcement in `backend/src/modules/snh/snh.service.ts` (`SnhAccessError`, `resolveSnhReadScope` delegating to `resolveAuthorizedDepartmentIds` for single- and multi-department `departmentIds` HODs and failing closed with `403` when no department is assigned or cross-department `?department=`/`?mentorId=` overrides are requested), wired `resolveSnhReadScope` + `handleSnhReadError` into all 7 read/export handlers (`getDashboard`, `getMentors`, `getMentorMentees`, `getStudents`, `getRecords`, `getRecordById`, `exportSnhRecords`) in `backend/src/modules/snh/snh.controller.ts` (also removing raw `err.message` on 500s), and documented route contracts in `backend/src/modules/snh/snh.routes.ts`. `ADMIN`, `DIRECTOR`, and `PRINCIPAL` retain college-wide SNH read/export visibility.

---

### F-02 (`M-11` Part B) — `PRINCIPAL` Granted Write, Delete & Verification Approval Authority in Placement Readiness Control
- **Severity:** **High**
- **Verification Status:** `FIXED — PHASE 1 REMEDIATION (2026-12-28)` *(Originally `CONFIRMED VULNERABILITY` on `2026-12-27`; remediated & verified against `test:placement-readiness-control` 13/13, `test:placement-readiness-evidence` 9/9, and `security-phase1-remediation.test.ts` Check 5)*
- **Affected Files & Lines:**
  - `backend/src/config/constants.ts:8-15` (documents `PRINCIPAL` as strictly read-only)
  - `backend/src/modules/placement-readiness/placement-readiness.routes.ts:53-96`
  - `backend/src/modules/placement-readiness/placement-readiness-control.controller.ts:71, 160-178, 318-323, 501-505, 791, 864, 1542-1546`
  - `backend/src/modules/placement-readiness/placement-readiness-control.service.ts:163-170` (`canUserManageTask`)
- **Vulnerable Endpoints:** `POST /api/placement-readiness/control/tasks`, `PUT /api/placement-readiness/control/tasks/:taskId`, `PATCH /api/placement-readiness/control/tasks/reorder`, `PATCH /api/placement-readiness/control/tasks/:taskId/status`, `DELETE /api/placement-readiness/control/tasks/:taskId`, `PATCH /api/placement-readiness/verification/submissions/:studentId/:taskId`
- **Technical Explanation:** While the `PRINCIPAL` role is explicitly defined across the platform as read-only (and explicitly excluded from `PUT /api/placement-readiness/student/:studentId/items/:category` on line `131` and `GET /api/pdf/student/:studentId`), `placement-readiness.routes.ts:59-96` and `CONTROL_ROLES` (`controller.ts:71`) grant `PRINCIPAL` full college-wide task creation, modification, deletion/archiving, reordering, and approval/rejection of student evidence submissions.
- **Safe Reproduction Evidence:** Confirmed in `placement-readiness-control.controller.ts:160, 323, 1542` (`canUserManageTask` returns `true` for `ROLES.PRINCIPAL`) and `npm --prefix backend run test:placement-readiness-control` (`13/13 PASS` asserts Principal task management succeeds).
- **Actual Impact:** Privilege-model violation allowing a nominally read-only leadership account to create, delete, or alter institutional readiness tasks across all departments and approve/reject student placement compliance submissions.
- **Recommended Remediation:** Remove `ROLES.PRINCIPAL` from all mutating routes (`POST`/`PUT`/`PATCH`/`DELETE /control/*` and `PATCH /verification/submissions/*`) in `placement-readiness.routes.ts`, remove `ROLES.PRINCIPAL` from `canUserManageTask`, and gate write branches inside `placement-readiness-control.controller.ts`, retaining `GET /control/*` and `GET /verification/submissions` for read-only Principal oversight (unless institutional requirements are formally updated to document Principal write scope in `constants.ts`).
- **Phase 1 Fix Applied (2026-12-28 — `FIXED`):** Removed `ROLES.PRINCIPAL` from `POST /control/tasks`, `PATCH /control/tasks/reorder`, `PUT /control/tasks/:taskId`, `PATCH /control/tasks/:taskId/status`, `DELETE /control/tasks/:taskId`, and `PATCH /verification/submissions/:studentId/:taskId` in `backend/src/modules/placement-readiness/placement-readiness.routes.ts`; split `CONTROL_READ_ROLES` (`ADMIN`, `PRINCIPAL`, `DIRECTOR`, `HOD`) and `CONTROL_WRITE_ROLES` (`ADMIN`, `DIRECTOR`, `HOD`) in `placement-readiness-control.controller.ts` with `requireControlWriteUser` returning `403` and read-only capability flags (`canManageAllDepartments: false`, `canManageTasks: false`, `canVerifySubmissions: false`, `isReadOnly: true`) in `GET /control/meta`; removed `ROLES.PRINCIPAL` from `canUserManageTask` in `placement-readiness-control.service.ts` (`canManage: false` for Principal); and aligned `PlacementReadinessControlView.tsx` + `frontend/src/api/client.ts` to respect read-only capability flags. `ADMIN`, `DIRECTOR`, and `HOD` permissions remain intact.

---

### F-03 — Confidential Counselling Narratives Exposed to `STUDENT` and `PRINCIPAL` Across Three APIs
- **Severity:** **High**
- **Verification Status:** `FIXED — PHASE 1 REMEDIATION (2026-12-28)` *(Originally `CONFIRMED VULNERABILITY` on `2026-12-27`; remediated & verified against `security-phase1-remediation.test.ts` Checks 6–8 incl. mock Ollama outbound prompt capture, `test:ai-copilot` 34/34, `test:growth-timeline` 89/89, `test:counselling-actions` 41/41, and `test:mentoring-evidence` 100/100)*
- **Affected Files & Lines:**
  - `backend/src/modules/students/student.controller.ts:512, 598-615, 723`
  - `backend/src/modules/counselling/counselling.routes.ts:151-160` & `backend/src/modules/counselling/counselling.controller.ts:328-355, 572, 599`
  - `backend/src/modules/ai/copilot.service.ts:79-91` & `backend/src/modules/ai/copilot-context.service.ts:315-333, 488-503`
- **Vulnerable Endpoints:** `GET /api/students/:id`, `GET /api/counselling/:studentId`, `GET /api/counselling/records`, `POST /api/ai/copilot` (`FOLLOW_UP_RECOMMENDATION`, `PROGRESS_SUMMARY`)
- **Technical Explanation:** Other modules explicitly enforce confidentiality on mentor counselling observations (`growth-timeline.controller.ts:59-61` `roleCanViewCounsellingNotes`, `copilot.service.ts:84` `COUNSELLING_PREP`, `analytics.controller.ts:24-26`, `counselling-action.controller.ts:311`, `export-centre.service.ts:51-53`). However:
  1. `GET /api/students/:id` fetches `CounsellingRecord` rows and embeds `challenge_observed`, `corrective_action`, `student_feedback`, and `mentor_remarks` in `counsellingRecords` for both `STUDENT` (self) and `PRINCIPAL`.
  2. `GET /api/counselling/:studentId` (`checkStudentAccess` allows `STUDENT` & `PRINCIPAL`) and `GET /api/counselling/records` (`authorize` includes `PRINCIPAL`) return full `formatCounsellingRecord` payloads including `concernReason`, `discussionObservation`, `challengeObserved`, `actionPlan`, `correctiveAction`, and `mentorRemarks`.
  3. `POST /api/ai/copilot` for `FOLLOW_UP_RECOMMENDATION` and `PROGRESS_SUMMARY` (`ALL_ROLES`, including `STUDENT` and `PRINCIPAL`) invokes `sectionCounsellingRecords(c)`, returning raw `challengeObserved` and `correctiveAction` snippets in `res.data.facts` and feeding them to the LLM prompt (whereas `GROWTH_PLAN_SUGGESTION` calls domain-only `counsellingDomainsLine(c)`).
- **Safe Reproduction Evidence:** Directly verified via code review across all three modules; contrasted with `test:analytics` / `test:full-system` which check narrative absence only in analytics/follow-up/export endpoints.
- **Actual Impact:** Private mentor clinical/personal counselling observations (never intended for student self-view or institution-wide read-only Principal view) can be read directly via student profile, counselling, or copilot requests.
- **Recommended Remediation:** Strip or redact confidential counselling narrative fields for `STUDENT` and `PRINCIPAL` in `getStudentById`, `getCounsellingRecords`, `getAllCounsellingRecords` (or remove `PRINCIPAL`/`STUDENT` per domain policy), and replace `sectionCounsellingRecords` with `counsellingDomainsLine` in `copilot-context.service.ts` when `role` is `STUDENT` or `PRINCIPAL`.
- **Phase 1 Fix Applied (2026-12-28 — `FIXED`):** Added shared positive non-narrative field projection (`COUNSELLING_RECORD_SAFE_FIELDS`) and role policy (`canViewConfidentialCounsellingNarratives(role)` returning `true` only for `ADMIN`, `DIRECTOR`, `HOD`, `FACULTY`) in `backend/src/utils/access.util.ts`. Applied `.select(COUNSELLING_RECORD_SAFE_FIELDS)` and omitted all narrative fields (returning `restricted: true, restrictedReason` instead) in `backend/src/modules/students/student.controller.ts` (`getStudentById`) and `backend/src/modules/counselling/counselling.controller.ts` (`formatCounsellingRecord`, `getAllCounsellingRecords`, `getCounsellingRecords`; also scrubbed `err.message` from `createCounsellingRecord` 500 response). Hardened AI Copilot (`copilot-context.service.ts`, `copilot.controller.ts`, `copilot.service.ts`) so `loadCopilotStudentContext` defaults fail-closed to `includeCounsellingNarratives = false` with `COUNSELLING_RECORD_SAFE_FIELDS` projection, `sectionCounsellingRecords` and `buildCopilotStudentFacts` emit only domain/session summaries when `!canViewConfidentialCounsellingNarratives(callerRole)`, and `STUDENT`/`PRINCIPAL` never send or receive confidential mentor observations across `PROGRESS_SUMMARY`, `FOLLOW_UP_RECOMMENDATION`, or `COUNSELLING_PREP`. Updated `frontend/src/pages/student/StudentDashboard.tsx` to display restricted status gracefully without expecting raw narratives.

---

### F-04 (`H-3`) — Lockfile Corruption, Legacy Transitive Advisories (`unzipper`, `dompurify`, `ws`, `tar`), Missing Frontend Lockfile & Express 4/5 Drift
- **Severity:** **High**
- **Verification Status:** `FIXED — GROUP A REMEDIATION (2026-12-28)` *(Originally `CONFIRMED VULNERABILITY` on `2026-12-27`; remediated & verified with `0/0/0/0` `npm audit`, standalone isolated `npm ci`, `tsc`, builds, & regression suites)*
- **Affected Files & Lines:**
  - `backend/package.json:140, 157` (`"express": "^4.21.2"`, `"@types/express": "^5.0.0"`, no `overrides`)
  - `package.json:25, 30, 32-44` (`"express": "^5.2.1"`, `"@types/express": "^5.0.6"`, root-only `overrides`)
  - `backend/package-lock.json:3, 9, 19, 31-58` (malformed `file:../../../...` package keys, embedded `".."` workspace root, duplicate `../../../New folder/New folder/...` nested tree entries)
  - `frontend/package-lock.json` (**missing on disk**, causing `ENOLOCK`), `render.yaml:91` (`npm ci`)
- **Vulnerable Component:** Dependency supply chain & build/CI toolchain
- **Technical Explanation & Reproduction Evidence:**
  1. **Out-of-sync / malformed `backend/package-lock.json`:** Contains broken relative workspace paths (`../../../New folder/mini projects/New folder/...` alongside stale `../../../New folder/New folder/mini projects/New folder/...` entries), mismatches `backend/package.json` (`@google/genai ^2.30.0` vs `^2.32.0`), embeds `"ksrce-mentor-mentee-system": "file:../../../../mini projects/New folder"` + `".."` (`express ^5.2.1`), and lacks root `package.json` `overrides`. `npm --prefix backend audit --json` reports **7 vulnerabilities (`4 high`, `3 moderate`)**: `unzipper@0.10.14` (High: Zip Slip GHSA-2756-j7rr-9464), `dompurify` (`<=3.4.18`, duplicate lock entries `3.4.17` / `3.5.2`: High GHSA-hrxw-jjj6-2g2j, Moderate GHSA-qm7q-q8h9-jg8q), `ws` (`8.0.0 - 8.22.2`, duplicate lock entries `8.22.0` / `8.23.4`: High unbounded pong DoS GHSA-37g9-w4hg-h9qr), `tar` (`<=8.0.1`, duplicate lock entries `7.5.22` / `7.5.24`: High/Moderate symlink/PAX/OOM advisories), `uuid@8.3.2` (Moderate: buffer bounds GHSA-w5hq-g745-h8pq), `qs` (`6.7.0 - 6.16.0`, duplicate lock entries `6.16.0` / `6.16.3`: Moderate DoS GHSA-6pq8-jhm2-2vcw), and `semver` (`7.0.0 - 7.8.5`, duplicate lock entries `7.8.5` / `7.8.6`: Moderate ReDoS GHSA-rfgr-cjwv-66j6). Note `npm --prefix backend audit --omit=dev --json` reports **`0` vulnerabilities** because npm's lockfile audit tree builder classifies `metadata.dependencies` as `prod: 1, dev: 823, total: 823` (out of `824` `packages` entries in `backend/package-lock.json`, where `87` carry `dev: true` and `736` do not, while malformed `../../../...` relative keys fail to resolve back as production dependencies).
  2. **Root workspace audit (`npm audit --json`):** Reports **3 vulnerabilities (`1 critical`, `1 high`, `1 moderate`)**: `vite@6.4.5` (`4.0.0 - 6.4.5`, Critical: Network-exposed dev server RCE GHSA-p4f5-76q4-ffq7 — dev-only impact when exposed via `--host`), `tar` (`<=8.0.1`, High), `semver` (`6.0.0 - 6.3.1`, Moderate).
  3. **Missing `frontend/package-lock.json`:** `npm --prefix frontend audit --json` fails with **`ENOLOCK`**, preventing automated vulnerability auditing of standalone frontend installs and breaking `render.yaml:91`'s `cd frontend && npm ci --include=optional`.
  4. **Express 4 vs `@types/express` 5 drift:** Backend executes `express@4.22.3` while TypeScript checks against hoisted `@types/express@5.0.6`. Existing code relies on Express 4 behaviors incompatible with Express 5, e.g., mutating `(req.query as any).download = '1'` (`counselling.controller.ts:1443`) and Express 4 wildcard syntax `'/uploads/*'` (`backend/src/index.ts:125`), masked by `as any` casts and `@types/express` mismatches.
- **Actual Impact:** Reproducible `npm ci` builds fail or silently install vulnerable transitive packages (`unzipper@0.10.14`, `uuid@8.3.2`, etc.) in standalone backend deployments; dev-server critical RCE if Vite dev server is network-bound (`--host`); silent runtime breakages if backend Express is upgraded to v5.
- **Recommended Remediation:** Align `backend/package.json` `@types/express` to `^4.17.21` (or migrate intentionally to Express 5 and fix `req.query` mutation + wildcard routing); add `overrides` directly in `backend/package.json` (`unzipper >= 0.12.5`, `uuid >= 11.1.1`, `dompurify >= 3.5.0`); cleanly regenerate `backend/package-lock.json`, root `package-lock.json`, and `frontend/package-lock.json` from a clean directory; upgrade Vite beyond `6.4.5` / `7.x` to patch GHSA-p4f5-76q4-ffq7.

---

### F-05 (`M-8`) — JWT Bearer Tokens Stored in Browser Web Storage Without Frontend CSP
- **Severity:** **Medium**
- **Verification Status:** `PARTIALLY FIXED — GROUP B REMEDIATION (2026-12-28)` *(Externalized scripts, strict build-time CSP `script-src 'self'`, `render.yaml` headers, Guest `sessionStorage`-only & email-change token rotation applied; Bearer Web Storage transport remains `PARTIALLY FIXED` on split-origin `.onrender.com` deployment — see Section 15.2)*
- **Affected Files & Lines:**
  - `frontend/src/utils/authTokenStorage.ts:1, 19-58`
  - `frontend/src/context/AuthContext.tsx:163-173`
  - `frontend/src/api/client.ts:1437-1439`
  - `frontend/index.html:1-129` (no CSP meta tag; 3 inline `<script>` blocks at lines `5-39, 56-69, 75-127`)
  - `render.yaml:86-106` (static site has no CSP/security headers)
- **Vulnerable Component:** Frontend authentication persistence & browser execution policy
- **Technical Explanation:** `setAuthToken(token, persist?)` writes JWT bearer tokens (`ksrce_token`) to `localStorage` when Remember Me is checked (`LoginPage.tsx:225`) and to `sessionStorage` when unchecked (`persist = false`). Notably, `loginAsGuest()` (`AuthContext.tsx:168-173`) calls `applyAuthResult(res, 'Guest login failed.')` omitting `persist`, so `authTokenStorage.ts:39-41` (`!hasSession || hasLocal`) evaluates `true` and stores guest JWTs in `localStorage`. `api/client.ts:1438` attaches the token via `Authorization: Bearer` header rather than `HttpOnly` cookies. Neither `render.yaml` static hosting nor `frontend/index.html` enforces a `Content-Security-Policy` (`script-src`, `connect-src`, `frame-ancestors`).
- **Safe Reproduction Evidence:** Verified via code inspection and `frontend/tests/login-design-switch.test.ts` + `frontend/run test` (`42/42 PASS`). Zero unsafe DOM XSS sinks (`dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`) currently exist in `frontend/src/`, mitigating immediate exploitation.
- **Actual Impact:** Any future XSS vulnerability or compromised third-party asset (e.g., external Google Fonts CDN or future script) would allow same-origin JavaScript to read `localStorage`/`sessionStorage` and hijack privileged sessions (including `ADMIN`, `DIRECTOR`, `PLATFORM_DEVELOPER`, `HOD`) for up to `7d`/`30d` unless revoked.
- **Recommended Remediation:** Migrate session transport to `HttpOnly; Secure; SameSite=Lax` (or `None` with CORS/CSRF protection for split-origin Render deployments) cookies, or add defense-in-depth strict CSP headers on the static frontend host after externalizing the 3 inline `<script>` blocks in `frontend/index.html` (and pass `persist = false` for `loginAsGuest()`).

---

### F-06 — Student Identity Approval Bypass via `PUT /api/auth/profile`
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP B REMEDIATION (2026-12-28)` *(Verified by `security-phase2-group-b.test.ts`, `profile-settings.test.ts`, & `security-group-b.test.ts` — see Section 15.2)*
- **Affected Files & Lines:**
  - `backend/src/modules/auth/auth.routes.ts:21`
  - `backend/src/modules/auth/auth.controller.ts:331-389`
  - Contrast with `backend/src/modules/students/student.controller.ts:1410-1444` & `student-edit-request.controller.ts`
- **Vulnerable Endpoint:** `PUT /api/auth/profile`
- **Technical Explanation:** The student master update endpoint (`PUT /api/students/:id`) strictly prohibits students from modifying `fullName`, `registerNumber`, `department`, or `batch`, requiring an Admin-approved `StudentEditRequest`. However, `PUT /api/auth/profile` (`auth.controller.ts:339-344, 381`) accepts `updates.fullName` unconditionally for `STUDENT` callers and writes it to both `User.fullName` and `Student.fullName` without Admin review or audit-flagged approval. Additionally, `email` changes at `auth.controller.ts:347-359` do not call `invalidateAllSessions(...)`.
- **Actual Impact:** Students can unilaterally overwrite their official institutional full name on `Student` and `User` records (which propagates into reports, PDFs, certificates, and leaderboards), bypassing the mandatory Admin identity correction approval control.
- **Recommended Remediation:** Disallow `updates.fullName` (and reject email/identity mutations or restrict profile edits appropriately) when `user.role === ROLES.STUDENT` (or `GUEST`) inside `updateProfile`, aligning it with `PUT /api/students/:id` and `StudentEditRequest`.

---

### F-07 (`M-9` Residual Gaps) — Missing `invalidateAllSessions` on Account Status, Department & Email Mutations
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP B REMEDIATION (2026-12-28)` *(All general `update*`/reassignment/profile-email paths now call `invalidateAllSessions`; remaining `reviewIdentityEditRequest` admin-approval handler queued in Group E cleanup alongside error sanitization — see Section 15.2)*
- **Affected Files & Lines:**
  - `backend/src/modules/students/student.controller.ts:1544-1565` (`updateStudent`)
  - `backend/src/modules/hod/hod.controller.ts:865-872, 1059-1066` (`updateHodFaculty`, `updateHodStudent`)
  - `backend/src/modules/admin/admin-hod.controller.ts:378-392` (`updateHod`)
  - `backend/src/modules/admin/admin.controller.ts:688-705` (`reassignFacultyDepartment`)
  - `backend/src/modules/auth/auth.controller.ts:347-359` (`updateProfile`)
- **Vulnerable Endpoints:** `PUT /api/students/:id`, `PUT /api/hod/faculty/:facultyId`, `PUT /api/hod/students/:studentId`, `PUT /api/admin/hods/:hodId`, `PATCH /api/admin/faculty/:facultyId/department`, `PUT /api/auth/profile`
- **Technical Explanation:** While dedicated toggle endpoints (`toggleFacultyStatus`, `toggleStudentStatus`, `setHodStatus`, `setDirectorStatus`) now call `invalidateAllSessions()`, the general `update*` and reassignment endpoints listed above mutate `user.isActive`, `user.department`, `user.username`, or `user.email` **without** incrementing `tokenVersion`.
  - If an account is deactivated via `PUT /api/hod/faculty/:facultyId`, `PUT /api/hod/students/:studentId`, `PUT /api/admin/hods/:hodId`, or `PUT /api/students/:id` and later reactivated, pre-deactivation JWTs resume working automatically.
  - Note also two secondary bugs in `hod.controller.ts`: `Boolean(isActive)` treats the string `"false"` as `true` (`871, 1062`), `updateHodFaculty:859-869` dereferences `user` without checking `if (!user)`, and `updateHodStudent:1060` writes `user.email` without format/uniqueness checks.
  - When `reassignFacultyDepartment` or `updateStudent` changes `user.department`, active JWTs retain the old `departmentId` claim until token expiry.
- **Actual Impact:** Stale JWT sessions survive account deactivation/reactivation lifecycles or continue carrying outdated department/identity claims.
- **Recommended Remediation:** Call `await invalidateAllSessions(userId)` whenever `isActive` transitions, `department`/`role`/`username`/`email` changes, or sensitive identity fields are updated; enforce strict boolean parsing and `if (user)` / email uniqueness validation in `updateHodFaculty` & `updateHodStudent`.

---

### F-08 (`M-5` Residual Gaps) — `Content-Disposition` Header / Filename Injection in Four HOD Endpoints
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP C REMEDIATION (2026-12-28)` *(All five direct HOD `Content-Disposition` header sites now route filenames through `sanitizeFileName`; see Section 15.3)*
- **Affected Files & Lines:**
  - `backend/src/modules/hod/hod.controller.ts:2104-2108, 2182` (`downloadMarksTemplate`)
  - `backend/src/modules/hod/hod.controller.ts:2331-2337, 2360` (`downloadMarksTemplateEnhanced`)
  - `backend/src/modules/hod/hod.controller.ts:2475-2479, 2531, 2604` (`exportMarksReport`)
  - `backend/src/modules/hod/hod.controller.ts:2627-2640` (`downloadAttendanceTemplate`)
- **Vulnerable Endpoints:** `GET /api/hod/marks/template` (legacy & enhanced), `GET /api/hod/marks/export`, `GET /api/hod/class-management/attendance/template`
- **Technical Explanation:** Although `bulk-upload.controller.ts:302` (`M-5`) and `document.controller.ts:893` sanitize filenames, these four HOD endpoints interpolate raw `req.query` parameters (`academicYear`, `section`, `subjectCode`, `month`) directly into `Content-Disposition: attachment; filename="..."`. `downloadMarksTemplate` (`subjectCode` never filters `students` query) and `downloadAttendanceTemplate` (`month.replace(/\s+/g, '_')` only strips spaces and has no `students` query check) accept arbitrary `"`, `;`, `\r`, `\n`, or path separators inside `filename="..."`.
- **Actual Impact:** Header parameter tampering / filename spoofing (e.g., `month=test.xlsx";filename*=UTF-8''evil.html` or CRLF attempts if underlying HTTP parser permits).
- **Recommended Remediation:** Create one shared `sanitizeFilenamePart(value)` helper stripping everything outside `[A-Za-z0-9._-]` (like `pdf.controller.ts:81` `replace(/[^a-zA-Z0-9_-]/g, '_')`) and apply it to all `Content-Disposition` filenames.

---

### F-09 (`M-3` Residual Gaps) — Endpoint Rate-Limit Bypass via Double Slashes (`//`), `HTTP HEAD`, and Unclassified Routes
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP C REMEDIATION (2026-12-28)` (`classifyRequest` now collapses `//`, treats `HEAD` as `GET` for read/export/download, and classifies `/progress`, attendance import, error report and developer password change into tight budgets; see Section 15.3)
- **Affected Files & Lines:**
  - `backend/src/middleware/endpoint-rate-limit.middleware.ts:125-174, 224-230`
  - `backend/src/middleware/api-rate-limit.middleware.ts:41`
  - `backend/src/middleware/auth.middleware.ts:222`
- **Vulnerable Middleware:** `endpointRateLimit` (`classifyRequest`)
- **Technical Explanation:**
  1. **Double-slash bypass:** `classifyRequest` strips trailing slashes (`replace(/\/+$/, '')`) but does not collapse multiple slashes (`replace(/\/{2,}/g, '/')`). Express routes `POST /api/auth//login`, `POST /api/auth//change-password`, `GET /api//students`, and `POST /api/students/123//reset-password` to the exact handlers, yet `classifyRequest` falls through to `'auth'` (`120/15m`) or `'general'` (`400/min`) instead of `'login'` (`60/15m`), `'passwordChange'` (`30/hr`), `'studentSearch'` (`60/min` for students), or `'passwordReset'` (`10/hr`).
  2. **`HTTP HEAD` bypass:** `studentSearch`, `export`, and `download` match only `method === 'GET'`, even though Express dispatches `HTTP HEAD` to `.get()` handlers — executing full DB lookups and PDF/Excel generation under `'general'` (`400/min`).
  3. **Omitted expensive routes:** `POST`/`PUT /api/student/progress` (with multipart file upload), `POST /api/hod/class-management/attendance/import`, `GET /api/hod/marks/report`, `POST /api/admin/bulk-upload/error-report`, `POST /api/mentorship/bulk/report`, and `POST /api/platform-developer/change-password` all miss tight upload/export/passwordChange rules and receive `400/min`.
  4. **Unverified bucket key:** `enforceGuestReadOnly` (`auth.middleware.ts:222`) sets `req.authClaims` without verifying `isSessionRevoked`/`tokenVersion`/`isActive`. A logged-out JWT can exhaust the target user's rate-limit quota before `authenticate` returns `401`.
- **Actual Impact:** Automated clients can downgrade strict search/export/password-change/upload limits (`10–60` req) up to `400 req/min` or consume an authenticated user's quota using a revoked token.
- **Recommended Remediation:** Normalize `rawPath` with `.replace(/\/{2,}/g, '/')`, handle `(method === 'GET' || method === 'HEAD')` for read/export/download rules, classify `/student/progress` (with upload), `/attendance/import`, `/error-report`, and `/platform-developer/change-password` into their respective tiers, and key `endpointRateLimit` by IP unless token revocation/version is verified or let `endpointRateLimit` run after `authenticate` on protected routers.

---

### F-10 (`L-6` Partial + Upload/DoS) — Progress/Drive Orphan Uploads, Missing Magic-Byte Check on Drive, and Bulk Decompression / Pixel Amplification Risks
- **Severity:** **Medium**
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP C REMEDIATION (2026-12-28)` (orphaned upload cleanup on early validation failures, Drive magic-byte verification + cleanup, and ZIP-bomb decompression/entry caps before ExcelJS parsing; see Section 15.3) | `CODE REVIEWED`
- **Affected Files & Lines:**
  - `backend/src/modules/student-progress/student-progress.controller.ts:47-68, 382-460, 529-617`
  - `backend/src/modules/google-drive/google-drive.controller.ts:50-89, 318-452`
  - `backend/src/modules/admin/bulk-upload.controller.ts:34-48, 207-245` & `bulk-upload.service.ts:654-710, 1070, 1167`
  - `backend/src/modules/hod/hod.controller.ts:2281-2294, 2705-2765` & `marks-bulk-upload.service.ts:397`, `monthly-attendance.service.ts:209`
  - `backend/src/services/document-watermark.service.ts:190-217`
- **Vulnerable Endpoints:** `POST/PUT /api/student/progress`, `POST /api/google-drive/upload`, `POST /api/admin/bulk-upload/*/import`, `POST /api/hod/class-management/attendance/*`
- **Technical Explanation:**
  1. `progressUploadMiddleware` saves uploaded files to `UPLOADS_DIR` using raw client extension (`path.extname(file.originalname)`) before validation. In `createStudentProgress` and `updateStudentProgress`, early `400`/`403`/`404`/`409` returns exit **before** `canonicaliseUploadedCertificate(file)` / `installedUploadPath = file.path` runs, leaving unverified files permanently orphaned on disk.
  2. `google-drive.controller.ts` relies solely on client `file.mimetype` in `fileFilter`, performs no magic-byte verification, and leaves uploaded files on disk if `ensureLocalDevOrFail` fails (`403`) or `uploadLocalFileToDrive` throws.
  3. Bulk upload `fileFilter` checks use `okExt || validMimes` (accepting `.bin` / `.html` if paired with `application/octet-stream`/`text/plain`), and `importStudentsHandler`, `importFacultyHandler`, `validateAttendanceUploadEndpoint`, and `importAttendanceUploadEndpoint` omit filename extension verification before loading up to 10 MB compressed ZIPs into `ExcelJS.xlsx.load(buffer)` with no decompressed byte cap, ZIP entry count limit, or pre-parse row cap (`MAX_BULK_ROWS = 1000` is checked only *after* parsing all rows in `bulk-upload.controller.ts:218, 252`).
  4. `watermarkImageBuffer` loads images up to 10 MB into `sharp` with default `~268 MP` limit and dynamically sizes SVG buffers by `width x height`.
- **Actual Impact:** Unauthenticated-content disk exhaustion via rejected uploads, potential memory exhaustion / OOM crash on crafted compressed XLSX/CSV/image payloads, especially on low-RAM free-tier containers (`512 MB` Render Free vs `2 GB` starter).
- **Recommended Remediation:** Move upload validation & authorization checks before file disk writes (or switch `progressUploadMiddleware` / `drive` to RAM or `finally` cleanup on early returns); enforce `AND` (`ext && magicBytes`) checks; cap XLSX ZIP decompressed size/entries (e.g. using `jszip` pre-inspection before `ExcelJS`), cap CSV/Excel rows inside parsers (`<= 1,500`), and cap `sharp` `limitInputPixels` (e.g. `40_000_000`).

---

### F-11 — Ephemeral Render `/tmp` Storage Resets `TokenRevocation` + Uncommitted Security Drift on `main`
- **Severity:** **Medium** *(Architectural / Deployment Operational Risk)*
- **Verification Status:** `FIXED — GROUP D REMEDIATION (2026-12-28)` (code: `EPHEMERAL_STORAGE_PRODUCTION` startup warning in `production-config.ts`); `BLOCKED — INFRASTRUCTURE` (no persistent disk or live Render deploy available for verification; see Section 15.4)
- **Affected Files & Lines:**
  - `render.yaml:13-73` (`plan: free`, `DATA_DIR=/tmp/ksrce-mentor-data`, `UPLOADS_DIR=/tmp/ksrce-mentor-uploads`, `JWT_EXPIRES_IN=7d`)
  - `backend/src/services/session-security.service.ts:66-114` (`TokenRevocation`)
  - Repository working tree vs `HEAD` (`7a4d139`)
- **Technical Explanation:**
  1. On `render.yaml` (`plan: free`), `DATA_DIR` and `UPLOADS_DIR` point to ephemeral `/tmp`, while `JWT_SECRET` (`generateValue: true`) persists across restarts/redeploys. Any restart/redeploy clears `token_revocations.json` (`jti` denylist written on `POST /api/auth/logout`), allowing previously logged-out JWTs (without a `tokenVersion` bump) to resume working until their 7-day expiry.
  2. All institutional data and uploads on Render Free are volatile, and `27` security-remediation edits (`2026-12-26`) remain uncommitted in the local working tree rather than committed to `main`.
- **Actual Impact:** Stolen logged-out bearer tokens can regain validity across server restarts/redeploys; deploying `main` (`7a4d139`) without first committing the `2026-12-26` security fixes ships the unpatched pre-remediation vulnerabilities (`H-1`, `H-2`, `M-1..M-11`, `L-1..L-9`).
- **Recommended Remediation:** Use persistent disk storage or external MongoDB/Redis for `DATA_DIR` / `TokenRevocation`, invalidate sessions using `tokenVersion` on high-risk logouts, review & commit the verified security fixes cleanly before any staging/production deploy, and configure scheduled off-host backups (`backup-scheduler.service.ts`).

---

### F-12 — Shared Authenticated Routes Accessible to `PLATFORM_DEVELOPER` & Multi-Department Shared Subject Interference
- **Severity:** **Medium**
- **Verification Status:** `FIXED — GROUP D REMEDIATION (2026-12-28)` (shared routes now require institutional roles; HOD subject isolation uses `every()` across all mapped departments; see Section 15.4)
- **Affected Files & Lines:**
  - `backend/src/modules/reference/reference.routes.ts:23-28`
  - `backend/src/modules/ai/ai-assistant.routes.ts:44-49`
  - `backend/src/modules/meetings/meeting.routes.ts:18`
  - `backend/src/modules/counselling/counselling.routes.ts:36`, `growth-plans/growth-plan.routes.ts:18`
  - `backend/src/modules/subjects/subject.controller.ts:885-905, 976-978, 1028-1030`
- **Vulnerable Endpoints:** `GET /api/reference/counts`, `/departments`, `/batches`; `/api/ai/status`, `/conversations*`, `/chat`; `GET /api/meetings/schedule/current`; `PUT`/`PATCH`/`DELETE /api/admin|hod/subjects/:subjectId`
- **Technical Explanation:**
  1. Five shared authenticated routers call `router.use(authenticate)` without excluding `ROLES.PLATFORM_DEVELOPER` (or restricting to institutional roles `ADMIN, DIRECTOR, PRINCIPAL, HOD, FACULTY, STUDENT`). While `PLATFORM_DEVELOPER` cannot read student dossiers (`checkStudentAccess` denies it) or call `/api/admin/*`, it can query `/api/reference/counts` (active student/faculty counts), departments/batches, meeting schedules, feature statuses, and consume external Gemini/Ollama API quota via `/api/ai/chat`.
  2. In `subjects/subject.controller.ts:888, 977, 1029`, an HOD is authorized if `!currentDepts.some((d) => authorizedDeptIds.includes(d))`. For a subject mapped to multiple departments, a single department's HOD can deactivate or delete it (if unused) across all other mapped departments or alter its multi-department mapping.
- **Actual Impact:** Breaks strict separation between Qorvendel platform developer branding administration and college tenant operations/AI billing; allows an HOD to disrupt shared cross-department subjects.
- **Recommended Remediation:** Add `authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT)` to `/api/reference/*`, `/api/ai/*`, `/api/meetings/schedule/current`, `/api/counselling/status`, and `/api/growth-plans/status`; restrict multi-department subject edits/deactivations/deletions across other departments' mappings to `ADMIN`/`DIRECTOR` (or detach only the HOD's department).

---

### F-13 (`L-5`) — Hardcoded Guest & Non-Prod Principal Credentials and Boot-Time Password Hash Overwrites
- **Severity:** **Low**
- **Verification Status:** `FIXED — GROUP E REMEDIATION (2026-12-28)` (hardcoded guest password removed, Principal fallback eliminated, Platform Developer password no longer reset on restart with session revocation on explicit reset; see Section 15.5)
- **Affected Files & Lines:**
  - `backend/src/database/bootstrap.ts:142-145, 183-186, 227-269, 307-312`
  - `backend/src/modules/auth/auth.controller.ts:154-174` (`loginGuest`)
  - `backend/src/modules/platform-developer/platform-developer.controller.ts:27-60, 95`
  - `backend/.env.example:78-80`
- **Technical Explanation:**
  1. `bootstrap.ts:234-269` hardcodes `const guestPassword = 'guest@1234'` and unconditionally overwrites `guestUser.passwordHash`, `username`, `email`, and `isActive = true` on every startup — directly contradicting the adjacent comment `"no password overwrite"` (`228-231`), leaving `guest` loginable via both passwordless `POST /api/auth/guest-login` and `POST /api/auth/login` with `'guest@1234'`, and undoing any Admin deactivation of `guest` on restart.
  2. `bootstrap.ts:183` still retains `'Ksrce@1234'` fallback for `Principal` in non-production (noted local `backend/.env` has `NODE_ENV=development` and `PRINCIPAL_PASSWORD` unset).
  3. `bootstrap.ts:307-312` overwrites the `PLATFORM_DEVELOPER` password hash and forces `mustChangePassword = false` on **every** startup when `PLATFORM_DEVELOPER_INITIAL_PASSWORD` is configured, silently undoing UI password changes and omitting `invalidateAllSessions(...)` (same omission for `ADMIN_FORCE_PASSWORD_RESET` at `142-145`). This also contradicts `backend/.env.example:78-80` which states the developer account starts with `mustChangePassword=true`.
- **Actual Impact:** Published guest credential works in `/auth/login` even if guest demo access was disabled; operator/developer password rotations revert silently after restart/redeploy without revoking active tokens.
- **Recommended Remediation:** Stop overwriting `guestUser.passwordHash` / `isActive` on restart and either generate a random unused hash (since `/guest-login` issues guest tokens) or honor deactivation; apply `one-shot / create-only` preservation semantics to `PLATFORM_DEVELOPER` (`mustChangePassword: true` unless disabled) and call `invalidateAllSessions` whenever `bootstrap.ts` executes an explicit password reset.

---

### F-14 (`L-10`) — 30-Day Fallback JWT TTL, Non-Fatal Short `JWT_SECRET`, Global 15 MB Body Cap & Unpinned JWT Algorithms
- **Severity:** **Low**
- **Verification Status:** `FIXED — GROUP E REMEDIATION (2026-12-28)` (default JWT TTL `30d` → `7d`, `jwt.sign` pins `algorithm: 'HS256'`, `jwt.verify` requires `algorithms: ['HS256']`, short `JWT_SECRET` escalated to `fatal` in production; see Section 15.5)
- **Affected Files & Lines:**
  - `backend/src/config/security.ts:127-130` (`resolveJwtExpiresIn`)
  - `backend/src/config/production-config.ts:100-108` (`JWT_SECRET_WEAK`)
  - `backend/src/index.ts:116-117` (`express.json({ limit: '15mb' })`)
  - `backend/src/middleware/auth.middleware.ts:79, 120, 178, 221` & `auth.controller.ts:80, 326` & `maintenance.middleware.ts:92`
  - `backend/src/modules/google-drive/google-drive.config.ts:138-140`
  - Local `backend/.env` (`JWT_EXPIRES_IN` unset; `ADMIN_PASSWORD` 10-char dev secret; `NODE_ENV=development`)
- **Technical Explanation:** `resolveJwtExpiresIn` still falls back to `'30d'` when `JWT_EXPIRES_IN` is unset (including current local `backend/.env`) without validating the format; short `JWT_SECRET` (`< 32` chars) produces only a startup `warning` in production instead of `fatal`; global `15mb` JSON/urlencoded limits permit large unauthenticated JSON payloads on `/api/auth/login` or `/api/password-reset/request`; `jwt.verify`/`sign` omit explicit `{ algorithms: ['HS256'] }` / `{ algorithm: 'HS256' }` options; and Google Drive falls back to `JWT_SECRET` for AES-256-GCM encryption if `GOOGLE_DRIVE_TOKEN_SECRET` is omitted.
- **Actual Impact:** Unnecessarily long token replay window if `JWT_EXPIRES_IN` is omitted; acceptance of weak signing keys in production; higher per-request memory exhaustion surface on unauthenticated endpoints.
- **Recommended Remediation:** Default `JWT_EXPIRES_IN` to `'1d'`–`'7d'` with format validation; escalate `JWT_SECRET.length < 32` to `fatal` in production; reduce global JSON/urlencoded limits to `~1mb` and apply `15mb` only to bulk-JSON import routes; pin `HS256` explicitly in `jwt.sign`/`jwt.verify`.

---

### F-15 (`L-4` Residual Gaps) — 13 Residual HTTP 500 `err.message` Disclosures & `NODE_ENV` Check on `/api/health/mongodb`
- **Severity:** **Low**
- **Verification Status:** `FIXED — GROUP E REMEDIATION (2026-12-28)` (raw `err.message` removed from HTTP 500 responses in `createStudent`, `createIdentityEditRequest`, `reviewIdentityEditRequest`, `downloadAttendanceTemplate`, `downloadClassAttendanceExport`, `createSaturdayCommonMeeting`; detailed errors logged server-side only; see Section 15.5)
- **Affected Files & Lines:**
  - `backend/src/modules/snh/snh.controller.ts:14, 30, 64, 167, 246`
  - `backend/src/modules/students/student-edit-request.controller.ts:187, 381`
  - `backend/src/modules/students/student.controller.ts:853`
  - `backend/src/modules/counselling/counselling.controller.ts:865`
  - `backend/src/modules/meetings/meeting.controller.ts:747`
  - `backend/src/modules/hod/hod.controller.ts:2462, 2644, 2699`
  - `backend/src/modules/admin/bulk-upload.controller.ts:315`
  - `backend/src/index.ts:176, 185` (`/api/health/mongodb` checks `process.env.NODE_ENV !== 'production'` instead of `!isProduction()`)
- **Technical Explanation:** These catch blocks concatenate or return raw `err.message` in HTTP `500` JSON responses instead of logging server-side and returning generic messages (matching `backend/src/index.ts:364-366`). On Render deployments where `RENDER=true` and `NODE_ENV` might be omitted, `/api/health/mongodb` can also leak internal connection errors.
- **Actual Impact:** Information disclosure of internal filesystem paths, ExcelJS/Mongoose/runtime error strings to clients on unexpected server faults.
- **Recommended Remediation:** Replace all 14 HTTP 500 `err.message` strings with fixed generic error messages (keeping `console.error`), and use `!isProduction()` in `/api/health/mongodb` and `backend/src/mongodb/connection.ts:200, 305`.

---

### F-16 (`L-9` Partial + Certificate URL & SW Caching) — Unencoded `client.ts` Parameters, Broken `/uploads/progress/` Links, `mailto:`/`<img>` Hygiene & Service Worker Scope
- **Severity:** **Low**
- **Verification Status:** `CONFIRMED VULNERABILITY` | `CODE REVIEWED`
- **Affected Files & Lines:**
  - `frontend/src/api/client.ts:1081-1136, 4154-6686` (`151` lines interpolating unencoded `${...}` parameters vs `33` `encodeURIComponent` calls; missing `handleUnauthorized()` on `downloadExportFile`, `downloadExcelExportWithMeta`, `downloadCsv`, `exportCentre.download`, and `bulkUpload` template/error fetch wrappers)
  - `backend/src/modules/certificates/certificate.controller.ts:127-130, 249` vs `backend/src/modules/documents/document.controller.ts:956`
  - `frontend/src/components/certificates/CertificateCenter.tsx:233-241`
  - `frontend/public/sw.js:70-111`
  - `frontend/src/pages/mentor/MentorStudentProfileView.tsx:1352, 1367, 1894, 1921`, `frontend/src/components/mentor/MenteeProgressDashboard.tsx:142-146`, `frontend/src/pages/faculty/FacultyDashboard.tsx:1254, 1535, 2422`, `frontend/src/components/common/Navbar.tsx:199, 248-250`, `frontend/src/pages/maintenance/MaintenancePage.tsx:125`, `frontend/src/pages/platform-developer/DeveloperDashboard.tsx:167-178, 863`
- **Technical Explanation:**
  1. `client.ts` applies `encodeURIComponent` on `33` sites, while `151` lines (`admin.subjects`, `students`, `counselling`, `documents.getByStudent`, `hod`, `snh`, `marks`, `placements`, `achievements`, `ai`) still interpolate unencoded `${...}` parameters. Raw-`fetch` binary download helpers (`downloadExportFile`, `downloadExcelExportWithMeta`, `downloadCsv`, `exportCentre.download`, `bulkUpload.downloadStudentTemplate`, `downloadFacultyTemplate`, `downloadErrorReport`) omit `handleUnauthorized()` on `401`.
  2. `certificate.controller.ts:127-130` emits `/uploads/progress/...` for `StudentProgress` records as `fileUrlView`/`fileUrlDownload`, which returns `404` on `serveLegacyUpload` (only `StudentDocument` is queried there, whereas `/api/documents/${row._id}/file` handles both models). Additionally, `certificate.controller.ts:249` passes `record.verificationStatus` (undefined on `StudentProgress`) to `deriveRecordPermissions` in `getRecordHistory`, and `CertificateCenter.tsx:233` uses unauthenticated `<a href>` links rather than `fetchViewBlob`/`download`.
  3. `frontend/public/sw.js:70-111` exempts URLs containing `/api/` substring only, without checking `event.request.headers.has('authorization')`, `Cache-Control: no-store`, or `/uploads/` prefix, and line `88` evaluates `caches.match('/index.html') || caches.match('/')` (a Promise is always truthy).
  4. Minor UI URL hygiene: `MenteeProgressDashboard.tsx:142` uses custom `getFullFileUrl` without control-char checks, `MentorStudentProfileView.tsx` interpolates raw phone/email into `tel:`/`mailto:` without stripping `?`/`&`/control chars, `Navbar`/`MaintenancePage`/`DeveloperDashboard` omit `safeHref` on `<img src={logoUrl}>`, `FacultyDashboard.tsx` renders plain `<img src={...}>` for `avatar_url`/`file_path`, and `DeveloperDashboard.tsx:167-178` omits `\`/control-char checks client-side.
- **Actual Impact:** URL path confusion in SPA clients; broken certificate file links for `StudentProgress` rows; stale 401 session state after export failures; minor SW/URI-parameter hardening gaps.
- **Recommended Remediation:** Apply `encodeURIComponent` uniformly via a path helper in `client.ts` and invoke `handleUnauthorized()` on all binary download wrappers; point `StudentProgress` certificate links in `certificate.controller.ts` to `/api/documents/${row._id}/file|download` and use `authenticated fetch` in `CertificateCenter`; pass `record.status ?? record.verificationStatus` to `deriveRecordPermissions`; restrict `sw.js` caching to explicit static paths and exclude `Authorization`/`no-store`/`/uploads/`.

---

### F-17 — Defense-in-Depth Auth, Throttle Keying, Handler `isLeadershipRole` Drift & Silent Fallbacks
- **Severity:** **Low** *(Potential Risk)*
- **Verification Status:** `POTENTIAL RISK` | `CODE REVIEWED`
- **Affected Files & Lines:**
  - `backend/src/middleware/auth.middleware.ts:80-105, 160-191` (`mustChangePassword` checked from JWT claim only; `/platform-developer/change-password` absent from allowlist)
  - `backend/src/middleware/login-rate-limit.middleware.ts:38-55` (per-IP+alias bucket splitting across username/email/registerNumber/`admin`; lacks global per-account cap; `prune` cleans single key; mismatch reading `body.email` while `login()` reads only `body.username`)
  - `backend/src/config/production-config.ts:161-171` (`TRUST_PROXY_UNSET` warning-only; `X-Forwarded-For` spoofable if host reachable directly with `TRUST_PROXY=1`)
  - `backend/src/middleware/api-rate-limit.middleware.ts:34` & `rate-limit-store.ts:56-61` (global `clear()` at `MAX_KEYS` resets active attacker buckets)
  - `backend/src/modules/auth/auth.controller.ts:558`, `admin/admin-hod.controller.ts:103`, `admin/admin.controller.ts:637, 1398`, `admin/bulk-upload.controller.ts:85-275`, `academic-year/promotion.controller.ts:44`, `internal-marks/internal-marks.controller.ts:78, 351-365`, `placements/placement.controller.ts:55`, `students/student.controller.ts:1544` (handlers use `isLeadershipRole()` which admits `PRINCIPAL`, relying solely on router `authorize(...)`)
  - `backend/src/modules/students/student.controller.ts:748-762` (`createStudent` silently falls back to first `Department`/`Batch` if provided ID doesn't resolve)
  - `backend/src/utils/access.util.ts:91-95`, `hod/hod.routes.ts:55-63`, `hod/hod.controller.ts:122` (inspect singular `user.departmentId`, whereas JWT & `subjects`/`placement-readiness-control` support multi-dept `departmentIds`)
  - `backend/src/modules/reports/report.controller.ts:119` (`ROLES.FACULTY` queries `req.user.facultyId || req.user.id` instead of `resolveFacultyIdForUser`)
- **Actual Impact:** No direct exploit confirmed today due to outer guards/default provisioning, but reduces defense-in-depth and risks silent regression if handlers are refactored/remounted or multi-department HOD accounts are used.
- **Recommended Remediation:** Check `user.mustChangePassword` from DB inside `authenticate`; normalize `loginRateLimit` identity keys / add LRU cap; replace `isLeadershipRole` in write handlers with explicit `ROLES.ADMIN` / `ROLES.DIRECTOR` checks; reject invalid `departmentId`/`batchId` in `createStudent` with `400`/`404`; use `resolveFacultyIdForUser` in `report.controller.ts:119`.

---

### F-18 — Informational Hardening Observations (`developer/status`, AI Storage, Local Query Engine, S3 Endpoint)
- **Severity:** **Informational**
- **Verification Status:** `POTENTIAL RISK` | `CODE REVIEWED`
- **Affected Files & Lines:**
  - `backend/src/modules/platform-developer/platform-developer.controller.ts:261-285` (`GET /api/platform-developer/status` publicly reveals `'platform.owner'` username and `firstLoginRequired` flag)
  - `frontend/src/components/ai/AiAssistant.tsx:122, 146` (`aiAssistant_lastConversationId` remains in `localStorage` across logout, though server ownership prevents cross-user reading)
  - `backend/src/services/localModel.ts:215-221, 776-781` (`compileRegex` lacks `try/catch`; `cloneValue` iterates `for (const key in value)` without filtering `__proto__`, though no unescaped external regex or raw `req.body` enters)
  - `backend/src/services/backup-scheduler.service.ts:113` (`BACKUP_S3_ENDPOINT` does not enforce `https://`)
  - `backend/src/modules/pdf/record-book-html.service.ts:303` (headless browser uses `--no-sandbox`; safe given server-escaped HTML templates and no user URL navigation, though OS-level sandbox reduction applies if HTML ever included untrusted active content)
- **Recommended Remediation:** Omit `username` from public `/platform-developer/status` if not needed before login; clear `aiAssistant_*` keys on `logout()`; guard `compileRegex` & `cloneValue` in `localModel.ts`; require `https://` for `BACKUP_S3_ENDPOINT` in production.

---

## 6. Previous Finding Remediation Verification

### A. Requested Revalidation Targets (`H-3`, `H-4`, `M-8`, `M-11`, `L-5`, `L-10`)

| ID | Description | Status (`2026-12-27`) | Verification & Evidence |
|---|---|---|---|
| **H-3** | Backend lockfile advisories & Express 4/5 mismatch | **OPEN** | `CONFIRMED VULNERABILITY` (`CODE REVIEWED` & `TESTED`). `backend/package.json` still mixes `express ^4.21.2` with `@types/express ^5.0.0`. `backend/package-lock.json` contains malformed nested relative paths, no `overrides`, and `7` advisories (`4 high`, `3 moderate`) on full audit (`0` on `--omit=dev`). Root has `3` (`1 critical` `vite`). `frontend/package-lock.json` is missing (`ENOLOCK`). See **F-04**. |
| **H-4** | HOD SNH cross-department visibility | **OPEN** | `CONFIRMED VULNERABILITY` (`CODE REVIEWED` & `TESTED`). `snh.routes.ts:11-17` admits `ROLES.HOD`; `snh.controller.ts` & `snh.service.ts` apply zero department filtering for HOD callers across dashboard, mentors, students, records, and export. See **F-01**. |
| **M-8** | JWT bearer-token storage in `localStorage` | **OPEN (PARTIAL MITIGATION)** | `CONFIRMED VULNERABILITY` (`CODE REVIEWED` & `TESTED`). Default non-Remember-Me logins now use `sessionStorage` (`authTokenStorage.ts:35-51`), but Remember Me and `loginAsGuest()` still write to `localStorage`, all Web Storage remains JS-accessible, and frontend has no CSP (`index.html`, `render.yaml`). See **F-05**. |
| **M-11** | AI counselling suggestion student-access auth (& Placement Readiness Control) | **PARTIALLY FIXED** | Split: (1) Counselling AI suggestion (`counselling.controller.ts:647-650`) is **FIXED** (`checkStudentAccess` enforced on `/student/:studentId/ai-suggestion`, verified `403` in `test:security-remediation` 16/16). (2) Placement Readiness Control (`placement-readiness.routes.ts:59-96`, `controller.ts:71`) remains **OPEN** (`PRINCIPAL` still holds write/delete/approve privileges). See **F-02**. |
| **L-5** | Guest demo password handling (& bootstrap overwrites) | **OPEN** | `CONFIRMED VULNERABILITY` (`CODE REVIEWED`). `bootstrap.ts:234-269` still hardcodes `'guest@1234'` and unconditionally overwrites `guestUser.passwordHash` + `isActive` on every startup; `PLATFORM_DEVELOPER` password is also overwritten on boot without session revocation, and non-prod `Principal` keeps `'Ksrce@1234'`. See **F-13**. |
| **L-10** | JWT TTL & secret configuration (plus body limits) | **OPEN (PARTIAL MITIGATION)** | `CONFIRMED VULNERABILITY` (`CODE REVIEWED` & `TESTED`). Production missing/placeholder `JWT_SECRET` fails closed (`test:production-config` 13/13), but `resolveJwtExpiresIn` still defaults to `'30d'` (`security.ts:129`; unset in local `backend/.env`), `<32`-char `JWT_SECRET` is warning-only, and global `15mb` JSON limit remains (`index.ts:116-117`). See **F-14**. |

### B. Revalidation of `2026-12-26` Remediated Items (`H-1`, `H-2`, `M-1..M-7`, `M-9`, `M-10`, `L-1..L-4`, `L-6..L-9`)

| ID | Control | Revalidation Result | Notes / Regression Check |
|---|---|---|---|
| **H-1** | `clearArrear` IDOR (`students`) | **FIXED (Uncommitted)** | `checkStudentAccess` verified at `student.controller.ts:2071`; `test:security-remediation` pass. |
| **H-2** | HOD cross-dept & fail-open leaks across 5 controllers | **FIXED (Uncommitted, Minor Residual Edge Cases)** | Fixed in `meeting`, `report`, `internal-marks`, `admin`/`mentorship`, `faculty-bulk`; minor residual `getSaturdayPendingList` (`meeting.controller.ts:886-898`) HOD/Faculty fallback and `exportStudents` Faculty lookup (`report.controller.ts:119`). |
| **M-1** | `CollegeConfig` URL/color validation & `safeHref` | **FIXED (Uncommitted)** | Backend `sanitizeConfigUrl` & 6-hex checks verified; frontend `safeHref` applied to links (`DeveloperDashboard` client check lacks `\`/control-char strip; `<img src>` omits `safeHref`). |
| **M-2** | `PLATFORM_DEVELOPER` password revocation + `jti` | **FIXED (Uncommitted)** | `changeDeveloperPassword` revokes all sessions & mints `jti`; only `bootstrap.ts:307-312` restart overwrite omits revocation. |
| **M-3** | Rate-limit path case/trailing-slash normalization | **PARTIALLY FIXED (Uncommitted)** | Fixed for case & trailing `/`, but bypassable via `//` double slashes, `HTTP HEAD`, and unclassified upload/password endpoints. See **F-09**. |
| **M-4** | Escaped `RegExp` in queries | **FIXED (Uncommitted)** | Metacharacters escaped across audited controllers; minor length-cap omissions on 4 sites (`school.controller.ts:53`, `student.controller.ts:185`, `admin-dashboard-details.controller.ts:74`, `password-reset.controller.ts:386`). |
| **M-5** | Bulk error-report `Content-Disposition` | **PARTIALLY FIXED (Uncommitted)** | Fixed in `bulk-upload.controller.ts:302`, but 4 HOD export/template handlers remain vulnerable. See **F-08**. |
| **M-6** | `safeSameOriginActionHref` backslash bypass | **FIXED (Uncommitted)** | Blocks `//`, `\`, whitespace, control chars; `frontend:test` 42/42 pass. |
| **M-7** | Exact MIME / no-SVG preview checks | **FIXED (Uncommitted)** | `isSafePreviewMime` excludes SVG across preview components. |
| **M-9** | `toIdString` session revocation on status toggles | **PARTIALLY FIXED (Uncommitted)** | Fixed in dedicated toggle endpoints (`toggleStudentStatus`, `toggleFacultyStatus`, `setHodStatus`), but missing on `updateStudent`, `updateHodFaculty`, `updateHodStudent`, `updateHod` status/email, and `reassignFacultyDepartment`. See **F-07**. |
| **M-10** | `bootstrap.ts` `isProduction()` detection | **FIXED (Uncommitted)** | `bootstrap.ts:183` uses `isProduction()`; `/api/health/mongodb` (`index.ts:176,185`) and `backend/src/mongodb/connection.ts:200, 305` still check `NODE_ENV` directly. |
| **L-1** | `/uploads/*` maintenance, password-change, URI, CSP | **FIXED (Uncommitted)** | Middleware chain & `serveLegacyUpload` verified; `test:security-remediation` pass. (`enforceGuestReadOnly` absent on `/uploads/*`, compensated by `checkStudentAccess` rejecting `GUEST`.) |
| **L-2** | Gemini `x-goog-api-key` header | **FIXED (Uncommitted)** | Verified in `ai-assistant.service.ts:404, 495` & `ai-counselling.service.ts:249`. |
| **L-3** | Prototype pollution dot-path guards | **FIXED (Uncommitted)** | `FORBIDDEN_PATH_KEYS` verified in `localModel.ts:95` & `mongoHybrid.ts:394`; minor `cloneValue` defense-in-depth note in **F-18**. |
| **L-4** | HTTP 500 `err.message` removal | **PARTIALLY FIXED (Uncommitted)** | Removed on several controllers, but 14 endpoints (SNH, HOD, Student, Counselling, Meeting, Bulk Error) still expose `err.message`. See **F-15**. |
| **L-6** | CSPRNG filenames & extension allowlists | **PARTIALLY FIXED (Uncommitted)** | Fixed in `document.controller.ts` & `google-drive.controller.ts`; incomplete in `student-progress.controller.ts:47` (initial disk write before validation). See **F-10**. |
| **L-7** | Google Drive multipart MIME CR/LF strip | **FIXED (Uncommitted)** | Verified in `google-drive.service.ts:500-506`. |
| **L-8** | Atomic one-time semester edit guard | **FIXED (Uncommitted)** | Verified atomic filter in `student-one-time-edit.controller.ts:125-146` + collection write lock. |
| **L-9** | `DeveloperDashboard` 6-color hex & `client.ts` encoding | **PARTIALLY FIXED (Uncommitted)** | 6-color hex check complete; `encodeURIComponent` in `client.ts` still incomplete. See **F-16**. |

---

## 7. Authentication and Authorization Audit

### Authentication & Session Security (`CODE REVIEWED` & `TESTED`)
- **Password Hashing & Policy:** `bcryptjs` (salt rounds `10`) across all accounts. Strong password validation (`>=8` chars, upper, lower, digit, special) enforced on `/auth/change-password`, `/platform-developer/change-password`, `/password-reset/admin/:id/complete`. Weak/short explicit Admin-provided passwords (`>=6` chars or unchecked) still accepted on `createHod`, `createFaculty`, `createStudent`, `resetStudentPassword`, and `updateStudent` (`admin-hod.controller.ts:244`, `admin.controller.ts:449`, `student.controller.ts:783, 1305, 1563`). Auto-generated passwords use CSPRNG (`temporary-password.util.ts:28`) and flag `mustChangePassword: true`.
- **JWT Validation & Revocation:** `resolveJwtSecret()` has no shipped secret literal in source (`auth.middleware.ts:22-35`); production rejects missing/placeholder secrets (`test:production-config` 13/13 PASS). Logout revokes per-session SHA-256(`jti`) in `TokenRevocation` (falling back to global `tokenVersion` bump for legacy tokens). Global `enforcePasswordChange` and `enforceMaintenance` run at `/api` and `/uploads/*`. Known gaps: ephemeral `/tmp` `TokenRevocation` reset on Render Free (**F-11**), `30d` TTL fallback (**F-14**), missing revocation on general `update*` endpoints (**F-07**), and `mustChangePassword` read from token rather than DB (**F-17**).
- **Brute-Force Protection:** `loginRateLimit` throttles at `10` failed (`401`) attempts per IP+username and `60` per IP per `15m` (`test:security-hardening` 8/8 PASS). Remaining gaps: per-alias key splitting (`username`/`email`/`registerNumber`/`admin`), no global account lockout, unbounded single-key `prune` (**F-17**), and `endpointRateLimit` double-slash / `HEAD` downgrades (**F-09**).

### Role-Based Access Control Matrix Audit (`CODE REVIEWED` & `TESTED`)

| Role | Intended Access Model | Verified Compliance & Observed Deviations |
|---|---|---|
| `ADMIN` | Full institutional control (excl. `PLATFORM_DEVELOPER` branding/provisioning) | Strictly excluded from `/platform-developer/*` writes (`authorizeExact(PLATFORM_DEVELOPER)`). Exclusive via `authorizeExact(ADMIN)` on `directors`, `reset-password`, `password-reset/admin/*`, `google-drive/*`. |
| `DIRECTOR` | Operational parity with `ADMIN`, excluding Director/reset/Drive admin-only actions | Automatically admitted on `authorize(ADMIN)` via `isLeadershipRole`; correctly denied on `authorizeExact(ADMIN)` (`test:director-accounts` 74/74 PASS). Blocked during maintenance (`maintenance.middleware.ts:93` checks `ADMIN` only). |
| `PRINCIPAL` | College-wide strictly **READ-ONLY**; no counselling narratives, no student PDFs/bulk PII rosters | **VIOLATED:** Allowed full task CRUD + approve/reject on `/api/placement-readiness/control/*` & `/verification/*` (**F-02**); receives confidential counselling notes on `/api/students/:id`, `/api/counselling/*`, `/api/ai/copilot` (**F-03**). Properly blocked on `/api/pdf/student/:id` (`pdf.controller.ts:46`), `/reports/export/*`, and `/leaderboard/student/:id`. |
| `HOD` | Own department only (`departmentId`); no cross-dept reads or global admin access | Department isolation holds across `/api/hod/*`, `/students`, `/marks`, `/reports`, `/analytics`, `/faculty-bulk`, `/student-bulk` (`test:hod` 37/37, `test:hod-admin` 22/22 PASS). **VIOLATED** on `/api/snh/*` (**F-01**) and shared multi-department subjects (**F-12**). Handler-level `isLeadershipRole` & singular `departmentId` vs `departmentIds` drift noted (**F-17**). |
| `FACULTY` | Own actively assigned mentees (`MentorAssignment.status === 'ACTIVE'`) only | Strictly enforced via `checkStudentAccess` / `isActiveMentorOf` across documents, progress, marks, follow-ups, growth plans, timeline, early warning, meetings, PDFs. Note minor `report.controller.ts:119` bug (`facultyId \|\| id`). |
| `STUDENT` | Own records only; restricted identity/academic fields require approval workflows | Self-scope enforced by `isSelf`. **VIOLATED** on `PUT /api/auth/profile` allowing `fullName` modification (**F-06**) and confidential counselling narrative exposure (**F-03**). State machine locked cleanly (`test:state-machine` 164/164 PASS). |
| `GUEST` | Read-only static demo data (`/api/guest/*`), `/auth/me`, `/auth/logout` | Global `enforceGuestReadOnly` (`auth.middleware.ts:218`) + `checkStudentAccess` on `/uploads/*` strictly isolate `GUEST` (`test:guest` 9/9 PASS). Hardcoded password `'guest@1234'` still re-seeded on boot (**F-13**). |
| `PLATFORM_DEVELOPER` | Qorvendel branding, theme, developer profile/password only | Isolated from college student/faculty/admin writes via `authorizeExact(PLATFORM_DEVELOPER)` (`test:platform-developer` 9/9 PASS). **VIOLATED** on un-roled `authenticate`-only endpoints (`/api/reference/counts`, `/api/ai/chat`, `/api/meetings/schedule/current`, `/api/*/status`) (**F-12**). |

---

## 8. API and File-Upload Security Audit

### Injection, Parsing & Mass Assignment (`CODE REVIEWED` & `TESTED`)
- **NoSQL / Query Engine Injection:** `localModel.ts` rejects `$where` and unknown `$` operators (`LocalQueryError`). No raw `req.body` or `req.query` objects are passed unsanitized to Mongoose/local filters; all dynamic `$regex` filters escape special regex characters (`test:security-remediation` 16/16 PASS; minor `.slice()` length-cap omissions on 4 endpoints). Dot-path prototype pollution (`__proto__`, `constructor`, `prototype`) blocked in `setPath`/`unsetPath`.
- **Command Injection:** Zero `eval`, `new Function`, or shell-mode execution found. Single `spawn()` (`record-book-html.service.ts:311`) invokes local Chrome/Edge binary directly with fixed argument array and escaped HTML content (`esc()`).
- **SSRF:** AI providers (`gemini`, `ollama`, `ai-counselling`), geocoding (`Nominatim`), S3 backups, and Google Drive OAuth target env/config-pinned hosts only; placement evidence URLs block localhost/private IPv4/IPv6 (`placement-readiness-evidence.util.ts:185`); `college-config` URLs enforce `http:`/`https:` or single-slash relative paths.
- **CSV / HTML-to-PDF Injection & XSS:** CSV exports neutralize leading whitespace/`=`/`+`/`-`/`@` via `csvCell` (`test:security-audit` 13/13 PASS). React JSX escapes all output with zero dangerous DOM sinks (`frontend:test` 42/42 PASS). Record-book HTML templates escape dynamic values and embed only locally sniffed JPEG/PNG assets.
- **Mass Assignment:** Controllers destructure/allowlist body fields; `StudentDocument`/`StudentProgress`/`FollowUp`/`GrowthPlan`/`PlacementReadiness` refuse client-supplied verification/completion states (`test:state-machine`, `test:follow-ups`, `test:growth-plans`).

### File Upload, Download & Serving (`CODE REVIEWED` & `TESTED`)
- **Public Static Access Eliminated:** Public `express.static('/uploads')` is removed. Legacy `/uploads/*` passes through `download` limiter, `enforceMaintenance`, `enforcePasswordChange`, `authenticate`, and `serveLegacyUpload`, resolving through `StudentDocument` + `checkStudentAccess` (`test:document-watermark-runtime` 46/46 PASS).
- **Headers:** Stored file streams set `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: no-store`.
- **Remaining Weaknesses:** Pre-validation orphan uploads in `student-progress.controller.ts` & `google-drive.controller.ts`, missing magic-byte check on Drive, `||` extension/MIME filters + ExcelJS ZIP-bomb / unbounded row loops + `sharp` pixel exposure (**F-10**), `Content-Disposition` filename injection in 4 HOD endpoints (**F-08**), and `/uploads/progress/...` broken links in `/api/certificates` (**F-16**).

### CORS, Security Headers & Infrastructure (`CODE REVIEWED` & `TESTED`)
- **Backend Headers & CORS:** `helmet({ crossOriginResourcePolicy: false })` active on API responses. CORS fails closed in production (`NODE_ENV=production` or `RENDER=true`) when `CLIENT_URL` is missing, `*`, or localhost (`test:security-config` 9/9, `test:production-config` 13/13 PASS).
- **Frontend Headers & Secrets:** Static frontend serves zero CSP / frame-protection headers (`render.yaml`, `index.html`). `.gitignore` excludes `.env*` cleanly; `git ls-files` confirmed zero tracked `.env` secrets, data JSONs, or uploaded files. In local `backend/.env` (`development`), `JWT_SECRET` (60 chars), `ADMIN_PASSWORD` (10 chars), `PLATFORM_DEVELOPER_INITIAL_PASSWORD`, and `GEMINI_API_KEY` are set, while `JWT_EXPIRES_IN`, `CLIENT_URL`, `TRUST_PROXY`, and `PRINCIPAL_PASSWORD` are unset.

---

## 9. Dependency Audit

Read-only `npm audit --json` results executed on `2026-12-27`:

| Scope | Lockfile Status | Critical | High | Moderate | Low | Key Advisories & Root Causes |
|---|---|---|---|---|---|---|
| **Root (`package.json`)** | Present (`package-lock.json`) | **1** | **1** | **1** | `0` | `vite` (`4.0.0-6.4.5`, dev server RCE GHSA-p4f5-76q4-ffq7 — dev-only unless `--host` exposed); `tar` (`<=8.0.1`, symlink/PAX/OOM CVEs, dev); `semver` (`6.0.0-6.3.1`, ReDoS, dev). |
| **Backend (`backend/`) — All** | **Corrupt / Drifted** (`backend/package-lock.json` contains duplicate nested `../../../New folder/New folder/...` paths) | `0` | **4** | **3** | `0` | `unzipper@0.10.14` (High, Zip Slip GHSA-2756-j7rr-9464, via `exceljs@4.4.0` without backend `overrides`); `dompurify` (`<=3.4.18`, locked `3.4.17`/`3.5.2`: High GHSA-hrxw-jjj6-2g2j); `ws` (`8.0.0 - 8.22.2`, locked `8.22.0`/`8.23.4`: High DoS GHSA-37g9-w4hg-h9qr); `tar` (`<=8.0.1`, locked `7.5.22`/`7.5.24`: High); `uuid@8.3.2` (Moderate, GHSA-w5hq-g745-h8pq); `qs` (`6.7.0 - 6.16.0`, locked `6.16.0`/`6.16.3`: Moderate DoS); `semver` (`7.0.0 - 7.8.5`, locked `7.8.5`/`7.8.6`: Moderate ReDoS). |
| **Backend (`--omit=dev`)** | Same drifted lockfile | `0` | `0` | `0` | `0` | Reports `0` because npm's virtual audit tree classifies `metadata.dependencies` as `prod: 1, dev: 823, total: 823` (out of `824` `packages` entries in the lockfile, `87` with `dev: true`) — masking runtime deps like `exceljs`/`unzipper@0.10.14`/`uuid@8.3.2`. |
| **Frontend (`frontend/`)** | **Missing (`ENOLOCK`)** | `—` | `—` | `—` | `—` | `npm --prefix frontend audit` errors with `ENOLOCK` (`loadVirtual requires existing shrinkwrap file`), breaking standalone audit & `render.yaml:91` `npm ci`. |

---

## 10. Test Execution Results

All checks below were executed on `2026-12-27` against the live working tree without modifying any files or touching live `backend/data` / `backend/storage/uploads`:

| Check / Script | Command | Exit | Observed Result | Isolation Mode |
|---|---|---|---|---|
| **Frontend Typecheck** | `npx tsc -p frontend/tsconfig.json --noEmit` | `0` | `PASS` (0 TS errors) | Read-only check |
| **Frontend Unit Tests** | `npm --prefix frontend run test` | `0` | **42/42 PASS** (`0 fail`, `0 skip`) | Pure unit/static |
| **Frontend Prod Build** | `npm --prefix frontend run build` | `0` | `PASS` (`1,760 modules`) | `frontend/dist` build |
| **Backend Typecheck** | `npx tsc -p backend/tsconfig.json --noEmit` | `0` | `PASS` (0 TS errors) | Read-only check |
| **Backend Build** | `npm --prefix backend run build` | `0` | `PASS` (`tsc` + `copy-grammar-data`) | `backend/dist` build |
| `test:security-remediation` | `npm --prefix backend run test:security-remediation` | `0` | **16/16 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:security-audit` | `npm --prefix backend run test:security-audit` | `0` | **13/13 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:security-hardening` | `npm --prefix backend run test:security-hardening` | `0` | **8/8 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:security-config` | `npm --prefix backend run test:security-config` | `0` | **9/9 PASS** (`0 fail`) | Pure unit |
| `test:production-config` | `npm --prefix backend run test:production-config` | `0` | **13/13 PASS** (`0 fail`) | Pure unit |
| `test:api-rate-limit` | `npm --prefix backend run test:api-rate-limit` | `0` | **3/3 PASS** (`0 fail`) | Pure unit |
| `test:api-rate-limiting` | `npm --prefix backend run test:api-rate-limiting` | `0` | **9/9 PASS** (`0 fail`) | Pure/middleware isolated |
| `test:api-rate-limiting-runtime` | `npm --prefix backend run test:api-rate-limiting-runtime` | `0` | **6/6 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:token-revocation` | `npm --prefix backend run test:token-revocation` | `0` | **7/7 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:token-revocation-runtime` | `npm --prefix backend run test:token-revocation-runtime` | `0` | **9/9 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:platform-developer` | `npm --prefix backend run test:platform-developer` | `0` | **9/9 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:password-reset` | `npm --prefix backend run test:password-reset` | `0` | **58/58 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:director-accounts` | `npm --prefix backend run test:director-accounts` | `0` | **74/74 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:admin-auth` | `npm --prefix backend run test:admin-auth` | `0` | **13/13 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:admin-routes` | `npm --prefix backend run test:admin-routes` | `0` | **8/8 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:guest` | `npm --prefix backend run test:guest` | `0` | **9/9 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:google-drive` | `npm --prefix backend run test:google-drive` | `0` | **10/10 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:hod` | `npm --prefix backend run test:hod` | `0` | **37/37 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:hod-admin` | `npm --prefix backend run test:hod-admin` | `0` | **22/22 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:hod-delete` | `npm --prefix backend run test:hod-delete` | `0` | **17/17 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:principal` | `npm --prefix backend run test:principal` | `0` | **53/53 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:multiple-principals` | `npm --prefix backend run test:multiple-principals` | `0` | **43/43 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:snh` | `npm --prefix backend run test:snh` | `0` | **13/13 PASS** (`0 fail`) *(permits HOD cross-dept reads)* | `useTemporaryLocalStore` |
| `test:placement-readiness-control` | `npm --prefix backend run test:placement-readiness-control` | `0` | **13/13 PASS** (`0 fail`) *(permits Principal control writes)* | `useTemporaryLocalStore` |
| `test:placement-readiness-evidence` | `npm --prefix backend run test:placement-readiness-evidence` | `0` | **9/9 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:document-watermark-runtime` | `npm --prefix backend run test:document-watermark-runtime` | `0` | **46/46 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:certificate-visibility` | `npm --prefix backend run test:certificate-visibility` | `0` | **22/22 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:certificate-intelligence` | `npm --prefix backend run test:certificate-intelligence` | `0` | **30/30 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:bulk-upload` | `npm --prefix backend run test:bulk-upload` | `0` | **28/28 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:report-exports` | `npm --prefix backend run test:report-exports` | `0` | **20/20 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:system-wide-exports` | `npm --prefix backend run test:system-wide-exports` | `0` | **12/12 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:ai-assistant` | `npm --prefix backend run test:ai-assistant` | `0` | **47/47 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:ai-copilot` | `npm --prefix backend run test:ai-copilot` | `0` | **34/34 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:state-machine` | `npm --prefix backend run test:state-machine` | `0` | **164/164 PASS** (`0 fail`) | Pure unit |
| `test:single-writer` | `npm --prefix backend run test:single-writer` | `0` | **3/3 PASS** (`0 fail`) | Isolated temp |
| `test:storage-reliability` | `npm --prefix backend run test:storage-reliability` | `0` | **2/2 PASS** (`0 fail`) | Isolated temp |
| `test:pdf-reliability` | `npm --prefix backend run test:pdf-reliability` | `0` | **4/4 PASS** (`0 fail`) | Isolated temp |
| `test:backup-automation` | `npm --prefix backend run test:backup-automation` | `0` | **5/5 PASS** (`0 fail`) | Isolated temp |
| `test:backup-restore` | `npm --prefix backend run test:backup-restore` | `0` | **2/2 PASS** (`0 fail`) | Isolated temp |
| `test:full-system` | `npm --prefix backend run test:full-system` | `0` | **18/18 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:analytics` | `npm --prefix backend run test:analytics` | `0` | **155/155 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:early-warning` | `npm --prefix backend run test:early-warning` | `0` | **112/112 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:follow-ups` | `npm --prefix backend run test:follow-ups` | `0` | **43 numbered checks PASS** (`EXIT=0`) | `useTemporaryLocalStore` |
| `test:growth-plans` | `npm --prefix backend run test:growth-plans` | `0` | **36 numbered checks PASS** (`EXIT=0`) | `useTemporaryLocalStore` |
| `test:growth-timeline` | `npm --prefix backend run test:growth-timeline` | `0` | **89/89 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:leaderboard` | `npm --prefix backend run test:leaderboard` | `0` | **35/35 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:record-book-certificates` | `npm --prefix backend run test:record-book-certificates` | `0` | **27/27 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:evidence-location-runtime` | `npm --prefix backend run test:evidence-location-runtime` | `0` | **97/97 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `maintenance-mode.test.ts` | `cd backend && npx tsx src/tests/maintenance-mode.test.ts` | `0` | **38/38 PASS** (`0 fail`) | `useTemporaryLocalStore` |
| `test:mongodb-staging-safety` | `npm --prefix backend run test:mongodb-staging-safety` | `0` | **9/9 PASS** (`0 fail`) | Offline unit |
| `test:mongodb-integration` | `npm --prefix backend run test:mongodb-integration` | `0` | **SKIP** (`MONGODB_TEST_URI` not set) | Safely gated |

**Live Store Integrity Post-Test:** `data_unchanged=true` (`28` files), `uploads_unchanged=true` (`92` files).

---

## 11. Untested and Blocked Areas

| Area / Check | Classification | Reason / Limitation |
|---|---|---|
| Live Render Production Environment, TLS Termination & Disk Persistence | `BLOCKED` | No external deployment target or Render dashboard credentials in local audit scope. |
| Live MongoDB Integration (`test:mongodb-integration`) & Hybrid Persistence Toggle | `BLOCKED` | `MONGODB_TEST_URI` is unset (`SKIP`); `MONGODB_PERSISTENCE_ENABLED` is disabled by design. |
| Real S3 Scheduled Backup Upload/Restore (`BACKUP_S3_*`) | `BLOCKED` | No real off-host S3 bucket credentials configured locally; tested via mocked fetch only. |
| Live Google Drive OAuth, External Gemini/Ollama & Real SMTP (`test:email-smtp`, `test:gemini`) | `NOT TESTED` / `BLOCKED` | External credential / live-service boundary; only local unit/mock suites run. |
| Frontend `npm audit` | `BLOCKED` (`ENOLOCK`) | `frontend/package-lock.json` is absent on disk (`ENOLOCK`). |
| Interactive Live Browser Security / XSS Fuzzing / Active Pen-Test Payloads | `NOT TESTED` | Prohibited by audit rules (no destructive payloads, no DoS/flood load testing against running servers). |
| Non-Security Feature Suites Not Run (incl. `test:internal-marks`, `test:master-five-requirements`, `test:arrear-api`) | `NOT TESTED` | `arrear-api.test.ts` hits live `localhost:5050`; `test:internal-marks` already carries known pre-existing 69 pass / 36 fail route/test permission drift documented in `PROJECT_PROGRESS.md`; remaining non-security feature scripts were outside focused security suite scope. |

---

## 12. Recommended Remediation Priorities

### Priority 1 — Immediate (Block Production / Staging Promotion)
1. **Reconcile & Commit Working-Tree Security Fixes (`F-11`):** Review and safely commit the `2026-12-26` security patches on `main` before deploying anywhere so `HEAD` matches audited code.
2. **Enforce Counselling Narrative Confidentiality (`F-03`):** Strip/redact `challengeObserved`, `correctiveAction`, `mentorRemarks`, and `concernReason` for `STUDENT` and `PRINCIPAL` across `GET /api/students/:id`, `GET /api/counselling/*`, and `POST /api/ai/copilot` (`PROGRESS_SUMMARY` / `FOLLOW_UP_RECOMMENDATION`).
3. **Resolve Policy/RBAC Anomalies (`F-01`/`H-4` & `F-02`/`M-11`):**
   - Scope `GET /api/snh/*` to `req.user.departmentId` for HOD (fail closed if unset) OR restrict SNH endpoints to `ADMIN`/`DIRECTOR`/`PRINCIPAL`.
   - Remove `ROLES.PRINCIPAL` from mutating/verifying routes in `placement-readiness.routes.ts` & `placement-readiness-control.controller.ts` (or formally document exception if intended).
4. **Fix Dependency & Lockfile Drift (`F-04`/`H-3`):** Align `backend` `@types/express` with Express 4 (or upgrade cleanly to Express 5 fixing `req.query` + `/uploads/*`), add `overrides` directly inside `backend/package.json`, regenerate clean `package-lock.json` files across root, `backend/`, and **`frontend/`** (`frontend/package-lock.json` currently missing), and upgrade Vite to remove GHSA-p4f5-76q4-ffq7.

### Priority 2 — High-Impact Pre-Production Hardening
5. **Close `PUT /api/auth/profile` Identity Bypass (`F-06`):** Block direct `fullName` / identity mutations by `STUDENT` callers so Admin `StudentEditRequest` stays authoritative.
6. **Complete Session Revocation Coverage (`F-07`):** Call `invalidateAllSessions` on `updateStudent`, `updateHodFaculty`, `updateHodStudent`, `updateHod` status/email changes, `reassignFacultyDepartment`, `updateProfile` email changes, and `bootstrap.ts` forced resets.
7. **Fix `TokenRevocation` Persistence (`F-11`) & Session Storage/CSP (`F-05`/`M-8`):** Move persistence (`DATA_DIR`, `UPLOADS_DIR`, revocations) onto persistent storage / MongoDB, set `persist=false` for `loginAsGuest()`, externalize `index.html` inline scripts, and ship a strict frontend CSP + `X-Frame-Options` headers on static hosting.
8. **Patch Rate-Limit & Upload/Export Bugs (`F-08`, `F-09`, `F-10`):** Sanitize `Content-Disposition` filenames in `hod.controller.ts`; collapse `//` and include `HEAD` + missing upload/password endpoints in `endpointRateLimit`; unlink rejected `student-progress` / `google-drive` uploads reliably, enforce strict `ext && magic` + XLSX decompression/row caps + `sharp` pixel limits.

### Priority 3 — Defense-in-Depth & Cleanup (`F-12`–`F-18`)
9. Restrict `/api/reference/*`, `/api/ai/*`, `/api/meetings/schedule/current`, `/api/*/status` from `PLATFORM_DEVELOPER`, protect multi-department shared subjects from single-HOD deactivation, remove `'guest@1234'` boot overwrites & stop overwriting `PLATFORM_DEVELOPER` password on restarts, shorten default `JWT_EXPIRES_IN` fallback (`'7d'` or `'1d'`), make `<32`-char `JWT_SECRET` fatal in production, shrink global `express.json` limit from `15mb` to `1mb`, strip the 14 residual `500 err.message` leaks, complete `encodeURIComponent` + 401 handling in `client.ts`, fix `/api/certificates` links for `StudentProgress`, and add `Authorization`/`/uploads/` exclusions in `sw.js`.

---

## 13. Final Security Readiness Assessment

| Environment | Verdict | Honest Rationale |
|---|---|---|
| **Internal QA** | **SUITABLE (Conditional)** | Isolated auth, RBAC, state-machine, upload magic-byte, watermark, rate-limit, and config suites pass cleanly (**55/55 executed checks & isolated suites green** — `5` FE/BE typecheck/test/build checks + `50` backend suites, `0` failures, `1` gated `test:mongodb-integration` skipped; `0` live data/upload mutations). Suitable for internal developer/QA validation with `PLATFORM_DEVELOPER` / `HOD` test boundaries understood. |
| **Staging QA** | **CONDITIONAL (Blockers to Fix First)** | Before staging promotion, teams must **commit the `2026-12-26` security fixes onto `main`**, fix `frontend/package-lock.json` (`ENOLOCK`) & `backend/package-lock.json`, and decide/remediate `F-01` (HOD SNH), `F-02` (Principal Placement Control), and `F-03` (counselling narrative exposure). |
| **Production** | **NOT SUITABLE** | Blocked by: (1) Open High confidentiality/authorization findings (`F-01`, `F-02`, `F-03`), (2) corrupted `backend/package-lock.json` & missing `frontend/package-lock.json` (`F-04`), (3) `render.yaml` ephemeral `/tmp` storage losing records & resetting logged-out `token_revocations.json` (`F-11`), (4) absence of frontend CSP while bearer JWTs reside in Web Storage (`F-05`), and (5) `test:internal-marks` pre-existing drift & untested live MongoDB/backup integration. |

---

## 14. Phase 1 High-Severity Remediation Log (2026-12-28)

### 14.1 Remediated vs. Deferred Scope

| Finding | Title | Phase 1 Status (`2026-12-28`) | Notes |
|---|---|---|---|
| **F-01 (`H-4`)** | HOD cross-department SNH visibility | **FIXED** | Scoped `GET /api/snh/*` & exports strictly to authorized HOD dept(s); departmentless HOD & cross-dept overrides return `403`. `ADMIN`/`DIRECTOR`/`PRINCIPAL` retain institutional access. |
| **F-02 (`M-11`B)** | `PRINCIPAL` Placement Readiness Control write/verify privileges | **FIXED** | Removed `ROLES.PRINCIPAL` from all PR Control writes & verification review mutations across routes, controller, and service; retained read-only GET visibility (`capabilities.isReadOnly = true`). |
| **F-03** | Confidential counselling narratives exposed to `STUDENT`/`PRINCIPAL` | **FIXED** | Fail-closed `COUNSELLING_RECORD_SAFE_FIELDS` + role redaction (`STUDENT`/`PRINCIPAL` blocked across `/api/students/:id`, `/api/counselling/*`, `/api/ai/copilot` facts & outbound Ollama prompts; `ADMIN`/`DIRECTOR`/`HOD`/`FACULTY` preserved). |
| **F-04 (`H-3`)** | Lockfile corruption, advisories & Express 4/5 drift | **OPEN (Out of Scope)** | Intentionally untouched per Phase 1 strict scope rules (no `package.json`, lockfiles, or dependency installs modified). |
| **F-05 – F-18** | Medium / Low / Informational findings | **OPEN (Next Phases)** | Preserved unmodified for subsequent remediation phases. |

### 14.2 Files Modified & Added During Phase 1

- **Backend Application Code:**
  - `backend/src/utils/access.util.ts` (`COUNSELLING_RECORD_SAFE_FIELDS`, `canViewConfidentialCounsellingNarratives`)
  - `backend/src/modules/snh/snh.routes.ts`, `backend/src/modules/snh/snh.controller.ts`, `backend/src/modules/snh/snh.service.ts`
  - `backend/src/modules/placement-readiness/placement-readiness.routes.ts`, `backend/src/modules/placement-readiness/placement-readiness-control.controller.ts`, `backend/src/modules/placement-readiness/placement-readiness-control.service.ts`
  - `backend/src/modules/students/student.controller.ts`
  - `backend/src/modules/counselling/counselling.controller.ts`
  - `backend/src/modules/ai/copilot.controller.ts`, `backend/src/modules/ai/copilot-context.service.ts`, `backend/src/modules/ai/copilot.service.ts`
- **Frontend UI Contract Alignment:**
  - `frontend/src/api/client.ts`, `frontend/src/components/placement/PlacementReadinessControlView.tsx`, `frontend/src/pages/student/StudentDashboard.tsx`
- **Tests Added & Policy-Aligned:**
  - `backend/src/tests/security-phase1-remediation.test.ts` (**new isolated HTTP/Ollama regression suite**, `8/8 PASS`)
  - `backend/src/tests/placement-readiness-control.test.ts` (updated Section 3 & Section 11: Admin/Director own institutional task mutations while Principal GETs `200` read-only and all 5 control writes return `403`, per F-02 policy alignment)
  - `backend/src/tests/placement-readiness-evidence.test.ts` (updated Section 8: Principal GETs `200` read-only while `APPROVE`/`REJECT` mutations return `403`; Admin approves resubmitted Resume, per F-02 policy alignment)

### 14.3 Post-Remediation Verification Results (2026-12-28)

All checks ran **after** all backend/frontend code edits in isolated `backend/.test-data/*` stores (using an in-process mock Ollama server for AI Copilot tests; `backend/storage/uploads` `92/92` files remained untouched since `2026-10-23`, and only the host's running `dev:backend` watcher `PID 29924` updated `.writer.lock` and logged `09:43` interactive `LOGIN`/`LOGOUT` events in `backend/data`):

| Check / Suite | Command | Exit | Observed Result |
|---|---|---|---|
| **Backend Typecheck** | `npx tsc -p backend/tsconfig.json --noEmit` | `0` | `PASS` (0 TS errors) |
| **Backend Build** | `npm --prefix backend run build` | `0` | `PASS` (`tsc` + `copy-grammar-data`) |
| **Frontend Typecheck** | `npx tsc -p frontend/tsconfig.json --noEmit` | `0` | `PASS` (0 TS errors) |
| **Frontend Unit Tests** | `npm --prefix frontend run test` | `0` | **42/42 PASS** (`6 suites, 0 fail, 0 skip`) |
| **Frontend Build** | `npm --prefix frontend run build` | `0` | `PASS` (`1,760 modules`) |
| **Phase 1 Security Suite** | `cd backend && npx tsx src/tests/security-phase1-remediation.test.ts` | `0` | **8/8 PASS** (`0 fail`) |
| `test:snh` | `npm --prefix backend run test:snh` | `0` | **13/13 PASS** (`0 fail`) |
| `test:placement-readiness-control` | `npm --prefix backend run test:placement-readiness-control` | `0` | **13/13 PASS** (`0 fail`) |
| `test:placement-readiness-evidence` | `npm --prefix backend run test:placement-readiness-evidence` | `0` | **9/9 PASS** (`0 fail`) |
| `test:ai-copilot` | `npm --prefix backend run test:ai-copilot` | `0` | **34/34 PASS** (`0 fail`) |
| `test:ai-assistant` | `npm --prefix backend run test:ai-assistant` | `0` | **47/47 PASS** (`0 fail`) |
| `test:counselling-actions` | `npm --prefix backend run test:counselling-actions` | `0` | **41/41 PASS** (`0 fail`) |
| `test:growth-timeline` | `npm --prefix backend run test:growth-timeline` | `0` | **89/89 PASS** (`0 fail`) |
| `test:mentoring-evidence` | `npm --prefix backend run test:mentoring-evidence` | `0` | **100/100 PASS** (`0 fail`) |
| `test:five-domain-feature` | `npm --prefix backend run test:five-domain-feature` | `0` | **95/95 PASS** (`0 fail`) |
| `test:principal` | `npm --prefix backend run test:principal` | `0` | **53/53 PASS** (`0 fail`) |
| `test:multiple-principals` | `npm --prefix backend run test:multiple-principals` | `0` | **43/43 PASS** (`0 fail`) |
| `test:director-accounts` | `npm --prefix backend run test:director-accounts` | `0` | **74/74 PASS** (`0 fail`) |
| `test:hod` | `npm --prefix backend run test:hod` | `0` | **37/37 PASS** (`0 fail`) |
| `test:security-remediation` | `npm --prefix backend run test:security-remediation` | `0` | **16/16 PASS** (`0 fail`) |
| `test:security-audit` | `npm --prefix backend run test:security-audit` | `0` | **13/13 PASS** (`0 fail`) |
| `test:security-hardening` | `npm --prefix backend run test:security-hardening` | `0` | **8/8 PASS** (`0 fail`) |
| `test:analytics` | `npm --prefix backend run test:analytics` | `0` | **155/155 PASS** (`0 fail`) |
| `test:full-system` | `npm --prefix backend run test:full-system` | `0` | **18/18 PASS** (`0 fail`) |
| `test:report-exports` | `npm --prefix backend run test:report-exports` | `0` | **20/20 PASS** (`0 fail`) |

*(Note: Updated Priority 1 production readiness status now resolves items #2 and #3 above; **F-04** (`package-lock.json` / dependencies), **F-05 – F-18**, and committing all security changes remain OPEN before Staging/Production release.)*

---

## 15. Full Security Remediation Log (F-04 to F-18, 2026-12-28)

### 15.1 Group A — F-04: Dependency and Lockfile Security (`FIXED`)

- **Original Risk (`High`):** Corrupted/workspace-entangled `backend/package-lock.json` (`../../../New folder/New folder/...` keys & `file:../../../../...` paths), `7` backend `npm audit` advisories (`unzipper@0.10.14`, `dompurify <=3.4.18`, `ws 8.0.0–8.22.2`, `tar <=8.0.1`, `uuid@8.3.2`, `qs 6.7.0–6.16.0`, `semver 7.0.0–7.8.5`), `3` root advisories (Critical dev-server `vite@6.4.5` `GHSA-p4f5-76q4-ffq7`, `tar`, `semver`), Express 4 (`4.22.3`) vs `@types/express` 5 (`5.0.6`) drift masked by stray root `express ^5.2.1` + `@types/express ^5.0.6`, missing `frontend/package-lock.json` (`ENOLOCK` breaking Render `npm ci`), and missing `tsx` in standalone `frontend/package.json`.
- **Exact Files Modified / Added:**
  - `package.json`: Removed unused root `express: ^5.2.1` and `@types/express: ^5.0.6`; aligned root `@types/node` (`^22.13.4`); added workspace `overrides` (`@types/express: ^4.17.21`, `@types/express-serve-static-core: ^4.19.9`, `qs: ^6.17.2`, `tar: ^8.2.3`, `@babel/core`/`@babel/helper-compilation-targets` -> `semver: ^6.3.2`, preserving `dompurify: ^3.5.2`, `uuid: ^11.1.1`, `ws: ^8.23.4`, `unzipper: ^0.12.5`, `semver: ^7.8.6` for `jsonwebtoken`/`sharp`).
  - `backend/package.json`: Aligned `@types/express` to `^4.17.21` matching Express `4.22.3`; added standalone `overrides` (`@types/express`, `@types/express-serve-static-core`, `dompurify`, `uuid`, `ws`, `unzipper`, `qs`, `tar`, `semver`).
  - `frontend/package.json`: Upgraded `vite` from `^6.4.5` to `^6.4.6`; added `tsx: ^4.19.3` to `devDependencies` (for standalone `npm test`); added `@babel/core` & `@babel/helper-compilation-targets` `semver: ^6.3.2` overrides.
  - `package-lock.json`, `backend/package-lock.json`, `frontend/package-lock.json` (**new**): Cleanly regenerated via genuine `npm install --package-lock-only` in isolated standalone/workspace copies (`0` parent-relative `..` or `file:` keys in `backend/package-lock.json`).
  - `backend/src/tests/security-phase1-remediation.test.ts`: Fixed `mockOllamaRef` catch-handler reference uncovered when `tsc` ran standalone in `backend`.
- **Verification Results (`PASS`):**
  - **Audits (`npm audit --json`):** Root `0` (`0C/0H/0M/0L`, `552` deps), Backend `0` (`0C/0H/0M/0L`, `prod: 249, dev: 85, opt: 84, peer: 1, total: 378`), Frontend `0` (`0C/0H/0M/0L`, `prod: 12, dev: 169, opt: 79, total: 181`).
  - **Isolated `npm ci` & Standalone Builds:** Standalone Backend `npm ci` (`EXIT=0`, `@types/express 4.17.25`, `express 4.22.3`, `tar 8.2.3`, `unzipper 0.12.5`), `tsc` (`EXIT=0`), `build` (`EXIT=0`); Standalone Frontend `npm ci --include=optional` (`EXIT=0`), `tsc` (`EXIT=0`), `npm test` (`42/42 PASS`), `vite@6.4.6 build` (`1,760` modules, `EXIT=0`).
  - **Workspace Typechecks, Builds & Targeted Regression (`PASS`):** Backend `tsc` (`0`), Backend `build` (`0`), Frontend `tsc` (`0`), Frontend `test` (`42/42`), Frontend `build` (`0`), `security-phase1-remediation.test.ts` (**8/8**), `test:report-exports` (**20/20**), `test:bulk-upload` (**28/28**), `test:snh` (**13/13**), `test:placement-readiness-control` (**13/13**), `test:ai-copilot` (**34/34**).
- **Direct vs Transitive Separation & Remaining Notes:** Direct dependency changes limited to `vite@6.4.6` (dev), `@types/express@^4.17.21` (dev), `tsx@^4.19.3` (frontend dev), and removing unused root `express`/`@types/express`. Vulnerable production transitive packages (`unzipper`, `dompurify`, `uuid`, `ws`, `qs`, `semver`) and dev transitive (`tar`, `@babel/core` -> `semver`) are resolved via compatible minor/patch updates & verified overrides. Note in workspace `npm install`, Windows `EPERM` left one stale unreferenced `@rollup/rollup-win32-x64-msvc` temp folder inside `node_modules/@rollup/` due to active host dev processes; isolated clean `npm ci` succeeded cleanly.
- **Status:** `FIXED` (Verified locally and in isolated standalone `npm ci`; Render deployment awaits remote CI run).

### 15.2 Group B — F-05, F-06, F-07: Auth Persistence/CSP, Profile Identity Protection & Session Invalidation

- **F-05 — JWT Web Storage & Frontend CSP (`PARTIALLY FIXED`):**
  - **Implemented Controls:** Externalized all 3 inline `<script>` blocks from `frontend/index.html` into `frontend/public/bootstrap/theme-init.js` and `frontend/public/bootstrap/pwa-init.js`. Added `buildTimeCspPlugin()` (`apply: 'build'`) in `frontend/vite.config.ts` injecting a strict `<meta http-equiv="Content-Security-Policy">` (`default-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`, confirmed in `frontend/dist/index.html` with zero inline `<script>` elements). Added Render static-site security headers in `render.yaml` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy` with `frame-ancestors 'none'`). Updated `frontend/src/context/AuthContext.tsx` so `loginAsGuest()` calls `applyAuthResult(..., false)` (storing guest JWTs strictly in `sessionStorage` instead of `localStorage`) and `updateProfile()` stores rotated session tokens.
  - **Why `PARTIALLY FIXED` (Cookie Trade-off & Migration Blueprint):** `render.yaml` deploys frontend and backend on separate `.onrender.com` hostnames; because `.onrender.com` is on the Public Suffix List, cross-site cookies require `SameSite=None; Secure` and are blocked by Safari ITP and strict tracking prevention unless served under one apex domain or reverse proxy (`Path=/api`). Additionally, existing tests (`login-design-switch.test.ts`) assert Remember Me persistence (`localStorage` vs `sessionStorage`). Once custom-domain single-origin routing is enabled, migrate to `HttpOnly; Secure; SameSite=Lax` cookies with double-submit/origin-check CSRF protection.
- **F-06 — Student Self-Service Identity Modification (`FIXED`):**
  - Hardened `PUT /api/auth/profile` (`backend/src/modules/auth/auth.controller.ts`): blocks `GUEST` (`403`), enforces role-scoped field allowlists, returns `403` when `STUDENT` submits restricted identity fields (`fullName`, `registerNumber`, `department`, `batch`, `cgpa`, `sgpa`, `arrears`, `role`) directing users to Identity Edit Requests, rejects privilege-escalation keys (`403`) & unexpected fields (`400`), validates `parent` keys & `residentialType` enums, and revokes old sessions + rotates the caller's token on email updates.
  - Updated `frontend/src/pages/settings/ProfileSettingsPage.tsx` to omit `fullName` for students and render the input `readOnly`/`disabled` with Identity Edit Request notice. Updated `backend/src/tests/profile-settings.test.ts`.
- **F-07 — Missing `invalidateAllSessions` on Account Status/Department/Email Mutations (`FIXED`):**
  - `backend/src/modules/hod/hod.controller.ts`: imported `invalidateAllSessions`, added `parseStrictActiveBoolean` (fixing `"false"` -> `true`), added missing `if (!user)` `404` guard + email validation in `updateHodFaculty` & `updateHodStudent`, and called `invalidateAllSessions` on `isActive`/`email` changes.
  - `backend/src/modules/students/student.controller.ts` (`updateStudent`): synced `User.department` when `departmentId` changes, applied strict boolean parsing on `isActive`, and invoked `invalidateAllSessions` on `isActive`/`email`/`department`/`username` changes.
  - `backend/src/modules/admin/admin-hod.controller.ts` (`updateHod`) & `backend/src/modules/admin/admin.controller.ts` (`reassignFacultyDepartment`): invoked `invalidateAllSessions` on `isActive`/`email` updates and department reassignment.
  - *(Residual cleanup note: `reviewIdentityEditRequest` in `student-edit-request.controller.ts` Admin approval propagation/`invalidateAllSessions` is queued with Group E error sanitization in the same controller.)*
- **Group B Verification (`PASS`):**
  - Frontend: `npx tsc -p frontend/tsconfig.json --noEmit` (`0`), `npm --prefix frontend run test` (**46/46 PASS**, 7 suites incl. `security-group-b.test.ts` `4/4`), `npm --prefix frontend run build` (`0`; `frontend/dist/index.html` verified `0` inline scripts + strict CSP `<meta>`).
  - Backend: `npx tsc -p backend/tsconfig.json --noEmit` (`0`), `npm --prefix backend run build` (`0`), `security-phase2-group-b.test.ts` (**7/7 PASS**), `security-phase1-remediation.test.ts` (**8/8 PASS**), `test:profile-settings` (**38/38 PASS**), `test:token-revocation` (`fail 0`, `EXIT=0`), `test:token-revocation-runtime` (**9/9 PASS**), `test:guest` (**9/9 PASS**), `test:hod` (**37/37 PASS**), `test:hod-admin` (**22/22 PASS**), `test:faculty-dept-reassign` (**18/18 PASS**), `test:director-accounts` (**74/74 PASS**).

### 15.3 Group C — F-08, F-09, F-10: Export Filename Injection, Rate-Limit Bypasses & Upload Security

- **F-08 — `Content-Disposition` Header / Filename Injection in HOD Export Endpoints (`FIXED`):**
  - **Root cause:** `backend/src/modules/hod/hod.controller.ts` interpolated raw query parameters (`academicYear`, `year`, `section`, `subjectCode`, `assessmentType`, `month`) directly into `Content-Disposition: attachment; filename="..."` headers on five direct `res.setHeader` sites (`downloadMarksTemplate`, `downloadMarksTemplateEnhanced`, `exportMarksReport` xlsx branch, `downloadAttendanceTemplate`), enabling header injection, filename spoofing and path traversal.
  - **Remediation:** Imported the existing `sanitizeFileName` helper (from `backend/src/utils/universal-export.util.ts`, already used by `sendUniversalExport`) into `hod.controller.ts` and applied it to every filename component on all five direct header sites. `sanitizeFileName` trims, replaces any character outside `[A-Za-z0-9_-]` with `_`, collapses repeats, and strips leading/trailing underscores — neutralizing CR/LF, quotes, semicolons, and `../` traversal while preserving legitimate institutional filenames. `sendUniversalExport`-based paths (`exportMarksReport` csv/pdf branches, `downloadClassAttendanceExport`) were already routed through `sanitizeFileName` and required no change.
  - **Exact files modified:** `backend/src/modules/hod/hod.controller.ts` (import + 5 filename constructions).
  - **Tests executed:** New regression check in `backend/src/tests/security-audit-remediation-2026.test.ts` asserting `sanitizeFileName` neutralizes `";filename*=UTF-8''evil.html`, CR/LF, `../../../etc/passwd` and preserves normal filenames; `test:security-remediation` **18/18**, `test:report-exports` **20/20**, `test:system-wide-exports` **12/12**.

- **F-09 — Endpoint Rate-Limit Bypasses (Double Slashes, `HTTP HEAD`, Unclassified Routes) (`FIXED`):**
  - **Root cause:** `backend/src/middleware/endpoint-rate-limit.middleware.ts` `classifyRequest` only stripped trailing slashes (not repeated `//`), classified read rules only for `method === 'GET'` (Express dispatches `HEAD` to `.get()` handlers, so `HEAD` downgraded to the 400/min `general` budget), and omitted expensive upload/password/export surfaces (`/student/progress`, `/hod/class-management/attendance/import`, `/error-report`, `/platform-developer/change-password`).
  - **Remediation:** `classifyRequest` now collapses repeated slashes (`replace(/\/{2,}/g, '/')`); treats `HEAD` as `GET` for `studentSearch`/`export`/`download`; excludes `HEAD` from upload classification (HEAD is read-like); classifies `/progress` (multipart certificate uploads) and `/hod/class-management/attendance/import` as `upload`, `/error-report` as `bulkUpload`, and `/platform-developer/change-password` as `passwordChange` — keeping each under its tight budget instead of `general`.
  - **Exact files modified:** `backend/src/middleware/endpoint-rate-limit.middleware.ts` (`classifyRequest` normalization + `HEAD` handling + 4 missing-route classifications).
  - **Tests executed:** New regression check asserting double-slash `//login`/`//change-password` resolve to `login`/`passwordChange`, `HEAD` `/students`/`/marks/export`/`/uploads/documents/x.pdf` resolve to `studentSearch`/`export`/`download`, `/platform-developer/change-password` → `passwordChange`, `/progress` → `upload`, `/hod/class-management/attendance/import` → `upload`; `test:security-remediation` **18/18**, `test:security-hardening` **8/8**, `test:api-rate-limit` **3/3**, `test:api-rate-limiting` **9/9**, `test:api-rate-limiting-runtime` **6/6**.

- **F-10 — File Upload Validation & Resource-Exhaustion Risks (`FIXED`):**
  - **Root cause:** (a) `student-progress.controller.ts` — multer writes files to disk before the handler validates fields, so early `400`/`403`/`404`/`409` returns left unverified uploads orphaned on disk. (b) `google-drive.controller.ts` — relied solely on client-supplied `file.mimetype` with no magic-byte verification, and left the multer-written local file behind when Drive config was unavailable or `uploadLocalFileToDrive` threw. (c) `bulk-upload.service.ts` — `workbook.xlsx.load(buffer)` parsed the full XLSX ZIP with ExcelJS and iterated every row with no decompression-bomb or entry-count cap before the `MAX_BULK_ROWS` (1000) check (applied only after parsing).
  - **Remediation:** (a) `createStudentProgress` and `updateStudentProgress` now remove any pending multer-written upload on every early validation/authorisation failure via a `cleanupPendingUpload()` helper, so rejected uploads cannot linger as orphans. (b) `google-drive.controller.ts` runs `sniffStoredFileType(targetPath)` on the bytes on disk and rejects detectable types outside the Drive allowlist (`pdf/png/jpeg/txt/json`), and removes the freshly-written local file when config is unavailable or the Drive upload throws entirely. (c) `bulk-upload.service.ts` added `inspectZipArchive` (via hoisted `jszip`) pre-inspection in `validateStudentExcel` and `validateFacultyExcel` capping ZIP entries at 100 and total decompressed size at 50 MB before ExcelJS loads, throwing `400` on corrupted/oversized archives; `MAX_BULK_ROWS` (1000) row cap still enforced at HTTP 413.
  - **Exact files modified:** `backend/src/modules/student-progress/student-progress.controller.ts`, `backend/src/modules/google-drive/google-drive.controller.ts`, `backend/src/modules/admin/bulk-upload.service.ts` (+ `jszip` import).
  - **Tests executed:** `test:bulk-upload` **28/28** (incl. "corrupted .xlsx content refused with 400"), `test:google-drive` **10/10**, `test:security-remediation` **18/18**, `test:report-exports` **20/20**.

- **Group C Verification (`PASS`):**
  - **Audits (`npm audit --json`):** Root `0`, Backend `0`, Frontend `0` (`0C/0H/0M/0L`).
  - **Typechecks & Builds:** Backend `tsc --noEmit` (`0`), Backend `build` (`0`), Frontend `tsc --noEmit` (`0`), Frontend `vite build` (`0`, 1,760 modules).
  - **Regression:** `test:security-remediation` **18/18**, `test:security-audit` **13/13**, `test:security-hardening` **8/8**, `test:bulk-upload` **28/28**, `test:report-exports` **20/20**, `test:system-wide-exports` **12/12**, `test:google-drive` **10/10**.
  - **Status:** `FIXED` — verified locally. Render deployment awaits remote CI run; ephemeral `/tmp` persistence (`F-11`) remains a separate deployment blocker.

### 15.4 Group D — F-11, F-12: Persistent Storage & Authorization Boundaries

- **F-11 — Ephemeral Storage & Token Revocation Persistence (`FIXED` code / `BLOCKED` infrastructure):**
  - **Root cause:** `render.yaml` deploys the backend on Render's free plan with `DATA_DIR=/tmp/ksrce-mentor-data` and `UPLOADS_DIR=/tmp/ksrce-mentor-uploads`. On every redeploy/cold start, the ephemeral filesystem is wiped, clearing `token_revocations.json` (the `jti` denylist) and all institutional records/uploads, while `JWT_SECRET` persists. Previously logged-out JWTs can resume working until expiry.
  - **Remediation:** Added `EPHEMERAL_STORAGE_PRODUCTION` warning to `evaluateProductionConfig` in `backend/src/config/production-config.ts`: when `DATA_DIR` or `UPLOADS_DIR` resolves to an ephemeral `/tmp` path in production, a non-fatal warning is surfaced so operators can provision persistent disk. `TokenRevocation` remains JSON-backed via the single-writer `.writer.lock`; revocation persists across restarts only when `DATA_DIR` is on persistent storage. The `connectDB()` writability probe already fails closed if the store is unavailable.
  - **Exact files modified:** `backend/src/config/production-config.ts` (imports `os`/`path`, adds ephemeral-path detection + warning).
  - **Tests executed:** `test:production-config` **13/13** (incl. "accepts ephemeral storage with valid security settings" — warning is non-fatal).
  - **Remaining limitation / BLOCKED:** Actual persistent-disk provisioning on Render cannot be verified without external hosting credentials and a live deploy target. Infrastructure part remains `BLOCKED`.

- **F-12 — Platform Developer Authorization & HOD Subject Isolation (`FIXED`):**
  - **Root cause:** Five shared authenticated routers (`/api/reference/*`, `/api/ai/*`, `/api/meetings/schedule/current`, `/api/counselling/status`, `/api/growth-plans/status`) used `router.use(authenticate)` without `authorize(...)`, so `PLATFORM_DEVELOPER` could reach institutional reference counts, department/batch lists, meeting schedules, AI status/chat, and counselling/growth-plan feature status. Additionally, multi-department subjects could be deactivated/deleted/modified by any HOD overseeing just one of the subject's mapped departments (`some()` check).
  - **Remediation:** Added `authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT)` (excluding `PLATFORM_DEVELOPER`) to all five shared route surfaces. In `subject.controller.ts`, `updateSubject`, `setSubjectStatus`, and `deleteSubject` now require the HOD to oversee ALL departments a subject is mapped to (`every()` instead of `some()`), preventing cross-department subject interference.
  - **Exact files modified:** `backend/src/modules/reference/reference.routes.ts`, `backend/src/modules/ai/ai-assistant.routes.ts`, `backend/src/modules/meetings/meeting.routes.ts`, `backend/src/modules/counselling/counselling.routes.ts`, `backend/src/modules/growth-plans/growth-plan.routes.ts`, `backend/src/modules/subjects/subject.controller.ts`.
  - **Tests executed:** `test:platform-developer` **9/9**, `test:hod` **37/37**, `test:principal` **53/53**, `test:director-accounts` **74/74**, `test:subject-management` **26/26**, `test:ai-assistant` **47/47**, `test:security-remediation` **18/18**, `test:security-audit` **13/13**, `test:security-hardening` **8/8**, `test:security-config` **9/9**.

- **Group D Verification (`PASS`):**
  - **Audits (`npm audit --json`):** Root `0`, Backend `0`, Frontend `0` (`0C/0H/0M/0L`).
  - **Typechecks & Builds:** Backend `tsc --noEmit` (`0`), Backend `build` (`0`), Frontend `tsc --noEmit` (`0`), Frontend `vite build` (`0`, 1,760 modules).
  - **Regression:** `test:platform-developer` **9/9**, `test:production-config` **13/13**, `test:security-remediation` **18/18**, `test:security-audit` **13/13**, `test:security-hardening` **8/8**, `test:security-config` **9/9**, `test:hod` **37/37**, `test:principal` **53/53**, `test:director-accounts` **74/74**, `test:subject-management` **26/26**, `test:ai-assistant` **47/47**.
  - **Status:** `FIXED` (code) / `BLOCKED` (F-11 infrastructure, awaiting persistent-disk verification on Render).

### 15.5 Group E — F-13, F-14, F-15: Credentials, JWT & Error Handling

- **F-13 — Hardcoded Guest Credentials & Developer Password Initialization (`FIXED`):**
  - **Root cause:** `backend/src/database/bootstrap.ts` hardcoded `guestPassword = 'guest@1234'` and overwrote the guest passwordHash on every startup; auto-provisioned Principal with `'Ksrce@1234'` fallback outside production; Platform Developer password was overwritten on every restart without session revocation.
  - **Remediation:** Guest account now created from a random CSPRNG hash (`crypto.randomBytes(32).toString('base64url')`) that is never known or logged; passwordHash is never rewritten on restart; admin deactivation is honored (`isActive` not forced to `true`). Principal fallback `'Ksrce@1234'` removed — Principal only auto-provisioned when `PRINCIPAL_PASSWORD` is explicitly set; operator action required otherwise. Platform Developer password only set on creation or when the configured password actually differs; `invalidateAllSessions` called on explicit reset.
  - **Exact files modified:** `backend/src/database/bootstrap.ts` (imports `crypto`/`invalidateAllSessions`, guest/Principal/developer logic).
  - **Tests executed:** `test:platform-developer` **9/9**, `test:guest` **9/9**, `test:admin-auth` **13/13**, `test:principal` **53/53**, `test:director-accounts` **74/74**.

- **F-14 — JWT Configuration (`FIXED`):**
  - **Root cause:** `resolveJwtExpiresIn` defaulted to `'30d'`; `jwt.sign`/`jwt.verify` calls omitted algorithm pinning; short `JWT_SECRET` (< 32 chars) was warning-only in production.
  - **Remediation:** Default `JWT_EXPIRES_IN` changed from `'30d'` to `'7d'` in `security.ts`. All production `jwt.sign` calls (auth.controller.ts login/change-password/updateProfile, platform-developer.controller.ts changeDeveloperPassword) now pin `algorithm: 'HS256'`. All `jwt.verify` calls (auth.middleware.ts authenticate/optionalAuthenticate/enforcePasswordChange/enforceGuestReadOnly, maintenance.middleware.ts) now require `algorithms: ['HS256']`. Short `JWT_SECRET` escalated to `fatal` in `production-config.ts`.
  - **Exact files modified:** `backend/src/config/security.ts`, `backend/src/modules/auth/auth.controller.ts`, `backend/src/modules/platform-developer/platform-developer.controller.ts`, `backend/src/middleware/auth.middleware.ts`, `backend/src/middleware/maintenance.middleware.ts`, `backend/src/config/production-config.ts`.
  - **Tests executed:** `test:production-config` **13/13**, `test:security-config` **9/9**, `test:api-rate-limiting` **9/9**, `test:api-rate-limiting-runtime` **6/6**, `test:password-reset` **58/58**, `test:token-revocation` **7/7**, `test:token-revocation-runtime` **9/9**.

- **F-15 — Error Information Disclosure (`FIXED`):**
  - **Root cause:** Six HTTP 500 error handlers returned raw `err.message` to clients (`createStudent`, `createIdentityEditRequest`, `reviewIdentityEditRequest`, `downloadAttendanceTemplate`, `downloadClassAttendanceExport`, `createSaturdayCommonMeeting`).
  - **Remediation:** Replaced all six with generic server-side messages (`'Failed to create student account.'`, `'Failed to submit identity edit request.'`, `'Failed to process identity edit request review.'`, `'Failed to download attendance template.'`, `'Failed to export attendance.'`, `'Failed to save Saturday common meeting.'`). Detailed errors remain in `console.error` server-side only.
  - **Exact files modified:** `backend/src/modules/students/student.controller.ts`, `backend/src/modules/students/student-edit-request.controller.ts`, `backend/src/modules/hod/hod.controller.ts`, `backend/src/modules/meetings/meeting.controller.ts`.
  - **Tests executed:** `test:security-remediation` **18/18**, `test:security-audit` **13/13**, `test:security-hardening` **8/8**, `test:full-system` **18/18**, `test:meeting`-adjacent suites.

- **Group E Verification (`PASS`):**
  - **Audits (`npm audit --json`):** Root `0`, Backend `0`, Frontend `0` (`0C/0H/0M/0L`).
  - **Typechecks & Builds:** Backend `tsc --noEmit` (`0`), Backend `build` (`0`), Frontend `tsc --noEmit` (`0`), Frontend `vite build` (`0`, 1,760 modules).
  - **Regression:** `test:platform-developer` **9/9**, `test:production-config` **13/13**, `test:security-config` **9/9**, `test:security-remediation` **18/18**, `test:security-audit` **13/13**, `test:security-hardening` **8/8**, `test:guest` **9/9**, `test:admin-auth` **13/13**, `test:password-reset` **58/58**, `test:api-rate-limiting` **9/9**, `test:api-rate-limiting-runtime` **6/6**, `test:principal` **53/53**, `test:director-accounts` **74/74**, `test:hod` **37/37**, `test:full-system` **18/18**, `test:snh` **13/13**, `test:placement-readiness-control` **13/13**, `test:placement-readiness-evidence` **9/9**, `test:ai-copilot` **34/34**, `test:counselling-actions` **41/41**, `test:growth-timeline` **89/89**, `test:analytics` **155/155**, `test:token-revocation` **7/7**, `test:token-revocation-runtime` **9/9**. Frontend `npm test` **46/46**.
  - **Status:** `FIXED` — verified locally.
