import { Response } from 'express';
import { AcademicYearPromotion } from '../../models/AcademicYearPromotion.model.js';
import { ClassRecord } from '../../models/ClassRecord.model.js';
import { Department, Student, Batch } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES, isLeadershipRole } from '../../config/constants.js';
import { ValidationError } from '../../services/localModel.js';
import {
  currentAcademicYear,
  getStudyYear,
} from '../../utils/academicYear.util.js';
import {
  academicYearOptions,
  deriveCourseDuration,
  isValidSession,
  nextSession,
  normaliseSection,
  previousSession,
} from '../hod/class-management.service.js';

/**
 * ============================================================================
 * ACADEMIC YEAR PROMOTION — Admin confirmation
 * ============================================================================
 *
 * There is deliberately NO automatic year rollover anywhere in this system:
 * class assignments only move forward once an Admin posts a confirmation for
 * the target session. The rules the Class Management page depends on:
 *
 *   - confirming NEVER creates, edits or deletes a class. It closes the source
 *     session out (`ACTIVE` -> `COMPLETED`) so the previous academic year's
 *     class history stays exactly as it was;
 *   - confirming NEVER touches a student, faculty or batch row;
 *   - a confirmation is append-only: one row per target session, so a repeat
 *     confirmation cannot duplicate anything;
 *   - next-year classes that do not exist yet are reported as
 *     `pendingSetup` — they require HOD setup (or another authorised
 *     creation) rather than being silently invented here.
 */

async function requireAdmin(req: AuthRequest, res: Response): Promise<boolean> {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    sendError(res, 'Access denied. Administrator access required.', 403);
    return false;
  }
  return true;
}

interface ClassMapRow {
  department: string;
  departmentName: string;
  year: number;
  section: string;
  studentCount: number;
}

/**
 * Institution-wide (year, section) map for one session, plus the next-year
 * classes that already exist. Study years are evaluated with the session as
 * the calendar, so a preview taken today describes the target session rather
 * than today's clock.
 */
async function buildSessionMap(session: string): Promise<{
  rows: ClassMapRow[];
  courseDuration: number;
  unresolvedStudents: number;
}> {
  const [students, batches, records] = await Promise.all([
    Student.find({}).populate('batch').lean(),
    Batch.find({}).lean(),
    ClassRecord.find({ academicYear: session }).lean(),
  ]);

  const courseDuration = deriveCourseDuration(batches as any[]);
  const departments = await Department.find({}).lean();
  const deptName = new Map<string, string>();
  for (const department of departments as any[]) deptName.set(String(department._id), String(department.name || ''));

  const grouped = new Map<string, ClassMapRow>();
  let unresolvedStudents = 0;

  for (const student of students as any[]) {
    const { year } = getStudyYear(
      {
        batch: student.batch
          ? { name: student.batch.name, startYear: student.batch.startYear, endYear: student.batch.endYear }
          : null,
        admissionYear: student.school?.lateralEntry?.admissionYear || null,
        storedYear: student.year,
        isLateralEntry: student.school?.admissionType === 'LATERAL_ENTRY',
        lateralEntryAdmissionYear: student.school?.lateralEntry?.admissionYear || null,
      },
      { academicYear: session, currentAcademicYear: currentAcademicYear() }
    );
    if (year === null) {
      unresolvedStudents += 1;
      continue;
    }
    const department = String(student.department || '');
    const section = normaliseSection(student.section) || 'A';
    const key = `${department}|${year}|${section}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        department,
        departmentName: deptName.get(department) || '',
        year,
        section,
        studentCount: 0,
      });
    }
    grouped.get(key)!.studentCount += 1;
  }

  // Managed classes with no students still count as classes in that session.
  for (const record of records as any[]) {
    const department = String(record.department || '');
    const year = Number(record.yearOfStudy);
    const section = normaliseSection(record.section);
    const key = `${department}|${year}|${section}`;
    if (!grouped.has(key)) {
      grouped.set(key, {
        department,
        departmentName: deptName.get(department) || '',
        year,
        section,
        studentCount: 0,
      });
    }
  }

  return {
    rows: [...grouped.values()].sort(
      (a, b) => a.departmentName.localeCompare(b.departmentName) || a.year - b.year || a.section.localeCompare(b.section)
    ),
    courseDuration,
    unresolvedStudents,
  };
}

/** Next-year classes that do not exist yet, per department + year + section. */
async function findPendingSetup(
  sourceRows: ClassMapRow[],
  target: string,
  courseDuration: number
): Promise<Array<{ department: string; departmentName: string; year: number; section: string; studentCount: number }>> {
  const targetRecords = (await ClassRecord.find({ academicYear: target }).lean()) as any[];
  const existing = new Set(
    targetRecords.map((record) =>
      `${String(record.department)}|${Number(record.yearOfStudy)}|${normaliseSection(record.section)}`
    )
  );

  const pending: Array<{
    department: string;
    departmentName: string;
    year: number;
    section: string;
    studentCount: number;
  }> = [];

  for (const row of sourceRows) {
    // A cohort past the course duration graduates: it has no next-year class
    // to set up, so it must never be reported as pending setup.
    if (row.year + 1 > courseDuration) continue;
    const key = `${row.department}|${row.year + 1}|${row.section}`;
    if (existing.has(key)) continue;
    pending.push({ ...row, year: row.year + 1 });
  }

  return pending;
}

// ---------------------------------------------------------------------------
// GET /api/academic-year/promotions
// ---------------------------------------------------------------------------

/** Admin + HOD read view: promotion history and the next session's readiness. */
export async function getPromotions(req: AuthRequest, res: Response): Promise<any> {
  try {
    const user = req.user;
    if (!user || (!isLeadershipRole(user.role) && user.role !== ROLES.HOD)) {
      return sendError(res, 'Access denied.', 403);
    }

    const current = currentAcademicYear();
    const target = nextSession(current) || current;
    const source = previousSession(target) || current;

    const [promotions, batches, sourceMap, targetRecords] = await Promise.all([
      AcademicYearPromotion.find({}).sort({ confirmedAt: -1 }).lean(),
      Batch.find({}).lean(),
      buildSessionMap(source),
      ClassRecord.find({ academicYear: target }).lean(),
    ]);

    const targetByKey = new Map<string, any>();
    for (const record of targetRecords as any[]) {
      targetByKey.set(
        `${String(record.department)}|${Number(record.yearOfStudy)}|${normaliseSection(record.section)}`,
        record
      );
    }

    let graduates = 0;
    let ready = 0;
    const requiresSetup: Array<ClassMapRow & { nextYear: number }> = [];
    for (const row of sourceMap.rows) {
      if (row.year + 1 > sourceMap.courseDuration) {
        graduates += 1;
        continue;
      }
      const key = `${row.department}|${row.year + 1}|${row.section}`;
      if (targetByKey.has(key)) ready += 1;
      else requiresSetup.push({ ...row, nextYear: row.year + 1 });
    }

    const confirmed = (promotions as any[]).find((p) => String(p.academicYear) === target) || null;

    return sendSuccess(res, {
      currentAcademicYear: current,
      sourceAcademicYear: source,
      targetAcademicYear: target,
      courseDuration: sourceMap.courseDuration,
      academicYearOptions: academicYearOptions(batches as any[], (promotions as any[]).map((p) => p.academicYear)),
      promotionConfirmed: Boolean(confirmed),
      promotion: confirmed
        ? {
            id: String(confirmed._id),
            academicYear: String(confirmed.academicYear),
            fromAcademicYear: String(confirmed.fromAcademicYear),
            confirmedAt: confirmed.confirmedAt,
            confirmedByName: String(confirmed.confirmedByName || ''),
            completedClassCount: Number(confirmed.completedClassCount || 0),
            pendingSetupCount: Number(confirmed.pendingSetupCount || 0),
          }
        : null,
      summary: {
        total: sourceMap.rows.length,
        graduates,
        ready,
        requiresSetup: requiresSetup.length,
        unresolvedStudents: sourceMap.unresolvedStudents,
      },
      requiresSetup: requiresSetup.slice(0, 50),
      history: (promotions as any[]).slice(0, 20).map((p) => ({
        id: String(p._id),
        academicYear: String(p.academicYear),
        fromAcademicYear: String(p.fromAcademicYear),
        confirmedAt: p.confirmedAt,
        confirmedByName: String(p.confirmedByName || ''),
        completedClassCount: Number(p.completedClassCount || 0),
        pendingSetupCount: Number(p.pendingSetupCount || 0),
      })),
    });
  } catch (err: any) {
    console.error('getPromotions error:', err);
    return sendError(res, 'Failed to load academic year promotion status.', 500);
  }
}

// ---------------------------------------------------------------------------
// POST /api/academic-year/promotions
// ---------------------------------------------------------------------------

/**
 * Admin confirmation that the institution has advanced to `academicYear`.
 *
 * Closes the source session's class records (history preserved), records the
 * confirmation once, and reports the next-year classes that still need HOD
 * setup. It creates no class and changes no student assignment.
 */
export async function confirmPromotion(req: AuthRequest, res: Response): Promise<any> {
  try {
    if (!(await requireAdmin(req, res))) return;

    const body = req.body || {};
    const target = String(body.academicYear || '').trim().replace(/\s+/g, '');
    if (!isValidSession(target)) {
      return sendError(res, 'academicYear must be a consecutive session such as 2027-2028.', 400, {
        code: 'INVALID_ACADEMIC_YEAR',
      });
    }

    const source = previousSession(target);
    if (!source || !isValidSession(source)) {
      return sendError(res, 'Could not derive the previous academic year.', 400, {
        code: 'INVALID_ACADEMIC_YEAR',
      });
    }

    const existing = await AcademicYearPromotion.findOne({ academicYear: target });
    if (existing) {
      return sendError(res, `Promotion to ${target} has already been confirmed.`, 409, {
        code: 'PROMOTION_ALREADY_CONFIRMED',
      });
    }

    // 1. Close the source session's class records — history, not deletion.
    const sourceRecords = (await ClassRecord.find({ academicYear: source }).lean()) as any[];
    let completedClassCount = 0;
    for (const record of sourceRecords) {
      if (String(record.status) !== 'ACTIVE') continue;
      await ClassRecord.updateOne({ _id: record._id }, { $set: { status: 'COMPLETED' } });
      completedClassCount += 1;
    }

    // 2. What the HODs still have to set up for the target session.
    const sourceMap = await buildSessionMap(source);
    const pending = await findPendingSetup(sourceMap.rows, target, sourceMap.courseDuration);

    // 3. Append the confirmation (one row per target session).
    let created: any;
    try {
      created = await AcademicYearPromotion.create({
        academicYear: target,
        fromAcademicYear: source,
        confirmedBy: req.user?.id || null,
        confirmedByName: req.user?.fullName || '',
        completedClassCount,
        pendingSetupCount: pending.length,
        confirmedAt: new Date(),
      });
    } catch (err: any) {
      if (err instanceof ValidationError) {
        return sendError(res, `Promotion to ${target} has already been confirmed.`, 409, {
          code: 'PROMOTION_ALREADY_CONFIRMED',
        });
      }
      throw err;
    }

    await logAudit({
      userId: req.user?.id || null,
      action: 'ACADEMIC_YEAR_PROMOTION_CONFIRM',
      entity: 'AcademicYearPromotion',
      entityId: String((created as any)._id),
      details: {
        academicYear: target,
        fromAcademicYear: source,
        completedClassCount,
        pendingSetupCount: pending.length,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        id: String((created as any)._id),
        academicYear: target,
        fromAcademicYear: source,
        completedClassCount,
        pendingSetupCount: pending.length,
        pendingSetup: pending.slice(0, 50),
        note: 'No class was created or changed. Next-year classes listed in pendingSetup require HOD setup.',
      },
      `Academic year promoted to ${target}.`,
      201
    );
  } catch (err: any) {
    console.error('confirmPromotion error:', err);
    return sendError(res, 'Failed to confirm the academic year promotion.', 500);
  }
}
