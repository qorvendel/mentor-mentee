# 🦅 DIGITAL MENTOR–MENTEE

### Empowering Students. Connecting Mentors. Transforming Education.

**A Smart Institutional Mentoring & Academic Management Platform**  
*K.S.R. College of Engineering (Autonomous), Tiruchengode*

![Project](https://img.shields.io/badge/PROJECT-DIGITAL%20MENTOR--MENTEE-14213D?style=for-the-badge)
![React + TypeScript](https://img.shields.io/badge/REACT-TYPESCRIPT-3178C6?style=for-the-badge&logo=react&logoColor=white)
![Node.js + Express](https://img.shields.io/badge/NODE.JS-EXPRESS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Development](https://img.shields.io/badge/STATUS-IN%20DEVELOPMENT-orange?style=for-the-badge)

---

> **One Platform. Every Student. Every Milestone.**
>
> A centralized digital ecosystem connecting students, mentors, faculty and administrators. Track academic progress, manage mentoring and counselling activities, and monitor student development and placement readiness.

## ✨ Explore the Platform

| 🎓 Student Management | 🤝 Mentor Management |
|---|---|
| Student profiles, personal information, academic history and progress monitoring. | Mentor allocation, reassignment, student monitoring and mentorship history. |

| 📊 Academic Intelligence | 🎯 Placement Readiness |
|---|---|
| Semester records, GPA, CGPA, subject credits and arrear tracking. | Dynamic preparation tasks, completion status and progress monitoring. |

| 📝 Counselling & Meetings | 🔔 Smart Notifications |
|---|---|
| Counselling records, meeting notes, recommendations and follow-ups. | Announcements and role-based notification workflows. |

| 🏆 Achievements & Documents | 🔐 Secure Administration |
|---|---|
| Certificates, event achievements, evidence and student documents. | Role-based access, administrator-controlled password resets and audit logs. |

## 💎 Technology Stack

![React](https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-47A248?style=flat-square&logo=mongodb&logoColor=white)

| Layer | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| Backend | Node.js, Express.js, TypeScript |
| Authentication | JWT, Bcrypt, role-based authorization |
| Data | Local JSON persistence; opt-in MongoDB/Mongoose layer |
| Engineering | npm, automated tests, TypeScript build, browser QA |

## 🏗️ System Architecture

```mermaid
flowchart TD
    U[Students • Mentors • Faculty • Admin] --> FE[React + TypeScript Frontend]
    FE --> API[REST API]
    API --> BE[Node.js + Express Backend]
    BE --> AUTH[Authentication & RBAC]
    BE --> MOD[Application Modules]
    MOD --> LOCAL[Local JSON Persistence]
    MOD -. Opt-in integration .-> MONGO[MongoDB Layer]
```

## 👥 Role-Based Workflows

The platform provides role-oriented experiences for institutional administrators, Principal, HOD, faculty/mentors and students. Available screens and operations are governed by backend authorization and user permissions.

## 🖥️ Platform Preview

Add genuine application screenshots here when ready. Replace the placeholders below with repository-relative image paths.

| Admin Dashboard | Student Dashboard |
|---|---|
| _Screenshot coming soon_ | _Screenshot coming soon_ |

| Mentor Workspace | Placement Readiness |
|---|---|
| _Screenshot coming soon_ | _Screenshot coming soon_ |

## ⚡ Quick Start

### Prerequisites

- Node.js 18 or later
- npm
- Git

MongoDB is **not required** for the default local development workflow.

### 1. Clone the repository

```bash
git clone https://github.com/vishnu-techub/DIGITAL-MENTOR-MENTEE.git
cd DIGITAL-MENTOR-MENTEE
```

### 2. Install backend dependencies

```bash
cd backend
npm install
```

Create your local environment file:

```powershell
Copy-Item ..\.env.example .env
```

Set the required local values, including a strong JWT secret and initial administrator credentials. Never commit your `.env` file.

### 3. Install frontend dependencies

```bash
cd ../frontend
npm install
```

### 4. Start the application

From the repository root:

```bash
npm run dev
```

Alternatively, use the configured service scripts in separate terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

| Service | Development URL |
|---|---|
| Frontend | http://localhost:3000 |
| Backend API | http://localhost:5050 |

## 🧪 Engineering & Verification

Latest recorded local verification for the `safe-push` development work:

| Verification | Result |
|---|---:|
| TypeScript production build | ✅ PASS |
| MongoDB structure verification | ✅ 66/66 |
| MongoDB schema tests | ✅ 6/6 |
| MongoDB migration tests | ✅ 5/5 |
| MongoDB connection tests | ✅ 8/8 |
| Phase 5 hybrid tests | ✅ 12/12 |
| MongoDB staging safety tests | ✅ 9/9 |
| Live MongoDB integration test | ⏸️ SKIPPED |

The live integration test was skipped because `MONGODB_TEST_URI` was not configured. Offline verification does not prove live database or production readiness.

## 🧭 Development Roadmap

- [x] Core mentor–mentee and student management workflows
- [x] Academic and counselling workflows
- [x] Placement readiness module
- [x] Password reset request workflow
- [x] MongoDB schemas and migration tooling
- [ ] Live MongoDB deployment and data migration
- [ ] Production-ready persistent file storage
- [ ] AI integration
- [ ] Google Drive integration
- [ ] Production hosting and deployment verification

## ⚠️ Data & Deployment Status

Local JSON persistence remains the default. MongoDB is integrated as an opt-in layer, but live database deployment and data migration have not been verified. Uploaded file bytes remain in local storage; persistent production file storage and hosting are still pending.

Do not use an ephemeral deployment for important student records or uploaded documents. Configure persistent storage and verified backups before production use.

Technical documentation:

- [MongoDB Structure](backend/docs/MONGODB_STRUCTURE.md)
- [MongoDB Migration Plan](backend/docs/MONGODB_MIGRATION_PLAN.md)
- [MongoDB Relationships](backend/docs/MONGODB_RELATIONSHIPS.md)
- [MongoDB Verification Report](backend/docs/MONGODB_VERIFICATION_REPORT.md)

## 🔒 Security

- Keep secrets and credentials in environment variables.
- Never commit `.env` files, database credentials or private student data.
- Use strong JWT secrets and secure administrator credentials.
- Enforce authorization on the backend for privileged operations.
- Configure persistent storage and reliable backups before production deployment.

## 📄 License

Developed for **K.S.R. College of Engineering (Autonomous), Tiruchengode**. Proprietary — all rights reserved unless otherwise authorized.

---

### 🦅 DIGITAL MENTOR–MENTEE

*Guiding Potential. Tracking Progress. Building Futures.*
