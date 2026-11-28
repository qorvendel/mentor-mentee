/**
 * STEP 7 — UI CONSISTENCY & RESPONSIVENESS: layout stress seed (NOT part of
 * the product).
 * ---------------------------------------------------------------------------
 * Runs AFTER `analytics-ui-seed.ts` against the SAME scratch store. The base
 * fixture proves the numbers; this seed adds only what a LAYOUT audit needs
 * and the analytics fixture does not carry:
 *
 *   - one CSE mentee with a deliberately long (but realistic) full name,
 *     assigned to the same mentor, so long text flows through mentee tables,
 *     dashboards, cards and leaderboards down to a 320px viewport;
 *   - one verified achievement with a long event title (leaderboard rows);
 *   - one unread notification per role (admin, principal, HOD, mentor,
 *     student) so the Navbar bell dropdown is exercised with real content.
 *
 * The ADMIN account is created here with the same env-driven credentials
 * `bootstrap.ts` would create at first boot (it runs at BACKEND STARTUP, i.e.
 * after every seed step). Bootstrap finds the existing account by role and
 * preserves it and its stored password, so login with the configured
 * credentials works exactly as in the analytics harness.
 *
 * Contract (same as analytics-ui-seed.ts): DATA_DIR / UPLOADS_DIR must be set
 * and must NEVER point at the live `backend/data` store, and the base fixture
 * (`ids.json`) must already exist. This script never touches real data.
 *
 * Run (the harness does this for you):
 *   DATA_DIR=... UPLOADS_DIR=... npx tsx src/tests/ui-audit-extra-seed.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/database.js';
import {
  Faculty,
  MentorAssignment,
  Student,
  User,
  Batch,
  Department,
  Achievement,
  Notification,
  CounsellingRecord,
  MentorActionItem,
} from '../models/index.js';

if (!process.env.DATA_DIR || !process.env.UPLOADS_DIR) {
  throw new Error('DATA_DIR and UPLOADS_DIR must be set before seeding (use the UI harness).');
}
if (/[\\/]backend[\\/]data([\\/]|$)/i.test(process.env.DATA_DIR)) {
  throw new Error(`Refusing to seed the live store at ${process.env.DATA_DIR}`);
}

const SCRATCH_ROOT = path.dirname(String(process.env.DATA_DIR));
const BASE_IDS = path.join(SCRATCH_ROOT, 'ids.json');
if (!fs.existsSync(BASE_IDS)) {
  throw new Error('Base fixture ids.json not found — run analytics-ui-seed.ts first.');
}

/** An inclusive day offset from today, as YYYY-MM-DD. */
function dayOffset(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

/**
 * A long but plausible South-Indian compound name (63 characters). Nothing
 * invented here is exotic: real register data regularly carries names of this
 * length, and the UI must survive them at 320px.
 */
const LONG_NAME = 'Aarthi Sundararajan Venkateswarlu Mukundhan Janani Ramamurthy';
const LONG_REG = '731523302006';

async function main() {
  await connectDB();

  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Admin@12345', 10);

  // ---- ADMIN (created exactly as bootstrap.ts would at first boot) ----------
  let admin: any = await User.findOne({ role: 'ADMIN' });
  if (!admin) {
    admin = await User.create({
      username: (process.env.ADMIN_USERNAME || 'admin').trim(),
      email: (process.env.ADMIN_EMAIL || 'admin@ksrce.test').trim(),
      passwordHash: hash,
      role: 'ADMIN',
      fullName: 'System admin',
      isActive: true,
      mustChangePassword: false,
    });
  }

  // ---- Look up the base fixture (created by analytics-ui-seed.ts) -----------
  const cse: any = await Department.findOne({ code: 'CSE' });
  const batch: any = await Batch.findOne({ startYear: 2023 });
  const mentorAUser: any = await User.findOne({ username: 'mentor.analytics' });
  const mentorAFaculty: any = mentorAUser ? await Faculty.findOne({ user: mentorAUser._id }) : null;
  if (!cse || !batch || !mentorAFaculty) {
    throw new Error('Base fixture incomplete (CSE department / batch / mentor.analytics missing).');
  }

  const findUser = async (username: string) => {
    const u: any = await User.findOne({ username });
    if (!u) throw new Error(`Base fixture user ${username} not found.`);
    return u;
  };
  const principalUser = await findUser('principal.analytics');
  const hodCseUser = await findUser('hod.cse.analytics');
  const mentorA = await findUser('mentor.analytics');
  const studentA = await findUser('731523302001');

  // ---- The long-name mentee (CSE, assigned to the same mentor) --------------
  let longStudent: any = await Student.findOne({ registerNumber: LONG_REG });
  if (!longStudent) {
    const user: any = await User.create({
      username: LONG_REG,
      passwordHash: bcrypt.hashSync('Mentor@123', 10),
      role: 'STUDENT',
      email: `${LONG_REG}@ksrce.test`,
      fullName: LONG_NAME,
      department: cse._id,
      isActive: true,
      mustChangePassword: false,
    });
    longStudent = await Student.create({
      user: user._id,
      fullName: LONG_NAME,
      registerNumber: LONG_REG,
      email: `${LONG_REG}@ksrce.test`,
      mobileNumber: '9876500006',
      department: cse._id,
      section: 'A',
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    });
    await MentorAssignment.create({
      student: longStudent._id,
      mentor: mentorAFaculty._id,
      department: cse._id,
      status: 'ACTIVE',
      assignedBy: admin._id,
    });
  }

  // ---- A long-titled verified achievement (leaderboard + analytics rows) ---
  const existingAch: any = await Achievement.findOne({ student: longStudent._id });
  if (!existingAch) {
    await Achievement.create({
      student: longStudent._id,
      department: cse._id,
      registerNumber: longStudent.registerNumber,
      title:
        'Smart India Hackathon 2025 National Grand Finale — Winner, Software Track (Team of 6)',
      category: 'Hackathon',
      eventName: 'Smart India Hackathon 2025 Grand Finale, New Delhi',
      eventDate: dayOffset(-7),
      hackathonResult: 'Winner',
      verified: true,
      verificationStatus: 'Approved',
      verifiedAt: new Date(),
      points: 10,
      pointsAwarded: 10,
    } as any);
  }

  // ---- One unread notification per role (bell dropdown content) ------------
  const notif = async (user: any, title: string, message: string, type: string) => {
    const exists = await Notification.findOne({ user: user._id, title });
    if (exists) return;
    await Notification.create({ user: user._id, title, message, type, isRead: false } as any);
  };

  await notif(
    admin,
    'System notice: semester result audit window opens Monday',
    'Departments must submit internal mark corrections before the audit window closes. ' +
      'Reports generated after the freeze will reflect the locked marks.',
    'SYSTEM_ANNOUNCEMENT'
  );
  await notif(
    principalUser,
    'Monthly institution mentoring summary is ready for review',
    'The consolidated department-wise summary for the current month can be viewed ' +
      'from the Institutional Reports section.',
    'GENERAL'
  );
  await notif(
    hodCseUser,
    'Department follow-ups pending',
    'A few early-warning follow-ups in your department are awaiting an update. ' +
      'Please review them from the Early Warning section.',
    'GENERAL'
  );
  await notif(
    mentorA,
    'Meeting reminder: Saturday mentoring session',
    'Your next Saturday meeting slot is scheduled. Please record attendance ' +
      'and notes after the session.',
    'MEETING_REMINDER'
  );
  await notif(
    mentorA,
    'Monthly improvement records due',
    'Monthly progress records for your mentees are due by the end of this week.',
    'GENERAL'
  );
  await notif(
    studentA,
    'Update your mentoring progress record',
    'Your mentor has requested a brief update on your current academic goals. ' +
      'Please discuss it in the next session.',
    'GENERAL'
  );

  // ---- Step 15: a counselling record + a counselling action raised FROM it,
  //      plus a plain follow-up, so the ONE tracker renders BOTH stored sources
  //      side by side (and exercises the source filter + record-link chip) at
  //      every audited width. Both are SCHEDULED (far future) so no reminder is
  //      armed and the seeded notification counts are unchanged. --------------
  let record: any = await CounsellingRecord.findOne({ student: longStudent._id });
  if (!record) {
    record = await CounsellingRecord.create({
      student: longStudent._id,
      studentId: longStudent._id,
      mentor: mentorAFaculty._id,
      mentorId: mentorAFaculty._id,
      date: dayOffset(-6),
      sessionDate: dayOffset(-6),
      categories: ['Academic Development'],
      category: 'Academic Development',
      discussionWith: ['student'],
      recordKind: 'INDIVIDUAL',
      concernReason: 'Repeated gaps in the morning theory sessions.',
      challengeObserved: 'Repeated gaps in the morning theory sessions.',
      correctiveAction: 'A remedial study plan with weekly checkpoints.',
    } as any);
  }
  const existingAction: any = await MentorActionItem.findOne({
    student: longStudent._id,
    source: 'COUNSELLING_ACTION',
  });
  if (!existingAction) {
    await MentorActionItem.create({
      source: 'COUNSELLING_ACTION',
      student: longStudent._id,
      counsellingRecord: record._id,
      title: 'Arrange remedial theory sessions and confirm with the subject teacher',
      description: 'Agreed in the mentoring discussion; review progress next week.',
      dueDate: dayOffset(30),
      status: 'OPEN',
      note: '',
      createdBy: mentorA._id,
      createdByName: mentorA.fullName || 'Mentor',
    } as any);
  }
  const existingFollowUp: any = await MentorActionItem.findOne({
    student: longStudent._id,
    source: 'FOLLOW_UP',
  });
  if (!existingFollowUp) {
    await MentorActionItem.create({
      source: 'FOLLOW_UP',
      student: longStudent._id,
      title: 'Review the internal assessment marks with the mentee',
      description: 'Check the arrear-clearing plan agreed in the last session.',
      dueDate: dayOffset(35),
      status: 'OPEN',
      note: '',
      createdBy: mentorA._id,
      createdByName: mentorA.fullName || 'Mentor',
    } as any);
  }

  const ids = {
    longStudent: String(longStudent._id),
    longStudentReg: LONG_REG,
    longStudentName: LONG_NAME,
  };
  fs.writeFileSync(path.join(SCRATCH_ROOT, 'ids-extra.json'), JSON.stringify(ids, null, 2));

  console.log('EXTRA SEEDED');
  console.log(`IDS_EXTRA ${JSON.stringify(ids)}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('EXTRA SEED FAILED', err);
  process.exit(1);
});
