/**
 * EARLY WARNING SYSTEM — UI verification seeder (NOT part of the product).
 * ---------------------------------------------------------------------------
 * Seeds the SAME fixture that `early-warning.test.ts` uses into an ISOLATED
 * scratch store, so the browser harness (`.runtime-verify/early-warning/run.mjs`)
 * can drive the real production build against a genuinely populated store.
 *
 * The scratch directory is chosen by the harness via `DATA_DIR` / `UPLOADS_DIR`
 * environment variables. They MUST be set (and MUST NOT point at the live
 * `backend/data`) or this script refuses to run — it never touches real data.
 *
 * Run (the harness does this for you):
 *   DATA_DIR=... UPLOADS_DIR=... npx tsx src/tests/early-warning-ui-seed.ts
 */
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

  // Pre-hashed "Mentor@123" (the User model stores only a hash), so the
  // harness can log in as each role.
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

  const mentorAUser: any = await mkUser('mentor.analyst', 'Dr Priya Mentor', 'FACULTY', cse);
  const mentorAFaculty: any = await Faculty.create({
    user: mentorAUser._id,
    employeeId: 'FAC-EW1',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorBUser: any = await mkUser('mentor.stranger', 'Dr Rahul Mentor', 'FACULTY', cse);
  await Faculty.create({
    user: mentorBUser._id,
    employeeId: 'FAC-EW2',
    designation: 'Assistant Professor',
    department: cse._id,
    isActive: true,
  });
  const mentorCUser: any = await mkUser('mentor.ece', 'Dr Lakshmi Mentor', 'FACULTY', ece);
  const mentorCFaculty: any = await Faculty.create({
    user: mentorCUser._id,
    employeeId: 'FAC-EW3',
    designation: 'Assistant Professor',
    department: ece._id,
    isActive: true,
  });

  const hodCseUser: any = await mkUser('hod.cse', 'Dr Suresh HOD', 'HOD', cse);
  await Faculty.create({
    user: hodCseUser._id,
    employeeId: 'HOD-EW1',
    designation: 'Head of Department',
    department: cse._id,
    isActive: true,
  });
  const hodEceUser: any = await mkUser('hod.ece', 'Dr Nandha HOD', 'HOD', ece);
  await Faculty.create({
    user: hodEceUser._id,
    employeeId: 'HOD-EW2',
    designation: 'Head of Department',
    department: ece._id,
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

  const studentA: any = await mkStudent('731523301001', 'Aruna K', cse, 'A');
  const studentB: any = await mkStudent('731523301002', 'Bharath S', cse, 'B');
  const studentC: any = await mkStudent('731523301003', 'Chitra R', ece, 'A');
  const studentD: any = await mkStudent('731523301004', 'Divya M', cse, 'A');
  const studentE: any = await mkStudent('731523301005', 'Ezhil R', cse, 'B');

  await mkUser('principal.ew', 'Dr Principal', 'PRINCIPAL');

  const adminUser: any = await User.findOne({ role: 'ADMIN' });
  const assign = (student: any, mentor: any, dept: any) =>
    MentorAssignment.create({
      student: student._id,
      mentor: mentor._id,
      department: dept._id,
      status: 'ACTIVE',
      assignedBy: adminUser?._id || mentorAUser._id,
    });
  await assign(studentA, mentorAFaculty, cse);
  await assign(studentC, mentorCFaculty, ece);
  await assign(studentD, mentorAFaculty, cse);
  await assign(studentE, mentorAFaculty, cse);

  const mark = (student: any, semesterNumber: number, subjectCode: string, subjectName: string, ia1: number | null, ia2: number | null) =>
    InternalMark.create({
      student: student._id,
      registerNumber: student.registerNumber,
      semesterNumber,
      subjectCode,
      subjectName,
      ia1,
      ia2,
      endSem: null,
      updatedByName: 'Dr Priya Mentor',
    });

  await mark(studentA, 3, 'CS101', 'Programming in C', 42, 30); // 84% -> 60% = -24pp HIGH
  await mark(studentA, 3, 'CS105', 'Engineering Maths', 50, 40); // 100% -> 80% = -20pp HIGH
  await mark(studentD, 3, 'CS101', 'Programming in C', 40, 35); // 80% -> 70% = -10pp MEDIUM
  await mark(studentD, 3, 'CS102', 'Discrete Maths', 40, 39); // 80% -> 78% = -2pp LOW
  await mark(studentD, 3, 'CS103', 'Digital Logic', 40, 41); // improving -> no alert
  await mark(studentD, 3, 'CS104', 'Physics', 40, null); // missing IA2 -> no alert
  await mark(studentC, 2, 'EC201', 'Signals', 40, 40); // unchanged -> no alert
  await mark(studentE, 3, 'CS101', 'Programming in C', 40, 45); // improving -> no alert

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

  await record(studentA, 3, [{ subjectCode: 'CS150', subjectName: 'Data Structures' }]);
  await record(studentC, 2, [{ subjectCode: 'EC210', subjectName: 'Network Theory' }]);
  await record(studentC, 3, [{ subjectCode: 'EC220', subjectName: 'Control Systems' }]);
  await record(studentC, 4, [{ subjectCode: 'EC230', subjectName: 'VLSI Design' }]);
  await record(
    studentE,
    3,
    [{ subjectCode: 'CS160', subjectName: 'Thermodynamics' }],
    [{ subjectCode: 'CS160', clearedInSemester: 4 }]
  );
  await Student.findByIdAndUpdate(studentE._id, {
    $set: { clearedSubjects: [{ subjectCode: 'CS160', clearedInSemester: 4 }] },
  });

  // ---- Counselling records (Step-3 mentor dashboard recent activity) -------
  // Relative dates so the "last 30 days" count is deterministic-ish. These do
  // NOT affect the Early Warning surface (it never reads counselling).
  const daysAgo = (n: number) => {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
  };
  const counsel = (student: any, mentor: any, date: string, categories: string[], recordKind = 'INDIVIDUAL') =>
    CounsellingRecord.create({
      student: student._id,
      mentor: mentor._id,
      sessionDate: date,
      date,
      categories,
      recordKind,
      challengeObserved: 'Fixture challenge for UI verification.',
      correctiveAction: 'Fixture corrective action for UI verification.',
    });

  await counsel(studentA, mentorAFaculty, daysAgo(4), ['Academic Development', 'Career Development']);
  await counsel(studentD, mentorAFaculty, daysAgo(12), ['Academic Development']);

  console.log(
    'SEEDED ' +
      JSON.stringify({
        atRisk: ['731523301001 (A)', '731523301003 (C)', '731523301004 (D)'],
        studentA: '731523301001',
        mentorA: 'mentor.analyst',
        hodCse: 'hod.cse',
        principal: 'principal.ew',
        password: 'Mentor@123',
      })
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('seed failed:', err);
    process.exit(1);
  });
