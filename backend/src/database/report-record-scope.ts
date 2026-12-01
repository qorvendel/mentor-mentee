/**
 * Department / academic-year scope migration report.
 *
 * DEFAULT IS A DRY RUN. It reads the JSON collections and prints a report; it
 * never guesses a value and never changes a record. `--apply` is an explicit
 * operator action that only copies values whose authority is already present:
 *   - departmentId from an existing `department` reference,
 *   - departmentCode from the matching Department master record,
 *   - academicYear from an existing, valid `YYYY-YYYY` field.
 *
 * A missing value stays missing. Date-derived and batch-derived sessions are
 * reported as REVIEW ONLY and are deliberately never written by this tool.
 *
 * Usage:
 *   npm --prefix backend run db:scope-report
 *   npm --prefix backend run db:scope-report -- --apply
 */

import { connectDB, disconnectDB } from '../config/database.js';
import {
  AcademicRecord,
  CounsellingRecord,
  Department,
  Faculty,
  Meeting,
  MentorAssignment,
  MonthlyProgress,
  Student,
  StudentDocument,
} from '../models/index.js';
import { toIdString } from '../utils/access.util.js';
import { academicYearFromDate, normalizeDepartmentCode } from '../utils/recordScope.util.js';
import { isValidAcademicYear, normalizeAcademicYear } from '../utils/academicYear.util.js';

const cliApply = process.argv.slice(2).includes('--apply');

interface Target {
  collection: string;
  model: any;
  studentPath?: 'student' | 'studentId';
  ownDepartment?: boolean;
  dateField?: string;
}

const TARGETS: Target[] = [
  { collection: 'students', model: Student, ownDepartment: true, dateField: 'admissionDate' },
  { collection: 'faculties', model: Faculty, ownDepartment: true },
  { collection: 'mentor_assignments', model: MentorAssignment, ownDepartment: true, studentPath: 'student' },
  { collection: 'counselling_records', model: CounsellingRecord, studentPath: 'studentId', dateField: 'date' },
  { collection: 'academic_records', model: AcademicRecord, studentPath: 'student' },
  { collection: 'student_documents', model: StudentDocument, studentPath: 'studentId', dateField: 'eventDate' },
  { collection: 'meetings', model: Meeting, studentPath: 'student', dateField: 'meetingDate' },
  { collection: 'monthly_progresses', model: MonthlyProgress, studentPath: 'student' },
];

interface CollectionReport {
  collection: string;
  total: number;
  alreadyComplete: number;
  missing: { departmentId: number; departmentCode: number; academicYear: number };
  authoritative: { departmentId: number; departmentCode: number; academicYear: number };
  unresolved: { departmentId: number; departmentCode: number; academicYear: number };
  reviewOnlyDateSession: number;
  changed: number;
}

export interface ScopeReport {
  dryRun: boolean;
  totals: {
    total: number;
    alreadyComplete: number;
    missing: { departmentId: number; departmentCode: number; academicYear: number };
    authoritative: { departmentId: number; departmentCode: number; academicYear: number };
    unresolved: { departmentId: number; departmentCode: number; academicYear: number };
    reviewOnlyDateSession: number;
    changed: number;
  };
  collections: CollectionReport[];
}

interface StudentScope {
  departmentId?: string;
  academicYear?: string;
}

function validYear(value: unknown): string | undefined {
  const year = normalizeAcademicYear(value);
  return isValidAcademicYear(year) ? year : undefined;
}

/**
 * Produce the dry-run (or explicit apply) report. Kept exported so tests can
 * exercise it against an isolated temporary store without spawning a server.
 */
export async function buildScopeReport(apply = false): Promise<ScopeReport> {
  await connectDB();

  const departments = new Map<string, string>();
  for (const dept of await Department.find({}).lean()) {
    const id = toIdString(dept._id);
    const code = normalizeDepartmentCode((dept as any).code);
    if (id && code) departments.set(id, code);
  }

  const students = new Map<string, StudentScope>();
  for (const student of await Student.find({}).lean()) {
    const id = toIdString(student._id);
    if (!id) continue;
    students.set(id, {
      departmentId: toIdString((student as any).departmentId ?? (student as any).department) || undefined,
      academicYear: validYear((student as any).academicYear),
    });
  }

  const collections: CollectionReport[] = [];

  for (const target of TARGETS) {
    const rows = await target.model.find({}).lean();
    const item: CollectionReport = {
      collection: target.collection,
      total: rows.length,
      alreadyComplete: 0,
      missing: { departmentId: 0, departmentCode: 0, academicYear: 0 },
      authoritative: { departmentId: 0, departmentCode: 0, academicYear: 0 },
      unresolved: { departmentId: 0, departmentCode: 0, academicYear: 0 },
      reviewOnlyDateSession: 0,
      changed: 0,
    };

    for (const row of rows) {
      const record = row as any;
      const studentKey = target.studentPath ? toIdString(record[target.studentPath]) : null;
      const student = studentKey ? students.get(studentKey) : undefined;

      const storedId = toIdString(record.departmentId);
      const legacyId = toIdString(record.department);
      const storedCode = normalizeDepartmentCode(record.departmentCode ?? record.department?.code);
      const storedYear = validYear(record.academicYear);
      if (storedId && storedCode && storedYear) item.alreadyComplete += 1;

      if (!storedId) item.missing.departmentId += 1;
      if (!storedCode) item.missing.departmentCode += 1;
      if (!storedYear) item.missing.academicYear += 1;

      const departmentId = storedId || legacyId || (target.ownDepartment ? undefined : student?.departmentId);
      const departmentCode = departmentId ? departments.get(departmentId) : storedCode;
      const academicYear = storedYear || student?.academicYear;

      const set: Record<string, any> = {};
      if (!storedId && departmentId && departments.has(departmentId)) {
        item.authoritative.departmentId += 1;
        set.departmentId = departmentId;
      } else if (!storedId) item.unresolved.departmentId += 1;

      if (!storedCode && departmentCode) {
        item.authoritative.departmentCode += 1;
        set.departmentCode = departmentCode;
      } else if (!storedCode) item.unresolved.departmentCode += 1;

      if (!storedYear && academicYear) {
        item.authoritative.academicYear += 1;
        set.academicYear = academicYear;
      } else if (!storedYear) {
        item.unresolved.academicYear += 1;
        if (target.dateField && isValidAcademicYear(academicYearFromDate(record[target.dateField]))) {
          item.reviewOnlyDateSession += 1;
        }
      }

      if (apply && Object.keys(set).length > 0) {
        await target.model.updateOne({ _id: record._id }, { $set: set });
        item.changed += 1;
      }
    }

    collections.push(item);
  }

  const totals: ScopeReport['totals'] = {
    total: 0,
    alreadyComplete: 0,
    missing: { departmentId: 0, departmentCode: 0, academicYear: 0 },
    authoritative: { departmentId: 0, departmentCode: 0, academicYear: 0 },
    unresolved: { departmentId: 0, departmentCode: 0, academicYear: 0 },
    reviewOnlyDateSession: 0,
    changed: 0,
  };

  for (const row of collections) {
    totals.total += row.total;
    totals.alreadyComplete += row.alreadyComplete;
    for (const key of ['departmentId', 'departmentCode', 'academicYear'] as const) {
      totals.missing[key] += row.missing[key];
      totals.authoritative[key] += row.authoritative[key];
      totals.unresolved[key] += row.unresolved[key];
    }
    totals.reviewOnlyDateSession += row.reviewOnlyDateSession;
    totals.changed += row.changed;
  }

  return { dryRun: !apply, totals, collections };
}

function printReport(report: ScopeReport): void {
  console.log('Collection'.padEnd(24), 'Rows'.padStart(7), 'Complete'.padStart(9), 'Resolvable'.padStart(11), 'Unresolved'.padStart(11));
  for (const row of report.collections) {
    const resolvable = Object.values(row.authoritative).reduce((a, b) => a + b, 0);
    const unresolved = Object.values(row.unresolved).reduce((a, b) => a + b, 0);
    console.log(
      row.collection.padEnd(24),
      String(row.total).padStart(7),
      String(row.alreadyComplete).padStart(9),
      String(resolvable).padStart(11),
      String(unresolved).padStart(11)
    );
  }
  console.log('');
  console.log(JSON.stringify(report, null, 2));
}

async function main(): Promise<void> {
  if (!cliApply) {
    console.log('DRY RUN - reading records only. No record will be changed.');
    console.log('Re-run with --apply only after reviewing this report.');
  } else {
    console.log('APPLY MODE - only authoritative values will be copied onto existing records.');
  }
  console.log('');

  try {
    const report = await buildScopeReport(cliApply);
    printReport(report);
  } finally {
    await disconnectDB();
  }
}

if (process.env.SCOPE_REPORT_SKIP_CLI !== '1') {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('Scope report failed:', error);
      process.exit(1);
    });
}
