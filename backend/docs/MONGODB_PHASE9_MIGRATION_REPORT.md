# MongoDB Phase 9 — Migration Tooling & Offline Dry-Run Report

**Date:** 2026-12-17  
**Phase:** 9 — Migration Tooling & Offline Dry Run  
**Status:** PASS (offline tooling/dry-run gate) — **NO live MongoDB connection, NO production/staging migration, NO source data mutation**

---

## 1. Scope and safety guarantees

Phase 9 was executed against the existing codebase baseline (Phase 8 accepted). All work was offline:

- **No live MongoDB connection** was opened. `mongodb-migrate.ts` blocks `--execute` and exits with code 2.
- **No source JSON data was modified.** The dry-run was executed against an isolated copy of `backend/data` at `scratch/phase9-data-copy` (27 files copied). SHA-256 hashes of the live `backend/data` files were captured before and after the dry-run: **DIFF=0 (source untouched)**.
- **No uploaded files were modified.** The migration tool reads JSON only; it does not touch `backend/storage/uploads`.
- **MongoDB persistence remains disabled.** No config flag was changed.

## 2. JSON collection audit (source of truth = `backend/data`)

| JSON file | Records | Notes |
|---|---:|---|
| `schools.json` | 83 | Root catalog |
| `system_settings.json` | 6 | Root config; unique key |
| `departments.json` | 22 | Root catalog; unique code |
| `batches.json` | 4 | Root catalog |
| `users.json` | 3033 | Auth root; 1 validation error (dirty username) |
| `token_revocations.json` | 21 | User-owned; SHA-256 jtiHash |
| `ai_conversations.json` | 15 | User-owned; 1 orphan user ref |
| `faculties.json` | 305 | Role profile; refs users/departments |
| `class_records.json` | 5 | Maps to `class_sections` |
| `students.json` | 2709 | 1 validation error (dirty registerNumber), 1 orphan user ref |
| `placement_readiness_tasks.json` | 2 | Active-task unique scope |
| `mentor_assignments.json` | 113 | 112 orphan mentor refs (14 missing faculty IDs) |
| `counselling_records.json` | 8 | 8 orphan student refs (students invalid/orphaned) |
| `academic_records.json` | 21672 | 16 orphan student refs |
| `student_documents.json` | 9 | 4 orphan student refs; 5 optional refs cleared (missing uploaded_files/department refs/default) |
| `student_progress.json` | 1 | 1 optional ref cleared |
| `placement_readiness_completions.json` | 1 | valid |
| `notifications.json` | 216 | 96 orphan recipient refs (historical users) |
| `audit_logs.json` | 1840 | valid rows; 100 optional actor/target refs cleared |
| `mentoring_evidences.json` | 4 | 4 optional refs cleared |
| `achievements.json` | 1 | valid |
| `meetings.json` | 0 | empty |
| `monthly_progresses.json` | 0 | empty |
| `password_reset_history.json` | (absent/empty) | no file / no rows |
| Non-JSON / operational | — | `.writer.lock`, `ksrce_mentoring.db*` (legacy SQLite files present but not migration source) |

**Total JSON records audited (pipeline source files): 30,070**

Collections with no current JSON file / empty in source but covered by pipeline (Mongo-ready): `mark_entry_permissions`, `academic_year_promotions`, `admins` (Mongo-only), `subjects`, `uploaded_files`, `snh_mentor_assignments`, `monthly_attendances` (maps to `monthly_attendance_records`), `attendance_records` (Mongo-only), `internal_marks`, `mark_update_requests`, `early_warning_follow_ups`, `monthly_progresses`, `saturday_meetings`, `meetings`, `placements`, `placement_preparations`, `mentor_action_items`, `student_goals`, `student_edit_requests`, `announcements`, `password_reset_requests`, `academic_edit_requests`, `certificates`, `password_reset_history`.

## 3. Model & mapping verification (45/45)

- `npm run mongodb:verify` — **66/66 PASS** (45 unique collections registered, timestamps, no duplicate model/collection names, all ObjectId refs/refPaths resolve, roles match, startup import isolation, health/guard wiring, Decisions A-G checks).
- `npm run test:mongodb-schemas` — **6/6 PASS** (schema validity, required/optional fields, invalid & secret rejection, ObjectId refs, relationship integrity, unique/partial-unique/compound/text/TTL indexes, serialization, `mongoModelMap` + `StudentDocument` Decision B offline hybrid double, API compatibility).
- Pipeline coverage: **45 specs = 45 registered Mongo models** (including `Admin` and `AttendanceRecord` Mongo-only specs). Dependency order validation: **no violations**.

## 4. Dependency order (execution tiers)

The migration is dependency-aware and deterministic (verified by `verifyDependencyOrder()`):

- **Tier 0 (roots):** `schools`, `system_settings`, `departments`, `batches`
- **Tier 1 (auth/user-owned):** `users`, `token_revocations`, `ai_conversations`, `mark_entry_permissions`, `academic_year_promotions`
- **Tier 2 (profiles/catalogs):** `admins` (mongo-only), `faculty`, `subjects`, `class_sections`, `students`, `placement_readiness_tasks`
- **Tier 3 (primary ledgers):** `uploaded_files`, `mentor_assignments`, `snh_mentor_assignments`, `counselling_records`, `academic_records`, `monthly_attendance_records`, `attendance_records` (mongo-only), `internal_marks`, `mark_update_requests`, `early_warning_follow_ups`, `student_documents`, `student_progress`, `monthly_progresses`, `saturday_meetings`, `meetings`, `placements`, `placement_preparations`, `placement_readiness_completions`, `mentor_action_items`, `student_goals`, `student_edit_requests`, `announcements`, `notifications`, `password_reset_requests`, `audit_logs`
- **Tier 4 (dependent ledgers):** `academic_edit_requests`, `mentoring_evidences`, `certificates`, `achievements`, `password_reset_history`

Every required ref target is placed before the dependent collection.

## 5. Migration tool capabilities (implemented)

`backend/src/scripts/mongodb-migrate.ts` + `backend/src/mongodb/migration.service.ts`:

- JSON parsing and validation (per-row, file-level invalid JSON reported).
- String ID -> MongoDB ObjectId conversion (deterministic SHA-1 hex for non-ObjectId legacy IDs; native hex preserved).
- Reference resolution (required + optional refs; populated object unwrap; dotted paths; arrays).
- Dependency-aware migration (tiered pipeline, pre-flight order verification).
- Duplicate and orphan detection (duplicate `_id`, composite unique-key duplicates, required-ref orphans, optional-ref cleanup).
- Batch processing (`--batch-size`, default 250, capped).
- Error logs/anomaly samples (typed anomalies with collection/id/detail; quarantine payload for orphan required refs).
- Resumable execution (`--checkpoint`, `--resume`, atomic checkpoint JSON written after every batch).
- Dry-run mode by default; `--execute` is explicitly blocked in Phase 9 (exit code 2).
- Rollback support (`rollbackMigration`) deletes only checkpoint-recorded inserted IDs in reverse dependency order and preserves pre-existing target rows.
- Mongo schema validation via Mongoose model validation before counting a row valid.
- Source safety: read-only source reads; no source JSON writes; no upload mutation; no live DB connection.

**Phase 9 bug fixed during verification:** `normalizeObjectIds()` now recurses into nested subdocument schemas/document arrays, so nested ObjectId refs (e.g. `student.school.tenthSchoolId`) are converted correctly. The Phase 9 migration test was updated to assert the now-correct optional-ref nullification count (2) including the domain-mapping default `uploadedFile` cleared when no `uploaded_files` row exists.

## 6. Offline simulation (isolated real-data copy)

Command (offline, isolated copy):

```powershell
cd backend
npx tsx src/scripts/mongodb-migrate.ts --dry-run --data-dir "../scratch/phase9-data-copy" --report-out "../scratch/PHASE9_MIGRATION_DRY_RUN_REPORT.md" --batch-size 250 --orphan-policy skip
```

Result summary (from generated report `scratch/PHASE9_MIGRATION_DRY_RUN_REPORT.md`):

- Mode: `DRY_RUN (no target writes)`
- Source: `scratch/phase9-data-copy` (copy of `backend/data`)
- Collections covered: **45/45**
- Totals: **source=30,070, valid=29,830, migrated=0 (dry-run), duplicates=0, orphanSkips=238, optionalRefsCleared=110, validationErrors=2**
- Duration: ~11.1s (batch size 250)

### Real-data anomalies (must be reviewed before Phase 11)

| Kind | Count | Evidence / impact |
|---|---:|---|
| Validation error | 2 | `users` `6ada201ed48192912a9643dd` has invalid username `"�?"` (min length); `students` `6acbe5f52877469c5d07383f` has invalid registerNumber `"73152521072 IT"`. |
| Orphan required refs | 238 | Cascading from the 2 invalid rows above + 112 mentor_assignments referencing 14 missing faculty IDs + 96 notifications referencing missing recipients + 16 academic_records / 8 counselling_records / 4 student_documents referencing missing students/users. |
| Optional refs cleared | 110 | 100 audit_logs actor/target optional refs missing; 4 mentoring_evidences optional refs missing; 5 student_documents optional refs missing/defaulted-uploadedFile cleanup; 1 student_progress optional ref missing. |

**Interpretation:** The migration tool correctly detected real source-data integrity issues. These are source data conditions (dirty/legacy rows and missing referenced records), not migration-tool crashes. Phase 11 must decide per anomaly class: cleanse source, quarantine, or accept skip-with-audit. No source data was changed by Phase 9.

## 7. Interrupt/resume/rollback verification (isolated synthetic fixture)

`npm run test:mongodb-migration` — **5/5 PASS** (`backend/src/tests/mongodb-phase9-migration.test.ts`)

- Pipeline covers all 45 models with valid topological order.
- Dry-run leaves target untouched and detects duplicates/orphans/optional-ref cleanup; source fixture hashes unchanged.
- Isolated execution migrates valid batches, maps legacy non-hex IDs deterministically, converts ObjectIds, preserves refs.
- Simulated mid-batch interruption creates checkpoint; resume completes with zero duplicate inserts.
- Reverse-order rollback deletes only migrated run records and preserves pre-existing target rows.

## 8. Commands / evidence

| Check | Result |
|---|---|
| `npm run build` (backend) | PASS |
| `npm run mongodb:verify` | 66/66 PASS |
| `npm run test:mongodb-schemas` | 6/6 PASS |
| `npm run test:mongodb-migration` | 5/5 PASS |
| Real-data dry-run (isolated copy) | PASS (report generated, no target writes) |
| Live `backend/data` hash diff before/after dry-run | `DIFF=0` (untouched) |
| Live MongoDB connection | NOT USED |

## 9. Phase 9 gate decision

**Phase 9 = PASS (offline migration tooling + dry-run validation complete).**

Ready for Phase 10 planning/execution only after explicit authorization. Phase 10 must still use staging only, separate credentials, no production data, and no production cutover.
