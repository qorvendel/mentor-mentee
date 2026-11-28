/**
 * PLACEMENT READINESS UI POLISH — layout-stress seed (NOT part of the product).
 * ---------------------------------------------------------------------------
 * Runs AFTER `analytics-ui-seed.ts` + `ui-audit-extra-seed.ts` against the SAME
 * scratch store, and adds ONLY what a layout audit of the Placement Readiness
 * surface needs from the real model layer:
 *
 *   - checklist documents for a mentee assigned to `mentor.analytics`, with a
 *     deliberately LONG note and a COMPLETED / IN_PROGRESS / NOT_RECORDED mix,
 *     so the summary tiles, the fixed "Status"/"Note" value rows and the
 *     long-heading-vs-badge behaviour are exercised with real stored data;
 *   - a verified certificate + a verified achievement for that mentee, so the
 *     derived "Verified Certifications" card renders its real counts.
 *
 * Contract (same as the other scratch seeds): DATA_DIR / UPLOADS_DIR must be
 * set and must NEVER point at the live `backend/data` store. This script never
 * touches real records.
 *
 * Run (the harness does this for you):
 *   DATA_DIR=... UPLOADS_DIR=... npx tsx src/tests/placement-readiness-ui-seed.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/database.js';
import {
  Achievement,
  Faculty,
  MentorAssignment,
  PlacementPreparation,
  Student,
  User,
} from '../models/index.js';

if (!process.env.DATA_DIR || !process.env.UPLOADS_DIR) {
  throw new Error('DATA_DIR and UPLOADS_DIR must be set before seeding (use the UI harness).');
}
if (/[\\/]backend[\\/]data([\\/]|$)/i.test(process.env.DATA_DIR)) {
  throw new Error(`Refusing to seed the live store at ${process.env.DATA_DIR}`);
}

const SCRATCH_ROOT = path.dirname(String(process.env.DATA_DIR));

async function main() {
  await connectDB();

  const mentorUser: any = await User.findOne({ username: 'mentor.analytics' });
  if (!mentorUser) throw new Error('Base fixture user mentor.analytics not found.');
  const mentor: any = await Faculty.findOne({ user: mentorUser._id });
  if (!mentor) throw new Error('Base fixture Faculty for mentor.analytics not found.');

  // The LONG-name mentee created by ui-audit-extra-seed.ts is the best target:
  // its name already stresses every card title, and it is assigned to this
  // mentor so the mentor's own overview drill-in reaches it.
  const extraIds = path.join(SCRATCH_ROOT, 'ids-extra.json');
  let targetReg = '731523302001';
  if (fs.existsSync(extraIds)) {
    const ids = JSON.parse(fs.readFileSync(extraIds, 'utf8'));
    if (ids.longStudentReg) targetReg = ids.longStudentReg;
  }

  const student: any = await Student.findOne({ registerNumber: targetReg });
  if (!student) throw new Error(`Target student ${targetReg} not found.`);

  const assignment: any = await MentorAssignment.findOne({
    student: student._id,
    status: 'ACTIVE',
  });
  if (!assignment) {
    const admin: any = await User.findOne({ role: 'ADMIN' });
    await MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: student.department,
      status: 'ACTIVE',
      assignedBy: admin?._id ?? mentorUser._id,
    } as any);
  }

  // ---- A realistic status mix, with one deliberately long note ------------
  const LONG_NOTE =
    'Draft reviewed by the career cell on 12 Oct and again after the mock ' +
    'interview panel; the placement coordinator asked for the project section ' +
    'to cite measured outcomes rather than feature lists before the next drive.';

  const items: Array<{ category: string; status: string; note: string }> = [
    { category: 'RESUME', status: 'COMPLETED', note: LONG_NOTE },
    { category: 'TECHNICAL_SKILLS', status: 'IN_PROGRESS', note: 'DSA revision in progress.' },
    { category: 'APTITUDE', status: 'COMPLETED', note: 'Two full-length timed papers cleared.' },
    { category: 'COMMUNICATION', status: 'IN_PROGRESS', note: '' },
    { category: 'PROJECTS', status: 'NOT_RECORDED', note: '' },
    { category: 'MOCK_INTERVIEWS', status: 'IN_PROGRESS', note: 'HR round done; technical pending.' },
    { category: 'CAREER_GOALS', status: 'COMPLETED', note: 'Target: backend engineer roles.' },
  ];

  let prep: any = await PlacementPreparation.findOne({ student: student._id });
  if (!prep) {
    prep = await PlacementPreparation.create({
      student: student._id,
      department: student.department,
      registerNumber: student.registerNumber,
      items: [],
    } as any);
  }
  for (const it of items) {
    const existing = (prep.items || []).find((x: any) => x.category === it.category);
    if (existing) continue;
    prep.items.push({
      category: it.category,
      status: it.status,
      note: it.note,
      updatedBy: mentorUser._id,
      updatedByName: mentorUser.fullName || 'Mentor',
      updatedAt: new Date().toISOString(),
    });
  }
  await prep.save();

  // ---- Real verified records so the derived certification card is populated -
  const existingAch: any = await Achievement.findOne({ student: student._id, verified: true });
  if (!existingAch) {
    await Achievement.create({
      student: student._id,
      department: student.department,
      registerNumber: student.registerNumber,
      title: 'NPTEL Programming in Java — Elite + Silver',
      category: 'Certification',
      eventName: 'NPTEL Online Certification',
      eventDate: new Date(Date.now() - 86400000 * 40).toISOString().slice(0, 10),
      verified: true,
      verificationStatus: 'Approved',
      verifiedAt: new Date(),
      points: 5,
      pointsAwarded: 5,
    } as any);
  }

  // ---- A dedicated STUDENT-role login for the same document ---------------
  // The student's OWN checklist must be this populated, real document, so the
  // shared account is renamed once (idempotently) and its password reset to the
  // audited value. This is a SCRATCH-ONLY fixture account.
  const mu: any = await User.findById(student.user);
  if (mu && mu.username !== 'student.readiness') {
    mu.username = 'student.readiness';
    mu.passwordHash = bcrypt.hashSync('Mentor@123', 10);
    mu.mustChangePassword = false;
    mu.isActive = true;
    await mu.save();
  }

  const ids = {
    readinessStudent: String(student._id),
    readinessReg: student.registerNumber,
    readinessName: student.fullName,
    readinessMentor: mentorUser.username,
    readinessMentorName: mentorUser.fullName || 'Mentor',
    readinessStudentLogin: 'student.readiness',
  };
  fs.writeFileSync(path.join(SCRATCH_ROOT, 'ids-readiness.json'), JSON.stringify(ids, null, 2));

  console.log('READINESS SEEDED');
  console.log(`IDS_READINESS ${JSON.stringify(ids)}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('READINESS SEED FAILED', err);
  process.exit(1);
});
