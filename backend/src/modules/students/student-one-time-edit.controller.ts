import { Response } from 'express';
import {
  Student,
  AcademicRecord,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { isValidId, toLocalId } from '../../services/localId.js';

/**
 * One-time student editing per semester.
 *
 * Students may edit ONE field (remarks) per semester. After a successful save,
 * the semester is locked (EDITED_AND_LOCKED) and further changes must go
 * through the Academic Correction Request workflow.
 *
 * CGPA, SGPA and arrear fields are faculty-owned and are NOT editable through
 * this endpoint. They require an Academic Edit Request approved by a mentor.
 */

interface OneTimeEditRequestBody {
  remarks?: string;
}

/**
 * PATCH /api/students/:id/semester/:semesterNumber/one-time-edit
 * Student edits the remarks field for one semester (one-time permission).
 */
export async function updateSemesterRemarks(req: AuthRequest, res: Response) {
  try {
    if (req.user?.role !== ROLES.STUDENT) {
      return sendError(res, 'Only a student can perform a one-time semester edit.', 403);
    }

    const studentId = req.params.id;
    const semesterNumberRaw = req.params.semesterNumber;

    if (!isValidId(studentId)) {
      return sendError(res, 'Invalid student identifier.', 400);
    }

    const semesterResult = parseSemesterNumber(semesterNumberRaw);
    if (!semesterResult.ok) {
      return sendError(res, semesterResult.error as string, 400);
    }
    const semesterNumber = semesterResult.value as number;

    const { remarks } = req.body as OneTimeEditRequestBody;
    const remarksValue = remarks !== undefined ? String(remarks).trim() : '';

    // Validate remarks length
    if (remarksValue.length > 1000) {
      return sendError(res, 'Remarks must not exceed 1000 characters.', 400);
    }

    // Resolve the student record (self only)
    const student = await Student.findById(toLocalId(studentId));
    if (!student) {
      return sendError(res, 'Student record not found.', 404);
    }

    // Verify the authenticated user owns this student record
    if (student.user?.toString() !== req.user!.id) {
      // Also accept if the token's studentId matches
      const tokenStudentId = (req.user as any)?.studentId;
      if (tokenStudentId !== student._id.toString()) {
        return sendError(res, 'You can only edit your own academic records.', 403);
      }
    }

    // Load the existing academic record for this semester
    const existing = await AcademicRecord.findOne({
      student: student._id,
      semesterNumber,
    });

    if (!existing) {
      return sendError(
        res,
        `No academic record found for Semester 0${semesterNumber}.`,
        404
      );
    }

    // One-time editing state machine
    const currentStatus = existing.studentEditStatus || 'NOT_EDITED';

    if (currentStatus === 'EDITED_AND_LOCKED') {
      return sendError(
        res,
        'This semester has already been edited once. Direct editing is locked. Use Request Correction to propose changes.',
        403
      );
    }

    if (currentStatus === 'CORRECTION_PENDING') {
      return sendError(
        res,
        'A correction request is already pending for this semester. Wait for the review decision.',
        403
      );
    }

    if (currentStatus === 'CORRECTION_APPROVED') {
      return sendError(
        res,
        'A correction was approved for this semester. Direct editing is locked.',
        403
      );
    }

    if (currentStatus === 'CORRECTION_REJECTED') {
      return sendError(
        res,
        'A correction request was rejected for this semester. Direct editing is locked.',
        403
      );
    }

    // currentStatus === 'NOT_EDITED' — proceed with the one-time edit

    // Atomic write: update remarks and set lock status only if still NOT_EDITED
    const updated = await AcademicRecord.findOneAndUpdate(
      {
        student: student._id,
        semesterNumber,
        $or: [{ studentEditStatus: 'NOT_EDITED' }, { studentEditStatus: { $exists: false } }],
      },
      {
        $set: {
          remarks: remarksValue,
          studentEditStatus: 'EDITED_AND_LOCKED',
        },
      },
      { new: true }
    );

    if (!updated) {
      return sendError(
        res,
        'This semester has already been edited once. Direct editing is locked. Use Request Correction to propose changes.',
        403
      );
    }

    await logAudit({
      userId: req.user!.id,
      action: 'ONE_TIME_SEMESTER_EDIT',
      entity: 'ACADEMIC_RECORD',
      entityId: updated._id.toString(),
      details: {
        registerNumber: student.registerNumber,
        semesterNumber,
        field: 'remarks',
        previousStatus: currentStatus,
        newStatus: 'EDITED_AND_LOCKED',
      },
      req,
    });

    return sendSuccess(
      res,
      {
        semesterNumber: updated.semesterNumber,
        remarks: updated.remarks,
        studentEditStatus: updated.studentEditStatus,
        message: 'Semester record updated. This semester is now locked for direct editing. Use Request Correction for further changes.',
      },
      'Semester record edited successfully. One-time permission consumed.',
    );
  } catch (err: any) {
    console.error('updateSemesterRemarks error:', err);
    return sendError(res, 'Failed to edit semester record.', 500);
  }
}

function parseSemesterNumber(value: unknown): { ok: boolean; value?: number; error?: string } {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 8) {
    return { ok: false, error: 'Semester must be a number between 1 and 8.' };
  }
  return { ok: true, value: num };
}
