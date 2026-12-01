# Platform UI/UX Redesign — Route, Role and Surface Checklist

Status legend: `DONE` = reviewed and UI addressed · `DONE (shared)` = reviewed and addressed by the canonical shared presentation layer · `AUDITED` = inspected, redesign pending · `GATED` = feature/permission gated, preserve existing behavior · `UNVERIFIED` = needs runtime confirmation · `BLOCKED` = would require behavior/permissions change (do not alter).

Scope: UI-only. No backend, schemas, storage, auth, authorization, permissions, scoping, data, business rules, analytics calculations, exports, or workflows are changed.

## Roles confirmed in frontend code

| Frontend role | Status | Notes |
|---|---|---|
| `ADMIN` | Implemented | Includes Admin-only dashboard, students, faculty, HOD management, settings, audit, exports. |
| `PRINCIPAL` | Implemented | Read-only institutional portal. |
| `HOD` | Implemented | Department-scoped portal. |
| `FACULTY` | Implemented | UI label “Faculty Mentor”; mentor workflows live here. |
| `STUDENT` | Implemented | Profile-completion wizard gates the shell. |
| `MENTOR` | Not in frontend role union | No frontend guard; would hit `AccessDeniedState`. Presentation rules are token-based so this fallback remains themed. |
| `SUPER_ADMIN` | Not in frontend role union | No frontend guard; would hit `AccessDeniedState`. Presentation rules are token-based so this fallback remains themed. |

## URL routes

| Route / gate | Rendered surface | Access | Status |
|---|---|---|---|
| Boot `isLoading` gate | Full-screen boot state | All | DONE (shared) |
| Unauthenticated `/`, `/login` | `LoginPage` | Public | DONE (shared) |
| Unauthenticated `/session-expired`, `/401` | `SessionExpiredState` | Public | DONE |
| Unauthenticated `/403` | `AccessDeniedState` | Public | DONE |
| Unauthenticated `/500`, `/network-error` | Server/network error states | Public | DONE |
| Unauthenticated `*` | `NotFoundPage` | Public | DONE (shared) |
| `mustChangePassword` gate | `ChangePasswordPage` | Authenticated, forced | DONE (shared) |
| Incomplete-student gate | `CompleteProfileWizard` | `STUDENT` only, forced | DONE (shared) |
| `/`, `/dashboard` | `MainDashboardLayout` + role dashboard | All implemented roles | DONE (shared) |
| `/students/:id` | `StudentRouteView` → `StudentDetailsView` → `MentorStudentProfileView` | Any authenticated role; backend enforces access | DONE (shared) |
| `/mentor/:id` | `MentorViewWrapper` | Any authenticated role; backend enforces access | DONE (shared) |
| `/about` | `AboutUsPage` | Any authenticated role | DONE (shared) |
| `/profile-settings`, `/settings` | `ProfileSettingsPage` (`?tab=`) | Any authenticated role | DONE (shared) |
| `/admin/*` | `AdminDashboard` | `ADMIN` only; subpath ignored | DONE (shared) |
| `/principal/*` | `PrincipalDashboard` | `PRINCIPAL` only; subpath ignored | DONE (shared) |
| `/hod/*` | `HodDashboard` | `HOD` only; subpath ignored | DONE (shared) |
| `/faculty/*` | `FacultyDashboard` | `FACULTY` only; subpath ignored | DONE (shared) |
| `/student/*` | `StudentDashboard` | `STUDENT` only; subpath ignored | DONE (shared) |
| Authenticated `/session-expired`, `/401`, `/access-denied`, `/403`, `/server-error`, `/500`, `/network-error`, `*` | Error/not-found pages in shell | Authenticated | DONE |
| Global overlay | `PwaInstallBanner`, `AiAssistant` | Varies | DONE |

Routing, guards, `currentTab` normalization, feature-flag behavior, wildcard semantics, hidden-but-handled tabs, and subpath handling were deliberately left unchanged.

## Admin surfaces

| Tab / surface | Component | Status |
|---|---|---|
| `overview` | `AdminDashboard` inline overview/stat cards | DONE (shared) |
| `students` | Inline Student Master directory | DONE |
| `faculty` | Inline faculty/mentors directory | DONE (shared) |
| `hod-management` | `AdminHodManagement` | DONE (shared) |
| `identity-requests` | Inline identity correction queue | DONE (shared) |
| `assignment` | Inline mentor assignment | DONE (shared) |
| `reassignment` | Inline mentor reassignment | DONE (shared) |
| `snh-management` | `SnhDashboard role="ADMIN"` | DONE (shared) |
| `internal-marks` | `AdminInternalMarks` | DONE (shared) |
| `subjects` | `AdminSubjectManagement` | DONE (shared) |
| `bulk-upload` | `AdminBulkUpload` | DONE (shared) |
| `departments`, `schools` | Inline directories / `AdminSchoolManagement` | DONE (shared) |
| `mentoring-*` | `AdminMentoringDashboard` → `InstitutionAnalytics` | DONE |
| `reports`, `pdf-downloads` | Inline reports, `ExportCentre` | DONE (shared) |
| `notifications` | `NotificationCentre` | DONE (shared) |
| `audit-trail` | Inline audit log | DONE (shared) |
| `saturday-settings` | Inline system settings | DONE (shared) |
| Documents / selected student | `AdminStudentDocuments` | DONE (shared) |
| Hidden-but-handled `follow-ups`, `growth-plans`, `placement-readiness`, `certificates`, `counselling`, `meetings`, `monthly-progress` | Shared centers / inline panels | DONE (shared) — reachability preserved exactly |

## Principal surfaces

| Tab / surface | Component | Status |
|---|---|---|
| `mentoring-dashboard` | Executive overview | DONE (shared) |
| `mentoring-hods`, `mentoring-departments`, `mentoring-comparison` | Coverage/detail tables and cards | DONE (shared) |
| `mentoring-analytics` | `InstitutionAnalytics`, read-only | DONE |
| `mentoring-early-warning` | `EarlyWarningDashboard` | DONE (shared) |
| `mentoring-reports` | Institutional reports | DONE (shared) |
| `snh-overview` | `SnhDashboard role="PRINCIPAL"` | DONE (shared) |
| `notifications` | `NotificationCentre` | DONE (shared) |
| `mentoring-leaderboard` | `LeaderboardView` | DONE (shared) |
| `internal-marks` | `PrincipalInternalMarksView` | DONE (shared) — existing App normalization conflict left intact |

## HOD surfaces

| Tab / surface | Component | Status |
|---|---|---|
| `overview` | `HodDashboard` inline overview | DONE (shared) |
| `students`, `faculty` | Inline department directories | DONE (shared) |
| `class-management` | `HodClassManagement` + class panels/modals | DONE (shared) |
| `subjects` | `AdminSubjectManagement` | DONE (shared) |
| `reassignment` | Inline mentor reassignment | DONE (shared) |
| `snh-overview`, `early-warning`, `analytics`, `placement`, `placement-readiness`, `certificates` | Shared role-scoped centers | DONE / DONE (shared) |
| `meetings`, `reports`, `notifications`, `leaderboard` | Inline HOD panels | DONE (shared) |
| `follow-ups`, `growth-plans` | Shared centers | GATED/DONE (shared) |
| `ai-copilot` | `MentorCopilot` | DONE (shared) |
| Faculty detail modal tabs | `FacultyDetailView` | DONE (shared) |

## Faculty / Mentor surfaces

| Tab / surface | Component | Status |
|---|---|---|
| `overview`, `mentees`, `meetings` | `FacultyDashboard` inline panels | DONE (shared) |
| `counselling` | Five-domain counseling panel | GATED/DONE (shared) |
| `documents`, `progress`, `reports`, `ai-advisor`, `notifications` | Inline faculty panels | DONE (shared) |
| `follow-ups`, `growth-plans`, `placement-readiness`, `certificates`, `early-warning`, `leaderboard`, `ai-copilot` | Shared centers | GATED where applicable; DONE (shared) |
| Selected student | `MentorStudentProfileView` dossier | DONE (shared) |
| Dossier tabs `overview`, `personal`, `academic`, `parent`, `mentor`, `counselling`, `progress`, `documents`, `meeting`, `placement`, `timeline`, `skills` | `MentorStudentProfileView` | DONE (shared) |
| Bulk assignment | `BulkAssignMentees`, `MentorPlacementPanel` | DONE (shared) |

## Student surfaces

| Tab / surface | Component | Status |
|---|---|---|
| `overview`, `profile`, `academics`, `meetings`, `mentoring-history`, `pdf` | `StudentDashboard` inline panels | DONE (shared) |
| `internal-marks`, `early-warning`, `my-progress`, `growth-plans`, `placement-readiness`, `certificates`, `ai-copilot`, `leaderboard`, `documents`, `exports`, `notifications` | Shared role-scoped centers | GATED where applicable; DONE (shared) |
| `timeline` | `GrowthTimelinePanel` | DONE (shared) |
| Clear-arrear, academic correction, identity edit modals | Inline student modals | DONE (shared) |
| Mandatory profile wizard steps 1–4 | `CompleteProfileWizard` | DONE (shared) |
| `counselling` | Five-domain panel is not exposed by the rendered Student navigation under the default feature flag; shared presentation rules cover it if the existing flag is enabled | GATED/DONE (shared) — no behavior added |

## Shared surfaces and changes

| Component | Purpose | Status |
|---|---|---|
| `styles/PlatformDesignSystem.css` | Canonical UI-only cohesion layer: shell, nav, cards, forms, tables, badges, dialogs, toasts, empty/loading/error states, role accents, responsive rules | DONE |
| `App.tsx` | Adds `platform-app` + `data-role` presentation hooks to both shell variants | DONE |
| `main.tsx` | Loads shared layer after canonical `index.css` | DONE |
| `Modal` | Focus trap, focus restoration, `onClose` ref stabilization; API unchanged | DONE |
| `EmptyState` | Semantic markup and tokenized icon/title/body via `empty-state__*` | DONE |
| `Navbar` | Accurate `aria-haspopup` for notifications (`dialog`) and account menu (`menu`) | DONE |
| `Sidebar` | Role-aware active states, touch targets, focus rings via shared layer | DONE |
| `PwaInstallBanner` | Larger close target, explicit button type, tokenized surfaces/icons | DONE |
| `OfflineBanner` | Tokenized danger surface and toast-level stacking | DONE |
| `ErrorStateLayout` + error pages | Explicit button types and semantic tone tokens instead of raw hex icon colors | DONE |
| `BulkDeleteModal` | Semantic danger tone token | DONE |
| `ToastContext`, `NotificationContext`, `ThemeContext`, `FeatureFlagsContext` | Unchanged behavior; shared token/layer styling | DONE |
| `ExportDropdown`, `ScopeFilterBar`, `SearchableSchoolDropdown` | Filters/export controls | DONE (shared) |
| `BulkActionBar`, `SelectionCheckbox`, `useRowSelection` | Selection/bulk actions | DONE (shared) |
| `NotificationCentre`, `ExportCentre`, `CertificateCenter`, `LeaderboardView`, `FollowUpCenter`, `GrowthPlanCenter`, `EarlyWarningDashboard`, `StudentDocumentsManager`, `SnhDashboard` | Shared modules | DONE (shared) |
| `AiAssistant`, `MentorCopilot` | AI surfaces | DONE (shared) |
| `InstitutionAnalytics` + CSS | Analytics presentation | DONE |
| `AdminStudentsManagement.css` | Students presentation | DONE |
| Auth/wizard/detail route roots | `platform-app detail-route-shell` presentation hooks | DONE |

## Verification gates

- `npx tsc --noEmit` from canonical frontend: **passed**.
- `npm run build` from canonical frontend: **passed** (1,729 modules).
- `git diff --check`: **passed** (line-ending warnings only).
- Frontend tree parity by SHA-256: **passed** — `MISSING=0`, `EXTRA=0`, `MISMATCHES=0`.
- `npx tsx backend/src/tests/frontend-route-contract.test.ts`: **pre-existing baseline failure** — two unchanged client calls (`GET /students/${studentId}/attendance/monthly`, `GET /hod/class-management/attendance?...`) have no matching backend route in `HEAD`. No backend or client contract changes were made.
- Serial backend role/scope regression suites: **14/14 passed** (`test:critical` separately, then principal, auth, HOD, record scope, state machine, export scope contract, bulk actions, bulk assignment, export, analytics, admin, notification centre, system notifications).
- Responsive/runtime checks with headless Chrome at 1440, 1024, 768, 390, 320 px plus in-page tab traversal at 390 px: **passed** against an isolated seeded backend — 101 checks, 0 page overflow failures, 0 missing shells, 0 error-boundary states, 0 runtime errors, 0 drawer failures, 0 direct/public route overflow. Three student API failures and one console message remain from the pre-existing route-contract/permission baseline; no UI regression.

## Safety notes

- Canonical tree for Git and backend route-contract test: `A:\New folder\mini projects\New folder`.
- Mirror explicitly changed frontend files to `A:\mini projects\New folder`; do not bulk-mirror `node_modules`, `dist`, or `.env`.
- Preserve existing uncommitted Analytics and Students Management changes.
- Never modify live JSON data, environment files, credentials, backend modules, or API contracts.
- Do not stage, commit, or push without explicit approval.
