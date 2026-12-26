<div align="center">

# Digital Mentor–Mentee Management System

**Institutional Mentoring, Academic Monitoring & Student Support Platform**<br />
*K.S.R. College of Engineering (Autonomous), Tiruchengode*

<br />

![Status](https://img.shields.io/badge/Status-In_Development-D97706?style=for-the-badge)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-0F172A?style=for-the-badge&logo=express&logoColor=white)
![Persistence](https://img.shields.io/badge/Storage-Local_JSON-475569?style=for-the-badge)
![MongoDB](https://img.shields.io/badge/MongoDB-Disabled_(Opt--In)-64748B?style=for-the-badge&logo=mongodb&logoColor=white)

<br />

A centralized web application for managing mentor–mentee allocations, semester academic records, counselling sessions, placement readiness, certificates, documents, and institutional workflows with server-enforced role-based access control.

[Overview](#overview) · [Features](#features) · [Architecture](#system-architecture) · [Getting Started](#getting-started) · [Testing](#testing-and-builds) · [Deployment](#deployment-overview) · [Security](#security-guidelines)

</div>

---

## Overview

The **Digital Mentor–Mentee Management System** connects students, faculty mentors, heads of department, institutional leadership, and administrators in a single portal.

> **Persistence & Deployment Notice**<br />
> Local JSON file storage (`backend/data/`) and local disk uploads (`backend/storage/uploads/`) are currently **authoritative**. **MongoDB persistence is disabled** (`MONGODB_PERSISTENCE_ENABLED=false`), and live database migration has **not** been executed. Production deployment and live server verification remain pending.

---

## Features

| Area | Capabilities |
| --- | --- |
| **Student Management** | Student master directory with server-side search and pagination, permanent register numbers, profile completion workflow, and institutional identity edit requests. |
| **Mentor Allocation & Monitoring** | Mentor assignment, reassignment history, mentee rosters, faculty/mentor directory, and cross-department SNH mentoring support. |
| **Academic Tracking** | Semester 1–8 academic ledger, internal marks management, arrear statistics, one-time student remarks editing, and faculty-reviewed academic correction requests. |
| **Counselling & Meetings** | Counselling records across structured categories, Saturday mentoring schedules, meeting attendance, follow-up reminders, and mentoring evidence records. |
| **Placement Readiness** | Dynamic task configuration, student evidence submission, verification workflow, and department/year-scoped progress tracking. |
| **Certificates & Documents** | Document repository with authenticated downloads, watermark support, verification states, achievement records, and leaderboard views. |
| **Bulk Upload & Excel Exports** | Template-based `.xlsx`/`.csv` bulk import with row validation and error reports; Admin-only template-aligned Excel exports on Students Master and Faculty / Mentors; PDF dossier generation. |
| **Notifications & Password Reset** | In-app notification centre, announcements, Admin-controlled password reset requests with history, and optional Gmail SMTP delivery. |
| **Operations & Safeguards** | System-wide Maintenance Mode (HTTP `503` enforcement with Admin bypass), centralized error handling, audit logging, rate limiting, and token-version revocation. |
| **Guest Portal & Landing Page** | Public landing screen with read-only Guest exploration views isolated from confidential institutional records. |

---

## Role-Based Access

All routes and data scopes are enforced server-side via JWT authentication and RBAC middleware.

| Role | Access Scope |
| --- | --- |
| **Administrator (`ADMIN`)** | Full institutional administration, account management, system settings, maintenance mode, bulk uploads, full Excel exports, password resets, and audit logs. |
| **Director (`DIRECTOR`)** | Operational leadership scope equivalent to Administrator for institutional records and oversight (excluding Director account provisioning). |
| **Principal (`PRINCIPAL`)** | College-wide read-only dashboards, analytics, and academic/mentoring summaries. |
| **Head of Department (`HOD`)** | Department-scoped student, faculty, mentor, attendance, internal marks, and placement oversight. |
| **Faculty / Mentor (`FACULTY`)** | Assigned mentees, counselling records, Saturday meetings, follow-ups, growth plans, and document/academic reviews. |
| **Student (`STUDENT`)** | Personal profile, academic ledger, mentoring history, placement readiness submissions, certificates, documents, notifications, and password reset status. |
| **Guest (`GUEST`)** | Strictly read-only access to public, non-confidential system demonstration views. |

---

## Technology Stack

![React](https://img.shields.io/badge/React-19.0-61DAFB?style=flat-square&logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-6.4-646CFF?style=flat-square&logo=vite&logoColor=white)
![React Router](https://img.shields.io/badge/React_Router-7.18-CA4245?style=flat-square&logo=reactrouter&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.21-000000?style=flat-square&logo=express&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white)
![ExcelJS](https://img.shields.io/badge/ExcelJS-4.4-217346?style=flat-square)
![Mongoose](https://img.shields.io/badge/Mongoose-9.13_(disabled)-880000?style=flat-square)

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6, React Router 7, `lucide-react`, custom CSS design system |
| **Backend** | Node.js `>=24`, Express.js 4, TypeScript, Helmet, CORS, Multer, gzip compression |
| **Auth & Security** | JWT (`jsonwebtoken`), `bcryptjs`, role-based & department-scope middleware, rate limiting, token revocation |
| **Exports & Documents** | `exceljs`, `jspdf`, `jspdf-autotable`, `pdf-lib`, `jszip`, `sharp` |
| **Persistence** | Local JSON file store with atomic writes & single-writer lock (**active**); Mongoose schemas & offline migration tooling (**disabled / opt-in**) |
| **Optional Integrations** | Nodemailer (Gmail SMTP), Google Gemini (`@google/genai`), Google Drive OAuth 2.0 (**local development only**) |
| **Tooling** | npm workspaces, `tsx`, Node test runner (`node:test`), TypeScript compiler (`tsc`) |

---

## System Architecture

```mermaid
flowchart TD
    U["Users (Admin • Director • Principal • HOD • Faculty • Student • Guest)"]
    FE["Frontend SPA<br/>React 19 + TypeScript + Vite"]
    API["REST API (/api/*)"]
    MW["Express Middleware<br/>Helmet • CORS • Rate Limit • Maintenance • Auth / RBAC"]
    MOD["Domain Modules<br/>Students • Mentorship • Academics • Counselling • Exports • PDF"]
    JSON["Local JSON Store<br/>backend/data (Authoritative, Single-Writer)"]
    FILES["Authenticated Local Storage<br/>backend/storage/uploads"]
    OPT["Optional Services<br/>SMTP • Gemini AI • Dev-Only Google Drive"]
    MONGO["MongoDB Layer (Mongoose)<br/>DISABLED (MONGODB_PERSISTENCE_ENABLED=false)"]

    U --> FE
    FE --> API
    API --> MW
    MW --> MOD
    MOD --> JSON
    MOD --> FILES
    MOD -. optional .-> OPT
    MOD -. opt-in / disabled .-> MONGO
```

---

## Getting Started

### Prerequisites

- **Node.js 24 or later** (`"engines": { "node": ">=24" }`)
- **npm** (workspaces enabled at repository root)
- **Git**

MongoDB is **not required** for local development.

### 1. Clone the repository

```bash
git clone https://github.com/vishnu-techub/DIGITAL-MENTOR-MENTEE.git
cd DIGITAL-MENTOR-MENTEE
```

### 2. Install dependencies (npm workspaces)

Install from the **repository root** using the root `package-lock.json`:

```bash
npm ci
```

*(Use `npm install` only when intentionally updating dependencies and the root lockfile.)*

### 3. Configure local environment variables

Copy the example templates and populate local values (**placeholders only — never commit real `.env` files**):

```powershell
# Windows PowerShell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

```bash
# Linux / macOS
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

### 4. Start the development servers

From the repository root:

```bash
npm run dev
```

Or run each workspace separately in two terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

| Service | Local URL |
| --- | --- |
| Frontend (Vite) | `http://localhost:3000` |
| Backend API | `http://localhost:5050` |
| Health Check | `http://localhost:5050/api/health` |
| MongoDB Health (optional) | `http://localhost:5050/api/health/mongodb` |

---

## Environment Variables

Configure values locally via `backend/.env` and `frontend/.env`. See [backend/.env.example](backend/.env.example), [frontend/.env.example](frontend/.env.example), and [deploy/ubuntu/env.production.example](deploy/ubuntu/env.production.example) for the complete reference.

### Backend (`backend/.env`)

| Variable | Purpose | Example / Placeholder |
| --- | --- | --- |
| `PORT` | HTTP server port | `5050` |
| `NODE_ENV` | Runtime environment | `development` / `production` |
| `TRUST_PROXY` | Reverse-proxy hop count | `1` (behind Nginx) |
| `CLIENT_URL` | Allowed CORS frontend origin(s) | `https://<your-domain>` |
| `JWT_SECRET` | Strong random signing secret | `<generate-48-byte-random-secret>` |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `DATA_DIR` | Persistent JSON store path | `/srv/ksrce-mentor/data` |
| `UPLOADS_DIR` | Persistent upload storage path | `/srv/ksrce-mentor/uploads` |
| `BACKUP_LOCAL_DIR` | Local backup archive directory | `/srv/ksrce-mentor/backups` |
| `ADMIN_USERNAME` | Initial admin username | `<admin-username>` |
| `ADMIN_EMAIL` | Initial admin email | `<admin-email>` |
| `ADMIN_PASSWORD` | Initial admin password | `<strong-initial-password>` |
| `ADMIN_DEPT` | Initial admin department code | `IT` |
| `KSRCE_PDF_CHROME_PATH` | System Chromium path for PDF export | `/usr/bin/chromium` |
| `MONGODB_PERSISTENCE_ENABLED` | MongoDB persistence toggle | `false` *(keep disabled)* |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Optional Gmail SMTP settings | `smtp.gmail.com`, `587`, `false` |
| `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Optional SMTP credentials | `<gmail-address>`, `<app-password>` |
| `GEMINI_API_KEY` | Optional AI assistant API key | `<api-key>` |
| `GOOGLE_DRIVE_REDIRECT_URI` | Local-dev-only OAuth callback | `http://localhost:5050/api/google-drive/oauth/callback` |

### Frontend (`frontend/.env`)

| Variable | Purpose | Example / Placeholder |
| --- | --- | --- |
| `VITE_API_URL` | Backend origin **only** (no `/api` suffix) | `http://localhost:5050` (dev) or `https://<your-domain>` (prod) |

> Google Drive OAuth routes (`/api/google-drive/*`) are **local development only** and return HTTP `403` when `NODE_ENV=production`.

---

## Project Structure

```text
DIGITAL-MENTOR-MENTEE/
├── backend/
│   ├── docs/                  # MongoDB schema, migration & staging documentation
│   ├── scripts/               # Build support scripts
│   └── src/
│       ├── config/            # Constants, database, storage & security configuration
│       ├── database/          # Bootstrap & local-store maintenance utilities
│       ├── middleware/        # Auth, RBAC, rate limiting, compression, maintenance
│       ├── models/            # Active data models (local JSON store + hybrid wrappers)
│       ├── modules/           # REST controllers, routes & services by domain
│       ├── mongodb/           # Opt-in Mongoose models & offline migration tooling
│       ├── scripts/           # Backup, verify, restore & dry-run migration CLI
│       ├── services/          # Storage, email, PDF, backup & security services
│       ├── tests/             # Automated backend verification suites
│       └── utils/             # Shared validation, scope, CSV & export helpers
├── frontend/
│   ├── public/                # Static icons, PWA manifest & service worker
│   ├── scripts/               # Production environment build guard
│   ├── src/
│   │   ├── api/               # Typed REST client & centralized error handling
│   │   ├── components/        # Shared UI, analytics, forms, placement & modals
│   │   ├── context/           # Auth, theme, notifications, PWA & feature flags
│   │   ├── pages/             # Role dashboards, guest portal, settings & error views
│   │   ├── styles/            # Design tokens & stylesheets
│   │   └── utils/             # Formatting, avatar, search & normalization helpers
│   └── tests/                 # Frontend unit tests
├── deploy/
│   └── ubuntu/                # Nginx, PM2, systemd & production env templates
├── docs/                      # Deployment, OAuth & Phase 11 approval docs
├── .env.example
├── package.json               # Root npm workspace manifest
├── package-lock.json          # Authoritative workspace lockfile
└── render.yaml                # Render blueprint reference
```

---

## Testing and Builds

### Builds & Type Checking

```bash
# Build backend and frontend from root
npm run build

# Individual workspace checks
npm --prefix backend run build
npm --prefix frontend run build
```

For production frontend builds (validates HTTPS origin-only `VITE_API_URL`):

```bash
VITE_API_URL=https://<your-domain> npm --prefix frontend run build:production
```

### Automated Test Suites

Run scripts using the configured npm scripts:

```bash
# Root critical suite
npm run test:critical

# Frontend unit tests
npm --prefix frontend run test

# Selected backend suites
npm --prefix backend run test:admin-auth
npm --prefix backend run test:director-accounts
npm --prefix backend run test:principal
npm --prefix backend run test:password-reset
npm --prefix backend run test:bulk-upload
npm --prefix backend run test:admin-excel-export
npm --prefix backend run test:system-wide-exports
npm --prefix backend run test:runtime
npm --prefix backend run test:security-audit
npm --prefix backend run test:security-config
npm --prefix backend run test:production-config
npm --prefix backend run test:backup-restore
npm --prefix backend run test:single-writer
npm --prefix backend run test:pdf-reliability
```

Offline MongoDB readiness checks (no live database required):

```bash
npm --prefix backend run test:mongodb-staging-safety
npm --prefix backend run test:mongodb-schemas
npm --prefix backend run test:mongodb-migration
```

> Offline verification does **not** prove live MongoDB connectivity or production server readiness. Tests that exercise database writes use isolated temporary storage rather than modifying live institutional data.

---

## Data Persistence & MongoDB Status

- **Authoritative store:** Local JSON files under `DATA_DIR` (`backend/data/`) with atomic writes and a single-writer lock (`DATA_DIR/.writer.lock`).
- **Single-instance requirement:** While JSON persistence is active, run **exactly one** backend process (`exec_mode: 'fork'`, `instances: 1`). Never run cluster mode or multiple replicas against the same JSON directory.
- **MongoDB status:** **Disabled** (`MONGODB_PERSISTENCE_ENABLED=false`). Schemas, offline dry-run migration tooling, and Phase 11 review manifests exist for preparation only. Live staging/production migration requires administrator sign-off on [MONGODB_PHASE11_APPROVAL_REPORT.md](docs/MONGODB_PHASE11_APPROVAL_REPORT.md) and separate database provisioning.
- **Backups:** Local backup, verification, and restore scripts are available in `backend/package.json` (`db:backup`, `db:verify-backup`, `db:restore`). Off-server backups should be configured before production use.

---

## Deployment Overview

Deployment templates for **Ubuntu Server 24.04 LTS** are provided under `deploy/ubuntu/`:

- [Nginx Reverse Proxy Config](deploy/ubuntu/nginx-ksrce-mentor.conf) — SPA static serving, `/api/` proxy, authenticated `/uploads/` proxy (never static), TLS settings, and request-size/timeout alignment.
- [PM2 Ecosystem Config](deploy/ubuntu/ecosystem.config.cjs) — single-instance `fork` mode (`instances: 1`).
- [systemd Service Unit](deploy/ubuntu/ksrce-mentor-backend.service) — hardened single-writer service unit.
- [Production Environment Template](deploy/ubuntu/env.production.example) — required variables (placeholders only).
- [Ubuntu 24.04 Deployment Guide](docs/UBUNTU_24_04_DEPLOYMENT_GUIDE.md) — step-by-step installation and verification guide.
- [Render Blueprint](render.yaml) — alternative hosting configuration reference.

> **Not yet deployed to production:** Server provisioning, TLS certificates, persistent volume permissions, external SMTP credentials, off-server backup targets, and live host smoke tests must be completed and verified on the target environment before public access.

---

## Security Guidelines

- Store all secrets, keys, and credentials exclusively in environment variables; never commit `.env` files.
- Never commit student/faculty records (`backend/data/`), uploaded files (`backend/storage/uploads/`), backups, database files, or scratch/QA exports.
- Always generate a strong, unique `JWT_SECRET` and set an explicit HTTPS `CLIENT_URL` allowlist in production (fail-closed enforcement is built in).
- Keep backend port `5050` blocked from external public access behind Nginx/TLS, and always proxy `/uploads/*` through Express authentication.
- Enforce authorization on backend routes — never rely on frontend visibility checks alone.
- Keep **exactly one** backend instance running while local JSON persistence is active.
- Run `npm audit --omit=dev` during release checks without resorting to destructive `--force` upgrades.

---

## Documentation

| Document | Description |
| --- | --- |
| [Ubuntu 24.04 Deployment Guide](docs/UBUNTU_24_04_DEPLOYMENT_GUIDE.md) | Target server setup, Nginx, TLS, PM2/systemd & verification checklist |
| [Production Deployment Runbook](docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md) | Operational release and recovery procedures |
| [Development Workflow](docs/DEVELOPMENT_WORKFLOW.md) | Local development conventions |
| [Google Drive OAuth (Local Dev)](docs/GOOGLE_DRIVE_OAUTH_LOCAL_DEV.md) | Local-development-only OAuth setup |
| [MongoDB Structure](backend/docs/MONGODB_STRUCTURE.md) | Planned MongoDB collection structure |
| [MongoDB Relationships](backend/docs/MONGODB_RELATIONSHIPS.md) | Entity relationships and references |
| [MongoDB Migration Plan](backend/docs/MONGODB_MIGRATION_PLAN.md) | Phased migration plan |
| [MongoDB Phase 8 Mapping](backend/docs/MONGODB_PHASE8_COLLECTION_MAPPING.md) | Local collection to Mongoose schema mapping |
| [MongoDB Phase 9 Report](backend/docs/MONGODB_PHASE9_MIGRATION_REPORT.md) | Offline migration tooling & dry-run report |
| [MongoDB Phase 10 Runbook](backend/docs/MONGODB_PHASE10_STAGING_RUNBOOK.md) | Staging database integration runbook |
| [MongoDB Phase 11 Approval Report](docs/MONGODB_PHASE11_APPROVAL_REPORT.md) | Pending administrator decisions before migration |
| [MongoDB Verification Report](backend/docs/MONGODB_VERIFICATION_REPORT.md) | Offline schema/structure verification summary |

---

## Contributing

1. Branch from `main` using a descriptive feature or fix branch name.
2. Keep changes focused, preserve existing role/scope checks and local JSON persistence safety, and avoid unrelated refactoring.
3. Run the relevant builds and automated tests before opening a Pull Request:
   - `npm run build`
   - `npm --prefix frontend run test`
   - Relevant `npm --prefix backend run test:*` suites
4. Ensure no `.env` files, credentials, real institutional data, uploads, logs, or temporary artifacts appear in `git diff --cached`.
5. Open a Pull Request targeting `main` with a clear summary and verification output.

---

## License

Developed for **K.S.R. College of Engineering (Autonomous), Tiruchengode**. Proprietary — all rights reserved unless otherwise authorized.
