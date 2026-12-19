# 🦅 DIGITAL MENTOR–MENTEE

<p align="center">
  <strong>Empowering Students. Connecting Mentors. Transforming Education.</strong><br/>
  A Smart Institutional Mentoring & Academic Management Platform<br/>
  <strong>K.S.R. College of Engineering (Autonomous), Tiruchengode</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/PROJECT-DIGITAL%20MENTOR--MENTEE-14213D?style=for-the-badge" alt="Digital Mentor–Mentee"/>
  <img src="https://img.shields.io/badge/REACT-TYPESCRIPT-3178C6?style=for-the-badge&logo=react&logoColor=white" alt="React and TypeScript"/>
  <img src="https://img.shields.io/badge/NODE.JS-EXPRESS-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node and Express"/>
  <img src="https://img.shields.io/badge/STATUS-IN%20DEVELOPMENT-orange?style=for-the-badge" alt="In development"/>
</p>

---

<p align="center">
  <em>One Platform. Every Student. Every Milestone.</em>
</p>

A centralized digital ecosystem that brings students, mentors, faculty and administrators together. Track academic progress, manage mentoring and counselling activities, coordinate student development, and monitor placement readiness through one institutional platform.

## ✨ Explore the Platform

<table>
  <tr>
    <td width="50%">
      <h3>🎓 Student Management</h3>
      Student profiles, personal information, academic history and progress monitoring.
    </td>
    <td width="50%">
      <h3>🤝 Mentor Management</h3>
      Mentor allocation, reassignment, student monitoring and mentorship history.
    </td>
  </tr>
  <tr>
    <td>
      <h3>📊 Academic Intelligence</h3>
      Semester records, GPA, CGPA, subject credits and arrear tracking.
    </td>
    <td>
      <h3>🎯 Placement Readiness</h3>
      Dynamic preparation tasks, completion status and progress monitoring.
    </td>
  </tr>
  <tr>
    <td>
      <h3>📝 Counselling & Meetings</h3>
      Counselling records, meeting notes, recommendations and follow-ups.
    </td>
    <td>
      <h3>🔔 Smart Notifications</h3>
      Announcements and role-based notification workflows.
    </td>
  </tr>
  <tr>
    <td>
      <h3>🏆 Achievements & Documents</h3>
      Certificates, event achievements, evidence and student documents.
    </td>
    <td>
      <h3>🔐 Secure Administration</h3>
      Role-based access, administrator-controlled password resets and audit logs.
    </td>
  </tr>
</table>

## 💎 Technology Stack

<p align="center">
  <img src="https://skillicons.dev/icons?i=react,ts,vite,tailwind,nodejs,express,mongodb,git,github" alt="Technology stack icons"/>
</p>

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

Add genuine application screenshots below to showcase the live interface. Replace these placeholders with committed image paths when screenshots are ready.

| Admin Dashboard | Student Dashboard |
|---|---|
| _Add admin dashboard screenshot_ | _Add student dashboard screenshot_ |

| Mentor Workspace | Placement Readiness |
|---|---|
| _Add mentor workspace screenshot_ | _Add placement readiness screenshot_ |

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

Create your local environment file from the example:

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

From the repository root, run:

```bash
npm run dev
```

Or start the configured services in separate terminals:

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

Do not use an ephemeral/free deployment for important student records or uploaded documents. Configure persistent storage and verified backups before production use.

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

This project is developed for institutional use at **K.S.R. College of Engineering (Autonomous), Tiruchengode**. Proprietary — all rights reserved unless otherwise authorized.

---

<p align="center">
  <strong>🦅 DIGITAL MENTOR–MENTEE</strong><br/>
  <em>Guiding Potential. Tracking Progress. Building Futures.</em><br/><br/>
  Developed for K.S.R. College of Engineering (Autonomous)
</p>
