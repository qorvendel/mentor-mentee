/**
 * INSTITUTION ANALYTICS (Step 5) — UI verification seeder (NOT part of the product).
 * ---------------------------------------------------------------------------
 * Seeds an isolated scratch store so the browser harness
 * (`.runtime-verify/analytics/run.mjs`) can drive the real production build
 * against a genuinely populated store. The fixture is IDENTICAL to the one in
 * `analytics.test.ts`, so the numbers the browser asserts are the same numbers
 * the HTTP suite proved:
 *
 *   - 3 departments: CSE (4 students), ECE (1 student), MECH (HOD, no students
 *     and no records — "unavailable, never a fabricated zero").
 *   - 5 students, 4 assigned to 2 mentors, 1 unassigned (coverage 80%).
 *   - 8 mark rows: 4 IA1→IA2 declines (2 HIGH, 1 MEDIUM, 1 LOW), 2
 *     improvements, 1 unchanged, 1 missing IA2 (never a zero).
 *   - 5 academic records: 4 active arrears across 2 students, 1 cleared.
 *   - 3 counselling records + 1 meeting (with HONEYPOT narrative strings that
 *     must never appear in any analytics payload).
 *   - 2 achievements (1 verified), 2 certificate documents (1 verified) plus a
 *     student_details_form that must never be counted as a certificate.
 *   - 2 follow-ups: one OPEN, one RESOLVED (so pending = 7 of 8 warnings).
 *   - 5 growth goals (Step 14): A OPEN/IN_PROGRESS/COMPLETED, B CANCELLED,
 *     C OPEN — so the growth block shows every recorded status, active = 3 and
 *     one Cancelled goal that is never folded into another bucket.
 *
 * The scratch directory is chosen by the harness via `DATA_DIR` / `UPLOADS_DIR`
 * environment variables. They MUST be set (and MUST NOT point at the live
 * `backend/data`) or this script refuses to run — it never touches real data.
 *
 * It also writes `<scratch>/ids.json` so the harness can deep-link.
 *
 * Run (the harness does this for you):
 *   DATA_DIR=... UPLOADS_DIR=... npx tsx src/tests/analytics-ui-seed.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/database.js';
import {
  Faculty,
  Department,
  Batch,
  Student,
  User,
  MentorAssignment,
  InternalMark,
  AcademicRecord,
  CounsellingRecord,
  Meeting,
  Achievement,
  StudentDocument,
  EarlyWarningFollowUp,
  StudentGoal,
} from '../models/index.js';
import { buildAlertKey } from '../modules/early-warning/early-warning.service.js';

if (!process.env.DATA_DIR || !process.env.UPLOADS_DIR) {
  throw new Error('DATA_DIR and UPLOADS_DIR must be set before seeding (use the UI harness).');
}
if (/[\\/]backend[\\/]data([\\/]|$)/i.test(process.env.DATA_DIR)) {
  throw new Error(`Refusing to seed the live store at ${process.env.DATA_DIR}`);
}

/** An inclusive day offset from today, as YYYY-MM-DD. */
function dayOffset(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

async function main() {
  await connectDB();

  // ---- SEED (identical fixture to analytics.test.ts) ------------------------
  const hash = bcrypt.hashSync('Mentor@123', 10);
  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  // A third department with a HOD but deliberately NO students and NO records,
  // so the "unavailable, never a fabricated zero" rule is visible in the UI.
  const mech: any = await Department.create({ name: 'Mechanical', code: 'MECH' });
  const batch: any = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  const mkFacultyUser = async (username: string, fullName: string, dept: any, role = 'FACULTY') =>
    User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username.replace(/[^a-z0-9]/gi, '.')}@ksrce.test`,
      fullName,
      department: dept._id,
      isActive: true,
      mustChangePassword: false,
    });

  const mentorAUser: any = await mkFacultyUser('mentor.analytics', 'Dr Priya Analytics', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-AN1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorBUser: any = await mkFacultyUser('mentor.bystander', 'Dr Rahul Bystander', cse);
  await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-AN2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorCUser: any = await mkFacultyUser('mentor.ece.analytics', 'Dr Lakshmi ECE', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-AN3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkFacultyUser('hod.cse.analytics', 'Dr Suresh HOD', cse, 'HOD');
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-AN1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkFacultyUser('hod.ece.analytics', 'Dr Nandha HOD', ece, 'HOD');
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-AN2',
    designation: 'Head of Department',
    department: ece._id,
    isActive: true,
  });
  const hodMechUser: any = await mkFacultyUser('hod.mech.analytics', 'Dr Mani HOD', mech, 'HOD');
  await Faculty.create({
    user: hodMechUser._id,
    employeeId: 'HOD-AN3',
    designation: 'Head of Department',
    department: mech._id,
    isActive: true,
  });

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string) => {
    const u: any = await User.create({
      username: reg,
      passwordHash: hash,
      role: 'STUDENT',
      email: `${reg}@ksrce.test`,
      fullName,
      department: dept._id,
      isActive: true,
      mustChangePassword: false,
    });
    return Student.create({
      user: u._id,
      fullName,
      registerNumber: reg,
      email: `${reg}@ksrce.test`,
      mobileNumber: '9876500000',
      department: dept._id,
      section,
      year: 3,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    });
  };

  const studentA: any = await mkStudent('731523302001', 'Aruna K', cse, 'A');
  const studentB: any = await mkStudent('731523302002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731523302003', 'Chitra R', ece, 'A');
  const studentD: any = await mkStudent('731523302004', 'Divya M', cse, 'A');
  const studentE: any = await mkStudent('731523302005', 'Ezhil R', cse, 'B');

  const principalUser: any = await User.create({
    username: 'principal.analytics',
    passwordHash: hash,
    role: 'PRINCIPAL',
    email: 'principal.analytics@ksrce.test',
    fullName: 'Dr Principal',
    isActive: true,
    mustChangePassword: false,
  });

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const assign = (student: any, mentor: any, dept: any) =>
    MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: dept._id,
      status: 'ACTIVE',
      assignedBy: adminUser?._id || mentorAFaculty._id,
    });
  await assign(studentA, mentorAFaculty, cse);
  await assign(studentC, mentorCFaculty, ece);
  await assign(studentD, mentorAFaculty, cse);
  await assign(studentE, mentorAFaculty, cse);
  // studentB deliberately has NO mentor.

  // ---- Stored marks (Step 1 input) ------------------------------------------
  const mark = (
    student: any,
    semesterNumber: number,
    subjectCode: string,
    subjectName: string,
    ia1: number | null,
    ia2: number | null
  ) =>
    InternalMark.create({
      student: student._id,
      registerNumber: student.registerNumber,
      semesterNumber,
      subjectCode,
      subjectName,
      ia1,
      ia2,
      endSem: null,
      updatedByName: 'Dr Priya Analytics',
    });

  // A — 2 HIGH declines (-24pp, -20pp).
  await mark(studentA, 3, 'CS101', 'Programming in C', 42, 30); // 84% -> 60% = -24pp
  await mark(studentA, 3, 'CS105', 'Engineering Maths', 50, 40); // 100% -> 80% = -20pp
  // D — MEDIUM decline (-10pp), LOW decline (-2pp), improvement (+2pp), missing IA2.
  await mark(studentD, 3, 'CS101', 'Programming in C', 40, 35); // 80% -> 70% = -10pp
  await mark(studentD, 3, 'CS102', 'Discrete Maths', 40, 39); // 80% -> 78% = -2pp
  await mark(studentD, 3, 'CS103', 'Digital Logic', 40, 41); // 80% -> 82% = +2pp
  await mark(studentD, 3, 'CS104', 'Physics', 40, null); // missing IA2 — never a zero
  // C — unchanged marks, but 3 active arrears.
  await mark(studentC, 2, 'EC201', 'Signals', 40, 40); // unchanged
  // E — clear marks, improvement only.
  await mark(studentE, 3, 'CS101', 'Programming in C', 40, 45); // improving

  // ---- Stored academic records (arrear declarations) ------------------------
  const record = (
    student: any,
    semesterNumber: number,
    details: Array<{ subjectCode: string; subjectName: string }>,
    cleared: Array<{ subjectCode: string; clearedInSemester: number }> = []
  ) =>
    AcademicRecord.create({
      student: student._id,
      semesterNumber,
      cgpa: 7.5,
      sgpa: 7.2,
      arrearsCount: details.length,
      arrearsSubjects: details.map((d) => d.subjectCode).join(', '),
      arrearSubjectDetails: details,
      clearedSubjects: cleared,
    });

  // A: one ACTIVE arrear (semester 3).
  await record(studentA, 3, [{ subjectCode: 'CS150', subjectName: 'Data Structures' }]);
  // C: three ACTIVE arrears (semesters 2, 3, 4).
  await record(studentC, 2, [{ subjectCode: 'EC210', subjectName: 'Network Theory' }]);
  await record(studentC, 3, [{ subjectCode: 'EC220', subjectName: 'Control Systems' }]);
  await record(studentC, 4, [{ subjectCode: 'EC230', subjectName: 'VLSI Design' }]);
  // E: an arrear that has been CLEARED — never an active arrear or warning.
  await record(
    studentE,
    3,
    [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }],
    [{ subjectCode: 'CS160', clearedInSemester: 4 }]
  );
  await Student.findByIdAndUpdate(studentE._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS160', clearedInSemester: 4 }] },
  });

  // ---- Counselling + meeting (mentoring activity) ---------------------------
  // The narrative strings below are HONEYPOTS: if any analytics payload ever
  // carries them, counselling privacy is broken. The harness greps for them.
  await CounsellingRecord.create({
    student: studentA._id,
    mentor: mentorAFaculty._id,
    sessionDate: dayOffset(-2),
    date: dayOffset(-2),
    categories: ['Academic Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-ALPHA',
    correctiveAction: 'CONFIDENTIAL-ACTION-ALPHA',
  } as any);
  await CounsellingRecord.create({
    student: studentA._id,
    mentor: mentorAFaculty._id,
    sessionDate: dayOffset(-1),
    date: dayOffset(-1),
    categories: ['Skill Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-BRAVO',
    correctiveAction: 'CONFIDENTIAL-ACTION-BRAVO',
  } as any);
  await CounsellingRecord.create({
    student: studentC._id,
    mentor: mentorCFaculty._id,
    sessionDate: dayOffset(-4),
    date: dayOffset(-4),
    categories: ['Career Development'],
    discussionWith: ['student'],
    challengeObserved: 'CONFIDENTIAL-NARRATIVE-CHARLIE',
    correctiveAction: 'CONFIDENTIAL-ACTION-CHARLIE',
  } as any);
  await Meeting.create({
    student: studentD._id,
    mentor: mentorAFaculty._id,
    meetingDate: dayOffset(-3),
    meetingTime: '10:30 AM',
    location: 'Cabin',
    attendanceStatus: 'PRESENT',
    meetingStatus: 'COMPLETED',
    challengesDiscussed: 'CONFIDENTIAL-MEETING-DELTA',
    correctiveAction: 'CONFIDENTIAL-MEETING-ACTION-DELTA',
  } as any);

  // ---- Achievements + certificate documents ---------------------------------
  await Achievement.create({
    student: studentA._id,
    department: cse._id,
    registerNumber: studentA.registerNumber,
    title: 'Hackathon Winner',
    category: 'Hackathon',
    eventName: 'SIH',
    eventDate: dayOffset(-5),
    hackathonResult: 'Winner',
    verified: true,
    verificationStatus: 'Approved',
    verifiedAt: new Date(),
    points: 10,
    pointsAwarded: 10,
  } as any);
  await Achievement.create({
    student: studentB._id,
    department: cse._id,
    registerNumber: studentB.registerNumber,
    title: 'Poster Presentation',
    category: 'Symposium / Paper Presentation',
    eventName: 'Symposium',
    eventDate: dayOffset(-6),
    verified: false,
    verificationStatus: 'Pending',
    points: 5,
    pointsAwarded: 0,
  } as any);

  await StudentDocument.create({
    studentId: studentA._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'nptel.pdf',
    fileUrl: '/uploads/documents/nptel.pdf',
    title: 'NPTEL Certificate',
    category: 'NPTEL Certificate',
    fileType: 'application/pdf',
    fileSize: 1024,
    verificationStatus: 'Verified',
    uploadedAt: new Date(),
  } as any);
  await StudentDocument.create({
    studentId: studentC._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'sih.pdf',
    fileUrl: '/uploads/documents/sih.pdf',
    title: 'SIH Certificate',
    category: 'SIH Certificate',
    fileType: 'application/pdf',
    fileSize: 2048,
    verificationStatus: 'Pending',
    uploadedAt: new Date(),
  } as any);
  // The auto-generated student details form is NEVER a certificate.
  await StudentDocument.create({
    studentId: studentA._id,
    documentType: 'student_details_form',
    isPrimary: true,
    fileName: 'form.pdf',
    fileUrl: '/uploads/documents/form.pdf',
    title: 'Student Details Form',
    fileType: 'application/pdf',
    fileSize: 512,
    verificationStatus: 'Verified',
    uploadedAt: new Date(),
  } as any);

  // ---- Growth goals (Step 14 state consumed by Steps 9/14) ------------------
  // One goal per recorded status, so the analytics growth block can show the
  // four real statuses (and the Cancelled bucket) without inventing anything.
  const mkGoal = (student: any, status: string, title: string) =>
    StudentGoal.create({
      student: student._id,
      category: 'Academic Development',
      title,
      description: `${title} (analytics fixture)`,
      targetDate: dayOffset(60),
      status,
      note: 'Fixture goal note.',
      createdBy: mentorAUser._id,
      createdByName: 'Dr Priya Analytics',
    } as any);
  await mkGoal(studentA, 'OPEN', 'Complete the aptitude drill set');
  await mkGoal(studentA, 'IN_PROGRESS', 'Finish the mock interview series');
  await mkGoal(studentA, 'COMPLETED', 'Publish the mini-project report');
  await mkGoal(studentB, 'CANCELLED', 'Join the coding club (dropped)');
  await mkGoal(studentC, 'OPEN', 'Build a personal portfolio page');

  // ---- One mentor follow-up (Step 2 state consumed by Step 5) ---------------
  await EarlyWarningFollowUp.create({
    alertKey: buildAlertKey(String(studentA._id), 'MARKS_DECLINE', 'CS101', 'IA1-IA2'),
    student: studentA._id,
    warningType: 'MARKS_DECLINE',
    subjectCode: 'CS101',
    assessmentPeriod: 'IA1-IA2',
    status: 'OPEN',
    note: 'Discussed with the student.',
    updatedByName: 'Dr Priya Analytics',
  } as any);
  await EarlyWarningFollowUp.create({
    alertKey: buildAlertKey(String(studentD._id), 'MARKS_DECLINE', 'CS102', 'IA1-IA2'),
    student: studentD._id,
    warningType: 'MARKS_DECLINE',
    subjectCode: 'CS102',
    assessmentPeriod: 'IA1-IA2',
    status: 'RESOLVED',
    note: 'Improved in the re-test.',
    updatedByName: 'Dr Priya Analytics',
  } as any);

  const ids = {
    cseId: String(cse._id),
    eceId: String(ece._id),
    studentA: String(studentA._id),
    studentC: String(studentC._id),
    mentorA: String(mentorAFaculty._id),
    principalUser: String(principalUser._id),
  };
  fs.writeFileSync(path.join(path.dirname(String(process.env.DATA_DIR)), 'ids.json'), JSON.stringify(ids, null, 2));

  console.log('SEEDED');
  console.log(`IDS ${JSON.stringify(ids)}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('SEED FAILED', err);
  process.exit(1);
});
