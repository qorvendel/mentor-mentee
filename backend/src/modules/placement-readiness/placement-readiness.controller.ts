import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { PlacementPreparation, Student, MentorAssignment } from '../../models/index.js';
import {
  EDITABLE_PREPARATION_CATEGORIES,
  PREPARATION_CATEGORIES,
  PREPARATION_CATEGORY_HINT,
  PREPARATION_CATEGORY_LABEL,
  PREPARATION_STATUS_LABEL,
  isEditablePreparationCategory,
  isPreparationCategory,
  isPreparationStatus,
  type PreparationCategory,
} from '../../models/PlacementPreparation.model.js';
import { ROLES } from '../../config/constants.js';
import { buildScopedStudentFilter, loadAccessibleStudent } from '../../utils/access.util.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { isValidId } from '../../services/localId.js';
import { buildReadinessView, summariseStoredItems } from './placement-readiness.service.js';

/**
 * PLACEMENT READINESS TRACKER (STEP 12) — HTTP surface
 * ===========================================================================
 * SCOPE (enforced HERE, on the server, never only in the UI)
 * ---------------------------------------------------------------------------
 *   STUDENT   -> own readiness checklist (read + own editable categories)
 *   FACULTY   -> readiness of their ACTIVE mentees only
 *   HOD       -> readiness of students in their own department
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (writes refused by the route)
 *
 * WHAT THE CLIENT MAY SEND: a status (NOT_RECORDED | IN_PROGRESS | COMPLETED)
 * and an optional note for ONE editable category. Everything else is derived
 * or stamped server-side: the CERTIFICATIONS and ACADEMIC_ELIGIBILITY
 * categories are computed from existing records and are NEVER writable, the
 * identity of who updated an item comes from the token, and no readiness
 * percentage is ever produced or accepted.
 */

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

/** The honesty policy shipped with every readiness payload. */
const READINESS_POLICY = Object.freeze({
  scoring: 'No readiness percentage exists: with no approved scoring model, status is a checklist/category state (Not recorded / In progress / Completed).',
  derived:
    'Verified Certifications and Academic Eligibility are derived server-side from existing records and cannot be edited through this API. Missing data is reported as “not recorded”, never as failure or success.',
  eligibility:
    'The only official placement eligibility rule documented in this system is final-year scope (placement tracking applies to year-4 students). No other requirement is invented here.',
});

/* ==========================================================================
 * GET /api/placement-readiness/student/:studentId
 * ========================================================================== */

export async function getStudentPreparation(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentId = String((req.params as any)?.studentId || '').trim();
    if (!studentId) return sendError(res, 'studentId is required.', 400);

    let student: any = null;
    let scopeLabel = '';

    if (user.role === ROLES.PRINCIPAL) {
      // The Principal holds institution-wide READ; `checkStudentAccess` has no
      // PRINCIPAL branch, so the read follows the same explicit pattern the
      // follow-up surface uses. Writes never reach here (route-authorized).
      if (isValidId(studentId)) student = await Student.findById(studentId);
      if (!student) {
        student = await Student.findOne({ registerNumber: studentId.toUpperCase() });
      }
      if (!student) return sendError(res, 'Student record not found.', 404);
      scopeLabel = 'Institution-wide (read-only)';
    } else {
      const loaded = await loadAccessibleStudent(user, studentId);
      if (!loaded.student) return sendError(res, loaded.decision.message, loaded.decision.status);
      student = loaded.student;
      scopeLabel =
        user.role === ROLES.STUDENT
          ? 'Your own record'
          : user.role === ROLES.HOD
            ? 'Own department'
            : user.role === ROLES.FACULTY
              ? 'Assigned mentee'
              : 'Institution-wide';
    }

    const doc = (await PlacementPreparation.findOne({ student: student._id }).lean()) as any;
    const view = await buildReadinessView(student, doc?.items || []);

    const department: any = student.department || {};
    return sendSuccess(res, {
      scope: { role: user.role, label: scopeLabel, canManage: user.role !== ROLES.PRINCIPAL },
      student: {
        id: toId(student._id),
        fullName: student.fullName || '',
        registerNumber: student.registerNumber || '',
        departmentName: department.name || '',
        year: typeof student.year === 'number' ? student.year : null,
        section: student.section || '',
      },
      categories: view.categories,
      summary: view.summary,
      nextActions: view.nextActions,
      careerGoals: view.careerGoals,
      policy: READINESS_POLICY,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getStudentPreparation error:', err);
    return sendError(res, 'Failed to load placement readiness.', 500);
  }
}

/* ==========================================================================
 * GET /api/placement-readiness/students — mentee-wise / department overview
 * ========================================================================== */

export async function getPreparationList(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);
  if (user.role === ROLES.STUDENT) {
    return sendError(res, 'Access denied: this overview is for mentors and administrators.', 403);
  }

  try {
    const q = req.query as Record<string, string>;
    const pageNum = Math.max(1, parseInt(q.page || '1', 10) || 1);
    const rawLimit = parseInt(q.limit || '25', 10);
    const limitNum = Math.min(200, Math.max(1, Number.isNaN(rawLimit) ? 25 : rawLimit));
    const search = (q.search || '').trim().toLowerCase();

    const studentFilter =
      user.role === ROLES.PRINCIPAL ? {} : await buildScopedStudentFilter(user);
    const scope =
      user.role === ROLES.ADMIN || user.role === ROLES.DIRECTOR
        ? { role: user.role, label: 'Institution-wide', description: 'Every student across all departments.' }
        : user.role === ROLES.PRINCIPAL
          ? { role: 'PRINCIPAL', label: 'Institution-wide (read-only)', description: 'Every student across all departments. Editing is not available.' }
          : user.role === ROLES.HOD
            ? { role: 'HOD', label: 'Own department', description: 'Students in your own department only.' }
            : { role: 'FACULTY', label: 'Assigned mentees', description: 'Only students with an active mentor assignment to you.' };

    const students = (await Student.find(studentFilter)
      .select('_id fullName registerNumber year section department')
      .populate('department', 'name code')
      .sort({ fullName: 1 })
      .lean()) as any[];

    const studentIds = students.map((s) => s._id);
    const [preparations, assignments] = await Promise.all([
      studentIds.length
        ? (PlacementPreparation.find({ student: { $in: studentIds } }).lean() as unknown as Promise<any[]>)
        : Promise.resolve([]),
      studentIds.length
        ? (MentorAssignment.find({ student: { $in: studentIds }, status: 'ACTIVE' }).populate({
            path: 'mentor',
            populate: { path: 'user', select: 'fullName' },
          }) as unknown as Promise<any[]>)
        : Promise.resolve([]),
    ]);
    const prepByStudent = new Map<string, any>(
      preparations.map((p) => [toId(p.student), p])
    );
    const mentorByStudent = new Map<string, string>();
    for (const asg of assignments as any[]) {
      const sid = toId(asg.student);
      if (mentorByStudent.has(sid)) continue;
      const name = asg.mentor?.user?.fullName || '';
      if (name) mentorByStudent.set(sid, name);
    }

    const rows = students
      .map((s) => {
        const sid = toId(s._id);
        const dept: any = s.department || {};
        const summary = summariseStoredItems(prepByStudent.get(sid)?.items || []);
        return {
          student: {
            id: sid,
            fullName: s.fullName || '',
            registerNumber: s.registerNumber || '',
            departmentName: dept.name || '',
            year: typeof s.year === 'number' ? s.year : null,
            section: s.section || '',
            currentMentorName: mentorByStudent.get(sid) || '',
          },
          summary: {
            completed: summary.completed,
            inProgress: summary.inProgress,
            notRecorded: summary.notRecorded,
            totalEditable: EDITABLE_PREPARATION_CATEGORIES.length,
          },
          statuses: summary.statuses,
        };
      })
      .filter((row) => {
        if (!search) return true;
        const haystack = `${row.student.fullName} ${row.student.registerNumber}`.toLowerCase();
        return haystack.includes(search);
      });

    const total = rows.length;
    const pages = Math.max(1, Math.ceil(total / limitNum));
    const start = (pageNum - 1) * limitNum;

    return sendSuccess(res, {
      scope,
      items: rows.slice(start, start + limitNum),
      categories: EDITABLE_PREPARATION_CATEGORIES.map((c) => ({
        value: c,
        label: PREPARATION_CATEGORY_LABEL[c],
        hint: PREPARATION_CATEGORY_HINT[c],
      })),
      policy: READINESS_POLICY,
      pagination: { page: pageNum, limit: limitNum, total, pages, hasMore: pageNum < pages },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getPreparationList error:', err);
    return sendError(res, 'Failed to load the placement readiness overview.', 500);
  }
}

/* ==========================================================================
 * PUT /api/placement-readiness/student/:studentId/items/:category
 * ========================================================================== */

export async function updatePreparationItem(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentId = String((req.params as any)?.studentId || '').trim();
    const category = String((req.params as any)?.category || '').trim();
    const body = (req.body || {}) as any;

    if (!isPreparationCategory(category)) {
      return sendError(
        res,
        `category must be one of: ${PREPARATION_CATEGORIES.join(', ')}.`,
        400
      );
    }
    // The two derived categories come from existing records; a client may
    // never write them (not a 404 — the category exists, the write is refused).
    if (!isEditablePreparationCategory(category)) {
      return sendError(
        res,
        `${category} is derived by the server from existing records and cannot be edited.`,
        409
      );
    }
    if (!isPreparationStatus(body.status)) {
      return sendError(
        res,
        `status must be one of: ${Object.keys(PREPARATION_STATUS_LABEL).join(', ')}.`,
        400
      );
    }
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 500) return sendError(res, 'note must be at most 500 characters.', 400);

    // Client-supplied identity fields are never trusted.
    for (const forbidden of ['updatedBy', 'updatedByName', 'updatedAt', 'source', 'percentage', 'score']) {
      if (body[forbidden] !== undefined) {
        return sendError(res, `${forbidden} is derived by the server and cannot be supplied.`, 400);
      }
    }

    const loaded = await loadAccessibleStudent(user, studentId);
    if (!loaded.student) return sendError(res, loaded.decision.message, loaded.decision.status);
    const student = loaded.student;

    let doc: any = (await PlacementPreparation.findOne({ student: student._id }).lean()) as any;
    const before = (doc?.items || []).find((i: any) => i.category === category);
    const beforeStatus = before?.status || 'NOT_RECORDED';

    const items: any[] = (doc?.items || []).filter((i: any) => i.category !== category);
    items.push({
      category: category as PreparationCategory,
      status: body.status,
      note,
      updatedBy: user.id,
      updatedByName: user.fullName || user.username || '',
      updatedAt: new Date().toISOString(),
    });

    if (doc) {
      await PlacementPreparation.updateOne(
        { _id: doc._id },
        { $set: { items, updatedBy: user.id } }
      );
    } else {
      doc = (await PlacementPreparation.create({
        student: student._id,
        department: student.department,
        registerNumber: student.registerNumber || '',
        items,
        createdBy: user.id,
      })) as any;
    }

    logAudit({
      userId: user.id,
      action: 'PLACEMENT_PREP_UPDATE',
      entity: 'PlacementPreparation',
      entityId: toId(doc?._id),
      details: {
        student: toId(student._id),
        category,
        from: beforeStatus,
        to: body.status,
      },
      req,
    });

    const fresh = (await PlacementPreparation.findOne({ student: student._id }).lean()) as any;
    const view = await buildReadinessView(student, fresh?.items || []);

    return sendSuccess(
      res,
      {
        categories: view.categories,
        summary: view.summary,
        nextActions: view.nextActions,
        careerGoals: view.careerGoals,
      },
      `${PREPARATION_CATEGORY_LABEL[category as PreparationCategory]} updated.`
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid placement preparation record.', 400);
    }
    console.error('updatePreparationItem error:', err);
    return sendError(res, 'Failed to update the preparation item.', 500);
  }
}

/** Re-exported for tests and future surfaces that need the vocabulary. */
export { PREPARATION_CATEGORIES, isPreparationCategory };
