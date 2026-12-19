# MongoDB Database Structure (Optional Connectivity, Persistence Not Activated)

This document describes the MongoDB/Mongoose architecture under
`backend/src/mongodb/`. The running application still uses the existing local
JSON/file storage for every record, every current API works as before, and no
data has been migrated. MongoDB connectivity is now optional: when a URI is
configured the server opens a background connection and reports it at
`/api/health/mongodb`, but no API reads from or writes to MongoDB yet.

The purpose is to make a future persistence switch a contained change: adapters
can write through these models without redesigning the schema or touching the UI.

Related documents:

- [`MONGODB_RELATIONSHIPS.md`](MONGODB_RELATIONSHIPS.md) — how every collection relates to the others
- [`MONGODB_MIGRATION_PLAN.md`](MONGODB_MIGRATION_PLAN.md) — phased plan from local storage to MongoDB
- [`MONGODB_VERIFICATION_REPORT.md`](MONGODB_VERIFICATION_REPORT.md) — audit findings, gaps and next steps

---

## 1. Current runtime vs. prepared MongoDB layer

| Concern | Current runtime | Prepared MongoDB layer |
|---|---|---|
| Structured records | `backend/data/*.json` via `src/services/localModel.ts` | `backend/src/mongodb/models/*.model.ts` |
| Uploaded file bytes | `backend/storage/uploads/` via `src/config/storage.ts` | Unchanged; only metadata is modelled |
| Connection | `src/config/database.ts` (`connectDB`) | `src/mongodb/connection.ts` (`connectMongo`) |
| App startup | `src/index.ts` calls `connectDB()` | Imports **only** `src/mongodb/connection.ts` and calls `connectMongoIfConfigured()` in the background |
| Health | `GET /api/health` reports the local store | `GET /api/health/mongodb` pings MongoDB when configured |
| Data migration | None | None |
| UI/API changes | None | None |

Importing `backend/src/mongodb/index.ts` only registers Mongoose models; it is
**not** imported by `src/index.ts`. Importing `backend/src/mongodb/connection.ts`
opens no socket by itself. A connection is attempted only when
`connectMongo()`/`connectMongoIfConfigured()` is called and a URI is configured.

---

## 2. Environment configuration

Copy the root `.env.example` to the backend `.env` and set the MongoDB URI only
when the MongoDB layer is being used. Leaving it unset keeps the local store
authoritative.

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Full primary URI. Works for Atlas and local MongoDB. |
| `MONGODB_ATLAS_URI` | Atlas URI fallback, preferred in production when `MONGODB_URI` is absent. |
| `MONGODB_LOCAL_URI` | Local URI, preferred in development when both Atlas and local are present. |
| `MONGODB_DB_NAME` | Database name; default `ksrce_mentor_mentee`. |
| `MONGODB_SERVER_SELECTION_TIMEOUT_MS` | Server selection timeout; default `10000`. |
| `MONGODB_MAX_POOL_SIZE` | Connection pool size; default `10`. |
| `MONGODB_HEALTH_PING_TIMEOUT_MS` | `GET /api/health/mongodb` ping timeout; default `3000`. |

Examples (placeholders only — never commit real credentials):

```dotenv
# Atlas
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-host>/<database>?retryWrites=true&w=majority

# Local MongoDB
MONGODB_URI=mongodb://127.0.0.1:27017/ksrce_mentor_mentee
```

`resolveMongoConfig()` chooses the URI in this order:

1. `MONGODB_URI`
2. Production + `MONGODB_ATLAS_URI`
3. `MONGODB_LOCAL_URI`
4. `MONGODB_ATLAS_URI` if it is the only target
5. Local default `mongodb://127.0.0.1:27017`

Connection logs use `redactMongoUri()`, so Atlas credentials are never printed.
No username, password or cluster hostname is hardcoded in source.

---

## 3. Project structure

```text
backend/src/mongodb/
├── common.ts                     # Model/collection names, roles, patterns, helpers
├── connection.ts                 # Central MongoDB connection configuration
├── index.ts                      # Single public export surface (mongoModels)
├── verify-structure.ts           # Offline schema/index verification
└── models/
    ├── User.model.ts
    ├── Student.model.ts
    ├── Admin.model.ts
    ├── Faculty.model.ts           # Mentor alias exported, not a duplicate model
    ├── Department.model.ts
    ├── Batch.model.ts             # Supporting catalog
    ├── Subject.model.ts           # Supporting catalog
    ├── ClassSection.model.ts
    ├── MentorAssignment.model.ts
    ├── CounsellingRecord.model.ts
    ├── AcademicRecord.model.ts
    ├── AttendanceRecord.model.ts
    ├── Certificate.model.ts
    ├── Achievement.model.ts
    ├── Notification.model.ts
    ├── PasswordResetRequest.model.ts
    ├── PasswordResetHistory.model.ts
    ├── Announcement.model.ts
    ├── UploadedFile.model.ts
    └── AuditLog.model.ts
```

Model constants are prefixed (`MongoUser`, `MongoStudent`, …) so a future file
can import both the active local models and these Mongoose models without name
collisions. `mongoModels` provides short keys (`mongoModels.User`, etc.).
`MongoMentor` is an alias of `MongoFaculty`, not a second collection.

---

## 4. Collections

### 4.1 Requested collections

| Collection | Model | Purpose | Key indexes / constraints |
|---|---|---|---|
| `users` | `MongoUser` | Shared auth identity and role | Unique `username`, unique `email`; indexes on `role+isActive`, `department+role`; `passwordHash` is `select: false` and bcrypt-validated |
| `students` | `MongoStudent` | Student profile and academic descriptors | Unique `registerNumber`, unique sparse `email`, unique `user`; `department+year+section`, `batch+section` |
| `admins` | `MongoAdmin` | Admin/Principal/Director profile | Unique `user`, unique sparse `employeeId`; `role+isActive`, `departmentIds` |
| `faculty` | `MongoFaculty` | Faculty profile; also serves as Mentor | Unique `user`, unique `employeeId`; `department+canMentor+isActive`, `subjects` |
| `departments` | `MongoDepartment` | Department master | Unique `code`, unique `name`, `isActive` |
| `class_sections` | `MongoClassSection` | Department + session + year + section | Unique compound `department+academicYear+yearOfStudy+section`; `batch`, `status` |
| `mentor_assignments` | `MongoMentorAssignment` | Dated student-to-mentor mapping and reassignment history | Partial unique `student+academicYear` where `status: ACTIVE`; `mentor+status`, `department+academicYear` |
| `counselling_records` | `MongoCounsellingRecord` | Mentoring/counselling sessions | `student+sessionDate`, `mentor+sessionDate`, `status+followUpDate` |
| `academic_records` | `MongoAcademicRecord` | Semester CGPA/SGPA/arrears with embedded marks | Unique `student+semesterNumber`; `department+academicYear`, `classSection+semesterNumber` |
| `attendance_records` | `MongoAttendanceRecord` | Subject-wise attendance events | Unique `student+subject+attendanceDate`; `classSection+attendanceDate`, `student+attendanceDate` |
| `certificates` | `MongoCertificate` | Certificate metadata linked to uploaded evidence | `student+issuedOn`, `verificationStatus`, unique sparse `document` |
| `achievements` | `MongoAchievement` | Student achievements and evidence | `student+achievedOn`, `category+level`, `verificationStatus` |
| `notifications` | `MongoNotification` | In-app notifications incl. password reset notices | `recipient+isRead+createdAt`, `recipient+type+createdAt`; unique sparse `dedupeKey`; optional TTL on `expiresAt` |
| `password_reset_requests` | `MongoPasswordResetRequest` | Active admin-controlled reset requests | Partial unique `student` where `status: PENDING`; `registerNumber+status`, `requestedAt`, `processedBy+processedAt` |
| `password_reset_history` | `MongoPasswordResetHistory` | Append-only reset audit/history | `request+action`, `student+requestedAt`, `processedBy+completedAt` |
| `announcements` | `MongoAnnouncement` | Institutional announcements with audience targeting | `status+publishedAt`, `audience`, `roles`, `departments` |
| `uploaded_files` | `MongoUploadedFile` | Storage-provider-agnostic file metadata | Unique `storageProvider+storageKey`; `checksum`, `uploadedBy`, `ownerModel+ownerId` |
| `audit_logs` | `MongoAuditLog` | Security and operational audit trail | `actor+createdAt`, `action+createdAt`, `entity+entityId+createdAt` |

### 4.2 Supporting catalogs

| Collection | Model | Why it exists |
|---|---|---|
| `batches` | `MongoBatch` | Admission cohorts referenced by students and class sections; mirrors the existing `Batch` master |
| `subjects` | `MongoSubject` | Subject catalog referenced by academic/attendance records; mirrors the existing scoped `Subject` master with `code+department+semester+academicYear` uniqueness |

All collections use `timestamps: true`, so `createdAt` and `updatedAt` are
defined and indexed where frequently searched.

---

## 5. Relationships

```text
User ──< Student.user                 (unique)
User ──< Admin.user                   (unique)
User ──< Faculty.user                 (unique)
Department ──< Student.department
Department ──< Faculty.department
Department ──< ClassSection.department
Batch ──< Student.batch / ClassSection.batch
ClassSection ──< Student.classSection
Student ──< MentorAssignment.student
Faculty ──< MentorAssignment.mentor
Student ──< CounsellingRecord.student
Faculty ──< CounsellingRecord.mentor
Student ──< AcademicRecord.student
Subject ──< AcademicRecord.internalMarks.subject
Student ──< AttendanceRecord.student
Subject ──< AttendanceRecord.subject
Student ──< Certificate.student / Achievement.student
UploadedFile ──< Certificate.document / Achievement.evidence / Announcement.attachments
User ──< Notification.recipient
Student ──< PasswordResetRequest.student
User ──< PasswordResetRequest.processedBy
PasswordResetRequest ──< PasswordResetHistory.request
User ──< AuditLog.actor
```

`UploadedFile.ownerId` uses Mongoose `refPath: 'ownerModel'`, so one metadata
collection can point at several owner types without circular hardcoded refs.

---

## 6. Password reset structure

The current API already implements the admin-controlled reset workflow with
exact-Admin authorization. These MongoDB schemas preserve that contract.

### `password_reset_requests`

- `student` → `students` (ObjectId)
- `registerNumber` snapshot
- `requestedAt` (default `Date.now`, immutable)
- `status`: `PENDING | COMPLETED | REJECTED`
- `processedBy` → `users` (ObjectId)
- `processedAt`
- `remarks`
- `temporaryPasswordIssued`, `forcePasswordChange`
- Denormalized display fields (`studentName`, `departmentName`, `year`, `section`, `email`) so history remains readable after profile edits.

A partial unique index permits **only one `PENDING` request per student**.
Application code must still do the friendly duplicate check before inserting.

### `password_reset_history`

- `request` → `password_reset_requests`
- `student`, `studentName`, `registerNumber`
- `action`: `REQUESTED | COMPLETED | REJECTED`
- `status`, `requestedAt`, `completedAt`
- `actor`, `actorRole`, `processedBy`, `processedByRole`, `processedByName`
- `passwordHashUpdatedAt`, `temporaryPasswordDelivered`, `forcePasswordChangeAtNextLogin`

Schema `pre('validate')` hooks reject a `COMPLETED`/`REJECTED` record unless the
actor is `ADMIN`. This is defence in depth, **not a replacement** for route-level
`authorizeExact(ROLES.ADMIN)`.

### Password safety

- `users.passwordHash` is the only password-related field and is `select: false`.
- It is validated as a bcrypt hash.
- Neither reset collection stores a plaintext, generated temporary, or hashed
  password. The history only records that a temporary password was delivered
  and when the hash was updated.

---

## 7. Existing local storage is untouched

No existing file or upload was deleted, moved, or rewritten by this work.

- Structured data remains in `backend/data/*.json`.
- Uploaded PDFs/images remain in `backend/storage/uploads/`.
- Current upload and download endpoints continue to use `src/config/storage.ts`.
- `uploaded_files` is metadata only. It is not wired into the current upload flow.

`storageProvider` supports `LOCAL`, `S3`, and `CLOUDINARY`; `storageKey`, `bucket`,
`region`, and `url` carry the location. A future adapter can switch providers
without changing the schema.

---

## 8. Verification

```bash
npm --prefix backend run mongodb:verify
npm --prefix backend run test:mongodb-connection
npm --prefix backend run test:mongodb-health
npm --prefix backend run build
```

`mongodb:verify` is offline: it registers every model and checks collection
names, timestamps, required fields, ObjectId refs, unique/partial indexes,
notification types, password reset safety, field placement, startup isolation
and URI redaction. It never connects to MongoDB and needs no credentials.

`test:mongodb-connection` verifies configuration precedence, redaction, the
unconfigured no-op path and non-fatal failure handling against an unreachable
loopback port. `test:mongodb-health` boots the real API against an isolated local
store and checks `GET /api/health/mongodb` alongside the unchanged health and
login endpoints. Neither test contacts Atlas.

---

## 9. Future integration checklist (not performed now)

1. Set `MONGODB_URI` (and `MONGODB_DB_NAME`) in the real `.env`/secret store,
   then confirm `GET /api/health/mongodb` reports `connected`.
2. Implement a persistence adapter using `mongoModels` alongside the existing
   local model layer.
3. Keep `mongoModels` out of startup until the adapter exists. Optional
   connectivity (`connectMongoIfConfigured()` / `disconnectMongo()`) is already
   wired from the single startup location.
4. Add `createIndexes()` / reviewed index deployment during migration.
5. Backfill MongoDB from `backend/data/*.json` with a one-off script.
6. Migrate upload bytes separately to S3/Cloudinary if desired; until then keep
   `storageProvider: 'LOCAL'` and the existing `UPLOADS_DIR` files.
7. Keep all current RBAC checks. Password reset remains exact-Admin only.
8. Only after parity tests pass, switch reads/writes and retire local storage.

No step above has been executed as part of this change.
