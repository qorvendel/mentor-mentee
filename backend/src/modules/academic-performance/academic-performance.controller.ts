import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { InternalMark } from '../../models/index.js';
import { loadAccessibleStudent } from '../../utils/access.util.js';
import { parseSemesterNumber } from '../../utils/validation.util.js';
import { getMarkEntryPermissionState } from '../internal-marks/mark-entry-permission.service.js';
import { computeAcademicPerformance } from './academic-performance.service.js';

/**
 * ACADEMIC PERFORMANCE INTELLIGENCE — read-only HTTP surface
 * ===========================================================================
 * Authorisation is IDENTICAL to the existing internal-marks read
 * (`internal-marks.controller.ts :: getInternalMarks`), because it exposes the
 * very same stored rows:
 *
 *   1. router-level `authenticate` (JWT),
 *   2. handler-level `loadAccessibleStudent`, which resolves
 *        ADMIN   -> any student (institution-wide),
 *        STUDENT -> only their own record,
 *        FACULTY -> only students with an ACTIVE MentorAssignment to them,
 *        HOD     -> only students in the HOD's own department,
 *        any other role (incl. PRINCIPAL) -> 403,
 *   3. no write of any kind: this endpoint never mutates a mark, and the
 *      Admin-controlled MarkEntryPermission window is irrelevant to a read.
 *
 * The scope is therefore enforced on the SERVER for every request. A client
 * cannot reach another student's marks by calling this route directly, and the
 * PRINCIPAL role keeps its existing view-only institution-wide rules (which,
 * exactly as before, do NOT include reading internal marks).
 *
 * All arithmetic happens in the pure `academic-performance.service.ts`, so this
 * handler stays a thin, scope-checked pass-through.
 */
export async function getStudentPerformance(req: AuthRequest, res: Response) {
  try {
    const studentId = String(req.params.studentId ?? '');
    const { student, decision } = await loadAccessibleStudent(req.user, studentId);
    if (!student) return sendError(res, decision.message, decision.status);

    const filter: Record<string, any> = { student: student._id };
    if (req.query.semester !== undefined && req.query.semester !== '') {
      const sem = parseSemesterNumber(req.query.semester);
      if (!sem.ok) return sendError(res, sem.error!, 400);
      filter.semesterNumber = sem.value;
    }

    const rows = await InternalMark.find(filter).sort({ semesterNumber: 1, subjectCode: 1 });

    // Same server-authoritative window state the marks panel already renders,
    // so a single load can drive both the entry controls and this analysis.
    const permission = await getMarkEntryPermissionState();

    const performance = computeAcademicPerformance(
      rows.map((r: any) => ({
        semesterNumber: r.semesterNumber,
        subjectCode: r.subjectCode,
        subjectName: r.subjectName,
        ia1: r.ia1 ?? null,
        ia2: r.ia2 ?? null,
        endSem: r.endSem ?? null,
        updatedByName: r.updatedByName || '',
        updatedAt: r.updatedAt,
      }))
    );

    return sendSuccess(res, {
      student: {
        id: student._id.toString(),
        registerNumber: student.registerNumber,
        fullName: student.fullName,
      },
      permission,
      performance,
    });
  } catch (err: any) {
    console.error('getStudentPerformance error:', err);
    return sendError(res, 'Unable to load academic performance.', 500);
  }
}
