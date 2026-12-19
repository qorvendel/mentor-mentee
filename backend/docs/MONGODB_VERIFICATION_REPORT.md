# MongoDB Structure Verification Report

**Review date:** 2026-12-14  
**Scope:** `backend/src/mongodb/` and the environment/documentation added for it  
**Migration status:** not started  
**Connectivity status:** optional background connection integrated; no live server ping verified  
**API status:** unchanged (one diagnostic health route added)  
**Overall result:** the prepared schema layer is internally consistent and safe to keep inactive as a persistence layer; full-parity migration is **not ready** until the 23 unmapped local collections are decided.

---

## 1. Verification summary

| # | Requested review item | Result | Evidence |
|---|---|---|---|
| 1 | Verify all Mongoose models and schemas | **Complete** | 20 registered models reviewed; 39/39 offline structure checks pass; 9/9 targeted document-validation checks pass. |
| 2 | Check ObjectId references and relationships | **Complete** | All `ref` and `refPath` targets resolve to registered models. Relationship catalogue written in `MONGODB_RELATIONSHIPS.md`. |
| 3 | Verify indexes, unique constraints and validations | **Complete** | Unique, partial-unique, sparse and TTL indexes verified; password, register-number, role, academic-year and class-advisor validations verified. |
| 4 | Check connection configuration and environment variables | **Complete offline** | URI precedence tested for local, production Atlas and explicit `MONGODB_URI`; credentials are redacted in logs; `.env.example` documents all variables. No live server connection test performed. |
| 5 | Ensure local storage and functionality remain unchanged | **Complete** | `src/config/database.ts` and `src/config/storage.ts` unchanged; `src/index.ts` imports only the connection module, never `mongoModels`; health, login, RBAC, rate-limit and password-reset suites pass. |
| 6 | Identify missing collections, duplicate models, structural issues | **Complete** | 23 active local collections have no 1:1 Mongo model. No duplicate Mongo models/collections. Three structural issues found and corrected. |
| 7 | Document collection relationships | **Complete** | `MONGODB_RELATIONSHIPS.md` created with an ER diagram and collection-by-collection relationship tables. |
| 8 | Prepare phased migration plan | **Complete** | `MONGODB_MIGRATION_PLAN.md` created with 8 phases, mapping table, gates and rollback matrix. |

---

## 2. What was verified

### 2.1 Models and schemas

- 18 requested collections are present:
  `users`, `students`, `admins`, `faculty`, `departments`, `class_sections`,
  `mentor_assignments`, `counselling_records`, `academic_records`,
  `attendance_records`, `certificates`, `achievements`, `notifications`,
  `password_reset_requests`, `password_reset_history`, `announcements`,
  `uploaded_files`, `audit_logs`.
- Two supporting catalogs are present: `batches`, `subjects`.
- Every model uses `timestamps: true`, giving `createdAt` and `updatedAt`.
- Required fields, defaults, enums, string patterns and numeric bounds were
  checked against the schemas and the active local models.
- Targeted document validation confirmed:
  - plaintext `passwordHash` is rejected;
  - invalid register numbers are rejected;
  - a completed reset request without an Admin processor is rejected;
  - a completed reset history row created by a non-Admin is rejected;
  - a valid Admin-processed reset request/history row validates;
  - more than three class advisors is rejected.

### 2.2 ObjectId references and relationships

- Every `ref` resolves to one of the 20 registered Mongo model names.
- `UploadedFile.ownerId` uses `refPath: 'ownerModel'`; all enum values resolve to
  registered models.
- Loose references are intentionally documented:
  - `Notification.relatedEntityId` + `relatedEntity`;
  - `AuditLog.entity` + `entityId`;
  - `UploadedFile.ownerModel` + `ownerId`.
- The `departments.head ↔ faculty.department` cycle is intentional and requires
  a two-pass import.
- `MongoMentor` is verified to be the same object as `MongoFaculty`; no mentor
  profile collection or `MENTOR` user role was created.

### 2.3 Indexes and constraints

Verified unique/index behaviour includes:

- `users`: unique `username`, unique `email`; indexes on `role + isActive` and
  `department + role`.
- `students`: unique `user`, unique `registerNumber`, unique sparse `email`;
  `department + year + section`.
- `admins` / `faculty`: unique `user` and `employeeId`.
- `class_sections`: unique `department + academicYear + yearOfStudy + section`.
- `mentor_assignments`: partial unique `student + academicYear` where
  `status = ACTIVE`.
- `academic_records`: unique `student + semesterNumber`.
- `attendance_records`: unique `student + subject + attendanceDate`.
- `subjects`: unique `code + department + semester + academicYear`; no global
  `code` uniqueness.
- `password_reset_requests`: partial unique `student` where `status = PENDING`.
- `notifications`: unique sparse `dedupeKey`; TTL on `expiresAt`.
- `uploaded_files`: unique `storageProvider + storageKey`.

### 2.4 Connection configuration

`resolveMongoConfig()` resolution was exercised with environment overrides:

| Scenario | Selected source | Result |
|---|---|---|
| Development, Atlas + local set, no `MONGODB_URI` | `MONGODB_LOCAL_URI` | local URI, default DB name |
| Production, Atlas + local set, no `MONGODB_URI` | `MONGODB_ATLAS_URI` | Atlas URI selected |
| Explicit `MONGODB_URI` set | `MONGODB_URI` | explicit URI wins |

`redactMongoUri()` was tested with an Atlas-style credential URI and replaced the
username/password with `***`. No credential appears in source or logs.

The workspace has **no `.env` file**, so no real connection string was tested
against a live Atlas or local server. Phase 3 added a non-fatal startup attempt
and an unreachable loopback-port failure test, but no production data or live
database was contacted.

### 2.5 Local storage and application safety

- `backend/src/config/database.ts`: unchanged from HEAD.
- `backend/src/config/storage.ts`: unchanged from HEAD.
- `backend/src/index.ts` imports **only** `src/mongodb/connection.ts` for optional
  connectivity. It never imports `src/mongodb/index.ts`/`mongoModels`, so no
  Mongoose model is registered at startup.
- `connectMongoIfConfigured()` is called in the background after the local store
  opens. Missing or unreachable MongoDB never delays or blocks the app.
- `disconnectMongo()` is awaited during graceful shutdown.
- `GET /api/health/mongodb` is mounted before the local-store and RBAC guards,
  and is exempt from both API rate limiters.
- The offline verifier asserts startup isolation from the model layer.

### 2.6 Phase 3 connection integration

| Requirement | Implementation | Result |
|---|---|---|
| Mongoose connection | Single `src/mongodb/connection.ts`, idempotent `connectMongo()` | Complete |
| Centralized config | One connection module; no duplicate config/database layer | Complete |
| Env-based URI | `MONGODB_URI`, `MONGODB_ATLAS_URI`, `MONGODB_LOCAL_URI`, `MONGODB_DB_NAME` | Complete |
| Atlas + local support | Precedence tested for development, production and explicit URI | Complete |
| Success/error logs | Redacted connected/error/disconnected/reconnected events | Complete |
| Safe disconnect/reconnect | Idempotent `disconnectMongo()`, shared pending promise, lifecycle listeners | Complete |
| Health endpoint | `GET /api/health/mongodb` with real ping and redacted URI | Complete |
| No data migration | No backfill, no adapter, no model use by APIs | Complete |
| Local storage unchanged | `config/database.ts` and `config/storage.ts` unchanged | Complete |
| Auth/APIs unchanged | Login, auth/me, RBAC, rate-limit and reset regressions pass | Complete |

No live server was available, so a successful Atlas ping remains unverified. The
failure path was tested against `mongodb://127.0.0.1:1` with a 250 ms selection
timeout; startup did not block and the endpoint reported the state correctly.

---

## 3. Issues found and corrected during this review

| # | Issue | Risk | Correction |
|---|---|---|---|
| 1 | `MONGO_ROLES` included `MENTOR`, which is not a role in the active app; Mentors are Faculty plus an assignment. | Role duplication and future data ambiguity. | Removed `MENTOR` from the role enum; role list now matches active `ROLES` exactly. |
| 2 | `subjects.code` was globally unique, but the active Subject catalog permits the same code in disjoint department/semester/year scopes. | Migration would reject valid subjects. | Removed global uniqueness; added `academicYear`, multi-select scope fields, catalog fields and unique compound `code + department + semester + academicYear`. |
| 3 | `Notification` used a narrower type enum and omitted active fields (`relatedEntity`, `scheduledFor`, `department`, `facultyId`, `facultyName`, `recipientRole`). | Existing notifications could fail validation or lose department-scoping during migration. | Aligned the enum to the active 15 types, added the missing fields, added a `user` alias for `recipient`, and added supporting indexes. |
| 4 | `Student.residentialType` and `Faculty.academicYear` were loosely typed strings. | Invalid values could enter the future store. | Added `DAY_SCHOLAR`/`HOSTELLER` enum and `YYYY-YYYY` academic-year pattern. |

All corrections are confined to the inactive MongoDB layer. No active controller,
route, model, UI component or local storage file was changed.

---

## 4. Missing items / open gaps

### 4.1 Blocking for a full-parity production migration

The active local store has 39 models. The prepared Mongo layer covers 16 of them
directly or by adaptation and adds 3 new requested collections. The following
**23 active local collections have no 1:1 MongoDB model yet**:

`AcademicEditRequest`, `AcademicYearPromotion`, `AiConversation`,
`EarlyWarningFollowUp`, `InternalMark`, `MarkEntryPermission`,
`MarkUpdateRequest`, `Meeting`, `MentorActionItem`, `MentoringEvidence`,
`MonthlyProgress`, `Placement`, `PlacementPreparation`,
`PlacementReadinessTask`, `PlacementReadinessCompletion`, `SaturdayMeeting`,
`School`, `SnhMentorAssignment`, `StudentDocument` (exact shape),
`StudentEditRequest`, `StudentGoal`, `StudentProgress`, `SystemSetting`,
`TokenRevocation`.

Specific structural decisions still needed:

- `StudentDocument` must be split between `uploaded_files` metadata and
  `certificates` domain data, or given a dedicated Mongo model.
- `MonthlyAttendance` is aggregate data; `attendance_records` is event data. The
  import needs either source date detail or a separate aggregate model.
- `InternalMark` is subject-wise while `academic_records.internalMarks` embeds
  marks. Choose one canonical representation before backfill.
- `TokenRevocation` is security-critical; it should have an explicit Mongo model
  before any auth cutover.
- `SystemSetting` stores feature flags such as mark-entry permission state; it
  needs a home before operational cutover.

### 4.2 Not performed by design

- No data migration or backfill script execution.
- No successful live Atlas/local MongoDB connection test; the failure path was
  exercised against an unreachable loopback port only.
- No `createIndexes()` run against a real database.
- No persistence adapter, repository layer or feature flag added to the app.
- No business API or UI change. One diagnostic `GET /api/health/mongodb` route was
  added; existing health, auth and data endpoints are unchanged.
- No upload byte move to S3/Cloudinary.
- No production `.env` creation.
- No commit or push.

### 4.3 Not yet verified

- Real Atlas network access, IP allowlist/VPC and least-privilege user.
- Query-plan/performance parity on realistic data volume.
- API response snapshots with the persistence driver pointed at Mongo.
- Backup/restore drill for the target database.
- Concurrency behaviour for the one-pending-reset and one-active-assignment
  partial unique indexes on a live server.

---

## 5. Duplicate-model check

| Check | Result |
|---|---|
| Duplicate Mongo model names | None. 20 unique `modelName` values. |
| Duplicate Mongo collection names | None. 20 unique collection names. |
| Duplicate Mentor model | None. `mongoModels.Mentor` is an alias of `MongoFaculty`. |
| Duplicate reset collections | None. `password_reset_requests` is the live request; `password_reset_history` is append-only audit. |
| Active vs prepared model name collisions | Avoided by `Mongo*` prefixes. Active `src/models/*` files remain untouched. |
| Duplicate env/config layers | One connection module: `src/mongodb/connection.ts`. Active local config remains `src/config/database.ts`. |

---

## 6. Verification evidence

| Command | Result |
|---|---|
| `npm --prefix backend run mongodb:verify` | **39/39** checks passed; no connection opened. |
| `npm --prefix backend run test:mongodb-connection` | **8/8** checks passed; URI precedence, redaction, no-config no-op and non-fatal failure verified. |
| `npm --prefix backend run test:mongodb-health` | **4/4** checks passed; real server, isolated local store, no MongoDB URI. |
| `npm --prefix backend run test:api-rate-limiting-runtime` | **6/6** checks passed; health exemption and auth/RBAC unchanged. |
| `npm --prefix backend run build` | Passed; TypeScript compiled and grammar data copied. |
| `npm run build` | Passed; backend and frontend production builds succeeded. |
| `npm --prefix backend run test:password-reset` | **58/58** checks passed; active Admin reset workflow unaffected. |
| Targeted Mongoose document validation script | **9/9** checks passed. |
| `git diff --quiet -- backend/src/config/database.ts` | Unchanged. |
| `git diff --quiet -- backend/src/config/storage.ts` | Unchanged. |
| Entrypoint import scan | `src/index.ts` imports only `mongodb/connection.js`; no `mongoModels` or model-layer import. |

Note: npm reported 12 dependency advisories (7 moderate, 5 high) when Mongoose
was installed. No `npm audit fix --force` was run; dependency remediation is a
separate decision.

---

## 7. Recommended next steps

1. **Keep MongoDB persistence inactive.** Optional connectivity is integrated,
   but do not import `mongoModels` into startup or serve any API from MongoDB
   until the persistence adapter is approved.
2. **Close the schema-parity gap.** Decide the destination of the 23 unmapped
   local collections listed in §4.1, starting with `TokenRevocation`,
   `SystemSetting`, `InternalMark`, `StudentDocument` and `MonthlyAttendance`.
3. **Approve the persistence adapter design.** Add a flag defaulting to `local`;
   do not change controllers during the scaffold phase.
4. **Provision staging MongoDB with secret-managed credentials.** Verify redacted
   diagnostics and network access before any import.
5. **Write, but do not run against production, the backfill script.** Include the
   ID map, unresolved-ref report and reconciliation counts.
6. **Deploy and review indexes in staging**, then run API parity snapshots for
   auth/RBAC, student directory, HOD scope, attendance, counselling, mentoring
   dashboards, notifications and password reset.
7. **Run a canary cutover with rollback to local files**, followed by a separate
   approval for production cutover and upload-byte migration.
8. **Retire local storage only after retention expires**, keeping backups until
   sign-off.

---

## 8. Changed files for Phase 3

### Code and configuration

| File | Change |
|---|---|
| `backend/src/mongodb/connection.ts` | Centralized optional connection: URI resolution, redacted logs, idempotent connect/disconnect, lifecycle listeners, active health ping. |
| `backend/src/mongodb/index.ts` | Clarified that startup imports only `connection.ts`, never this model layer. |
| `backend/src/mongodb/verify-structure.ts` | Replaced the old "no Mongo import" check with startup-isolation and health-wiring checks. |
| `backend/src/index.ts` | Imports the single connection module, starts optional connectivity in the background, adds `GET /api/health/mongodb`, exempts it from the local-store guard, closes Mongo on shutdown, logs the health URL. |
| `backend/src/middleware/api-rate-limit.middleware.ts` | Exempts `/health/mongodb` and `/api/health/mongodb`. |
| `backend/src/middleware/endpoint-rate-limit.middleware.ts` | Exempts both Mongo health paths from per-surface budgets. |
| `backend/src/middleware/auth.middleware.ts` | Adds `/health/mongodb` to the password-change allow-list. |
| `backend/package.json` | Adds `test:mongodb-connection` and `test:mongodb-health`. |
| `.env.example` | Marks connectivity optional, documents `MONGODB_HEALTH_PING_TIMEOUT_MS` and the health endpoint. |
| `backend/src/tests/mongodb-connection.test.ts` | New 8-check offline connection/config suite. |
| `backend/src/tests/mongodb-health-runtime.test.ts` | New 4-check real-server health/auth regression suite. |

### Documentation

`README.md`, `backend/docs/MONGODB_STRUCTURE.md`,
`backend/docs/MONGODB_MIGRATION_PLAN.md`,
`backend/docs/MONGODB_RELATIONSHIPS.md` and this report were updated to describe
optional connectivity while keeping persistence, data and APIs unchanged.

### Deliberately unchanged

`backend/src/config/database.ts`, `backend/src/config/storage.ts`, all active
business controllers/routes (except the diagnostic health route), local JSON
files, and `backend/storage/uploads/`. No local file, upload, API payload or RBAC
rule was modified for MongoDB.

---

## 9. Conclusion

The MongoDB structure is **verified as a prepared schema layer with optional
connectivity**: models, relationships, indexes, validation and configuration are
internally consistent. Startup now opens a background connection only when a URI
is configured and reports it at `/api/health/mongodb`; the existing
local/file-storage application remains authoritative and passes its tests.

It is **not yet a complete replacement** for the current app because 23 active
local collections are unmapped and no adapter, backfill or live-database parity
test exists. The next safe step is the schema-parity decision in Phase 3 of
`MONGODB_MIGRATION_PLAN.md`, not data migration or API persistence changes.
