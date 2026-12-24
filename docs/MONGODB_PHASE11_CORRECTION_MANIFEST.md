# MongoDB Phase 11 Migration Data Hygiene — Correction Manifest (Offline Read-Only)

- **Audit Date:** `2026-12-22`
- **Dry-Run ID:** `mig-2026-12-22T10-07-56-967Z`
- **Source Directory:** `A:\New folder\mini projects\New folder\backend\data` (`23` `.json` files, `12,543,980` bytes)
- **Mode:** Strictly **OFFLINE, READ-ONLY** — zero source records modified, zero uploads/backups touched, zero MongoDB/staging/production connections made, `MONGODB_PERSISTENCE_ENABLED` remains `false`.
- **PII Protection:** All personal student/staff names, emails, phones, password hashes, and raw invalid username/registerNumber strings are redacted.
- **Machine-Readable Full Manifest (all 245 items individually enumerated):** [mongodb-phase11-correction-manifest.json](./mongodb-phase11-correction-manifest.json)

---

## 1. Exact Source Record Baseline & Complete Accounting

| Metric | Count | Verification |
| --- | ---: | --- |
| Registered MongoDB models (`MIGRATION_PIPELINE`) | `45` | `0` dependency order violations |
| Disk `.json` files in `backend/data` | `23` | `0` unmapped disk files (`20` empty/absent optional specs + `2` `mongo-only`: `admins`, `attendance_records`) |
| **Total source records** | **`30,078`** | Sum across all non-zero collections |
| `VALID` (clean, no correction needed) | `29,834` | `29,838` dry-run valid minus `4` HOD embedded-object rows |
| `SAFE_CORRECTION_PROPOSED` (4 active HODs) | `4` | 3-way exact match (`_id` / `code` / `name`) in `departments.json` |
| `REQUIRES_MANUAL_REVIEW` (migration-blocking) | `223` | `2` validation errors + `221` true missing-parent orphans |
| `BLOCKED` (cascading from the 2 validation errors) | `17` | `1` student + `16` empty `academic_records` (semesters 1–8) |
| **Total accounted for** | **`30,078`** | **`29,834 + 4 + 223 + 17 = 30,078` (100.00%, 0 silently dropped)** |
| Informational extra item (`REQUIRES_MANUAL_REVIEW`, non-blocking) | `1` | `FACULTY` user `6ac6a7dbd919bedeb67698be` has no `faculties.json` profile (`306` vs `305`) |
| Duplicate `_id`s / Duplicate business keys | **`0` / `0`** | Across all 10 checked uniqueness constraints |
| Optional dangling refs cleared during transform | `110` | `audit_logs` (`100`), `student_documents` (`5`), `mentoring_evidences` (`4`), `student_progress` (`1`) |

### Non-Zero Collection Breakdown

| Tier | Collection | Source File | Source | Valid | Duplicates | Orphan Skips | Opt Refs Cleared | Validation Errs |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | `schools` | `schools.json` | 83 | 83 | 0 | 0 | 0 | 0 |
| 0 | `system_settings` | `system_settings.json` | 6 | 6 | 0 | 0 | 0 | 0 |
| 0 | `departments` | `departments.json` | 22 | 22 | 0 | 0 | 0 | 0 |
| 0 | `batches` | `batches.json` | 4 | 4 | 0 | 0 | 0 | 0 |
| 1 | `users` | `users.json` | 3,033 | 3,032 | 0 | 0 | 0 | 1 |
| 1 | `token_revocations` | `token_revocations.json` | 23 | 23 | 0 | 0 | 0 | 0 |
| 1 | `ai_conversations` | `ai_conversations.json` | 15 | 14 | 0 | 1 | 0 | 0 |
| 2 | `faculty` | `faculties.json` | 305 | 305 | 0 | 0 | 0 | 0 |
| 2 | `class_sections` | `class_records.json` | 5 | 5 | 0 | 0 | 0 | 0 |
| 2 | `students` | `students.json` | 2,709 | 2,707 | 0 | 1 | 0 | 1 |
| 2 | `placement_readiness_tasks` | `placement_readiness_tasks.json` | 2 | 2 | 0 | 0 | 0 | 0 |
| 3 | `mentor_assignments` | `mentor_assignments.json` | 113 | 1 | 0 | 112 | 0 | 0 |
| 3 | `counselling_records` | `counselling_records.json` | 8 | 0 | 0 | 8 | 0 | 0 |
| 3 | `academic_records` | `academic_records.json` | 21,672 | 21,656 | 0 | 16 | 0 | 0 |
| 3 | `student_documents` | `student_documents.json` | 9 | 5 | 0 | 4 | 5 | 0 |
| 3 | `student_progress` | `student_progress.json` | 1 | 1 | 0 | 0 | 1 | 0 |
| 3 | `placement_readiness_completions` | `placement_readiness_completions.json` | 1 | 1 | 0 | 0 | 0 | 0 |
| 3 | `notifications` | `notifications.json` | 216 | 120 | 0 | 96 | 0 | 0 |
| 3 | `audit_logs` | `audit_logs.json` | 1,846 | 1,846 | 0 | 0 | 100 | 0 |
| 4 | `mentoring_evidences` | `mentoring_evidences.json` | 4 | 4 | 0 | 0 | 4 | 0 |
| 4 | `achievements` | `achievements.json` | 1 | 1 | 0 | 0 | 0 | 0 |

---

## 2. Four Active HOD Embedded Department Objects (`SAFE_CORRECTION_PROPOSED`)

All 15 HOD records in `users.json` are active. Eleven already store a normalized `department` ID string; **exactly 4** store an embedded object `{ _id, code, name, createdAt, updatedAt }`. Each resolves **unambiguously via 3-way exact match** (`_id`, `code`, and `name`) against `departments.json`, with `0` duplicate departments:

| Manifest ID | HOD User ID | Original Embedded Dept (`_id` / `code` / `name`) | Proposed Normalized Value | Match Evidence | Risk | Approval |
| --- | --- | --- | --- | --- | --- | --- |
| `M-001` | `6ac88416f2307c1ce8fa8669` | `6abf65bda0fc086fefe643ca` / `IT` / Information Technology | `"6abf65bda0fc086fefe643ca"` | 3-way exact (`_id`, `code`, `name`) | LOW | Required before mutating live JSON |
| `M-002` | `6ac885c9f2307c1ce8fa866f` | `6abf65bda0fc086fefe643c8` / `CSE` / Computer Science and Engineering | `"6abf65bda0fc086fefe643c8"` | 3-way exact (`_id`, `code`, `name`) | LOW | Required before mutating live JSON |
| `M-003` | `6ac8a4ef654837b61948b944` | `6abf65bda0fc086fefe643c9` / `ECE` / Electronics and Communication Engineering | `"6abf65bda0fc086fefe643c9"` | 3-way exact (`_id`, `code`, `name`) | LOW | Required before mutating live JSON |
| `M-004` | `6ac8a537654837b61948b948` | `6abf65bda0fc086fefe643cb` / `MECH` / Mechanical Engineering | `"6abf65bda0fc086fefe643cb"` | 3-way exact (`_id`, `code`, `name`) | LOW | Required before mutating live JSON |

---

## 3. Validation Errors (`REQUIRES_MANUAL_REVIEW`) — Causing `17` Cascading Blocks

| Manifest ID | Collection | Record ID | Field | Expected Constraint | Actual Shape (PII Redacted) | Downstream Cascade | Proposed Correction | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `M-005` | `users` | `6ada201ed48192912a9643dd` | `username` | Min length 3 | `<string len=1 class=mixed/other>` (role=`STUDENT`, active, created `2026-10-22T14:39:26.115Z`; linked student `6ada201ed48192912a9643de` also has `len=1` `registerNumber`) | Blocks `1` student + `8` empty `academic_records` (sem 1–8, `subjectCount=0`) = **`10` records** | `null` — Operator must confirm archive/delete or provide real identity | MEDIUM |
| `M-006` | `students` | `6acbe5f52877469c5d07383f` | `registerNumber` | Valid register number regex | `<string len=14 class=mixed/other hasWhitespace=true>` (dept=`IT`, `batchId=6abf65bda0fc086fefe643cf`, created `2026-10-11T19:39:33.051Z`, `0` assignments, `0` counselling) | Blocks `8` empty `academic_records` (sem 1–8, `subjectCount=0`) = **`9` records** | `null` — Do **not** auto-strip whitespace without operator confirmation | MEDIUM |

Also flagged (`M-007`, non-blocking): `users.json` contains `306` `FACULTY` users vs `305` `faculties.json` rows — active user `6ac6a7dbd919bedeb67698be` has no matching `faculties.json` profile row (`REQUIRES_MANUAL_REVIEW`).

---

## 4. Complete Orphan Summary (`238` Required-Ref Skips across `34` Distinct Missing Parent IDs)

Every single one of the `238` records is individually listed (`M-008` through `M-245`) in [mongodb-phase11-correction-manifest.json](./mongodb-phase11-correction-manifest.json). None of the `221` non-cascading missing IDs exist anywhere in `backend/data/*.json` (not in `users`, `students`, or `faculties`, and none represent user-ID vs profile-ID swaps).

| Collection | Field → Target | Total Rows | Distinct Missing IDs | Classification | Forensic Root Cause |
| --- | --- | ---: | ---: | --- | --- |
| `students` | `user → users` | `1` | `1` (`6ada201ed48192912a9643dd`) | **`BLOCKED`** | Cascading from Validation Error `M-005` |
| `academic_records` | `student → students` | `16` | `2` (`6acbe5f52877469c5d07383f`, `6ada201ed48192912a9643de`) | **`BLOCKED`** | Cascading from `M-005` (`8` empty rows) & `M-006` (`8` empty rows) |
| `counselling_records` | `mentor → faculty` | `8` | `1` (`6ac609e9436f4b0feaf03db3`) | **`REQUIRES_MANUAL_REVIEW` (HIGH)** | **All 8 students still exist (`studentExistsInStudents=true`)!** Only deleted mentor ID is missing. Do **not** silently drop counselling history — approve tombstone/archive faculty ref or quarantine collection. |
| `mentor_assignments` | `mentor → faculty` | `111` | `12` (`6ac609e9...`..`6acc5dd2...`) | **`REQUIRES_MANUAL_REVIEW` (LOW)** | **0 `ACTIVE` assignments affected** (`110` `TERMINATED`, `1` `COMPLETED`). Deleted faculty IDs from Oct 2026 cleanup. |
| `mentor_assignments` | `student → students` | `1` | `1` (`6ac69edac00f5614c49174bc`) | **`REQUIRES_MANUAL_REVIEW` (LOW)** | Status `TERMINATED` (`2026-10-07T19:34:50.552Z`); both mentor & student deleted. |
| `notifications` | `recipient → users` | `96` | `12` | **`REQUIRES_MANUAL_REVIEW` (LOW)** | 100% `type: "MENTOR_ASSIGNMENT"` historical notices for deleted user IDs. |
| `student_documents` | `studentId → students` | `4` | `4` (`6ac69ed8...`, `6ac69eda...`, `6ac69ef2...`, `6ac69ef4...`) | **`REQUIRES_MANUAL_REVIEW` (MEDIUM)** | All 4 are `documentType: "student_details_form"`, `verificationStatus: "Verified"`, `hasFileUrl: true` (`2026-10-07`); students permanently deleted. Confirm whether underlying PDFs remain on disk before archival. |
| `ai_conversations` | `user → users` | `1` | `1` (`6ac609e9436f4b0feaf03db2`) | **`REQUIRES_MANUAL_REVIEW` (LOW)** | 2-message conversation (`2026-10-23T09:52:40.331Z`); user deleted. |
| **Total** | | **`238`** | **`34`** *(2 upstream-blocked, 32 deleted)* | `17` `BLOCKED` / `221` `REQUIRES_MANUAL_REVIEW` | |

### Optional Dangling Refs (`110`, Non-Blocking — Cleared by Migration Transform)
- `audit_logs`: `100` (`actor → users` for deleted users)
- `student_documents`: `5` (`uploadedFile → uploaded_files`, since `uploaded_files.json` has `0` rows)
- `mentoring_evidences`: `4` (`uploadedBy → faculty` / `meetingId` / `uploadedFile`)
- `student_progress`: `1` (`uploadedFile → uploaded_files`)

---

## 5. Duplicate & Relationship Integrity Audit
- **Duplicate `_id`s across all 23 JSON files:** **`0`**
- **Duplicate business keys:** `users.username=0`, `users.email=0`, `students.registerNumber=0`, `students.user=0`, `faculties.employeeId=0`, `faculties.user=0`, `departments.code=0`, `departments.name=0`, `mentor_assignments(ACTIVE per student)=0`, `academic_records(student, semesterNumber)=0`.
- **Topological dependency order (`verifyDependencyOrder`):** **`0` violations** across Tiers 0–4 (`45` collections).
- **Schema/collection coverage:** `23` disk files all mapped (`0` unmapped). `2` specs are `mongo-only` (`admins`, `attendance_records`).

---

## 6. Projected Before / After States (Logical Projection — Zero Data Modified)

| Scenario | Source Records | Migrated Core | Archived / Quarantined | HOD Depts Normalized | Validation Errs | Required Orphans |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Current Baseline (Verified Dry-Run)** | `30,078` | `29,838` | `0` | `0` (in source JSON) | `2` | `238` |
| **Scenario A (Approve archival of 2 invalid + 238 orphans + normalize 4 HODs)** | `30,078` | `29,838` | `240` | `4` | `0` | `0` |
| **Scenario B (Supply real identities for `M-005`/`M-006` + archive remaining 221 orphans + normalize 4 HODs)** | `30,078` | `29,857` | `221` | `4` | `0` | `0` |

---

## 7. Required Manual Approvals Before Phase 10/11 Staging Migration
1. Approve normalizing the **4 active HOD** `users.json` `department` embedded objects (`M-001`..`M-004`).
2. Decide outcome for **`M-005`** (`users:6ada201ed48192912a9643dd`) and **`M-006`** (`students:6acbe5f52877469c5d07383f`): archive/remove vs supply authoritative institutional identifiers.
3. Decide preservation policy for the **8 `counselling_records`** whose students still exist (`studentExistsInStudents=true`) but whose mentor ID is deleted.
4. Decide archival policy for the **112 historical `mentor_assignments`** (`0` active), **96 `notifications`**, **4 `student_documents`** (keep underlying PDFs untouched!), and **1 `ai_conversations`**.
5. Confirm whether active `FACULTY` user `6ac6a7dbd919bedeb67698be` (`M-007`) needs a `faculties.json` profile row or deactivation.
6. Keep `MONGODB_PERSISTENCE_ENABLED=false` until staging MongoDB 8.0 passes `test:mongodb-integration` after the approved corrections are applied to a **staging copy** (never unbacked live JSON).
