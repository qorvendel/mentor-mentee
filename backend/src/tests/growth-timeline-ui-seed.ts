/**
 * STUDENT GROWTH TIMELINE (Step 4) — UI verification seeder (NOT part of the product).
 * ---------------------------------------------------------------------------
 * Seeds a rich, isolated scratch store so the browser harness
 * (`.runtime-verify/growth-timeline/run.mjs`) can drive the real production
 * build against a genuinely populated store: a student whose records yield all
 * nine timeline event types, an empty student, a third student owned by another
 * mentor, and an out-of-department student.
 *
 * The scratch directory is chosen by the harness via `DATA_DIR` / `UPLOADS_DIR`
 * environment variables. They MUST be set (and MUST NOT point at the live
 * `backend/data`) or this script refuses to run — it never touches real data.
 *
 * It also writes `<scratch>/ids.json` so the harness can deep-link to a student.
 *
 * Run (the harness does this for you):
 *   DATA_DIR=... UPLOADS_DIR=... npx tsx src/tests/growth-timeline-ui-seed.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { connectDB } from '../config/database.js';
import {
  Department,
  Batch,
  Faculty,
  Student,
  User,
  MentorAssignment,
  InternalMark,
  AcademicRecord,
  CounsellingRecord,
  Achievement,
  StudentDocument,
  StudentProgress,
  MonthlyProgress,
  EarlyWarningFollowUp,
} from '../models/index.js';

if (!process.env.DATA_DIR || !process.env.UPLOADS_DIR) {
  throw new Error('DATA_DIR and UPLOADS_DIR must be set before seeding (use the UI harness).');
}
if (/[\\/]backend[\\/]data([\\/]|$)/i.test(process.env.DATA_DIR)) {
  throw new Error(`Refusing to seed the live store at ${process.env.DATA_DIR}`);
}

const daysAgo = (n: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

async function main() {
  await connectDB();

  const cse: any = await Department.create({ name: 'Computer Science', code: 'CSE' });
  const ece: any = await Department.create({ name: 'Electronics', code: 'ECE' });
  const batch: any = await Batch.create({ name: '2023-2027', startYear: 2023, endYear: 2027 });

  const hash = bcrypt.hashSync('Mentor@123', 10);
  const mkUser = (username: string, fullName: string, role: string, dept?: any) =>
    User.create({
      username,
      passwordHash: hash,
      role,
      email: `${username.replace(/[^a-z0-9]/gi, '.')}@ksrce.test`,
      fullName,
      department: dept?._id,
      isActive: true,
      mustChangePassword: false,
    });

  const mentorAUser: any = await mkUser('mentor.gt', 'Dr Priya Mentor', 'FACULTY', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-GT1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorBUser: any = await mkUser('mentor.other', 'Dr Rahul Mentor', 'FACULTY', cse);
  const mentorBFaculty: any = await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-GT2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });

  const hodCseUser: any = await mkUser('hod.gt', 'Dr Suresh HOD', 'HOD', cse);
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-GT1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkUser('hod.ece', 'Dr Meena HOD', 'HOD', ece);
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-GT2',
    designation: 'Head of Department',
    department: ece._id,
    isActive: true,
  });

  const principalUser: any = await mkUser('principal.gt', 'Dr Principal', 'PRINCIPAL');
  const adminUser: any = await User.findOne({ role: 'ADMIN' });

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

  const studentA: any = await mkStudent('731524401001', 'Aruna Kumar', cse, 'A');
  const studentB: any = await mkStudent('731524401002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731524401003', 'Chitra R', cse, 'A');
  const studentD: any = await mkStudent('731524401004', 'Divya M', ece, 'A');

  const assign = (student: any, mentor: any) =>
    MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: cse._id,
      status: 'ACTIVE',
      assignedBy: adminUser?._id || mentorAUser._id,
    });
  await assign(studentA, mentorAFaculty);
  await assign(studentB, mentorAFaculty);
  await assign(studentC, mentorBFaculty);

  /* ---------------- Student A: all nine event types ---------------- */
  await InternalMark.create({
    student: studentA._id, registerNumber: studentA.registerNumber, semesterNumber: 3,
    subjectCode: 'CS101', subjectName: 'Programming in C', ia1: 30, ia2: 45, endSem: null,
    updatedByName: 'Dr Priya Mentor',
  });
  await InternalMark.create({
    student: studentA._id, registerNumber: studentA.registerNumber, semesterNumber: 3,
    subjectCode: 'CS102', subjectName: 'Discrete Maths', ia1: 40, ia2: 30, endSem: null,
    updatedByName: 'Dr Priya Mentor',
  });

  await AcademicRecord.create({
    student: studentA._id, semesterNumber: 3, cgpa: 7.8, sgpa: 7.5, arrearsCount: 1,
    arrearsSubjects: 'CS150',
    arrearSubjectDetails: [{ subjectCode: 'CS150', subjectName: 'Data Structures' }],
    clearedSubjects: [{ subjectCode: 'CS150', clearedInSemester: 4, clearedDate: '2025-06-15' }],
  });
  await Student.findByIdAndUpdate(studentA._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS150', clearedInSemester: 4, clearedDate: '2025-06-15' }] },
  });

  await CounsellingRecord.create({
    student: studentA._id, studentId: studentA._id, mentor: mentorAFaculty._id,
    mentorId: mentorAFaculty._id, date: daysAgo(5), sessionDate: daysAgo(5),
    categories: ['Academic Development'], recordKind: 'INDIVIDUAL', discussionWith: ['student'],
    challengeObserved: 'Low IA2 performance', correctiveAction: 'Remedial classes scheduled',
    mentorRemarks: 'A confidential mentor remark',
  });

  const linkedDoc: any = await StudentDocument.create({
    studentId: studentA._id, documentType: 'certificate', isPrimary: false,
    fileName: 'hackathon.pdf', fileUrl: '/files/hackathon.pdf', title: 'Hackathon certificate',
    category: 'Event Certificate', eventName: 'Smart India Hackathon', eventDate: daysAgo(20),
    fileType: 'application/pdf', fileSize: 1024, verificationStatus: 'Approved',
  });
  await StudentDocument.create({
    studentId: studentA._id, documentType: 'certificate', isPrimary: false,
    fileName: 'nptel.pdf', fileUrl: '/files/nptel.pdf', title: 'NPTEL DBMS',
    category: 'NPTEL Certificate', eventDate: daysAgo(30),
    fileType: 'application/pdf', fileSize: 2048, verificationStatus: 'Pending',
  });
  await Achievement.create({
    student: studentA._id, department: cse._id, registerNumber: studentA.registerNumber,
    title: 'Smart India Hackathon Winner', category: 'Hackathon', eventName: 'Smart India Hackathon',
    eventDate: daysAgo(20), hackathonResult: 'Winner', verified: true, verificationStatus: 'Approved',
    verifiedAt: new Date(), points: 10, pointsAwarded: 10, documentId: linkedDoc._id,
  });

  await StudentProgress.create({
    studentId: studentA._id, registerNumber: studentA.registerNumber, studentName: studentA.fullName,
    category: 'NPTEL Certificate', activityName: 'NPTEL Python Programming', organization: 'NPTEL',
    date: daysAgo(15), level: 'National', status: 'Pending',
  });

  await MonthlyProgress.create({
    student: studentA._id, mentor: mentorAFaculty._id, academicYear: '2025-2026',
    monthName: 'August', academicRating: 4, placementRating: 3, ecRating: 3,
    innovationRating: 4, skillRating: 4, skillNotes: 'Improved coding practice',
  });

  await EarlyWarningFollowUp.create({
    alertKey: `${String(studentA._id)}::MARKS_DECLINE::CS102::IA1-IA2`,
    student: studentA._id, warningType: 'MARKS_DECLINE', subjectCode: 'CS102',
    assessmentPeriod: 'IA1-IA2', status: 'IN_PROGRESS', note: 'Spoke to the student',
    updatedByName: 'Dr Priya Mentor',
  });

  /* ---------------- Student C: another mentor's mentee ---------------- */
  await CounsellingRecord.create({
    student: studentC._id, studentId: studentC._id, mentor: mentorBFaculty._id,
    mentorId: mentorBFaculty._id, date: daysAgo(7), sessionDate: daysAgo(7),
    categories: ['Personal Development'], recordKind: 'INDIVIDUAL', discussionWith: ['student'],
    challengeObserved: 'Personal challenge', correctiveAction: 'Counselling support',
  });

  /* ---------------- Student D (ECE): one mark ---------------- */
  await InternalMark.create({
    student: studentD._id, registerNumber: studentD.registerNumber, semesterNumber: 2,
    subjectCode: 'EC201', subjectName: 'Signals and Systems', ia1: 40, ia2: 30, endSem: null,
  });

  const ids = {
    studentA: String(studentA._id),
    studentB: String(studentB._id),
    studentC: String(studentC._id),
    studentD: String(studentD._id),
    mentorA: String(mentorAFaculty._id),
    mentorB: String(mentorBFaculty._id),
    principalUser: String(principalUser._id),
  };
  fs.writeFileSync(path.join(path.dirname(String(process.env.DATA_DIR)), 'ids.json'), JSON.stringify(ids, null, 2));

  const counts = {
    marks: 3,
    academicRecords: 1,
    counselling: 2,
    achievements: 1,
    documents: 2,
    progress: 1,
    monthlyProgress: 1,
    followUps: 1,
  };
  console.log(`SEEDED ${JSON.stringify(counts)}`);
  console.log(`IDS ${JSON.stringify(ids)}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('SEED FAILED', err);
  process.exit(1);
});
