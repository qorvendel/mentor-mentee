# MongoDB Integration Plan and Phase 5 Results

**Status:** Phase 5 integration is implemented as an **opt-in hybrid** layer.
MongoDB is authoritative for reads and writes only when
`MONGODB_PERSISTENCE_ENABLED=true` **and** a live connection exists. With the flag
off, the local JSON store remains authoritative and the public API is unchanged.

**No production migration was performed.** No local JSON file or uploaded byte
was deleted, rewritten, or copied to MongoDB, and no live MongoDB server was
available for verification. All live-cutover and backfill steps below remain a
separately approved change.

---

## 1. Current persistence contract

- Local JSON is always written first; the canonical Mongoose model receives a
  best-effort mirror when persistence is enabled.
- Reads prefer MongoDB when persistence is active, so a MongoDB row wins over a
  same-id local JSON row. When MongoDB is unavailable or disabled, reads fall
  back to local JSON.
- IDs stay 24-character hex strings at the API boundary. ObjectId conversion
  happens only at the Mongoose edge, so JWT claims, RBAC comparisons, pagination,
  and frontend-facing response shapes are unchanged.
- A Mongo failure is logged and ignored unless `MONGODB_PERSISTENCE_STRICT=true`,
  in which case the request fails explicitly.
- Uploaded file **bytes stay on the local filesystem**. Only metadata, storage
  keys, checksums, and relationship IDs are projected into `uploaded_files`.
- Certificate rows use one canonical Mongo `_id` per source record, so a
  `StudentDocument` and its `StudentProgress` projection never produce duplicates.
- Aggregations read MongoDB only when it is active; local rows are no longer
  merged into aggregate results, avoiding double counting.
- Password reset history is append-only workflow history. No password,
  temporary password, or hash is ever written to it. Only an Admin can complete
  or reject a reset.

---

## 2. Module-wise integration results

| Module | Integration | Contract preserved |
|---|---|---|
| Users, Auth and RBAC | `User` is hybrid; JWT/RBAC and bcrypt-only storage remain local-first. | Login payload, roles, token claims, HOD/Faculty/Student scope. |
| Students | `Student` is hybrid; report/enrichment aggregates use mapped fields (`studentId`, not `student`). | Student directory, profile, pagination, search, population of local-only catalogues such as `Batch`. |
| Faculty and Mentor Assignments | Hybrid `Faculty` and `MentorAssignment`; assignment status and mentor scopes unchanged. | Mentor rosters, assignment CRUD, dashboards. |
| Departments, Batches, Class Sections | Department/ClassSection are hybrid; Batch remains a local-only supporting catalogue and hybrid `populate()` now falls back to local refs. | Class management, rosters, batch-derived academic year rules. |
| Counselling Records and Evidence | `CounsellingRecord` is hybrid; evidence photos stay on disk and only metadata/checksum is mirrored to `uploaded_files`. | Mentoring sessions, evidence upload/preview/download, narrative privacy. |
| Academic Records | Hybrid `AcademicRecord` with mapped internal marks, semester, CGPA/SGPA and arrears. | Marks entry, analytics, exports. |
| Attendance and Monthly Attendance | `AttendanceRecord` and canonical `MonthlyAttendanceRecord` are hybrid; monthly aggregates keep their own collection. | Template validation, percentage rules, low-attendance rule, student privacy stripping. |
| Student Documents and Certificates | `StudentDocument` mirrors files as primary and certificates as secondary; generated Student Details PDFs use the same `_id`; document projections added on upload/update/status/delete. | My Documents visibility, preview/download ownership, verification states. |
| Student Progress and Achievements | `StudentProgress` is local-only, so explicit projections keep `certificates` and `uploaded_files` in sync; achievements are hybrid. | Progress submission/verification, achievement points, certificate visibility. |
| Notifications and Announcements | `Notification` is hybrid; new `/api/announcements` CRUD facade uses the hybrid `Announcement` model. | Notification types/dedupe; announcements enforce audience, department, role and publication-window rules from the token. |
| Password Reset and History | Requests are hybrid; `PasswordResetHistory` records request/complete/reject events with Admin attribution. | Exact approval message, one-pending-request rule, Admin-only completion/rejection, history response fields. |
| Reports, Analytics and Exports | Existing report/enrichment aggregates run through the hybrid adapter with mapped pipelines and result rows. | RBAC-scoped reports, XLSX/CSV/PDF exports, analytics definitions and drill-down shapes. |

Placement-readiness evidence is also metadata-only: submitted PDFs stay in the
placement upload directory and are projected by `storageKey`, so resubmissions
update one Mongo row instead of inserting duplicates.

---

## 3. Verification and test results

All commands were run from the repository root with MongoDB persistence OFF.

| Command | Result |
|---|---|
| `npm --prefix backend run build` | PASS (TypeScript + postbuild asset copy) |
| `npm --prefix backend run mongodb:verify` | PASS 40/40; 19 required collections + 2 supporting catalogs, 21 registered models |
| `npm --prefix backend run test:password-reset` | PASS 58/58 |
| `npm --prefix backend run test:analytics` | PASS 155/155 |
| `npm --prefix backend run test:report-exports` | PASS 20/20 |
| `npm --prefix backend run test:certificate-visibility` | PASS 22/22 |
| `npm --prefix backend run test:monthly-attendance` | PASS 13/13 |
| `npm --prefix backend run test:phase5-announcements` | PASS 28/28 (new) |
| `npm --prefix backend run test:phase5-hybrid` | PASS 12/12 (new) |

The new suites cover:

- Announcements CRUD, RBAC (Admin/Director write; Principal, HOD, Faculty and
  Student denied), audience targeting, publication windows, attachment
  relationships, search, pagination and audit logs.
- Hybrid create/read/update/delete, Mongo-primary reads, union counts without
  duplicate ids, Mongo-only aggregation, local fallback, certificate/file
  projections with one canonical `_id`, metadata-only file rows, and append-only
  reset history with no password material.
- Existing suites additionally cover relationships, filtering, pagination,
  response shapes, role boundaries, reports and generated exports.

### Regression fixed during Phase 5

The hybrid `populate()` path originally dropped references to local-only models
such as `Batch`; monthly-attendance class validation regressed from 13/13 to
8/13. The adapter now resolves such refs from the local model when no canonical
Mongo pair exists. Two mapping defects were also fixed: scalar `$set` values
were being converted into character-keyed objects, and top-level field names
were being mapped to an empty string for rules with an explicit empty `toMongo`
map.

---

## 4. Remaining work before cutover

These steps require a live staging MongoDB and explicit approval:

1. Provision staging/production MongoDB and store credentials only in the
   deployment secret store. No URI was set in this workspace.
2. Ping `GET /api/health/mongodb` in staging and record the redacted URI mode.
3. Run `createIndexes()` in staging and compare the index list with
   `MONGODB_STRUCTURE.md`.
4. Re-run every suite above with `MONGODB_PERSISTENCE_ENABLED=true` against
   staging, compare response snapshots, and verify partial unique rules and
   concurrency behaviour.
5. Only if a backfill is approved: read from a snapshot copy, build a stable
   ID map, insert master and domain data, emit a reconciliation report, and
   review it. No backfill script was run here.
6. Canary the flag flip, monitor errors/latency/duplicate-key failures, and keep
   local JSON read-only for rollback.

---

## 5. Rollback matrix

| Failure detected | Rollback action | Data risk |
|---|---|---|
| Mongo connection or auth failure | Set `MONGODB_PERSISTENCE_ENABLED=false`; local files were never deleted | None |
| Wrong query or aggregate result | Disable the flag; keep Mongo for analysis only | None to live data |
| Duplicate-key / index error | Stop writes, fix mapping, rerun any approved backfill from a snapshot | Staging until cutover |
| Orphan ObjectId after cutover | Restore last local snapshot and replay an approved delta | Controlled by backups |
| Upload metadata mismatch | Keep bytes in place; correct `uploaded_files` rows only | No byte loss |
| Admin reset regression | Disable the flag; RBAC and history remain unchanged | None |

---

## 6. Approval checklist before any backfill or cutover

- [ ] Live staging ping and redacted connection logging verified.
- [ ] Staging credentials stored in the secret manager, not in Git.
- [ ] Backup of `backend/data/` and `backend/storage/uploads/` verified.
- [ ] Index list reviewed against the verification report.
- [ ] Phase 5 response snapshots reviewed with the flag ON.
- [ ] ID-map format and rollback procedure signed off.
- [ ] Local JSON files and upload bytes confirmed untouched before cutover.
