# MongoDB Collection Relationships

This document explains how the prepared MongoDB collections relate to one another.
It describes the **persistence-inactive** schema layer under `backend/src/mongodb/`.
Optional connectivity may be configured and checked at `/api/health/mongodb`, but
the running application still serves every request from local JSON files and has
not been migrated.

See also:

- [`MONGODB_STRUCTURE.md`](MONGODB_STRUCTURE.md) — collection fields, indexes and configuration
- [`MONGODB_MIGRATION_PLAN.md`](MONGODB_MIGRATION_PLAN.md) — phased cutover plan
- [`MONGODB_VERIFICATION_REPORT.md`](MONGODB_VERIFICATION_REPORT.md) — audit results

---

## 1. Conventions

- Every collection uses `ObjectId` `_id` values.
- `timestamps: true` gives every collection `createdAt` and `updatedAt`.
- A field with `ref: 'MongoX'` points to the `_id` of collection `X`.
- `UploadedFile.ownerId` is special: it uses `refPath: 'ownerModel'`, so the target
  collection is chosen per row from the `ownerModel` enum.
- Denormalized snapshots (`studentName`, `registerNumber`, `departmentName`, …)
  are intentionally copied at write time so history survives later profile edits.
- The local store uses string IDs. A future import must build an ID map from every
  local ID to a new MongoDB `ObjectId` before inserting related documents.

Relationship notation:

| Notation | Meaning |
|---|---|
| `1 → 1` | Unique reference on the child side |
| `1 → N` | One parent referenced by many children |
| `N ↔ N` | Many-to-many, implemented through a join collection |
| `embedded` | Child documents live inside the parent document |

---

## 2. Relationship diagram

```mermaid
erDiagram
    USER ||--o| STUDENT : "user (unique)"
    USER ||--o| ADMIN : "user (unique)"
    USER ||--o| FACULTY : "user (unique)"
    DEPARTMENT ||--o{ STUDENT : department
    DEPARTMENT ||--o{ FACULTY : department
    DEPARTMENT ||--o| FACULTY : "head"
    DEPARTMENT ||--o{ BATCH : department
    DEPARTMENT ||--o{ SUBJECT : department
    DEPARTMENT ||--o{ CLASS_SECTION : department
    BATCH ||--o{ STUDENT : batch
    BATCH ||--o{ CLASS_SECTION : batch
    CLASS_SECTION ||--o{ STUDENT : classSection
    CLASS_SECTION ||--o{ MENTOR_ASSIGNMENT : classSection

    STUDENT ||--o{ MENTOR_ASSIGNMENT : student
    FACULTY ||--o{ MENTOR_ASSIGNMENT : mentor
    USER ||--o{ MENTOR_ASSIGNMENT : assignedBy

    STUDENT ||--o{ COUNSELLING_RECORD : student
    FACULTY ||--o{ COUNSELLING_RECORD : mentor
    MENTOR_ASSIGNMENT ||--o{ COUNSELLING_RECORD : assignment

    STUDENT ||--o{ ACADEMIC_RECORD : student
    CLASS_SECTION ||--o{ ACADEMIC_RECORD : classSection
    ACADEMIC_RECORD ||--o{ SUBJECT : "internalMarks.subject (embedded)"

    STUDENT ||--o{ ATTENDANCE_RECORD : student
    CLASS_SECTION ||--o{ ATTENDANCE_RECORD : classSection
    SUBJECT ||--o{ ATTENDANCE_RECORD : subject

    STUDENT ||--o{ CERTIFICATE : student
    STUDENT ||--o{ ACHIEVEMENT : student
    UPLOADED_FILE ||--o| CERTIFICATE : document
    UPLOADED_FILE ||--o| ACHIEVEMENT : evidence
    UPLOADED_FILE ||--o{ ANNOUNCEMENT : attachments

    USER ||--o{ NOTIFICATION : recipient
    DEPARTMENT ||--o{ NOTIFICATION : department

    STUDENT ||--o{ PASSWORD_RESET_REQUEST : student
    USER ||--o{ PASSWORD_RESET_REQUEST : "processedBy (Admin)"
    PASSWORD_RESET_REQUEST ||--o{ PASSWORD_RESET_HISTORY : request
    STUDENT ||--o{ PASSWORD_RESET_HISTORY : student
    USER ||--o{ PASSWORD_RESET_HISTORY : "actor / processedBy"

    USER ||--o{ ANNOUNCEMENT : publishedBy
    USER ||--o{ AUDIT_LOG : "actor / targetUser"
```

---

## 3. Collection-by-collection relationships

### `users`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `departments` | `department` | `N → 1` | Primary department. |
| Out | `departments` | `departmentIds[]` | `N → N` | Multi-department access (HOD/Director). |
| In | `students` | `user` | `1 → 1` | Unique; every student profile has one login. |
| In | `admins` | `user` | `1 → 1` | Unique; Admin/Principal/Director profile. |
| In | `faculty` | `user` | `1 → 1` | Unique; Faculty profile (also Mentor). |
| In | `notifications` | `recipient` | `1 → N` | Alias `user` is kept for active-code compatibility. |
| In | `password_reset_requests` | `studentUser`, `processedBy` | `1 → N` | Student account and Admin processor. |
| In | `password_reset_history` | `actor`, `processedBy` | `1 → N` | Who requested/processed. |
| In | `announcements` | `publishedBy` | `1 → N` | Publisher. |
| In | `audit_logs` | `actor`, `targetUser` | `1 → N` | Actor and optional affected user. |
| In | `uploaded_files` | `uploadedBy` | `1 → N` | Uploader. |
| In | `class_sections`, `mentor_assignments`, `academic_records`, `attendance_records`, `counselling_records`, `subjects` | `createdBy` / `assignedBy` / `recordedBy` / `markedBy` / `updatedBy` | `1 → N` | Attribution fields. |

`users.passwordHash` is the only password field in the whole design. It is
`select: false` and bcrypt-validated. No reset collection stores password material.

### `students`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `user` | `1 → 1` | Unique auth identity. |
| Out | `departments` | `department` | `N → 1` | Required. |
| Out | `batches` | `batch` | `N → 1` | Admission cohort. |
| Out | `class_sections` | `classSection` | `N → 1` | Current section. |
| Out | `uploaded_files` | `documents[]` | `1 → N` | Student-owned files. |
| In | `mentor_assignments` | `student` | `1 → N` | At most one `ACTIVE` per academic year. |
| In | `counselling_records` | `student` | `1 → N` | Mentoring sessions. |
| In | `academic_records` | `student` | `1 → N` | One per semester (unique). |
| In | `attendance_records` | `student` | `1 → N` | One per subject per day (unique). |
| In | `certificates`, `achievements` | `student` | `1 → N` | Student-owned recognition records. |
| In | `password_reset_requests`, `password_reset_history` | `student` | `1 → N` | Reset workflow. |

`registerNumber` is globally unique. `email` is unique but sparse because it is
optional. `department + year + section` is the main directory index.

### `admins`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `user` | `1 → 1` | Unique auth identity. |
| Out | `departments` | `departmentIds[]` | `1 → N` | Scope for department-level admins. |
| Out | `users` | `createdBy` | `N → 1` | Admin who provisioned this profile. |

`role` is limited to `ADMIN`, `PRINCIPAL` and `DIRECTOR`. Role checks remain in
route middleware; this schema only stores the profile.

### `faculty` (Mentor profile)

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `user` | `1 → 1` | Unique auth identity. |
| Out | `departments` | `department` | `N → 1` | Required. |
| Out | `subjects` | `subjects[]` | `N → N` | Faculty-to-subject mapping. |
| In | `departments` | `head` | `1 → 0..1` | Optional HOD link; creates a deliberate cycle. |
| In | `mentor_assignments` | `mentor` | `1 → N` | Mentoring caseload. |
| In | `counselling_records` | `mentor` | `1 → N` | Sessions conducted. |
| In | `class_sections` | `classAdvisors[]` | `N → N` | Maximum three advisors per section. |
| In | `subjects` | `assignedFaculty[]` | `N → N` | Reverse of the subject mapping. |

`MongoMentor` is an **alias of `MongoFaculty`**. There is no duplicate mentor
collection and no `MENTOR` user role; a faculty member becomes a mentor through a
dated `mentor_assignments` row.

### `departments`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `faculty` | `head` | `1 → 0..1` | Optional department head. |
| In | `users`, `students`, `faculty`, `admins`, `batches`, `subjects`, `class_sections`, `counselling_records`, `academic_records`, `mentor_assignments`, `notifications`, `password_reset_requests`, `announcements` | `department*` | `1 → N` | Central scoping dimension. |

`code` and `name` are unique. The `department ↔ faculty.head` cycle is intentional:
insert both documents first, then set `head` in a second update.

### `batches`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `departments` | `department` | `N → 1` | Owning department. |
| In | `students` | `batch` | `1 → N` | Cohort membership. |
| In | `class_sections` | `batch` | `1 → N` | Section belongs to a cohort. |
| In | `mentor_assignments` | `batch` | `1 → N` | Assignment context. |

### `subjects`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `departments` | `department`, `departments[]` | `N → 1` / `N → N` | Scope. |
| Out | `faculty` | `assignedFaculty[]` | `N → N` | Teachers. |
| Out | `users` | `createdBy`, `updatedBy` | `N → 1` | Catalog editors. |
| In | `academic_records` | `internalMarks[].subject` | `1 → N` | Embedded assessment rows. |
| In | `attendance_records` | `subject` | `1 → N` | Attendance events. |
| In | `faculty` | `subjects[]` | `N → N` | Reverse mapping. |

The same `code` may exist in disjoint scopes. Uniqueness is
`code + department + semester + academicYear`, not global `code`.
`departments[]`, `semesters[]`, `academicYears[]` and `regulations[]` are the
canonical multi-select scope; the scalar fields mirror their first elements.

### `class_sections`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `departments` | `department` | `N → 1` | Required. |
| Out | `batches` | `batch` | `N → 1` | Cohort. |
| Out | `faculty` | `classAdvisors[]` | `N → N` | 0–3 advisors. |
| Out | `users` | `createdBy` | `N → 1` | Creator. |
| In | `students` | `classSection` | `1 → N` | Current section. |
| In | `mentor_assignments` | `classSection` | `1 → N` | Assignment context. |
| In | `academic_records` | `classSection` | `1 → N` | Semester records. |
| In | `attendance_records` | `classSection` | `1 → N` | Daily attendance. |
| In | `password_reset_requests` | `classSection` | `1 → N` | Snapshot context. |

Unique on `department + academicYear + yearOfStudy + section`.

### `mentor_assignments`

This is the join/effectivity collection between students and faculty mentors.

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students` | `student` | `N → 1` | Required. |
| Out | `faculty` | `mentor` | `N → 1` | Required. |
| Out | `departments`, `class_sections`, `batches` | `department`, `classSection`, `batch` | `N → 1` | Context. |
| Out | `users` | `assignedBy` | `N → 1` | Admin/HOD who assigned. |
| In | `counselling_records` | `assignment` | `1 → N` | Optional link to the specific assignment. |
| Embedded | — | `history[]` | `embedded` | Reassignment audit inside the document. |

Only one `ACTIVE` row is allowed per `student + academicYear` (partial unique
index). Closed rows (`COMPLETED`, `TRANSFERRED`, `REASSIGNED`) form the history.

### `counselling_records`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students`, `faculty`, `mentor_assignments`, `departments`, `uploaded_files`, `users` | `student`, `mentor`, `assignment`, `department`, `attachments[]`, `createdBy` | `N → 1` / `N → N` | Session context and evidence. |
| In | — | — | — | Leaf collection; no inbound refs. |

Indexes support `student + sessionDate`, `mentor + sessionDate` and
`status + followUpDate`.

### `academic_records`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students`, `departments`, `class_sections`, `users` | `student`, `department`, `classSection`, `recordedBy` | `N → 1` | Required student. |
| Out | `subjects` | `internalMarks[].subject` | `embedded ref` | Subject-wise marks embedded in the record. |
| In | — | — | — | Leaf collection. |

Unique on `student + semesterNumber`. One record is the semester ledger; marks
are embedded rather than stored in a separate marks collection in this prepared layer.

### `attendance_records`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students`, `class_sections`, `subjects`, `users` | `student`, `classSection`, `subject`, `markedBy` | `N → 1` | One event per student/subject/day. |
| In | — | — | — | Leaf collection. |

Unique on `student + subject + attendanceDate`. The active local app currently
stores monthly attendance aggregates and Saturday-meeting attendance separately;
those shapes are mapped during migration, not changed now.

### `certificates`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students` | `student` | `N → 1` | Owner. |
| Out | `uploaded_files` | `document` | `1 → 1` | Unique sparse evidence link. |
| Out | `users` | `verifiedBy` | `N → 1` | Verifier. |
| In | — | — | — | Leaf collection. |

### `achievements`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students` | `student` | `N → 1` | Owner. |
| Out | `uploaded_files` | `evidence` | `1 → 0..1` | Optional proof file. |
| Out | `users` | `verifiedBy` | `N → 1` | Verifier. |
| In | — | — | — | Leaf collection. |

### `notifications`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `recipient` (alias `user`) | `N → 1` | Required recipient. |
| Out | `departments` | `department` | `N → 1` | Faculty→HOD notices only. |
| In | — | — | — | Leaf collection. |

`relatedEntityId` points loosely at an entity named by `relatedEntity`; it is not
a fixed `ref` because notifications can target many collections. `dedupeKey` is
unique and sparse. `expiresAt` has a TTL index.

### `password_reset_requests`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `students`, `users` | `student`, `studentUser` | `N → 1` | Student profile and account. |
| Out | `departments`, `class_sections` | `department`, `classSection` | `N → 1` | Snapshot context. |
| Out | `users` | `processedBy` | `N → 1` | Admin processor, when finished. |
| In | `password_reset_history` | `request` | `1 → N` | Append-only audit rows. |
| In | `notifications` | `relatedEntityId` | `1 → N` | Loose link from notice to request. |

Only one `PENDING` request per student is allowed (partial unique index).
No password field exists here.

### `password_reset_history`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `password_reset_requests` | `request` | `N → 1` | Required originating request. |
| Out | `students` | `student` | `N → 1` | Subject of the reset. |
| Out | `users` | `actor`, `processedBy` | `N → 1` | Requester and Admin processor. |
| In | — | — | — | Append-only leaf collection. |

`COMPLETED` and `REJECTED` rows must have `actorRole: 'ADMIN'` and a
`processedBy` value; schema hooks enforce this in addition to route RBAC.

### `announcements`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `publishedBy` | `N → 1` | Publisher. |
| Out | `departments` | `departments[]` | `1 → N` | Department targeting. |
| Out | `uploaded_files` | `attachments[]` | `1 → N` | Files or images. |
| In | `notifications` | `relatedEntityId` | `1 → N` | Loose link from notice. |

`roles[]` stores role names rather than ObjectIds; it is an audience filter, not
a relationship.

### `uploaded_files`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `uploadedBy` | `N → 1` | Uploader. |
| Out | dynamic via `refPath` | `ownerId` + `ownerModel` | `N → 1` | Owner can be Student, Faculty, Admin, Department, ClassSection, CounsellingRecord, Certificate, Achievement, Announcement or User. |
| In | `students`, `counselling_records`, `certificates`, `achievements`, `announcements` | `documents[]`, `attachments[]`, `document`, `evidence` | `1 → N` / `1 → 1` | Consumers of file metadata. |

This collection stores **metadata only**. File bytes stay in
`backend/storage/uploads/` until a separate file-storage migration is approved.
`storageProvider + storageKey` is unique.

### `audit_logs`

| Direction | Collection | Field | Cardinality | Notes |
|---|---|---|---|---|
| Out | `users` | `actor`, `targetUser` | `N → 1` | Actor and optional affected user. |
| In | — | — | — | Append-only leaf collection. |

`entity` + `entityId` is a loose reference to any collection; it is intentionally
not a fixed `ref` because the audit log covers all entities.

---

## 4. Relationship invariants to preserve during migration

1. **ID translation first.** Build a local-ID → ObjectId map before inserting any
   related document, otherwise every `ref` will be invalid.
2. **Unique auth profiles.** One `users` row may have at most one Student, Admin
   and Faculty profile each.
3. **One pending reset.** Enforce the partial unique index in addition to the
   friendly duplicate check.
4. **One active mentor per student per session.** Preserve the partial unique
   assignment index; keep old assignments as closed history rows.
5. **Scoped subjects.** Do not convert subject uniqueness to global `code`.
6. **Snapshots stay immutable.** `studentName`, `registerNumber`, `departmentName`
   and reset history values must not be refreshed from current profiles.
7. **File bytes are untouched.** Recreate `uploaded_files` metadata against the
   existing `storageKey`/URL; do not move uploads during the database backfill.
8. **RBAC stays in routes.** Schema hooks are defence in depth only; Admin-only
   reset completion still requires `authorizeExact(ROLES.ADMIN)`.
9. **Cycles need two passes.** `departments.head` and `faculty.department` must be
   linked after both sides exist.
10. **Loose refs need an entity field.** Notifications, audit logs and uploaded-file
    owners rely on a discriminator (`relatedEntity`, `entity`, `ownerModel`), not
    a single fixed `ref`.
