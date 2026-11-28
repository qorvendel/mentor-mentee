/**
 * LEADERBOARD STEP 6 — UI verification seeder (NOT part of the product).
 * ---------------------------------------------------------------------------
 * Seeds an isolated scratch store so `.runtime-verify/leaderboard/run.mjs` can
 * drive the real UI against a predictable leaderboard:
 * - CSE dept, 5 students (sA–sE) all assigned to the same faculty (mentor1)
 * - sA: 2 approved achievements → 58 points (to be 1st; duplicate row must be ignored)
 * - sB: 1 approved → 25 (2nd)
 * - sC: 0 verified (has a pending achievement) → 0
 * - sD: 1 approved → 5 (3rd or 4th depending on tie? check carefully)
 * - sE: 1 approved → 5 (tie on 5pts, count same? both count 1; tie-break is registerNumber ASC)
 *
 * Also includes:
 * - a pending achievement for sA and rejected for sD (to check verification summary)
 * - certificate documents for students (covers all buckets)
 * - other dept (ECE) with 1 student to test dept filter + authorization
 *
 * Ranking rule: points DESC → count DESC → register number ASC
 * Duplicate: same student + category + case/space-insensitive title/eventName/eventDate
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
  Achievement,
  StudentDocument,
} from '../models/index.js';

if (!process.env.DATA_DIR || !process.env.UPLOADS_DIR) {
  throw new Error('DATA_DIR and UPLOADS_DIR must be set before seeding (use the UI harness).');
}
if (/[\\/]backend[\\/]data([\\/]|$)/i.test(process.env.DATA_DIR)) {
  throw new Error(`Refusing to seed the live store at ${process.env.DATA_DIR}`);
}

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

  const mentor1: any = await mkUser('mentor.gt', 'Dr Priya Mentor', 'FACULTY', cse);
  const mentor1Fac: any = await Faculty.create({
    user: mentor1._id,
    employeeId: 'FAC-LB1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });

  const mentorOther: any = await mkUser('mentor.other', 'Dr Rahul Mentor', 'FACULTY', cse);
  const mentorOtherFac: any = await Faculty.create({
    user: mentorOther._id,
    employeeId: 'FAC-LB2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });

  const hodCse: any = await mkUser('hod.gt', 'Dr Suresh HOD', 'HOD', cse);
  await Faculty.create({
    user: hodCse._id,
    employeeId: 'HOD-LB1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });

  const principal: any = await mkUser('principal.gt', 'Dr Principal', 'PRINCIPAL');
  const admin: any = await User.findOne({ role: 'ADMIN' });

  const mkStudent = async (reg: string, fullName: string, dept: any, section: string, year: number = 3) => {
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
      year,
      batch: batch._id,
      profileCompleted: true,
      isActive: true,
    });
  };

  const sA = await mkStudent('731524401001', 'Aruna Kumar', cse, 'A');
  const sB = await mkStudent('731524401002', 'Bharath S', cse, 'B');
  const sC = await mkStudent('731524401003', 'Chitra R', cse, 'A');
  const sD = await mkStudent('731524401004', 'Divya M', cse, 'A');
  const sE = await mkStudent('731524401005', 'Esha P', cse, 'B');
  const sEce = await mkStudent('731524402001', 'Farhan R', ece, 'A');

  const assign = (student: any, mentor: any) =>
    MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: student.department?._id || cse._id,
      status: 'ACTIVE',
      assignedBy: admin?._id || mentor1._id,
    });

  await assign(sA, mentor1Fac);
  await assign(sB, mentor1Fac);
  await assign(sC, mentor1Fac);
  await assign(sD, mentor1Fac);
  await assign(sE, mentor1Fac);
  await assign(sEce, mentorOtherFac); // mentorOther's mentee; faculty filter to mentor1 excludes sEce

  const common = {
    verified: true,
    verificationStatus: 'Approved' as const,
    points: 0,
    pointsAwarded: 0,
    hackathonResult: 'Winner' as const,
    verifiedAt: new Date('2025-10-15T10:00:00Z'),
  };

  // sA: Winner 25 + Symposium 8 + Project 10 = 43 points, 3 achievements
  // (duplicate Winner pair must be ignored by the dedupe rule -> still 43/3).
  await Achievement.create({
    student: sA._id,
    department: cse._id,
    registerNumber: sA.registerNumber,
    title: 'Hackathon Winner 2025',
    category: 'Hackathon',
    eventName: 'Smart India Hackathon 2025',
    eventDate: '2025-10-15',
    ...common,
    points: 25,
    pointsAwarded: 25,
    hackathonResult: 'Winner',
    verifiedAt: new Date('2025-10-15T09:00:00Z'),
  });
  await Achievement.create({
    student: sA._id,
    department: cse._id,
    registerNumber: sA.registerNumber,
    title: 'hackathon winner 2025', // case/space variant of the same title
    category: 'Hackathon',
    eventName: 'smart india hackathon 2025',
    eventDate: '2025-10-15',
    ...common,
    points: 25,
    pointsAwarded: 25,
    hackathonResult: 'Winner',
    verifiedAt: new Date('2025-10-15T09:00:00Z'),
  });
  await Achievement.create({
    student: sA._id,
    department: cse._id,
    registerNumber: sA.registerNumber,
    title: 'National Symposium',
    category: 'Symposium / Paper Presentation',
    eventName: 'KSR Symposium',
    eventDate: '2025-10-10',
    ...common,
    points: 8,
    pointsAwarded: 8,
    verifiedAt: new Date('2025-10-15T08:00:00Z'),
  });
  await Achievement.create({
    student: sA._id,
    department: cse._id,
    registerNumber: sA.registerNumber,
    title: 'Project Expo Prize',
    category: 'Project / Technical Achievement',
    eventName: 'Project Expo 2025',
    eventDate: '2025-09-01',
    ...common,
    points: 10,
    pointsAwarded: 10,
    verifiedAt: new Date('2025-10-15T07:00:00Z'),
  });
  // pending for sA (non-counting)
  await Achievement.create({
    student: sA._id,
    department: cse._id,
    registerNumber: sA.registerNumber,
    title: 'Pending Ach',
    category: 'Other',
    verified: false,
    verificationStatus: 'Pending',
    points: 10,
    pointsAwarded: 0,
  });

  // sB: Runner-up 20
  await Achievement.create({
    student: sB._id,
    department: cse._id,
    registerNumber: sB.registerNumber,
    title: 'Hackathon Second',
    category: 'Hackathon',
    eventName: 'Internal Hackathon',
    eventDate: '2025-09-20',
    ...common,
    points: 20,
    pointsAwarded: 20,
    hackathonResult: 'Runner-up',
    verifiedAt: new Date('2025-10-14T10:00:00Z'),
  });

  // sC: has pending only
  await Achievement.create({
    student: sC._id,
    department: cse._id,
    registerNumber: sC.registerNumber,
    title: 'Waiting Approval',
    category: 'Workshop',
    verified: false,
    verificationStatus: 'Pending',
    points: 5,
    pointsAwarded: 0,
  });

  // sD: 5 approved, rejected another
  await Achievement.create({
    student: sD._id,
    department: cse._id,
    registerNumber: sD.registerNumber,
    title: 'Workshop Attended',
    category: 'Workshop',
    eventName: 'AI Workshop',
    eventDate: '2025-08-15',
    ...common,
    points: 5,
    pointsAwarded: 5,
    verifiedAt: new Date('2025-10-12T09:00:00Z'),
  });
  await Achievement.create({
    student: sD._id,
    department: cse._id,
    registerNumber: sD.registerNumber,
    title: 'Rejected Ach',
    category: 'Other',
    verified: true,
    verificationStatus: 'Rejected',
    points: 10,
    pointsAwarded: 0,
  });

  // sE: 5 approved
  await Achievement.create({
    student: sE._id,
    department: cse._id,
    registerNumber: sE.registerNumber,
    title: 'Quiz Winner',
    category: 'Competition / Event',
    eventName: 'Tech Quiz',
    eventDate: '2025-07-10',
    ...common,
    points: 5,
    pointsAwarded: 5,
    verifiedAt: new Date('2025-10-12T09:30:00Z'),
  });

  // Certificates - sA has event/hackathon related
  await StudentDocument.create({
    studentId: sA._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'event.pdf',
    fileUrl: '/files/event.pdf',
    title: 'Hackathon Certificate',
    category: 'Hackathon Certificate',
    eventName: 'Smart India Hackathon 2025',
    eventDate: '2025-10-15',
    fileType: 'application/pdf',
    fileSize: 1024,
    verificationStatus: 'Approved',
  });
  await StudentDocument.create({
    studentId: sA._id,
    documentType: 'certificate',
    isPrimary: false,
    fileName: 'nptel.pdf',
    fileUrl: '/files/nptel.pdf',
    title: 'NPTEL DBMS',
    category: 'NPTEL Certificate',
    eventDate: '2025-10-10',
    fileType: 'application/pdf',
    fileSize: 2048,
    verificationStatus: 'Pending',
  });

  const ids = {
    cse: String(cse._id),
    ece: String(ece._id),
    mentor1: String(mentor1._id),
    mentorOther: String(mentorOther._id),
    hodCse: String(hodCse._id),
    principal: String(principal._id),
    sA: String(sA._id),
    sB: String(sB._id),
    sC: String(sC._id),
    sD: String(sD._id),
    sE: String(sE._id),
    sEce: String(sEce._id),
  };
  fs.writeFileSync(path.join(path.dirname(String(process.env.DATA_DIR)), 'ids.json'), JSON.stringify(ids, null, 2));

  const counts = { achievements: 7, documents: 2 };
  console.log(`SEEDED_LB ${JSON.stringify(counts)}`);
  console.log(`IDS_LB ${JSON.stringify(ids)}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('SEED_LB_FAILED', err);
  process.exit(1);
});
