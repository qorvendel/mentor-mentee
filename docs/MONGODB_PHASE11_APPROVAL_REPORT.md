# MongoDB Phase 11 Migration Approval Report

**Project:** K.S.R. College of Engineering — Digital Mentor–Mentee Management System  
**Document Purpose:** Administrator review & formal sign-off prior to any staging/production MongoDB migration data correction.  
**Date Prepared:** `2026-12-22`  
**Source Audit Run:** `mig-2026-12-22T10-07-56-967Z` (Priority 5 Offline Dry-Run)  
**Source Directory:** `A:\New folder\mini projects\New folder\backend\data` (`23` `.json` files, `12,543,980` bytes, `30,078` total records)  
**Supporting Manifests:**
- [MONGODB_PHASE11_CORRECTION_MANIFEST.md](./MONGODB_PHASE11_CORRECTION_MANIFEST.md)
- [mongodb-phase11-correction-manifest.json](./mongodb-phase11-correction-manifest.json) (`245` individual items)

> [!IMPORTANT]
> **NO APPROVAL IS ASSUMED. NO DATA HAS BEEN MODIFIED.**  
> This document is prepared **offline and read-only**. Local JSON storage remains authoritative (`MONGODB_PERSISTENCE_ENABLED=false`). No MongoDB connection, migration, archival, deletion, upload change, or deployment has been executed. Every item below remains **`PENDING`** until signed by an authorized administrator.

> [!NOTE]
> **Privacy Notice:** Personal student/staff names, email addresses, telephone numbers, password hashes, and raw invalid username/register-number values are intentionally omitted from this report.

---

## Executive Accounting Summary

| Category | Records | Share of Source | Status in Current Report |
| --- | ---: | ---: | --- |
| Clean `VALID` records (ready as-is) | `29,834` | `99.19%` | No correction required |
| **Section 1:** `M-001`–`M-004` (HOD embedded `department` objects) | `4` | `0.01%` | **PENDING APPROVAL** (`SAFE_CORRECTION_PROPOSED`) |
| **Section 2:** `M-005`–`M-006` (validation errors) + cascading `M-009`, `M-130`–`M-145` | `19` (`2` parents + `17` blocked) | `0.06%` | **PENDING APPROVAL** (`REQUIRES_MANUAL_REVIEW` / `BLOCKED`) |
| **Section 3:** `M-122`–`M-129` (counselling records, existing students) | `8` | `0.03%` | **PENDING APPROVAL** (`REQUIRES_MANUAL_REVIEW`) |
| **Section 4:** `M-008`, `M-010`–`M-121`, `M-146`–`M-245` (historical orphans) | `213` | `0.71%` | **PENDING APPROVAL** (`REQUIRES_MANUAL_REVIEW`) |
| **Total source records accounted for** | **`30,078`** | **`100.00%`** | **`0` records silently dropped** |
| **Section 5 (Non-blocking):** `M-007` (`FACULTY` user without `faculties.json` profile) | `1` *(within `29,834`)* | — | **PENDING APPROVAL** (`REQUIRES_MANUAL_REVIEW`) |

*(Also recorded for completeness: `110` non-blocking optional dangling refs are cleared during migration transform: `audit_logs` `100`, `student_documents` `5`, `mentoring_evidences` `4`, `student_progress` `1`. Duplicate `_id`s: `0`. Duplicate business keys: `0`. Dependency-order violations: `0`.)*

---

## Section 1 — `M-001` to `M-004`: HOD Department Normalization

- **Affected Records:** `4` active HOD accounts in `users.json` *(all 11 other active HODs already store normalized string IDs)*
- **Risk Level:** **`LOW`**
- **Current Issue:** The `department` field stores an embedded object `{ _id, code, name, createdAt, updatedAt }` instead of the normalized `departments._id` string reference.
- **Verified Evidence:** Each embedded object matches `departments.json` **three ways identically** (`_id`, `code`, and `name`), with `0` duplicate departments and `0` conflicting mappings.

| Manifest ID | HOD User ID | Embedded Dept (`_id` / `code` / `name`) | Proposed Normalized Value (`department`) | Verification |
| --- | --- | --- | --- | --- |
| `M-001` | `6ac88416f2307c1ce8fa8669` | `6abf65bda0fc086fefe643ca` / `IT` / Information Technology | `"6abf65bda0fc086fefe643ca"` | 3-way exact match (`_id`, `code`, `name`) |
| `M-002` | `6ac885c9f2307c1ce8fa866f` | `6abf65bda0fc086fefe643c8` / `CSE` / Computer Science and Engineering | `"6abf65bda0fc086fefe643c8"` | 3-way exact match (`_id`, `code`, `name`) |
| `M-003` | `6ac8a4ef654837b61948b944` | `6abf65bda0fc086fefe643c9` / `ECE` / Electronics and Communication Engineering | `"6abf65bda0fc086fefe643c9"` | 3-way exact match (`_id`, `code`, `name`) |
| `M-004` | `6ac8a537654837b61948b948` | `6abf65bda0fc086fefe643cb` / `MECH` / Mechanical Engineering | `"6abf65bda0fc086fefe643cb"` | 3-way exact match (`_id`, `code`, `name`) |

- **Technical Recommendation *(NOT an approved decision)*:** Approve normalizing `M-001`–`M-004` to their existing `departments._id` strings on a verified staging copy before Phase 11 execution. No new department IDs are created.

### Decision Record — Section 1 (`M-001` to `M-004`)
- **Approval Status:** `PENDING` *(select one: `APPROVED` / `REJECTED` / `DEFERRED`)*
- **Decision Selected:** `[ ]` Normalize all 4 to existing `departments._id` strings &nbsp; `[ ]` Hold / keep blocked
- **Authorized Approver:** ____________________________ **Title/Role:** ____________________________
- **Remarks:** ___________________________________________________________________________
- **Approval Date:** `____-__-__`

---

## Section 2 — `M-005` and `M-006`: Invalid Student / User Records

- **Affected Records:** **`19` total** (`2` validation-error parents + `17` downstream `BLOCKED` cascades)
- **Risk Level:** **`MEDIUM`**
- **Policy Notice:** **Automatic deletion is NOT recommended.** No values are invented, coerced, or whitespace-stripped without explicit administrative authorization.

| Manifest ID | Source File & Record ID | Field & Constraint Violated | Redacted Actual Shape & Evidence | Cascading Impact (`BLOCKED`) |
| --- | --- | --- | --- | --- |
| `M-005` | `users.json` — `6ada201ed48192912a9643dd` | `username`: min length `3` (`Username must be at least 3 characters`) | `<string len=1 class=mixed/other>`, role=`STUDENT`, `isActive=true`, created `2026-10-22T14:39:26.115Z`; linked student `6ada201ed48192912a9643de` also has a `len=1` `registerNumber`. | **`10` records total:** `M-005` (`1` user) + `M-009` (`1` student `6ada201ed48192912a9643de`) + `8` empty `academic_records` (sem 1–8, `subjectCount=0`, within `M-130`–`M-145`). |
| `M-006` | `students.json` — `6acbe5f52877469c5d07383f` | `registerNumber`: valid register-number format (`Enter a valid register number`) | `<string len=14 class=mixed/other hasWhitespace=true>`, dept=`IT`, `batchId=6abf65bda0fc086fefe643cf`, created `2026-10-11T19:39:33.051Z`, `0` mentor assignments, `0` counselling records. | **`9` records total:** `M-006` (`1` student) + `8` empty `academic_records` (sem 1–8, `subjectCount=0`, within `M-130`–`M-145`). |

- **Available Options (choose separately for `M-005` and `M-006`):**
  1. **Authoritative Identity Correction:** Provide verified institutional `username` / `registerNumber` from official college records, then re-run dry-run. *(Note: `M-005` also requires confirming the linked student's `registerNumber`.)*
  2. **Approved Archival (Preservation-First):** Move the invalid record and its cascading empty records into a read-only migration archive/quarantine collection (never permanently deleted).
  3. **Continued Migration Block:** Hold migration until the Registrar/Admin office completes record verification.
- **Technical Recommendation *(NOT an approved decision)*:** Request official Registrar verification first; if confirmed as accidental/placeholder imports, select **Approved Archival** (Option 2) rather than deletion.

### Decision Record — `M-005` (`users:6ada201ed48192912a9643dd` + `M-009` + 8 `academic_records`)
- **Approval Status:** `PENDING` *(select one: `APPROVED` / `REJECTED` / `DEFERRED`)*
- **Decision Selected:** `[ ]` Option 1: Authoritative identity correction &nbsp; `[ ]` Option 2: Approved archival (read-only quarantine) &nbsp; `[ ]` Option 3: Continued migration block
- **Authorized Approver:** ____________________________ **Title/Role:** ____________________________
- **Remarks:** ___________________________________________________________________________
- **Approval Date:** `____-__-__`

### Decision Record — `M-006` (`students:6acbe5f52877469c5d07383f` + 8 `academic_records`)
- **Approval Status:** `PENDING` *(select one: `APPROVED` / `REJECTED` / `DEFERRED`)*
- **Decision Selected:** `[ ]` Option 1: Authoritative identity correction &nbsp; `[ ]` Option 2: Approved archival (read-only quarantine) &nbsp; `[ ]` Option 3: Continued migration block
- **Authorized Approver:** ____________________________ **Title/Role:** ____________________________
- **Remarks:** ___________________________________________________________________________
- **Approval Date:** `____-__-__`

---

## Section 3 — Eight Counselling Records (`M-122` to `M-129`)

- **Affected Records:** `8` records in `counselling_records.json`
- **Manifest IDs:** `M-122` (`6acc627a7422f7942debb792`), `M-123` (`6acc69a8898b328c0037482a`), `M-124` (`6acc959c69f37940190e5658`), `M-125` (`6acc961369f37940190e565e`), `M-126` (`6acc961369f37940190e5660`), `M-127` (`6acc961369f37940190e5662`), `M-128` (`6acc961369f37940190e5664`), `M-129` (`6acc961369f37940190e5666`)
- **Risk Level:** **`HIGH`** *(live student mentoring history at stake)*
- **Missing Reference:** All `8` reference `mentor → faculty:6ac609e9436f4b0feaf03db3` (permanently deleted prior to audit; not present anywhere in `backend/data/*.json`).
- **Critical Fact:** **All `8` referenced students STILL EXIST (`studentExistsInStudents=true`).** Every record also has a mentoring domain populated (`hasDomain=true`, created `2026-10-12`). Silently dropping these rows would permanently lose active students' historical counselling records.
- **Available Options:**
  1. **Preserve in Primary Collection with Explicit Unresolved/Archived Mentor Sentinel:** *(Requires schema/code approval to allow an inactive non-login archived-mentor sentinel OR nullable historical `mentor` + `legacyMentorId` provenance field — preserves student visibility in MongoDB without fabricating a real faculty identity.)*
  2. **Preserve in Read-Only Quarantine / Archive Collection:** Keep all `8` records verbatim in a dedicated `migration_archive_counselling_records` collection linked to the real student IDs for audit continuity.
  3. **Authoritative Mentor Re-link:** Only if institutional records prove which existing `faculties._id` authored those sessions.
  4. **Continued Migration Block:** Hold migration until resolved.
- **Technical Recommendation *(NOT an approved decision)*:** Do **not** skip or delete. Prefer **Option 1** (explicitly preserving student-visible history with `legacyMentorId` provenance and zero fabricated faculty person) if the college approves the minor schema update, or **Option 2** (read-only archive preserving exact payloads) as the lowest-code-change alternative.

### Decision Record — Section 3 (`M-122` to `M-129`)
- **Approval Status:** `PENDING` *(select one: `APPROVED` / `REJECTED` / `DEFERRED`)*
- **Decision Selected:** `[ ]` Option 1: Preserve with explicit unresolved/archived mentor provenance &nbsp; `[ ]` Option 2: Read-only archive/quarantine collection &nbsp; `[ ]` Option 3: Authoritative mentor re-link &nbsp; `[ ]` Option 4: Continued migration block
- **Authorized Approver:** ____________________________ **Title/Role:** ____________________________
- **Remarks:** ___________________________________________________________________________
- **Approval Date:** `____-__-__`

---

## Section 4 — Historical Orphan Records (`213` Records)

- **Risk Level:** **`LOW` to `MEDIUM`**
- **Policy Notice:** **Preservation-first quarantine/archive is proposed; permanent deletion is NOT recommended.** Every missing parent ID was checked across all `23` JSON files and confirmed absent everywhere.

| Sub-Group | Manifest IDs | Count | Missing Ref Summary | Key Evidence | Risk |
| --- | --- | ---: | --- | --- | --- |
| **4a. Historical Mentor Assignments** | `M-010`–`M-121` | `112` | `111` `mentor → faculty` (`12` deleted IDs); `1` `student → students` (`M-011`, `6ac69edac00f5614c49174bc`) | **`0` `ACTIVE` assignments affected** (`111` `TERMINATED`, `1` `COMPLETED`). Historical rows from Oct 2026 cleanups. | `LOW` |
| **4b. Historical Notifications** | `M-150`–`M-245` | `96` | `recipient → users` (`12` deleted user IDs) | 100% `type: "MENTOR_ASSIGNMENT"` historical notices. | `LOW` |
| **4c. Student Document Metadata** | `M-146`–`M-149` | `4` | `studentId → students` (`6ac69ed8...436`, `6ac69eda...446`, `6ac69ef2...456`, `6ac69ef4...466`) | All `4` are `student_details_form`, `verificationStatus: "Verified"`, `hasFileUrl: true` (`2026-10-07`). | **`MEDIUM`** |
| **4d. AI Conversation** | `M-008` | `1` | `user → users:6ac609e9436f4b0feaf03db2` | 2-message conversation (`2026-10-23T09:52:40.331Z`). | `LOW` |

> [!CAUTION]
> **Explicit Uploaded-File Protection (`M-146`–`M-149`):**  
> Archiving or quarantining the `4` `student_documents` **metadata** rows MUST **NOT** delete, rename, move, or overwrite any underlying PDF/file bytes under `backend/storage/uploads/` (or the production `UPLOADS_DIR` on the 2 TB volume). Verify file presence and retain checksums in the backup archive regardless of metadata disposition.

- **Technical Recommendation *(NOT an approved decision)*:** Archive all `213` historical orphan rows verbatim into read-only MongoDB/JSON quarantine collections with `originalCollection`, `missingParentRef`, `runId`, and `archivedAt` metadata, leaving all disk files untouched.

### Decision Record — Section 4 (`213` Historical Orphans)
- **4a (`M-010`–`M-121`, `112` `mentor_assignments`):** Status: `PENDING` | `[ ]` Quarantine/Archive &nbsp; `[ ]` Keep blocked | Approver: _________________ Date: `____-__-__`
- **4b (`M-150`–`M-245`, `96` `notifications`):** Status: `PENDING` | `[ ]` Quarantine/Archive &nbsp; `[ ]` Keep blocked | Approver: _________________ Date: `____-__-__`
- **4c (`M-146`–`M-149`, `4` `student_documents` metadata — files PROTECTED):** Status: `PENDING` | `[ ]` Quarantine/Archive metadata only (preserve files) &nbsp; `[ ]` Keep blocked | Approver: _________________ Date: `____-__-__`
- **4d (`M-008`, `1` `ai_conversations`):** Status: `PENDING` | `[ ]` Quarantine/Archive &nbsp; `[ ]` Keep blocked | Approver: _________________ Date: `____-__-__`
- **Remarks:** ___________________________________________________________________________

---

## Section 5 — `M-007`: Active Faculty User Missing `faculties.json` Profile

- **Manifest ID:** `M-007` (`REQUIRES_MANUAL_REVIEW`, non-blocking in current dry-run)
- **Affected Record:** `users.json` — `_id: 6ac6a7dbd919bedeb67698be`
- **Risk Level:** **`LOW`**
- **Evidence:** Relationship count mismatch — `306` `FACULTY` users in `users.json` vs `305` rows in `faculties.json`. User `6ac6a7dbd919bedeb67698be` has `role: "FACULTY"`, `isActive: true`, and `department` populated, but no `faculties.json` document references it via `user`.
- **Impact:** Does not abort migration dry-run (`0` orphan skips), but mentor assignment, mentee lookup, and department faculty counts expect a matching `Faculty` profile row.
- **Available Options:**
  1. **Authoritative Profile Creation:** Create the matching `Faculty` profile using verified employee ID, designation, and department from HR/Admin records.
  2. **Role / Account Correction:** If the account is not a teaching mentor or was created in error, update its role or deactivate it per Admin review *(never delete automatically)*.
  3. **Continued Migration Block:** Hold migration until HR confirms account status.
- **Technical Recommendation *(NOT an approved decision)*:** Confirm account purpose with the Department/HR Admin before Phase 11 and select Option 1 or Option 2 accordingly.

### Decision Record — Section 5 (`M-007`)
- **Approval Status:** `PENDING` *(select one: `APPROVED` / `REJECTED` / `DEFERRED`)*
- **Decision Selected:** `[ ]` Option 1: Authoritative Faculty profile creation &nbsp; `[ ]` Option 2: Role/status correction &nbsp; `[ ]` Option 3: Continued migration block
- **Authorized Approver:** ____________________________ **Title/Role:** ____________________________
- **Remarks:** ___________________________________________________________________________
- **Approval Date:** `____-__-__`

---

## Unresolved Blockers (Migration Cannot Start Until Closed)

1. Signed administrator decisions for **Sections 1–5** above (`all currently PENDING`).
2. Provisioned & isolated **staging MongoDB 8.0** instance with separate non-production credentials and allowlists.
3. Passing **`npm --prefix backend run test:mongodb-integration`** against staging MongoDB 8.0 (`mongoose ^9.13.4`).
4. Verified full **backup + SHA-256 checksum manifest** of `backend/data/` and `backend/storage/uploads/` prior to any staging/cutover copy.
5. Confirmed **isolated restore drill** (`db:restore --dry-run` + restore to empty temp directory) proving rollback works.
6. Explicit separate operational approval to flip `MONGODB_PERSISTENCE_ENABLED` *(remains `false` until all gates pass)*.
7. Separate Linux deployment gates documented in [UBUNTU_24_04_DEPLOYMENT_GUIDE.md](./UBUNTU_24_04_DEPLOYMENT_GUIDE.md) (Node 24 root `npm ci`, system Chromium, Nginx + HTTPS, UFW, single-writer PM2/systemd, Gmail SMTP App Password refresh).

---

## Final Migration Authorization Checklist

- [ ] **Section 1 (`M-001`–`M-004`):** Decision signed & recorded
- [ ] **Section 2 (`M-005`–`M-006` + `17` cascades):** Separate decisions signed & recorded
- [ ] **Section 3 (`M-122`–`M-129`, `8` counselling records):** Student-history preservation decision signed
- [ ] **Section 4 (`M-008`, `M-010`–`M-121`, `M-146`–`M-245`, `213` orphans):** Archive/quarantine decisions signed; uploaded files explicitly protected
- [ ] **Section 5 (`M-007`):** Faculty profile/role decision signed
- [ ] Full pre-migration backup of `backend/data` & `backend/storage/uploads` created and checksum-verified (`db:verify-backup`)
- [ ] Approved corrections applied to an **isolated staging copy first** (original JSONs preserved untouched)
- [ ] Re-run `npm --prefix backend run mongodb:migrate:dry-run` against staging copy → `0` unexpected validation errors, `0` unaccounted records
- [ ] `npm --prefix backend run test:mongodb-integration` passes on staging MongoDB 8.0
- [ ] Rollback & restoration drill verified on isolated target
- [ ] Explicit Phase 11 cutover sign-off issued

**Overall Migration Authorization:** **`NOT AUTHORIZED — PENDING ADMINISTRATOR DECISIONS`**

| Role | Name | Signature / Approval ID | Date |
| --- | --- | --- | --- |
| Institutional Administrator | ________________________ | ________________________ | `____-__-__` |
| Registrar / Academic Data Owner | ________________________ | ________________________ | `____-__-__` |
| Technical Lead / Migration Engineer | ________________________ | ________________________ | `____-__-__` |
