# Phase 8 — MongoDB Collection Mapping & Schema Readiness Architecture

**Status:** Persistence-Inactive Schema Layer Complete (Local JSON Storage Remains Authoritative)  
**Scope:** Full inventory of all **43 local models** (`backend/src/models/*.model.ts`) and **2 Mongo-only structural schemas** (`45` total MongoDB collections / Mongoose models), reconciliation of the prior 23 vs. 24 audit count, resolution of Architectural Decisions A–G, and field-by-field mapping specification.

> **Data Safety Guarantee:** `MONGODB_PERSISTENCE_ENABLED` remains disabled (`false`). No live MongoDB connection is opened during app startup unless explicitly configured for health checks, no JSON data in `backend/data/` or uploads in `backend/storage/uploads/` were modified, and no migration/backfill has been executed.

---

## 1. Verified Collection Count Reconciliation

Prior documentation (`backend/docs/MONGODB_VERIFICATION_REPORT.md` §4.1 & §9) stated "23 unmapped local collections" while listing **24 names**. Direct audit of `backend/src/models/`, `backend/src/mongodb/models/`, and `backend/data/*.json` proves the exact reconciliation:

| Metric | Count | Details |
|---|---:|---|
| Local model definitions (`backend/src/models/*.model.ts`) | **43** | Exported via `backend/src/models/index.ts`. |
| Local `.json` files currently on disk (`backend/data/*.json`) | **23** | Remaining collections create JSON files lazily on first write via `localStorage.service.ts`. |
| Existing Mongoose schemas pre-Phase 8 (`src/mongodb/models/`) | **21** | `20` core/supporting + `Mentor` alias on `MongoFaculty` = **21 unique Mongoose models**. |
| Local models already hybrid-wrapped pre-Phase 8 | **17** | 16 distinct `Mongo*` targets + **`StudentDocument`** (previously mapped partially into `MongoUploadedFile` + secondary `MongoCertificate`). |
| Local models with existing `Mongo*` schema, not yet hybrid-wrapped | **3** | `Batch` (`MongoBatch`), `Subject` (`MongoSubject`), `ClassRecord` (`MongoClassSection`). |
| Mongo-only schemas with no separate local model file | **2** | `MongoAdmin` (`User` with `role: 'ADMIN'`), `MongoAttendanceRecord` (future per-period attendance; see Decision C). |
| Completely unmapped local collections pre-Phase 8 | **23** | `43 - 17 - 3 = 23` completely unmapped models. |
| **Total Phase 8 Audit Targets** | **24** | **23 completely unmapped collections + `StudentDocument` (domain-layer separation under Decision B) = 24**. |
| **Total Mongoose Models After Phase 8** | **45** | `21 existing + 24 newly implemented = 45` unique `Mongo*` models (`46` registry keys counting `Mentor` alias). |

**Accounting Verification:** `43` local models maps cleanly onto `43` MongoDB collections (`StudentDocument` no longer collapses exclusively into `UploadedFile`; `UploadedFileMetadata` -> `MongoUploadedFile`; `ClassRecord` -> `MongoClassSection`; `MonthlyAttendance` -> `MongoMonthlyAttendanceRecord`; `Faculty` -> `MongoFaculty`), plus `2` Mongo-only schemas (`MongoAdmin`, `MongoAttendanceRecord`) = **`45` MongoDB collections**, with `0` omissions and `0` conflicting duplicates.

---

## 2. Classification Matrix (All 45 Collections / 43 Local + 2 Mongo-Only)

Classification states used:
- **MAPPED AND IMPLEMENTED** — Mongoose schema, TypeScript interface, validation, indexes, `ObjectId` references, `mongoModelMap` translation rules (where applicable), and offline schema tests exist and pass.
- **MAPPED BUT NOT IMPLEMENTED** — Documented and planned, Mongoose model pending (none left after Phase 8).
- **REQUIRES ARCHITECTURAL DECISION** — Schema choice pending (all 7 decisions resolved in §3 below; none left unresolved).
- **NOT APPLICABLE / MERGED WITH JUSTIFICATION** — Intentionally merged into a single canonical target collection or reserved as Mongo-only forward schema.

| # | Local Model | Local Collection (`backend/data/`) | JSON Rows Observed | Target Mongoose Model | Target MongoDB Collection | Pre-Phase 8 State | Phase 8 Final Classification |
|---:|---|---|---:|---|---|---|---|
| 1 | `User` | `users` | 3,033 | `MongoUser` | `users` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 2 | `Student` | `students` | 2,709 | `MongoStudent` | `students` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 3 | `Faculty` | `faculties` | 305 | `MongoFaculty` | `faculty` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 4 | `Department` | `departments` | 22 | `MongoDepartment` | `departments` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 5 | `Batch` | `batches` | 4 | `MongoBatch` | `batches` | Unwired + drift | **MAPPED AND IMPLEMENTED** (compatibility aligned) |
| 6 | `Subject` | `subjects` | 0 (lazy) | `MongoSubject` | `subjects` | Unwired | **MAPPED AND IMPLEMENTED** (aligned `years`) |
| 7 | `ClassRecord` | `class_records` | 5 | `MongoClassSection` | `class_sections` | Unwired + minor fields | **NOT APPLICABLE / MERGED WITH JUSTIFICATION** (merged 1:1 into `MongoClassSection` with backward-compatible fields) |
| 8 | `MentorAssignment` | `mentor_assignments` | 113 | `MongoMentorAssignment` | `mentor_assignments` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 9 | `CounsellingRecord` | `counselling_records` | 8 | `MongoCounsellingRecord` | `counselling_records` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 10 | `AcademicRecord` | `academic_records` | 21,672 | `MongoAcademicRecord` | `academic_records` | Hybrid | **MAPPED AND IMPLEMENTED** (existing; see Decision A) |
| 11 | `MonthlyAttendance` | `monthly_attendances` | 0 (lazy) | `MongoMonthlyAttendanceRecord` | `monthly_attendance_records` | Hybrid | **MAPPED AND IMPLEMENTED** (existing; see Decision C) |
| 12 | `Certificate` | `certificates` | 0 (lazy) | `MongoCertificate` | `certificates` | Hybrid | **MAPPED AND IMPLEMENTED** (existing; see Decision B) |
| 13 | `Achievement` | `achievements` | 1 | `MongoAchievement` | `achievements` | Hybrid | **MAPPED AND IMPLEMENTED** (enriched `documentId` & `meetingId` refs) |
| 14 | `Notification` | `notifications` | 216 | `MongoNotification` | `notifications` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 15 | `PasswordResetRequest` | `password_reset_requests` | 0 (lazy) | `MongoPasswordResetRequest` | `password_reset_requests` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 16 | `PasswordResetHistory` | `password_reset_history` | 0 (lazy) | `MongoPasswordResetHistory` | `password_reset_history` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 17 | `Announcement` | `announcements` | 0 (lazy) | `MongoAnnouncement` | `announcements` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 18 | `UploadedFileMetadata` | `uploaded_files` | 0 (lazy) | `MongoUploadedFile` | `uploaded_files` | Hybrid | **MAPPED AND IMPLEMENTED** (expanded `ownerModel` enum; see Decision B) |
| 19 | `AuditLog` | `audit_logs` | 1,840 | `MongoAuditLog` | `audit_logs` | Hybrid | **MAPPED AND IMPLEMENTED** (existing) |
| 20 | `AcademicEditRequest` | `academic_edit_requests` | 0 (lazy) | `MongoAcademicEditRequest` | `academic_edit_requests` | Unmapped (#1) | **MAPPED AND IMPLEMENTED** |
| 21 | `AcademicYearPromotion` | `academic_year_promotions` | 0 (lazy) | `MongoAcademicYearPromotion` | `academic_year_promotions` | Unmapped (#2) | **MAPPED AND IMPLEMENTED** |
| 22 | `AiConversation` | `ai_conversations` | 15 | `MongoAiConversation` | `ai_conversations` | Unmapped (#3) | **MAPPED AND IMPLEMENTED** (see Decision F) |
| 23 | `EarlyWarningFollowUp` | `early_warning_follow_ups` | 0 (lazy) | `MongoEarlyWarningFollowUp` | `early_warning_follow_ups` | Unmapped (#4) | **MAPPED AND IMPLEMENTED** |
| 24 | `InternalMark` | `internal_marks` | 0 (lazy) | `MongoInternalMark` | `internal_marks` | Unmapped (#5) | **MAPPED AND IMPLEMENTED** (see Decision A) |
| 25 | `MarkEntryPermission` | `mark_entry_permissions` | 0 (lazy) | `MongoMarkEntryPermission` | `mark_entry_permissions` | Unmapped (#6) | **MAPPED AND IMPLEMENTED** |
| 26 | `MarkUpdateRequest` | `mark_update_requests` | 0 (lazy) | `MongoMarkUpdateRequest` | `mark_update_requests` | Unmapped (#7) | **MAPPED AND IMPLEMENTED** |
| 27 | `Meeting` | `meetings` | 0 | `MongoMeeting` | `meetings` | Unmapped (#8) | **MAPPED AND IMPLEMENTED** (see Decision D) |
| 28 | `MentorActionItem` | `mentor_action_items` | 0 (lazy) | `MongoMentorActionItem` | `mentor_action_items` | Unmapped (#9) | **MAPPED AND IMPLEMENTED** |
| 29 | `MentoringEvidence` | `mentoring_evidences` | 4 | `MongoMentoringEvidence` | `mentoring_evidences` | Unmapped (#10) | **MAPPED AND IMPLEMENTED** |
| 30 | `MonthlyProgress` | `monthly_progresses` | 0 | `MongoMonthlyProgress` | `monthly_progresses` | Unmapped (#11) | **MAPPED AND IMPLEMENTED** |
| 31 | `Placement` | `placements` | 0 (lazy) | `MongoPlacement` | `placements` | Unmapped (#12) | **MAPPED AND IMPLEMENTED** |
| 32 | `PlacementPreparation` | `placement_preparations` | 0 (lazy) | `MongoPlacementPreparation` | `placement_preparations` | Unmapped (#13) | **MAPPED AND IMPLEMENTED** |
| 33 | `PlacementReadinessTask` | `placement_readiness_tasks` | 2 | `MongoPlacementReadinessTask` | `placement_readiness_tasks` | Unmapped (#14) | **MAPPED AND IMPLEMENTED** |
| 34 | `PlacementReadinessCompletion` | `placement_readiness_completions` | 1 | `MongoPlacementReadinessCompletion` | `placement_readiness_completions` | Unmapped (#15) | **MAPPED AND IMPLEMENTED** |
| 35 | `SaturdayMeeting` | `saturday_meetings` | 0 (lazy) | `MongoSaturdayMeeting` | `saturday_meetings` | Unmapped (#16) | **MAPPED AND IMPLEMENTED** (see Decision D) |
| 36 | `School` | `schools` | 83 | `MongoSchool` | `schools` | Unmapped (#17) | **MAPPED AND IMPLEMENTED** |
| 37 | `SnhMentorAssignment` | `snh_mentor_assignments` | 0 (lazy) | `MongoSnhMentorAssignment` | `snh_mentor_assignments` | Unmapped (#18) | **MAPPED AND IMPLEMENTED** |
| 38 | `StudentDocument` | `student_documents` | 9 | `MongoStudentDocument` | `student_documents` | Partial (#19) | **MAPPED AND IMPLEMENTED** (domain separation + linked file metadata; see Decision B) |
| 39 | `StudentEditRequest` | `student_edit_requests` | 0 (lazy) | `MongoStudentEditRequest` | `student_edit_requests` | Unmapped (#20) | **MAPPED AND IMPLEMENTED** |
| 40 | `StudentGoal` | `student_goals` | 0 (lazy) | `MongoStudentGoal` | `student_goals` | Unmapped (#21) | **MAPPED AND IMPLEMENTED** |
| 41 | `StudentProgress` | `student_progress` | 1 | `MongoStudentProgress` | `student_progress` | Unmapped (#22) | **MAPPED AND IMPLEMENTED** |
| 42 | `SystemSetting` | `system_settings` | 6 | `MongoSystemSetting` | `system_settings` | Unmapped (#23) | **MAPPED AND IMPLEMENTED** (see Decision G) |
| 43 | `TokenRevocation` | `token_revocations` | 21 | `MongoTokenRevocation` | `token_revocations` | Unmapped (#24) | **MAPPED AND IMPLEMENTED** (see Decision E) |
| — | *(Mongo-only role profile)* | N/A | — | `MongoAdmin` | `admins` | Mongo-only | **NOT APPLICABLE / MERGED WITH JUSTIFICATION** (Admin auth lives on `User`; optional Mongo projection) |
| — | *(Mongo-only event ledger)* | N/A | — | `MongoAttendanceRecord` | `attendance_records` | Mongo-only | **NOT APPLICABLE / MERGED WITH JUSTIFICATION** (Active app uses monthly Excel aggregates `MonthlyAttendance`; see Decision C) |

---

## 3. Critical Architectural Decisions (A–G)

### A. `InternalMark` — Standalone Collection vs. Embedded in `AcademicRecord`
- **Decision:** **Standalone collection (`internal_marks` / `MongoInternalMark`)**. Do **NOT** embed live internal marks inside `MongoAcademicRecord`.
- **Evidence & Justification:**
  1. Direct inspection of all **21,672** records in `backend/data/academic_records.json` confirms **0 records** contain an `internalMarks` field. `AcademicRecord` stores semester-level GPA summaries (`cgpa`, `sgpa`, `arrearsCount`, `arrearSubjectDetails`, `clearedSubjects`).
  2. `InternalMark` (`InternalMark.model.ts`) is an active subject-level module (`/api/marks`, `/api/internal-marks`) keyed uniquely by `{ student, semesterNumber, subjectCode }`, recording `ia1` (`0..50`), `ia2` (`0..50`), `endSem` (`0..100`) where `null`/`undefined` is distinct from `0`.
  3. Subject-level edits are independently gated by `MarkEntryPermission` (time-windowed Admin unlock) and post-expiry `MarkUpdateRequest` (mentor request -> Admin approval writing directly to `InternalMark`). Concurrent faculty updates on different subjects of the same student/semester require atomic per-subject writes (`MongoInternalMark`), whereas embedding in `AcademicRecord` would introduce document write contention and duplicate sources of truth.
  4. `MongoAcademicRecord.internalMarks` remains optional (`default: []`) only for pre-Phase-4 schema compatibility and is **never** double-written from `InternalMark`. `MongoInternalMark` includes an optional `subject` (`ObjectId` ref `MongoSubject`) alongside `subjectCode`/`subjectName` snapshots.

### B. `StudentDocument` — Uploaded File Metadata vs. Domain Document Record
- **Decision:** **Two-layer separation**: `MongoUploadedFile` (`uploaded_files`) holds physical file/storage metadata, `MongoStudentDocument` (`student_documents`) holds the full student document domain lifecycle, and `MongoCertificate` (`certificates`) continues holding unified verified certificate projections.
- **Evidence & Justification:**
  1. All 9 existing records in `backend/data/student_documents.json` are generated `student_details_form` records (`isPrimary: true`, `renderVersion`), while the controller also manages uploaded certificates (`certificate`) and general documents (`other`).
  2. Mapping `StudentDocument` solely to `MongoUploadedFile` discarded top-level queryable domain fields (`studentId`, `documentType`, `isPrimary`, `category`, `watermarkedFileUrl`, `watermarkStatus`, `watermarkText`, `watermarkAppliedAt`, `contentHash`, `renderVersion`, `verificationStatus`, `rejectionReason`, `rejectedBy`, `rejectedDate`, `uploadedAt`), and left `Achievement.documentId` (`ref: 'StudentDocument'`) and `AcademicEditRequest.supportingDocument` (`ref: 'StudentDocument'`) pointing to an unregistered model.
  3. With `MongoStudentDocument`:
     - **`MongoUploadedFile`** acts strictly as storage-provider-agnostic file metadata (`storageProvider: 'LOCAL' | 'S3' | 'CLOUDINARY'`, `storageKey`, `mimeType`, `size`, `checksum`, `isPublic: false`, `ownerModel`, `ownerId`) with zero binary bytes in MongoDB.
     - **`MongoStudentDocument`** references `uploadedFile` (`MongoUploadedFile`, optional during transition) and `studentId` (`MongoStudent`), enforcing `{ studentId: 1, isPrimary: -1, uploadedAt: -1 }` and keeping download authorization bound strictly to `/api/documents/...` RBAC checks (`isPublic: false`).
     - **`StudentDocument` hybrid adapter** writes primary to `MongoStudentDocument` (`mongoModelMap`), secondary to `MongoUploadedFile` (when `fileUrl` is set), and secondary to `MongoCertificate` (when `documentType === 'certificate'`).

### C. `MonthlyAttendance` vs. `AttendanceRecord`
- **Decision:** Persist **`MongoMonthlyAttendanceRecord` (`monthly_attendance_records`) as a separately persisted monthly aggregate collection**; retain `MongoAttendanceRecord` (`attendance_records`) strictly as a prepared future schema (no active writes).
- **Evidence & Justification:**
  1. Codebase search proves `AttendanceRecord` has **zero active controller usages**; monthly attendance is ingested exclusively from HOD Excel uploads in `monthly-attendance.service.ts` (`workingDays`, `presentDays`, `absentDays`, `attendancePercentage`, `isLowAttendance`).
  2. Without daily attendance event rows, a calculated aggregate cannot be derived dynamically. Keeping `MongoMonthlyAttendanceRecord` with its unique `{ student: 1, month: 1 }` index matches existing business behavior 1:1 while avoiding contradictory totals. If daily/session tracking (`MongoAttendanceRecord`) is ever activated in a future release, monthly ingestion must reconcile or recompute deterministically from daily events before deprecating direct monthly uploads.

### D. `SaturdayMeeting` vs. `Meeting`
- **Decision:** Keep **`MongoSaturdayMeeting` (`saturday_meetings`) as a separate cohort-session header collection** paired with per-student **`MongoMeeting` (`meetings`)** rows tagged with `meetingType` (`'INDIVIDUAL' | 'SATURDAY_COMMON'`) and optional `saturdayMeeting` (`ObjectId` ref `MongoSaturdayMeeting`).
- **Evidence & Justification:**
  1. In `meeting.controller.ts :: createSaturdayCommonMeeting`, logging a Saturday mentoring session creates/updates **1** mentor-level `SaturdayMeeting` record (holding `attendanceList[]`, `presentStudentIds[]`, `absentStudentIds[]`, `totalStudents`, `presentCount`, `absentCount`, `pointsAwardedPerPresentStudent: 2`, `totalPointsAwarded`, shared `evidence[]`) AND **N** per-student `Meeting` rows (holding individual `attendanceStatus`, `meetingStatus`, `studentFeedback`, `counsellingProvided`, `followUpRequired`, `followUpDate`).
  2. Furthermore, `Achievement.meetingId` references `'SaturdayMeeting'` (`+2` attendance points ledger), while `getSaturdaySchedule` / `latestMeetingFor` notifications query `Meeting` by `{ student }`.
  3. Merging `SaturdayMeeting` directly into `Meeting` would mix cohort-level attendance rosters with per-student records inside `meetings`, complicating `latestMeetingFor` notification queries and breaking the `Achievement.meetingId -> SaturdayMeeting` foreign key. Separating session header (`MongoSaturdayMeeting`) from per-student rows (`MongoMeeting` with `meetingType` + `saturdayMeeting` ref) preserves every existing workflow cleanly with zero source-of-truth conflict.

### E. `TokenRevocation` — Security-Focused Schema
- **Decision:** Dedicated **`MongoTokenRevocation` (`token_revocations`)** schema storing only hashed `jti` digests (`jtiHash`), `userId` (`ObjectId` ref `MongoUser`), `expiresAt` (`Date`), and `reason`, backed by a MongoDB TTL index (`expireAfterSeconds: 0`).
- **Security Controls:**
  1. Verified against all 21 live rows in `token_revocations.json`: 0 invalid `userId`s, 0 raw JWTs (`jtiHash` is 64-char SHA-256 hex generated by `session-security.service.ts :: hashTokenId`).
  2. Schema validates `jtiHash` against `/^[a-f0-9]{64}$/i` (rejecting any raw bearer JWT containing `.`), forbids any `token`, `jwt`, `bearerToken`, `rawToken`, or `secret` paths, and enforces `unique: true` on `jtiHash` to guarantee idempotent concurrent logouts.
  3. TTL index `{ expiresAt: 1 }` with `{ expireAfterSeconds: 0 }` automatically reclaims expired revocation rows in MongoDB just as `pruneExpiredRevocations()` does in local JSON mode.

### F. `AiConversation` — Ownership, Retention & Privacy
- **Decision:** **`MongoAiConversation` (`ai_conversations`)** enforces strict single-user ownership (`user` -> `MongoUser`), interactive role restrictions, bounded transcript array, transient prompt isolation, and opt-in TTL retention.
- **Privacy & Retention Controls:**
  1. Verified against `ai-assistant.controller.ts` & all 15 rows in `ai_conversations.json`: stored turns contain only `'user' | 'assistant'` messages (and schema supports optional `'system'` enum from local model). Role-scoped institutional facts (`buildSystemPrompt`) are constructed dynamically per HTTP request and **never persisted** in `AiConversation`.
  2. Schema enforces `role` enum excluding `GUEST` (`ADMIN | PRINCIPAL | DIRECTOR | HOD | FACULTY | STUDENT`), caps `messages` array length at `200` (`MAX_MESSAGES_PER_CONVERSATION`), caps `title` at `120` chars and message content at `16000` chars, indexes `{ user: 1, updatedAt: -1 }`, and includes an optional `expiresAt` field with a TTL index (`expireAfterSeconds: 0`, only expiring rows where `expiresAt` is set).

### G. `SystemSetting` — Typed Config & Secret Prevention
- **Decision:** **`MongoSystemSetting` (`system_settings`)** with normalized unique `key`, stringified `value` (preserving exact API & controller parity), explicit metadata (`valueType`, `category`, `isPublic`, `updatedBy` -> `MongoUser`), and strict secret-key rejection.
- **Evidence & Security Controls:**
  1. Inspected all 6 existing `system_settings.json` keys (`saturday_meeting_day`, `saturday_meeting_time`, `saturday_meeting_location`, `saturday_meeting_frequency`, `five_domain_mentoring_enabled`, `placement_readiness_tasks_seeded`), plus `my_growth_plan_enabled` and `ew_*` early-warning thresholds. **Zero secrets exist in `SystemSetting`**.
  2. Schema enforces lowercase/trimmed unique `key`, `valueType` enum (`'string' | 'number' | 'boolean' | 'json'`), `category` enum (`'schedule' | 'feature_flag' | 'early_warning' | 'bootstrap' | 'general'`), and a key validator that rejects secret-like names (`/password|secret|api[_-]?key|token|private[_-]?key|credential/i`) so secrets stay confined to environment/secret management (`process.env`).

---

## 4. Detailed Collection Specifications (24 Phase 8 Audit Targets + Compatibility Updates)

All Mongoose schemas below inherit `BASE_SCHEMA_OPTIONS` (`timestamps: true`, `versionKey: '__v'`) creating indexed/standard `createdAt` & `updatedAt` timestamps automatically.

### 4.1 `AcademicEditRequest` -> `MongoAcademicEditRequest` (`academic_edit_requests`)
- **Purpose:** Student requests to correct semester CGPA/SGPA pending mentor/admin review.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `registerNumber` (`String`, upper, trim, req), `studentName` (`String`, trim, req), `semesterNumber` (`Number`, `1..8`, req), `currentCgpa`/`currentSgpa`/`requestedCgpa`/`requestedSgpa` (`Number`, `0..10`, req), `reason` (`String`, trim, max `1000`, req), `supportingDocument` (`ObjectId -> MongoStudentDocument`, opt), `supportingDocumentName` (`String`, opt), `supportingDocumentUrl` (`String`, opt), `status` (`PENDING|APPROVED|REJECTED`, def `PENDING`), `approvedBy` (`ObjectId -> MongoUser`), `approvedByName`, `approvedAt` (`Date`), `rejectedBy` (`ObjectId -> MongoUser`), `rejectedByName`, `rejectedAt` (`Date`), `rejectionReason` (`String`, max `1000`).
- **Indexes:** Partial unique `{ student: 1, semesterNumber: 1 }` where `{ status: 'PENDING' }` (`uq_pending_academic_edit_per_semester`); compound `{ student: 1, semesterNumber: 1, status: 1 }`; `{ status: 1, createdAt: -1 }`.
- **Dependencies:** `modules/students/academic-edit-request.controller.ts`.

### 4.2 `AcademicYearPromotion` -> `MongoAcademicYearPromotion` (`academic_year_promotions`)
- **Purpose:** Records annual academic session promotion confirmations (`fromAcademicYear` -> `academicYear`).
- **Fields:** `academicYear` (`String`, `ACADEMIC_YEAR_PATTERN`, req, unique), `fromAcademicYear` (`String`, `ACADEMIC_YEAR_PATTERN`, req), `confirmedBy` (`ObjectId -> MongoUser`, req), `completedClassCount` (`Number`, min `0`, def `0`), `pendingSetupCount` (`Number`, min `0`, def `0`), `confirmedAt` (`Date`, req, def `Date.now`).
- **Indexes:** Unique `{ academicYear: 1 }`; `{ confirmedAt: -1 }`.
- **Dependencies:** `modules/academic-year/promotion.controller.ts`.

### 4.3 `AiConversation` -> `MongoAiConversation` (`ai_conversations`)
- **Purpose:** Persistent advisory AI chat sessions scoped strictly to one authenticated user.
- **Fields:** `user` (`ObjectId -> MongoUser`, req), `role` (`ADMIN|PRINCIPAL|DIRECTOR|HOD|FACULTY|STUDENT`, req), `title` (`String`, trim, max `120`, def `'New conversation'`), `messages` (`[{ role: 'user'|'assistant'|'system', content: String (max 16000), createdAt: Date }]`, max length `200`), `expiresAt` (`Date`, opt).
- **Indexes:** `{ user: 1, updatedAt: -1 }`; `{ role: 1, updatedAt: -1 }`; TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
- **Dependencies:** `modules/ai/ai-assistant.controller.ts`, `modules/ai/copilot.controller.ts`.

### 4.4 `EarlyWarningFollowUp` -> `MongoEarlyWarningFollowUp` (`early_warning_follow_ups`)
- **Purpose:** Tracks acknowledgement/resolution status per computed academic early-warning alert (`MARKS_DECLINE` or `ACTIVE_ARREAR`).
- **Fields:** `alertKey` (`String`, req, unique), `student` (`ObjectId -> MongoStudent`, req), `warningType` (`MARKS_DECLINE|ACTIVE_ARREAR`, req), `subjectCode` (`String`, upper, trim, def `''`), `assessmentPeriod` (`String`, trim, def `''`), `status` (`OPEN|ACKNOWLEDGED|IN_PROGRESS|RESOLVED|DISMISSED`, def `OPEN`), `note` (`String`, max `1000`, def `''`), `updatedBy` (`ObjectId -> MongoUser`, req), `updatedByName` (`String`, req).
- **Indexes:** Unique `{ alertKey: 1 }`; unique compound `{ student: 1, warningType: 1, subjectCode: 1, assessmentPeriod: 1 }`; `{ status: 1, updatedAt: -1 }`.
- **Dependencies:** `modules/early-warning/early-warning.controller.ts`.

### 4.5 `InternalMark` -> `MongoInternalMark` (`internal_marks`)
- **Purpose:** Authoritative subject-wise internal & end-semester mark row per `(student, semesterNumber, subjectCode)` (Decision A).
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `subject` (`ObjectId -> MongoSubject`, opt), `registerNumber` (`String`, upper, trim, req), `semesterNumber` (`Number`, `1..8`, req), `subjectCode` (`String`, upper, trim, req), `subjectName` (`String`, trim, max `120`, req), `ia1` (`Number`, `0..50`, opt/nullable), `ia2` (`Number`, `0..50`, opt/nullable), `endSem` (`Number`, `0..100`, opt/nullable), `updatedBy` (`ObjectId -> MongoUser`), `updatedByName` (`String`).
- **Indexes:** Unique `{ student: 1, semesterNumber: 1, subjectCode: 1 }`; `{ registerNumber: 1, semesterNumber: 1 }`; `{ subjectCode: 1, semesterNumber: 1 }`.
- **Dependencies:** `modules/internal-marks/internal-marks.controller.ts`, `modules/early-warning/`, `modules/pdf/`, `modules/ai/`.

### 4.6 `MarkEntryPermission` -> `MongoMarkEntryPermission` (`mark_entry_permissions`)
- **Purpose:** Admin-controlled singleton toggle/window governing editable mark types (`IA1`, `IA2`, `END_SEM`).
- **Fields:** `key` (`String`, req, unique, def `'mark_entry'`), `enabled` (`Boolean`, req, def `false`), `markTypes` (`[IA1|IA2|END_SEM]`, def `[]`), `durationDays` (`Number`, `1..365`, req, def `7`), `startsAt` (`Date`), `expiresAt` (`Date`), `updatedBy` (`ObjectId -> MongoUser`), `updatedByName` (`String`).
- **Indexes:** Unique `{ key: 1 }`; `{ enabled: 1, expiresAt: 1 }`.
- **Dependencies:** `modules/internal-marks/mark-entry-permission.service.ts`.

### 4.7 `MarkUpdateRequest` -> `MongoMarkUpdateRequest` (`mark_update_requests`)
- **Purpose:** Immutable audit ledger of post-window mark correction requests & Admin approvals/rejections.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `registerNumber` (`String`, upper, req), `studentName` (`String`, req), `semesterNumber` (`Number`, `1..8`, req), `subjectCode` (`String`, upper, req), `subjectName` (`String`, max `120`, req), `markType` (`IA1|IA2|END_SEM`, req), `existingMark` (`Number`, `0..100`, opt/nullable), `requestedMark` (`Number`, `0..100`, req), `reason` (`String`, max `1000`, req), `supportingNote` (`String`, max `1000`), `status` (`PENDING|APPROVED|REJECTED`, def `PENDING`), `requestedBy` (`ObjectId -> MongoUser`, req), `requestedByName` (`String`, req), `requestedByRole` (`String`), `requestedAt` (`Date`, req), `approvedBy` (`ObjectId -> MongoUser`), `approvedByName`, `approvedAt`, `resolvedMark` (`0..100`), `rejectedBy` (`ObjectId -> MongoUser`), `rejectedByName`, `rejectedAt`, `rejectionReason` (`max 1000`).
- **Indexes:** `{ student: 1, semesterNumber: 1, subjectCode: 1, markType: 1, status: 1 }`; `{ status: 1, createdAt: -1 }`; `{ requestedBy: 1, createdAt: -1 }`.
- **Dependencies:** `modules/internal-marks/internal-marks.controller.ts`.

### 4.8 `Meeting` -> `MongoMeeting` (`meetings`)
- **Purpose:** Per-student mentoring interaction log and scheduling/notification anchor (Decision D).
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `mentor` (`ObjectId -> MongoFaculty`, req), `departmentId` (`ObjectId -> MongoDepartment`, opt), `departmentCode` (`String`, upper, opt), `academicYear` (`String`, `ACADEMIC_YEAR_PATTERN`, opt), `meetingType` (`INDIVIDUAL|SATURDAY_COMMON`, def `INDIVIDUAL`), `saturdayMeeting` (`ObjectId -> MongoSaturdayMeeting`, opt), `meetingDate` (`String`, req, `YYYY-MM-DD`), `meetingTime` (`String`, def `'10:30 AM'`), `location` (`String`, def `'Faculty Cabin'`), `attendanceStatus` (`PRESENT|ABSENT|ON_DUTY`, def `PRESENT`), `meetingStatus` (`SCHEDULED|COMPLETED|PENDING|PENDING_UPDATE`, def `COMPLETED`), `challengesDiscussed`, `studentFeedback`, `counsellingProvided`, `correctiveAction`, `followUpRequired` (`Boolean`, def `false`), `followUpDate` (`String`), `mentorRemarks`, `evidence` (`[{ evidenceId, addedAt, addedBy }]`), `evidenceGroupId` (`String`).
- **Indexes:** `{ meetingDate: -1, student: 1 }`; `{ mentor: 1, meetingDate: -1 }`; `{ student: 1, meetingDate: -1 }`; `{ evidenceGroupId: 1 }`.
- **Dependencies:** `modules/meetings/meeting.controller.ts`, `modules/ai/ai-context.service.ts`.

### 4.9 `MentorActionItem` -> `MongoMentorActionItem` (`mentor_action_items`)
- **Purpose:** Dated follow-up items & counselling actions with derived overdue state (never persisted).
- **Fields:** `source` (`FOLLOW_UP|COUNSELLING_ACTION`, def `FOLLOW_UP`), `student` (`ObjectId -> MongoStudent`, req), `counsellingRecord` (`ObjectId -> MongoCounsellingRecord`, opt), `title` (`String`, max `200`, req), `description` (`String`, max `2000`, def `''`), `dueDate` (`String`, req), `status` (`OPEN|IN_PROGRESS|COMPLETED|CANCELLED`, def `OPEN`), `note` (`String`, max `1000`, def `''`), `completedAt` (`String`), `completedBy` (`ObjectId -> MongoUser`), `createdBy` (`ObjectId -> MongoUser`, req), `createdByName` (`String`, def `''`).
- **Indexes:** `{ student: 1, dueDate: 1 }`; `{ status: 1, dueDate: 1 }`; `{ source: 1, status: 1, dueDate: 1 }`.
- **Dependencies:** `modules/follow-ups/`, `modules/counselling/counselling-action.controller.ts`.

### 4.10 `MentoringEvidence` -> `MongoMentoringEvidence` (`mentoring_evidences`)
- **Purpose:** Single canonical metadata record per physical mentoring photo (<= 200 KB JPEG/PNG/WebP), device location, and EXIF/upload timestamps.
- **Fields:** `evidenceId` (`String`, req, unique), `fileUrl` (`String`, req), `fileName` (`String`), `fileSize` (`Number`, `0..204800`, req), `fileType` (`String`, def `'image/jpeg'`), `uploadedBy` (`ObjectId -> MongoFaculty`), `uploadedByName` (`String`), `context` (`INDIVIDUAL|SATURDAY_MEETING`, def `INDIVIDUAL`), `evidenceGroupId` (`String`), `meetingId` (`ObjectId -> MongoMeeting`, opt), `saturdayMeetingId` (`ObjectId -> MongoSaturdayMeeting`, opt), `uploadedFile` (`ObjectId -> MongoUploadedFile`, opt), `students` (`[String]`, deduplicated via pre-save hook), `compression`, `locationStatus`, `latitude` (`-90..90`), `longitude` (`-180..180`), `accuracyMeters` (`>= 0`), `locationCapturedAt`, `placeName`, `placeNameStatus`, `placeDetails`, `placeResolvedAt`, `captureTime`, `captureTimeSource`, `captureTimeStatus`, `uploadedAt`.
- **Indexes:** Unique `{ evidenceId: 1 }`; `{ evidenceGroupId: 1, context: 1 }`; `{ students: 1 }`; `{ uploadedBy: 1, createdAt: -1 }`.
- **Dependencies:** `modules/counselling/evidence.service.ts`, `modules/meetings/meeting.controller.ts`.

### 4.11 `MonthlyProgress` -> `MongoMonthlyProgress` (`monthly_progresses`)
- **Purpose:** Five-dimension monthly mentor ratings (Academic, Placement, EC, Innovation, Skill) per student.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `mentor` (`ObjectId -> MongoFaculty`, req), `departmentId` (`ObjectId -> MongoDepartment`), `departmentCode` (`String`, upper), `academicYear` (`String`, `ACADEMIC_YEAR_PATTERN`, req), `monthName` (`String`, req), `academicRating`/`placementRating`/`ecRating`/`innovationRating`/`skillRating` (`Number`, `1..5`, def `4`), corresponding `*Notes` (`String`, def `''`).
- **Indexes:** `{ academicYear: 1, monthName: 1 }`; `{ student: 1, academicYear: 1, monthName: 1 }`; `{ mentor: 1, academicYear: -1 }`.
- **Dependencies:** `modules/monthly-progress/progress.controller.ts`.

### 4.12 `Placement` -> `MongoPlacement` (`placements`)
- **Purpose:** Final-year student placement lifecycle record (1:1 per student).
- **Fields:** `student` (`ObjectId -> MongoStudent`, req, unique), `department` (`ObjectId -> MongoDepartment`, req), `mentor` (`ObjectId -> MongoFaculty`), `registerNumber` (`String`, upper, req), `trainingStatus`, `trainingProgress` (`0..100`), `trainingCompletionDate`, `assessmentStatus`, `companyName`, `applicationStatus`, `interviewStatus`, `selectionStatus`, `overallStatus` (`PLACEMENT_STATUSES`), `placed` (`Boolean`), `notPlaced` (`Boolean`), `placementDate`, `placedCompanyName`, `package` (`>= 0`), `salaryDetails`, `mentorRemarks`, `createdBy`/`updatedBy` (`ObjectId -> MongoUser`).
- **Indexes:** Unique `{ student: 1 }`; `{ department: 1, overallStatus: 1 }`; `{ mentor: 1, overallStatus: 1 }`; `{ placed: 1 }`.
- **Dependencies:** `modules/placements/placement.controller.ts`.

### 4.13 `PlacementPreparation` -> `MongoPlacementPreparation` (`placement_preparations`)
- **Purpose:** Legacy 9-category placement readiness checklist per student (`CERTIFICATIONS` & `ACADEMIC_ELIGIBILITY` server-derived at read time).
- **Fields:** `student` (`ObjectId -> MongoStudent`, req, unique), `department` (`ObjectId -> MongoDepartment`), `registerNumber` (`String`), `items` (`[{ category, status (NOT_RECORDED|IN_PROGRESS|COMPLETED), note (max 500), updatedBy (ObjectId -> MongoUser), updatedByName, updatedAt }]`), `createdBy` (`ObjectId -> MongoUser`).
- **Indexes:** Unique `{ student: 1 }`; `{ department: 1 }`.
- **Dependencies:** `modules/placement-readiness/placement-readiness.controller.ts`.

### 4.14 `PlacementReadinessTask` -> `MongoPlacementReadinessTask` (`placement_readiness_tasks`)
- **Purpose:** Dynamic configurable master tasks (with soft archival & evidence rules) managed by Admin, Principal, and department-scoped HOD.
- **Fields:** `title` (`String`, max `120`, req), `normalizedTitle` (`String`, lower, req), `description` (`String`, max `1000`), `academicYear` (`ALL_YEARS|FIRST_YEAR|SECOND_YEAR|THIRD_YEAR|FINAL_YEAR`, req), `targetYears` (`[Number]`, req), `departmentScope` (`ALL|DEPARTMENT`, req), `department` (`ObjectId -> MongoDepartment`), `departmentCode` (`String`, def `'ALL'`), `departmentName` (`String`, def `'All Departments'`), `category` (`String`, max `60`, req), `evidenceType` (`PDF_UPLOAD|EXTERNAL_URL|PDF_OR_URL|MULTIPLE`, req), `urlValidationRule` (`ANY_URL|LINKEDIN|GOOGLE_DRIVE|GITHUB`), `evidenceInstructions` (`String`, max `400`), `isRequired` (`Boolean`), `isActive` (`Boolean`), `displayOrder` (`Number`, min `1`), `isArchived` (`Boolean`), `archivedAt`, `archivedBy` (`ObjectId -> MongoUser`), `archivedByName`, `isSystemDefault`, `createdBy`/`updatedBy` (`ObjectId -> MongoUser`), `createdByName`/`updatedByName`.
- **Indexes:** Partial unique `{ normalizedTitle: 1, academicYear: 1, departmentScope: 1, departmentCode: 1 }` where `{ isArchived: false }`; `{ isArchived: 1, isActive: 1, displayOrder: 1 }`; `{ departmentScope: 1, department: 1 }`.
- **Dependencies:** `modules/placement-readiness/placement-readiness-control.service.ts`.

### 4.15 `PlacementReadinessCompletion` -> `MongoPlacementReadinessCompletion` (`placement_readiness_completions`)
- **Purpose:** Per-(student, task) evidence submissions, verification decisions (`NOT_SUBMITTED | PENDING_VERIFICATION | VERIFIED | REJECTED`), audit history, and master-task snapshots.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `task` (`ObjectId -> MongoPlacementReadinessTask`, req), `studentTaskKey` (`String`, req, unique), `status` (`PENDING|COMPLETED`, req), `verificationStatus` (`NOT_SUBMITTED|PENDING_VERIFICATION|VERIFIED|REJECTED`, req), `submissionStatus` (`NOT_SUBMITTED|SUBMITTED|RESUBMITTED`), `evidenceItems` (typed subdocument schema), `submissionCount`, `submittedAt`, `studentRemarks` (`max 500`), `verifiedBy`/`rejectedBy`/`updatedBy` (`ObjectId -> MongoUser`), reviewer names/roles/timestamps, `reviewerRemarks` (`max 500`), `submissionHistory` (typed audit subdocument schema), `completedAt`, `lastUpdatedAt` (`Date`, req), task & student snapshot strings.
- **Indexes:** Unique `{ studentTaskKey: 1 }`; unique compound `{ student: 1, task: 1 }`; `{ student: 1, status: 1 }`; `{ student: 1, verificationStatus: 1 }`; `{ task: 1, status: 1 }`; `{ verificationStatus: 1, submittedAt: -1 }`.
- **Dependencies:** `modules/placement-readiness/placement-readiness-control.controller.ts`.

### 4.16 `SaturdayMeeting` -> `MongoSaturdayMeeting` (`saturday_meetings`)
- **Purpose:** Batch-session header for common Saturday mentoring meetings & +2 attendance achievement point awards (Decision D).
- **Fields:** `mentor` (`ObjectId -> MongoFaculty`, req), `meetingDate` (`String`, req), `meetingTime`, `location`, `challengesDiscussed`, `correctiveAction`, `mentorRemarks`, `attendanceList` (`[{ student: ObjectId -> MongoStudent, registerNumber, studentName, attendanceStatus: PRESENT|ABSENT }]`), `presentStudentIds` (`[ObjectId -> MongoStudent]`), `absentStudentIds` (`[ObjectId -> MongoStudent]`), `totalStudents`, `presentCount`, `absentCount`, `pointsAwardedPerPresentStudent` (`def 2`), `totalPointsAwarded`, `evidence` (`[{ evidenceId, addedAt, addedBy }]`), `evidenceGroupId`.
- **Indexes:** Unique `{ mentor: 1, meetingDate: 1 }` (enforcing idempotent per-mentor-per-date session logging in `createSaturdayCommonMeeting`); `{ meetingDate: -1 }`.
- **Dependencies:** `modules/meetings/meeting.controller.ts`, `Achievement.meetingId`.

### 4.17 `School` -> `MongoSchool` (`schools`)
- **Purpose:** Master reference directory of higher-secondary/polytechnic feeder schools for student profiles.
- **Fields:** `schoolName` (`String`, req), `city` (`String`, req), `district` (`String`, req), `state` (`String`, def `'Tamil Nadu'`), `schoolType` (`String`, def `'Other'`), `schoolCode` (`String`, sparse), `pincode` (`String`), `displayName` (`String`, req), `isActive` (`Boolean`, def `true`).
- **Indexes:** Weighted text index `SchoolSearchIndex` (`schoolName: 10, displayName: 8, city: 5, district: 3`); `{ district: 1, city: 1, schoolName: 1 }`; `{ isActive: 1, schoolName: 1 }`; sparse `{ schoolCode: 1 }`.
- **Dependencies:** `modules/schools/school.controller.ts`.

### 4.18 `SnhMentorAssignment` -> `MongoSnhMentorAssignment` (`snh_mentor_assignments`)
- **Purpose:** First-year Science & Humanities (SNH) cross-department mentor assignments (strict 20-mentee ceiling enforced at service layer).
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `mentor` (`ObjectId -> MongoFaculty`, req), `studentDepartment` (`ObjectId -> MongoDepartment`, req), `mentorDepartment` (`ObjectId -> MongoDepartment`, req), `academicYear` (`String`, `ACADEMIC_YEAR_PATTERN` opt), `assignedFrom` (`Date`, req), `assignedUntil` (`Date`), `status` (`ACTIVE|COMPLETED|INACTIVE`, def `ACTIVE`), `assignedBy` (`ObjectId -> MongoUser`, req), `notes`, `changeReason` (`def 'Initial SNH Allocation'`).
- **Indexes:** Partial unique `{ student: 1 }` where `{ status: 'ACTIVE' }` (`uq_active_snh_student`); `{ student: 1, status: 1 }`; `{ mentor: 1, status: 1 }`; `{ assignedFrom: -1 }`.
- **Dependencies:** `modules/snh/snh.service.ts`.

### 4.19 `StudentDocument` -> `MongoStudentDocument` (`student_documents`)
- **Purpose:** Domain-specific student document records (`student_details_form`, `certificate`, `other`), watermarking state, render version, content duplicate hash, and verification workflow (Decision B).
- **Fields:** `studentId` (`ObjectId -> MongoStudent`, req), `uploadedFile` (`ObjectId -> MongoUploadedFile`, opt link), `departmentId` (`ObjectId -> MongoDepartment`), `departmentCode` (`String`, upper), `academicYear` (`String`, `ACADEMIC_YEAR_PATTERN`), `documentType` (`student_details_form|certificate|other`, def `certificate`), `isPrimary` (`Boolean`, def `false`), `fileName` (`String`, req), `fileUrl` (`String`, req), `uploadedBy` (`ObjectId -> MongoUser`), `title`, `category` (`req, def 'Other'`), `eventName`, `organizer`, `eventDate`, `description`, `fileType` (`def 'application/pdf'`), `fileSize` (`min 0`), `watermarkedFileUrl`, `watermarkStatus` (`applied|unsupported|failed`), `watermarkText`, `watermarkAppliedAt` (`Date`), `contentHash` (`String`), `renderVersion`, `verificationStatus` (`Pending|Approved|Editing|Submitted|Verified|Rejected`), `rejectionReason`, `rejectedBy` (`ObjectId -> MongoUser`), `rejectedDate` (`Date`), `uploadedAt` (`Date`, mapped cleanly via custom `timestamps: true` + `uploadedAt` alias/field).
- **Indexes:** `{ studentId: 1, isPrimary: -1, uploadedAt: -1 }`; `{ studentId: 1, verificationStatus: 1 }`; `{ contentHash: 1 }`; `{ departmentId: 1, academicYear: 1 }`.
- **Dependencies:** `modules/documents/document.controller.ts`, `Achievement.documentId`, `AcademicEditRequest.supportingDocument`.

### 4.20 `StudentEditRequest` -> `MongoStudentEditRequest` (`student_edit_requests`)
- **Purpose:** Student requests for identity/profile field changes (`fullName`, `registerNumber`, `department`, `batch`) requiring review.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `registerNumber` (`String`, req), `studentName` (`String`, req), `requestedFields` (`{ fullName, registerNumber, department -> MongoDepartment, departmentName, batch -> MongoBatch, batchName }`), `currentValues` (matching audit snapshot), `reason` (`String`, req), `status` (`PENDING|APPROVED|REJECTED`, def `PENDING`), `reviewedBy` (`ObjectId -> MongoUser`), `reviewerName`, `adminComments`, `reviewedAt` (`Date`).
- **Indexes:** `{ student: 1, status: 1 }`; `{ createdAt: -1 }`.
- **Dependencies:** `modules/students/student-edit-request.controller.ts`.

### 4.21 `StudentGoal` -> `MongoStudentGoal` (`student_goals`)
- **Purpose:** Five-domain long-horizon Student Growth Plan goals with server-derived urgency/progress.
- **Fields:** `student` (`ObjectId -> MongoStudent`, req), `category` (`Academic Development|Skill Development|Career Development|Personal Development|Extra-Curricular Activities`, req), `title` (`String`, max `200`, req), `description` (`String`, max `2000`), `targetDate` (`String`, req), `status` (`OPEN|IN_PROGRESS|COMPLETED|CANCELLED`, def `OPEN`), `note` (`String`, max `1000`), `completedAt` (`String`), `completedBy` (`ObjectId -> MongoUser`), `createdBy` (`ObjectId -> MongoUser`, req), `createdByName` (`String`).
- **Indexes:** `{ student: 1, targetDate: 1 }`; `{ status: 1, targetDate: 1 }`; `{ category: 1, status: 1 }`.
- **Dependencies:** `modules/growth-plans/`.

### 4.22 `StudentProgress` -> `MongoStudentProgress` (`student_progress`)
- **Purpose:** Categorized student activity & certificate submissions (`10` categories, `4` levels) with optional canonical projection to `MongoCertificate` & `MongoUploadedFile`.
- **Fields:** `studentId` (`ObjectId -> MongoStudent`, req), `registerNumber` (`String`, req), `studentName` (`String`, req), `department`, `batch`, `section`, `category` (`10` enum categories, req), `activityName` (`String`, req), `organization`, `eventName`, `date`, `level` (`College|State|National|International`), `description`, `certificateUrl`, `fileName`, `fileSize`, `fileType`, `uploadedFile` (`ObjectId -> MongoUploadedFile`, opt), `status` (`Pending|Approved|Editing|Submitted|Verified|Rejected`), `rejectionReason`, `reviewedBy` (`ObjectId -> MongoFaculty`), `reviewerName`, `reviewedAt` (`Date`).
- **Indexes:** `{ studentId: 1, category: 1 }`; `{ registerNumber: 1, category: 1 }`; `{ studentId: 1, createdAt: -1 }`.
- **Dependencies:** `modules/student-progress/student-progress.controller.ts`.

### 4.23 `SystemSetting` -> `MongoSystemSetting` (`system_settings`)
- **Purpose:** Institutional non-secret configuration switches, schedules, and alert thresholds (Decision G).
- **Fields:** `key` (`String`, req, unique, trim, validator rejects secret-like names), `value` (`String`, req), `valueType` (`string|number|boolean|json`, def `'string'`), `category` (`schedule|feature_flag|early_warning|bootstrap|general`, def `'general'`), `isPublic` (`Boolean`, def `false`), `description` (`String`), `updatedBy` (`ObjectId -> MongoUser`).
- **Indexes:** Unique `{ key: 1 }`; `{ category: 1 }`.
- **Dependencies:** `modules/admin/admin.controller.ts`, `modules/early-warning/`, `modules/meetings/`, `utils/five-domain-feature.util.ts`.

### 4.24 `TokenRevocation` -> `MongoTokenRevocation` (`token_revocations`)
- **Purpose:** Hashed per-session JWT `jti` revocation denylist with automatic expiry cleanup (Decision E).
- **Fields:** `jtiHash` (`String`, req, unique, lowercase, 64-hex SHA-256 regex `/^[a-f0-9]{64}$/i`), `userId` (`ObjectId -> MongoUser`, req), `expiresAt` (`Date`, req), `reason` (`String`). Explicitly excludes raw JWT/bearer token storage.
- **Indexes:** Unique `{ jtiHash: 1 }`; `{ userId: 1, expiresAt: -1 }`; TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`).
- **Dependencies:** `services/session-security.service.ts`.

---

## 5. Compatibility Updates to Existing Pre-Phase-8 Schemas

1. **`MongoBatch` (`batches`):** Added optional backward-compatible fields `name` (`String`), `startYear` (`Number`), `endYear` (`Number`) and a `pre('validate')` normalizer that derives `code`, `label`, `admissionYear`, `graduationYear`, and `courseDuration` from `name`/`startYear`/`endYear` (and vice versa), making both seed-format and active `Batch.model.ts` (`batches.json`) rows valid.
2. **`MongoClassSection` (`class_sections`):** Added optional fields matching `ClassRecord.model.ts` (`classAdvisor` ref `MongoFaculty`, `classAdvisorName`, `batchName`, `createdByName`) so `ClassRecord` (`class_records.json`) maps 1:1 with zero data loss.
3. **`MongoSubject` (`subjects`):** Added `years: [Number]` matching `Subject.model.ts` study-year arrays.
4. **`MongoAchievement` (`achievements`):** Added optional foreign keys `documentId` (`ref: MongoStudentDocument`), `meetingId` (`ref: MongoSaturdayMeeting`), `department` (`ref: MongoDepartment`) matching `Achievement.model.ts`.
5. **`MongoUploadedFile` (`uploaded_files`):** Expanded `ownerModel` enum to allow `MongoStudentDocument`, `MongoMentoringEvidence`, `MongoPlacementReadinessCompletion`, `MongoStudentProgress`, `MongoAcademicEditRequest` alongside existing owner models.

---

## 6. Relationship & Reference Diagram (Full Phase 8 Domain Extension)

```mermaid
erDiagram
    USER ||--o{ TOKEN_REVOCATION : "userId (TTL)"
    USER ||--o{ AI_CONVERSATION : user
    USER ||--o{ SYSTEM_SETTING : updatedBy
    USER ||--o| MARK_ENTRY_PERMISSION : updatedBy
    USER ||--o{ ACADEMIC_YEAR_PROMOTION : confirmedBy

    STUDENT ||--o{ INTERNAL_MARK : student
    SUBJECT ||--o{ INTERNAL_MARK : "subject (opt)"
    STUDENT ||--o{ MARK_UPDATE_REQUEST : student
    USER ||--o{ MARK_UPDATE_REQUEST : "requestedBy / approvedBy / rejectedBy"

    STUDENT ||--o{ ACADEMIC_EDIT_REQUEST : student
    STUDENT_DOCUMENT ||--o{ ACADEMIC_EDIT_REQUEST : supportingDocument
    STUDENT ||--o{ STUDENT_EDIT_REQUEST : student

    STUDENT ||--o{ STUDENT_DOCUMENT : studentId
    UPLOADED_FILE ||--o| STUDENT_DOCUMENT : uploadedFile
    STUDENT_DOCUMENT ||--o{ ACHIEVEMENT : documentId

    STUDENT ||--o{ STUDENT_PROGRESS : studentId
    UPLOADED_FILE ||--o| STUDENT_PROGRESS : uploadedFile

    FACULTY ||--o{ SATURDAY_MEETING : mentor
    STUDENT ||--o{ SATURDAY_MEETING : "attendanceList / presentStudentIds"
    SATURDAY_MEETING ||--o{ MEETING : "saturdayMeeting (SATURDAY_COMMON)"
    SATURDAY_MEETING ||--o{ ACHIEVEMENT : meetingId
    STUDENT ||--o{ MEETING : student
    FACULTY ||--o{ MEETING : mentor

    FACULTY ||--o{ MENTORING_EVIDENCE : uploadedBy
    MEETING ||--o{ MENTORING_EVIDENCE : meetingId
    SATURDAY_MEETING ||--o{ MENTORING_EVIDENCE : saturdayMeetingId

    STUDENT ||--o{ MENTOR_ACTION_ITEM : student
    COUNSELLING_RECORD ||--o{ MENTOR_ACTION_ITEM : counsellingRecord
    STUDENT ||--o{ STUDENT_GOAL : student
    STUDENT ||--o{ EARLY_WARNING_FOLLOW_UP : student
    STUDENT ||--o{ MONTHLY_PROGRESS : student
    FACULTY ||--o{ MONTHLY_PROGRESS : mentor

    STUDENT ||--o| PLACEMENT : student
    STUDENT ||--o| PLACEMENT_PREPARATION : student
    DEPARTMENT ||--o{ PLACEMENT_READINESS_TASK : department
    PLACEMENT_READINESS_TASK ||--o{ PLACEMENT_READINESS_COMPLETION : task
    STUDENT ||--o{ PLACEMENT_READINESS_COMPLETION : student

    STUDENT ||--o{ SNH_MENTOR_ASSIGNMENT : student
    FACULTY ||--o{ SNH_MENTOR_ASSIGNMENT : mentor
```

---

## 7. Migration & Cutover Readiness Summary

- **Schema Parity:** **100%** (`43/43` local collections + `2` forward-looking Mongo-only schemas mapped).
- **Foreign-Key Integrity:** Every `ref` and `refPath` across all 45 Mongoose models resolves to a registered `Mongo*` model (`mongodb/verify-structure.ts`).
- **Adapter Readiness:** `mongoModelMap.ts` provides bidirectional `toMongo` / `toLocal` rules for all mapped models without changing REST API JSON response shapes (`string` hex IDs preserved).
- **Next Gate Before Any Data Cutover (Out of Scope for Phase 8):** Explicit cutover approval, staging dry-run ETL/backfill script importing the 23 active `.json` files in dependency order with deterministic local-ID -> `ObjectId` mapping, index creation in staging, and parity verification before toggling `MONGODB_PERSISTENCE_ENABLED=true`.
