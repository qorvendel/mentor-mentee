import { Response } from 'express';
import {
  MonthlyProgress,
  Student,
  Faculty,
  MentorAssignment,
  Department,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import {
  checkStudentAccess,
  loadAccessibleStudent,
  toIdString,
} from '../../utils/access.util.js';
import { isValidAcademicYear } from '../../utils/academicYear.util.js';
import {
  accessibleStudentIds,
  buildRecordScopeFilter,
  parseRecordScopeQuery,
  resolveRecordScope,
  scopeErrorMessage,
  scopeFieldsForWrite,
  withAccessibleStudentFilter,
} from '../../utils/recordScope.util.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';

function parseListPaging(page: unknown, limit: unknown, defaultLimit = 25) {
  const pageNum = Math.max(1, parseInt(String(page || '1'), 10) || 1);
  const rawLimit = parseInt(String(limit || String(defaultLimit)), 10);
  const limitNum = Math.min(200, Math.max(1, Number.isNaN(rawLimit) ? defaultLimit : rawLimit));
  return { pageNum, limitNum };
}

/** Department + validated session fields for a NEW progress row. */
async function scopeFieldsForStudentRecord(student: any, academicYear: unknown) {
  const departmentId = toIdString(student?.department) || toIdString(student?.departmentId) || '';
  const department = departmentId
    ? await Department.findById(departmentId).select('code').lean()
    : null;
  const source =
    department || (departmentId ? { _id: departmentId, code: student?.departmentCode } : null);
  return scopeFieldsForWrite(source, academicYear);
}

/** Shared row mapping for the per-student and the scoped list surface. */
function formatProgressRow(mp: any, studentId: string) {
  const mentor = mp.mentor || {};
  const mentorUser = mentor.user || {};

  return {
    id: mp._id.toString(),
    _id: mp._id.toString(),
    student_id: studentId,
    mentor_id: mentor._id ? mentor._id.toString() : '',
    academic_year: mp.academicYear,
    month_name: mp.monthName,
    academic_rating: mp.academicRating,
    academic_notes: mp.academicNotes || '',
    placement_rating: mp.placementRating,
    placement_notes: mp.placementNotes || '',
    ec_rating: mp.ecRating,
    ec_notes: mp.ecNotes || '',
    innovation_rating: mp.innovationRating,
    innovation_notes: mp.innovationNotes || '',
    skill_rating: mp.skillRating,
    skill_notes: mp.skillNotes || '',
    mentor_name: mentorUser.fullName || '',
    mentor_designation: mentor.designation || '',
    created_at: mp.createdAt,
    ...(mp.departmentId ? { departmentId: String(mp.departmentId), department_id: String(mp.departmentId) } : {}),
    ...(mp.departmentCode ? { departmentCode: mp.departmentCode, department_code: mp.departmentCode } : {}),
    ...(mp.academicYear ? { academicYear: mp.academicYear } : {}),
  };
}

/**
 * Scoped monthly-progress ledger for Admin / HOD / Faculty / Principal.
 * The per-student route below keeps its existing raw-array response.
 */
export async function getAllMonthlyProgress(req: AuthRequest, res: Response) {
  try {
    const q = req.query as Record<string, any>;
    const { pageNum, limitNum } = parseListPaging(q.page, q.limit);
    const requested = parseRecordScopeQuery(q);
    const scope = Object.keys(requested).length
      ? await resolveRecordScope(req.user, requested)
      : {};
    const accessible = await accessibleStudentIds(req.user);

    const extra: Record<string, any> = {};
    if (q.studentId) {
      const studentId = String(q.studentId).trim();
      let student: any = null;
      if (isValidId(studentId)) student = await Student.findById(studentId);
      if (!student) student = await Student.findOne({ registerNumber: studentId.toUpperCase() });
      if (!student) {
        return sendSuccess(res, { records: [], total: 0, page: pageNum, limit: limitNum, pages: 1 });
      }
      const id = String(student._id);
      if (accessible !== null && !accessible.includes(id)) {
        return sendError(res, 'Access denied: student is outside your scope.', 403);
      }
      // Keep the drill-down in `$and` so the role filter applied below cannot
      // overwrite it on the same `student` path.
      extra.$and = [{ student: student._id }];
    }

    const base = buildRecordScopeFilter(scope, extra);
    const filter = withAccessibleStudentFilter(base, accessible, 'student');

    const total = await MonthlyProgress.countDocuments(filter);
    const docs = await MonthlyProgress.find(filter)
      .populate({ path: 'mentor', populate: { path: 'user' } })
      .sort({ createdAt: -1 })
      .skip((pageNum - 1) * limitNum)
      .limit(limitNum);

    return sendSuccess(res, {
      records: docs.map((mp: any) => formatProgressRow(mp, toIdString(mp.student) || '')),
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.max(1, Math.ceil(total / limitNum)),
    });
  } catch (err: any) {
    const scopeError = scopeErrorMessage(err);
    if (scopeError) return sendError(res, scopeError.message, scopeError.statusCode);
    console.error('getAllMonthlyProgress error:', err);
    return sendError(res, 'Failed to fetch monthly progress records.', 500);
  }
}

export async function getMonthlyProgress(req: AuthRequest, res: Response) {
  const studentId = req.params.studentId as string;

  try {
    // Resolve AND authorise the target student through the shared access
    // utility. Previously any authenticated caller could read another
    // student's private monthly evaluations by supplying their id/reg number.
    const { student, decision } = await loadAccessibleStudent(req.user, studentId);
    if (!student) {
      return sendError(res, decision.message, decision.status);
    }

    const progressDocs = await MonthlyProgress.find({ student: student._id })
      .populate({ path: 'mentor', populate: { path: 'user' } })
      .sort({ createdAt: -1 });

    const progressList = progressDocs.map((mp: any) =>
      formatProgressRow(mp, String(student._id))
    );

    return sendSuccess(res, progressList);
  } catch (err: any) {
    console.error('getMonthlyProgress error:', err);
    return sendError(res, 'Failed to fetch monthly progress records.', 500);
  }
}

export async function createMonthlyProgress(req: AuthRequest, res: Response) {
  const {
    studentId,
    academicYear,
    monthName,
    academicRating,
    academicNotes,
    placementRating,
    placementNotes,
    ecRating,
    ecNotes,
    innovationRating,
    innovationNotes,
    skillRating,
    skillNotes,
  } = req.body;

  if (!studentId || !academicYear || !monthName) {
    return sendError(res, 'Student ID, academic year, and month name are required.', 400);
  }
  if (!isValidAcademicYear(academicYear)) {
    return sendError(
      res,
      'academicYear must be a consecutive YYYY-YYYY session, e.g. 2026-2027.',
      400
    );
  }

  try {
    let student = null;
    if (isValidId(studentId)) {
      student = await Student.findById(studentId);
    }
    if (!student) {
      student = await Student.findOne({ registerNumber: studentId });
    }
    if (!student) {
      return sendError(res, 'Student record not found.', 404);
    }

    // A faculty/HOD caller must be within their own scope. Without this the
    // shared create endpoint let either role write a record for an arbitrary
    // student (and, via the fallback below, tag it with that student's mentor).
    const access = await checkStudentAccess(req.user, student);
    if (!access.allowed) {
      return sendError(res, access.message, access.status);
    }

    let mentorDoc = null;
    if (req.user?.facultyId) {
      if (isValidId(req.user.facultyId)) {
        mentorDoc = await Faculty.findById(req.user.facultyId);
      } else {
        mentorDoc = await Faculty.findOne({ employeeId: req.user.facultyId });
      }
    }

    if (!mentorDoc) {
      // A FACULTY caller must use their own faculty identity. Never fall back
      // to some other active mentor for a student they cannot access.
      if (req.user?.role === ROLES.FACULTY) {
        return sendError(res, 'Faculty record not found for your account.', 404);
      }
      const activeAsg = await MentorAssignment.findOne({
        student: student._id,
        status: 'ACTIVE',
      });
      if (!activeAsg) {
        return sendError(res, 'Student has no active mentor assigned.', 400);
      }
      mentorDoc = await Faculty.findById(activeAsg.mentor);
    }

    if (!mentorDoc) {
      return sendError(res, 'Active mentor not found.', 400);
    }

    const scopeFields = await scopeFieldsForStudentRecord(student, academicYear);
    const progress = await MonthlyProgress.create({
      student: student._id,
      mentor: mentorDoc._id,
      ...scopeFields,
      monthName,
      academicRating: academicRating ? parseInt(academicRating, 10) : 3,
      academicNotes: academicNotes || '',
      placementRating: placementRating ? parseInt(placementRating, 10) : 3,
      placementNotes: placementNotes || '',
      ecRating: ecRating ? parseInt(ecRating, 10) : 3,
      ecNotes: ecNotes || '',
      innovationRating: innovationRating ? parseInt(innovationRating, 10) : 3,
      innovationNotes: innovationNotes || '',
      skillRating: skillRating ? parseInt(skillRating, 10) : 3,
      skillNotes: skillNotes || '',
    });

    await logAudit({
      userId: req.user!.id,
      action: 'ADD_MONTHLY_PROGRESS',
      entity: 'MONTHLY_PROGRESS',
      entityId: progress._id.toString(),
      details: {
        studentId: student._id.toString(),
        registerNumber: student.registerNumber,
        monthName,
        academicYear: scopeFields.academicYear,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        progressId: progress._id.toString(),
        studentId: student._id.toString(),
        ...scopeFields,
        monthName,
      },
      'Monthly progress evaluation saved successfully.',
      201
    );
  } catch (err: any) {
    console.error('createMonthlyProgress error:', err);
    return sendError(res, 'Failed to save monthly progress evaluation.', 500);
  }
}
