
## Centralized Digital Mentorâ€“Mentee Management System

[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-18.x-61dafb.svg)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-green.svg)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-Proprietary-red.svg)]()

A centralized, enterprise-grade Digital Mentorâ€“Mentee Management and Academic Counseling platform tailored for **K.S.R. College of Engineering (Autonomous), Tiruchengode**.

> ### âš ï¸ Temporary local file storage
>
> Temporary local file storage. Replace with a persistent database/storage implementation before production deployment.
>
> Local JSON/file storage remains the default and the fallback. A complete
> MongoDB/Mongoose layer under `backend/src/mongodb/` is now integrated behind an
> opt-in flag: with `MONGODB_PERSISTENCE_ENABLED=true` and a live connection,
> MongoDB is authoritative; otherwise local files serve every request. No data
> has been migrated and no upload bytes have been moved. There is no database
> server to install for normal development. The backend persists locally as:
>
> | What | Where |
> |---|---|
> | All records (JSON, one file per collection) | `backend/data/` |
> | Uploaded documents (PDFs, images) | `backend/storage/uploads/` |
>
> Both directories are created automatically on first run and are overridable
> with the `DATA_DIR` and `UPLOADS_DIR` environment variables.
>
> **What this costs you:** data survives a normal process restart, but **not** a
> redeploy, a rebuild, or a change of host. The deployed blueprint targets
> Render's free plan, which has no persistent disk: every record and uploaded
> certificate is lost on each cold start. Do not rely on the free deployment for
> data you need to keep.
>
> The model layer (`backend/src/services/localModel.ts`) is a deliberate
> Mongoose-compatible shim over the JSON store so that no controller, workflow,
> RBAC rule or API response had to be rewritten. Replacing it with a real
> database later means swapping that one layer, not the application.
>
> **MongoDB is integrated as an opt-in hybrid layer:** centralized connection
> config, 21 registered models/collections, ObjectId refs, validation, indexes
> and a database guide live in
> [`backend/docs/MONGODB_STRUCTURE.md`](backend/docs/MONGODB_STRUCTURE.md).
> When a URI is configured the server connects in the background and
> `GET /api/health/mongodb` verifies it. Set `MONGODB_PERSISTENCE_ENABLED=true`
> to make MongoDB authoritative; `MONGODB_PERSISTENCE_STRICT=true` makes Mongo
> write failures fail the request instead of falling back. Uploaded file bytes
> always stay local; only metadata is mirrored.
> The [phased plan and Phase 5 results](backend/docs/MONGODB_MIGRATION_PLAN.md)
> record the module-wise integration and test results. Also see the
> [relationship map](backend/docs/MONGODB_RELATIONSHIPS.md) and
> [verification report](backend/docs/MONGODB_VERIFICATION_REPORT.md).
> Verify offline with `npm --prefix backend run mongodb:verify`,
> `npm --prefix backend run test:phase5-hybrid` and
> `npm --prefix backend run test:phase5-announcements`.

---

## ðŸ›ï¸ System Features & Capabilities

- **Institutional Authentication & RBAC**:
  - Four distinct roles: `ADMIN`, `HOD`, `FACULTY` (Mentor), and `STUDENT` (Mentee).
  - Environment-based Admin initial account bootstrap with Bcrypt cryptographic hashing.
  - JWT session management with HTTP interceptors.

- **Dynamic Student Admission & School Directory**:
  - Searchable dropdown supporting 80+ feeder higher secondary schools with keyboard navigation and custom input option.
  - Complete 360Â° student profile management (Personal, Parents/Guardian, HSC/SSLC marks, Feeder school metadata).

- **Academic Ledger & Arrear Clearance Tracking**:
  - Semester-specific historical tracking preserving past semester records (e.g. Sem 4 arrear cleared in Sem 5 remains documented in Sem 4 history, while Sem 5 displays clearance status and current active arrears count as 0).
  - CGPA, GPA, subject credits, and active vs. historical arrear computation.

- **Mentor Assignment & Transition Engine**:
  - Bulk and individual student mentor assignments.
  - Safe mentor reassignment preserving previous mentorship meeting notes and history.

- **Counseling & Mentorship Meetings**:
  - Structured meeting logs with student concerns, mentor recommendations, and parent communication flags.
  - Monthly progress evaluations.

- **Permanent Deletion & Cascade Safety**:
  - Administrative delete option for Student records with atomic cleanup of 8 associated collections (`Student`, `User`, `AcademicRecord`, `MentorAssignment`, `Meeting`, `CounsellingRecord`, `MonthlyProgress`, `StudentDocument`).
  - Administrative delete option for Faculty members with safe termination of active mentorship assignments and release of students for reassignment.
  - Comprehensive immutable Audit Logging (`AuditLog`).

- **Official PDF Dossier Export**:
  - Automated generation of the official **KSRCE Digital Mentorâ€“Mentee Record Book** containing the college crest, student details, academic ledger, and mentor meeting logs.

---

## ðŸš€ Getting Started

### Prerequisites
- Node.js (v18 or higher)
- npm or yarn
- ~~MongoDB (Local or MongoDB Atlas)~~ â€” **not required to run the app.**
  Records are local JSON files by default. MongoDB schemas are integrated behind
  an opt-in flag; no server or connection string is needed today.

### Setup & Installation

1. **Clone the Repository**:
   ```bash
   git clone https://github.com/vishnu-techub/DIGITAL-MENTOR-MENTEE.git
   cd DIGITAL-MENTOR-MENTEE
   ```

2. **Backend Configuration**:
   ```bash
   cd backend
   npm install
   cp ../.env.example .env
   ```
   *Edit `.env` to set your JWT secret and admin password. The MongoDB variables are optional; persistence stays local unless `MONGODB_PERSISTENCE_ENABLED=true` and a live connection are configured. `backend/data/` and `backend/storage/uploads/` are created on
   first run.*

3. **Frontend Configuration**:
   ```bash
   cd ../frontend
   npm install
   ```

4. **Running Locally (live development with HMR)**:
   - From the repository root:
     ```powershell
     npm run dev
     ```
   - Or run them in two terminals:
     - Backend: `npm run dev:backend` (API on http://localhost:5050)
     - Frontend: `npm run dev:frontend` (Vite dev server on http://localhost:3000)
   - Open **http://localhost:3000** in the browser. Saved
     React/TypeScript/CSS changes update in place through Vite HMR â€” do **not**
     run `npm run build` for each change.
   - `npm run build` is only for producing the production bundle in
     `frontend/dist`. It does not update a running browser, and opening
     `dist/index.html`, `vite preview` (port 4173), the backend port 5050, or a
     deployed Render URL will not show live edits.
   - Full instructions, the service-worker cache cleanup, and API-routing
     checks are in [`docs/DEVELOPMENT_WORKFLOW.md`](docs/DEVELOPMENT_WORKFLOW.md).

---

## ðŸŽ¯ Placement Readiness Control Module API & RBAC

The Placement Readiness Control Module extends placement preparation across **First Year, Second Year, Third Year, and Final Year**, while preserving the existing Final Year Placement Monitoring (`/api/placements/*`) and Step 12 Preparation Checklist (`/api/placement-readiness/student/:id`, `/students`, `/items/:category`).

### Backend Endpoints (`/api/placement-readiness`)

| Method & Path | Allowed Roles | Behavior |
|---|---|---|
| `GET /control/meta` | `ADMIN`, `PRINCIPAL`, `HOD` | Returns academic year scopes (`ALL_YEARS`, `FIRST_YEAR`â€“`FINAL_YEAR`), role-scoped departments, categories, and capability flags. |
| `GET /control/tasks` | `ADMIN`, `PRINCIPAL`, `HOD` | Lists dynamic placement readiness tasks (default 20 seeded once; unlimited additions), completion aggregates, and KPI counts (`totalTasks`, `activeTasks`, `inactiveTasks`, `completedTasks`, `pendingTasks`). HOD views own department tasks as manageable + global `ALL` tasks read-only (`canManage: false`). |
| `POST /control/tasks` | `ADMIN`, `PRINCIPAL`, `HOD` | Creates a dynamic task with duplicate detection (`409` on overlapping normalized title + dept + year). HOD is strictly restricted to authorized department(s) (`403` otherwise). |
| `PUT /control/tasks/:taskId` | `ADMIN`, `PRINCIPAL`, `HOD` | Updates task definition (`title`, `description`, `academicYear`, `departmentScope`/`departmentId`, `category`, `isRequired`, `isActive`, `displayOrder`) without mutating historical student completion snapshots. |
| `PATCH /control/tasks/:taskId/status` | `ADMIN`, `PRINCIPAL`, `HOD` | Activates or deactivates a task (`isActive`). |
| `PATCH /control/tasks/reorder` | `ADMIN`, `PRINCIPAL`, `HOD` | Atomically updates `displayOrder` across authorized tasks. |
| `DELETE /control/tasks/:taskId` | `ADMIN`, `PRINCIPAL`, `HOD` | Soft-archives (`isArchived: true`, `isActive: false`) when historical student completion records depend on the task; deletes cleanly when unused. |
| `GET /student/:studentId/tasks` | `ADMIN`, `PRINCIPAL`, `HOD`, `FACULTY`, `STUDENT` | Resolves active tasks applicable to the student's academic year (1â€“4) & department, merges individual `PENDING`/`COMPLETED` records, calculates `progressPercent`, surfaces Final Year placement summary when applicable, and exposes preserved `historicalCompletions`. |
| `PUT /student/:studentId/tasks/:taskId` | `STUDENT` (self only) | Toggles own completion status (`PENDING` / `COMPLETED`), stamps `completedAt`, `lastUpdatedAt`, and historical task snapshots under serialized concurrency lock. Refuses cross-student, Faculty, inactive/archived, or out-of-scope tasks (`403`/`409`). |

### Storage Collections (`backend/data/`)

- `placement_readiness_tasks.json` (`PlacementReadinessTask`)
- `placement_readiness_completions.json` (`PlacementReadinessCompletion`, uniquely keyed by `studentTask