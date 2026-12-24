import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { Student, StudentGoal } from '../../models/index.js';
import {
  DUE_STATES,
  DUE_STATE_LABEL,
  type DueState,
} from '../../models/MentorActionItem.model.js';
import {
  GOAL_CATEGORIES,
  isGoalCategory,
  type GoalCategory,
} from '../../models/StudentGoal.model.js';
import { ACTION_STATUSES, ACTION_STATUS_LABEL, isActionStatus } from '../../models/MentorActionItem.model.js';
import { ROLES } from '../../config/constants.js';
import { buildScopedStudentFilter, loadAccessibleStudent } from '../../utils/access.util.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { isValidId } from '../../services/localId.js';
import { deriveActionState, type ActionState } from '../follow-ups/follow-up.service.js';
import {
  derivePlanProgress,
  goalStatusLabel,
  isValidCalendarDate,
  PLAN_PROGRESS_POLICY_NOTE,
} from './growth-plan.service.js';

/**
 * STUDENT GROWTH PLAN — HTTP surface (Step 10)
 * ================================================
 * SCOPE (enforced HERE, on the server, never only in the UI)
 * ---------------------------------------------------------------------------
 *   STUDENT   -> own goals, READ-ONLY
 *   FACULTY   -> goals of their ACTIVE mentees only
 *   HOD       -> goals of students in their own department
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (writes refused by the route)
 *
 * WRITES (create/update/delete) are ADMIN/HOD/FACULTY only and additionally
 * pass the student through the CENTRAL `loadAccessibleStudent` check.
 *
 * WHAT THE CLIENT MAY SEND: a student id, one of the 5 mentoring-domain
 * categories, a title, a description, a "YYYY-MM-DD" target date, a note and
 * a validated status. Everything else is derived or stamped server-side:
 * `status` on create is always OPEN, `createdBy`/`createdByName` come from
 * the token, completion identity is stamped from the token, and plan progress
 * / urgency are never accepted from the client.
 */

/* ==========================================================================
 * Small helpers
 * ========================================================================== */

function parsePaging(page: string | undefined, limit: string | undefined, defaultLimit: number) {
  const pageNum = Math.max(1, parseInt(page || '1', 10) || 1);
  const rawLimit = parseInt(limit || String(defaultLimit), 10);
  const limitNum = Math.min(200, Math.max(1, Number.isNaN(rawLimit) ? defaultLimit : rawLimit));
  return { pageNum, limitNum };
}

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const label = (value: any): string => (typeof value === 'string' ? value : '');

interface GoalScope {
  role: string;
  label: string;
  description: string;
  /** True for ADMIN/HOD/FACULTY: the route already refused STUDENT/PRINCIPAL. */
  canManage: boolean;
}

/**
 * Resolve the Student filter for the caller's role. PRINCIPAL is handled
 * explicitly so the Principal keeps institution-wide READ visibility while
 * every write route refuses them (same pattern as the follow-up surface).
 */
async function resolveGoalScope(
  user: NonNullable<AuthRequest['user']>
): Promise<{ studentFilter: Record<string, any>; scope: GoalScope }> {
  switch (user.role) {
    case ROLES.ADMIN:
      return {
        studentFilter: {},
        scope: {
          role: 'ADMIN',
          label: 'Institution-wide',
          description: 'Every growth-plan goal across all departments.',
          canManage: true,
        },
      };
    case ROLES.DIRECTOR:
      return {
        studentFilter: {},
        scope: {
          role: 'DIRECTOR',
          label: 'Institution-wide',
          description: 'Every growth-plan goal across all departments.',
          canManage: true,
        },
      };
    case ROLES.PRINCIPAL:
      return {
        studentFilter: {},
        scope: {
          role: 'PRINCIPAL',
          label: 'Institution-wide (read-only)',
          description: 'Every growth-plan goal across all departments. Editing is not available.',
          canManage: false,
        },
      };
    case ROLES.HOD:
      return {
        studentFilter: await buildScopedStudentFilter(user),
        scope: {
          role: 'HOD',
          label: 'Own department',
          description: 'Growth-plan goals of students in your own department only.',
          canManage: true,
        },
      };
    case ROLES.FACULTY:
      return {
        studentFilter: await buildScopedStudentFilter(user),
        scope: {
          role: 'FACULTY',
          label: 'Assigned mentees',
          description: 'Only students with an active mentor assignment to you.',
          canManage: true,
        },
      };
    default:
      return {
        studentFilter: await buildScopedStudentFilter(user),
        scope: {
          role: 'STUDENT',
          label: 'Your own record',
          description: 'Growth-plan goals recorded about you. Editing is not available.',
          canManage: false,
        },
      };
  }
}

/** Urgency ordering used for the default sort (overdue first). */
const DUE_STATE_ORDER: Record<DueState, number> = {
  OVERDUE: 0,
  DUE_TODAY: 1,
  DUE_SOON: 2,
  SCHEDULED: 3,
  CLOSED: 4,
};

function toWireGoal(goal: any, student: any, state: ActionState) {
  const dept: any = student?.department || {};
  return {
    _id: toId(goal._id),
    category: label(goal.category) || GOAL_CATEGORIES[0],
    categoryLabel: label(goal.category) || GOAL_CATEGORIES[0],
    title: label(goal.title),
    description: label(goal.description),
    targetDate: label(goal.targetDate),
    status: label(goal.status),
    statusLabel: goalStatusLabel(goal.status),
    note: label(goal.note),
    isOverdue: state.isOverdue,
    dueState: state.dueState,
    dueStateLabel: state.dueStateLabel,
    daysUntilDue: state.daysUntilDue,
    student: student
      ? {
          id: toId(student._id),
          fullName: label(student.fullName),
          registerNumber: label(student.registerNumber),
          departmentName: label(dept.name),
          year: typeof student.year === 'number' ? student.year : null,
          section: label(student.section),
        }
      : null,
    createdByName: label(goal.createdByName),
    completedAt: label(goal.completedAt) || null,
    updatedAt: goal.updatedAt ? new Date(goal.updatedAt).toISOString() : null,
  };
}

/* ==========================================================================
 * GET /api/growth-plans
 * ========================================================================== */

export async function getGrowthPlans(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const q = req.query as Record<string, string>;
    const { pageNum, limitNum } = parsePaging(q.page, q.limit, 25);
    const search = (q.search || '').trim().toLowerCase();
    const statusFilter = (q.status || '').trim();
    const categoryFilter = (q.category || '').trim();
    const dueStateFilter = (q.dueState || '').trim();
    const studentFilterParam = (q.studentId || '').trim();

    if (statusFilter && !isActionStatus(statusFilter)) {
      return sendError(res, `status must be one of: ${ACTION_STATUSES.join(', ')}.`, 400);
    }
    if (categoryFilter && !isGoalCategory(categoryFilter)) {
      return sendError(res, `category must be one of the 5 mentoring domains.`, 400);
    }
    if (dueStateFilter && !(DUE_STATES as readonly string[]).includes(dueStateFilter)) {
      return sendError(res, `dueState must be one of: ${DUE_STATES.join(', ')}.`, 400);
    }

    const { studentFilter, scope } = await resolveGoalScope(user);

    // ---- resolve the scoped student set (ONE source for filter + identity) --
    let scopedStudents: any[];
    if (studentFilterParam) {
      // Optional drill-down to ONE student. The requested id is re-checked
      // against the caller's scope here, never trusted from the query string.
      if (!isValidId(studentFilterParam)) {
        return sendError(res, 'studentId must be a valid student id.', 400);
      }
      if (user.role === ROLES.PRINCIPAL) {
        // The Principal holds institution-wide READ but `loadAccessibleStudent`
        // has no PRINCIPAL branch, so the read here follows the same explicit
        // pattern as the scope resolution above.
        const principalStudent = (await Student.findById(studentFilterParam)
          .select('_id fullName registerNumber year section department')
          .populate('department', 'name code')
          .lean()) as any;
        if (!principalStudent) return sendError(res, 'Student record not found.', 404);
        scopedStudents = [principalStudent];
      } else {
        const { student, decision } = await loadAccessibleStudent(user, studentFilterParam);
        if (!student) return sendError(res, decision.message, decision.status);
        scopedStudents = [
          (await Student.findById(student._id)
            .select('_id fullName registerNumber year section department')
            .populate('department', 'name code')
            .lean()) as any,
        ];
      }
    } else {
      scopedStudents = (await Student.find(studentFilter)
        .select('_id fullName registerNumber year section department')
        .populate('department', 'name code')
        .lean()) as any[];
    }
    const scopedIds = scopedStudents.map((s) => s._id);
    const goals = (await StudentGoal.find({ student: { $in: scopedIds } })
      .sort({ targetDate: 1, updatedAt: -1 })
      .lean()) as any[];

    // ---- student identity for the wire (batched from the scoped load) -------
    const studentById = new Map<string, any>(scopedStudents.map((s) => [toId(s._id), s]));

    // ---- derive urgency for EVERY scoped goal (never stored) ----------------
    const derived = goals.map((goal) => ({
      goal,
      student: studentById.get(toId(goal.student)) || null,
      state: deriveActionState({ dueDate: goal.targetDate, status: goal.status }),
    }));

    // ---- derived plan progress over the full scoped set (before filters) ----
    const planProgress = derivePlanProgress(goals as any);

    // ---- summary over the full scoped set (before display filters) ----------
    const summary = {
      total: derived.length,
      byStatus: Object.fromEntries(
        ACTION_STATUSES.map((s) => [s, derived.filter((d) => d.goal.status === s).length])
      ) as Record<string, number>,
      byDueState: Object.fromEntries(
        DUE_STATES.map((ds) => [ds, derived.filter((d) => d.state.dueState === ds).length])
      ) as Record<string, number>,
      overdue: derived.filter((d) => d.state.isOverdue).length,
      dueSoon: derived.filter(
        (d) => d.state.dueState === 'DUE_TODAY' || d.state.dueState === 'DUE_SOON'
      ).length,
    };

    // ---- display filters ----------------------------------------------------
    const filtered = derived.filter((d) => {
      if (statusFilter && d.goal.status !== statusFilter) return false;
      if (categoryFilter && d.goal.category !== categoryFilter) return false;
      if (dueStateFilter && d.state.dueState !== dueStateFilter) return false;
      if (search) {
        const haystack = `${label(d.goal.title)} ${label(d.student?.fullName)} ${label(
          d.student?.registerNumber
        )}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const byDue = DUE_STATE_ORDER[a.state.dueState] - DUE_STATE_ORDER[b.state.dueState];
      if (byDue !== 0) return byDue;
      const byDate = label(a.goal.targetDate).localeCompare(label(b.goal.targetDate));
      if (byDate !== 0) return byDate;
      return (
        new Date(b.goal.updatedAt || 0).getTime() - new Date(a.goal.updatedAt || 0).getTime()
      );
    });

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limitNum));
    const start = (pageNum - 1) * limitNum;
    const pageGoals = filtered.slice(start, start + limitNum);

    return sendSuccess(res, {
      scope,
      items: pageGoals.map((d) => toWireGoal(d.goal, d.student, d.state)),
      summary,
      planProgress,
      filters: {
        statuses: ACTION_STATUSES.map((s) => ({ value: s, label: ACTION_STATUS_LABEL[s] })),
        categories: GOAL_CATEGORIES.map((c) => ({ value: c, label: c })),
        dueStates: DUE_STATES.map((ds) => ({ value: ds, label: DUE_STATE_LABEL[ds] })),
      },
      progressPolicy: { note: PLAN_PROGRESS_POLICY_NOTE },
      pagination: { page: pageNum, limit: limitNum, total, pages, hasMore: pageNum < pages },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getGrowthPlans error:', err);
    return sendError(res, 'Failed to load growth-plan goals.', 500);
  }
}

/* ==========================================================================
 * Shared write-validation + wire reload
 * ========================================================================== */

function validateOptionalFields(body: any): string | null {
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim()) return 'A title is required.';
    if (body.title.trim().length > 200) return 'title must be at most 200 characters.';
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > 2000) {
      return 'description must be a string of at most 2000 characters.';
    }
  }
  if (body.category !== undefined && !isGoalCategory(body.category)) {
    return 'category must be one of the 5 mentoring domains.';
  }
  if (body.targetDate !== undefined && !isValidCalendarDate(body.targetDate)) {
    return 'targetDate must be a valid calendar date in YYYY-MM-DD format.';
  }
  if (body.note !== undefined) {
    if (typeof body.note !== 'string' || body.note.length > 1000) {
      return 'note must be a string of at most 1000 characters.';
    }
  }
  if (body.status !== undefined && !isActionStatus(body.status)) {
    return `status must be one of: ${ACTION_STATUSES.join(', ')}.`;
  }
  return null;
}

/** Load one goal and authorise the caller against ITS student (never the body). */
async function loadAccessibleGoal(user: NonNullable<AuthRequest['user']>, id: string) {
  if (!isValidId(id)) {
    return { goal: null, student: null, error: { status: 400, message: 'Goal id is malformed.' } };
  }
  const goal = (await StudentGoal.findById(id).lean()) as any;
  if (!goal) {
    return { goal: null, student: null, error: { status: 404, message: 'Goal not found.' } };
  }
  const { student, decision } = await loadAccessibleStudent(user, toId(goal.student));
  if (!student) {
    return { goal: null, student: null, error: { status: decision.status, message: decision.message } };
  }
  return { goal, student, error: null };
}

async function reloadWireGoal(goalId: string) {
  const goal = (await StudentGoal.findById(goalId).lean()) as any;
  if (!goal) return null;
  const student = (await Student.findById(toId(goal.student))
    .select('_id fullName registerNumber year section department')
    .populate('department', 'name code')
    .lean()) as any;
  return toWireGoal(goal, student, deriveActionState({ dueDate: goal.targetDate, status: goal.status }));
}

/* ==========================================================================
 * POST /api/growth-plans
 * ========================================================================== */

export async function createGrowthPlan(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const body = (req.body || {}) as any;

    // Fields the client may NOT set on create are refused, not silently
    // dropped — progress and identity are server-derived throughout.
    if (
      body.status !== undefined ||
      body.completedAt !== undefined ||
      body.completedBy !== undefined ||
      body.createdBy !== undefined ||
      body.createdByName !== undefined
    ) {
      return sendError(
        res,
        'status, completedAt, completedBy and createdBy are derived by the server on create; send only studentId, category, title, description, targetDate and note.',
        400
      );
    }

    if (body.studentId === undefined || typeof body.studentId !== 'string' || !body.studentId.trim()) {
      return sendError(res, 'studentId is required.', 400);
    }
    if (!isGoalCategory(body.category)) {
      return sendError(res, 'category must be one of the 5 mentoring domains.', 400);
    }
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return sendError(res, 'A title is required.', 400);
    }
    if (body.title.trim().length > 200) {
      return sendError(res, 'title must be at most 200 characters.', 400);
    }
    if (!isValidCalendarDate(body.targetDate)) {
      return sendError(res, 'targetDate must be a valid calendar date in YYYY-MM-DD format.', 400);
    }
    if (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 2000)) {
      return sendError(res, 'description must be a string of at most 2000 characters.', 400);
    }
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 1000) return sendError(res, 'note must be at most 1000 characters.', 400);

    const { student, decision } = await loadAccessibleStudent(user, body.studentId.trim());
    if (!student) return sendError(res, decision.message, decision.status);

    const created = (await StudentGoal.create({
      student: student._id,
      category: body.category,
      title: body.title.trim(),
      description: typeof body.description === 'string' ? body.description.trim() : '',
      targetDate: body.targetDate.trim(),
      status: 'OPEN',
      note,
      createdBy: user.id,
      createdByName: user.fullName || user.username || '',
      // The local store's INSERT path stamps createdAt but not updatedAt;
      // set it explicitly so the "last updated" detail is truthful immediately.
      updatedAt: new Date().toISOString(),
    })) as any;

    logAudit({
      userId: user.id,
      action: 'GROWTH_GOAL_CREATE',
      entity: 'StudentGoal',
      entityId: toId(created?._id),
      details: {
        student: toId(student._id),
        category: created?.category,
        title: created?.title,
        targetDate: created?.targetDate,
      },
      req,
    });

    return sendSuccess(
      res,
      { goal: await reloadWireGoal(toId(created?._id)) },
      'Growth-plan goal created.',
      201
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid growth-plan goal.', 400);
    }
    console.error('createGrowthPlan error:', err);
    return sendError(res, 'Failed to create the growth-plan goal.', 500);
  }
}

/* ==========================================================================
 * PATCH /api/growth-plans/:id
 * ========================================================================== */

export async function updateGrowthPlan(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const body = (req.body || {}) as any;

    // Server-stamped / derived fields are never writable through this router.
    if (
      body.completedAt !== undefined ||
      body.completedBy !== undefined ||
      body.createdBy !== undefined ||
      body.createdByName !== undefined
    ) {
      return sendError(
        res,
        'completedAt, completedBy and createdBy are stamped by the server and cannot be changed.',
        400
      );
    }

    const invalid = validateOptionalFields(body);
    if (invalid) return sendError(res, invalid, 400);
    if (
      body.status === undefined &&
      body.title === undefined &&
      body.description === undefined &&
      body.category === undefined &&
      body.targetDate === undefined &&
      body.note === undefined
    ) {
      return sendError(
        res,
        'Send at least one of: status, title, description, category, targetDate, note.',
        400
      );
    }

    const loaded = await loadAccessibleGoal(user, id);
    if (loaded.error) return sendError(res, loaded.error.message, loaded.error.status);
    const goal = loaded.goal!;

    const $set: Record<string, any> = {};
    const $unset: Record<string, any> = {};
    if (body.title !== undefined) $set.title = body.title.trim();
    if (body.description !== undefined) $set.description = body.description.trim();
    if (body.category !== undefined) $set.category = body.category;
    if (body.targetDate !== undefined) $set.targetDate = body.targetDate.trim();
    if (body.note !== undefined) $set.note = body.note.trim();
    if (body.status !== undefined && body.status !== goal.status) {
      $set.status = body.status;
      if (body.status === 'COMPLETED') {
        // Completion identity is server-stamped from the token, never the body.
        $set.completedAt = new Date().toISOString();
        $set.completedBy = user.id;
      } else {
        // Re-opening removes the completion stamp entirely; the goal is no
        // longer done, so the field must not linger as a null tombstone.
        $unset.completedAt = '';
        $unset.completedBy = '';
      }
    }

    const update: Record<string, any> = { $set };
    if (Object.keys($unset).length > 0) update.$unset = $unset;
    await StudentGoal.updateOne({ _id: goal._id }, update);

    logAudit({
      userId: user.id,
      action: 'GROWTH_GOAL_UPDATE',
      entity: 'StudentGoal',
      entityId: toId(goal._id),
      details: {
        student: toId(goal.student),
        changed: [...Object.keys($set), ...Object.keys($unset)],
        status: $set.status ?? goal.status,
      },
      req,
    });

    return sendSuccess(
      res,
      { goal: await reloadWireGoal(toId(goal._id)) },
      'Growth-plan goal updated.'
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid growth-plan goal.', 400);
    }
    console.error('updateGrowthPlan error:', err);
    return sendError(res, 'Failed to update the growth-plan goal.', 500);
  }
}

/* ==========================================================================
 * DELETE /api/growth-plans/:id
 * ========================================================================== */

export async function deleteGrowthPlan(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const loaded = await loadAccessibleGoal(user, id);
    if (loaded.error) return sendError(res, loaded.error.message, loaded.error.status);
    const goal = loaded.goal!;

    await StudentGoal.deleteMany({ _id: goal._id });

    logAudit({
      userId: user.id,
      action: 'GROWTH_GOAL_DELETE',
      entity: 'StudentGoal',
      entityId: toId(goal._id),
      details: { student: toId(goal.student), title: goal.title, category: goal.category },
      req,
    });

    return sendSuccess(res, { deleted: true }, 'Growth-plan goal deleted.');
  } catch (err: any) {
    console.error('deleteGrowthPlan error:', err);
    return sendError(res, 'Failed to delete the growth-plan goal.', 500);
  }
}

/* ==========================================================================
 * GET /api/growth-plans/student/:studentId — the per-student PLAN view
 * ========================================================================== */

export async function getStudentGrowthPlan(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentIdParam = String((req.params as any)?.studentId || '').trim();
    if (!studentIdParam) return sendError(res, 'studentId is required.', 400);
    if (!isValidId(studentIdParam)) {
      return sendError(res, 'studentId must be a valid student id.', 400);
    }

    let student: any;
    if (user.role === ROLES.PRINCIPAL) {
      student = (await Student.findById(studentIdParam)
        .select('_id fullName registerNumber year section department')
        .populate('department', 'name code')
        .lean()) as any;
      if (!student) return sendError(res, 'Student record not found.', 404);
    } else {
      const access = await loadAccessibleStudent(user, studentIdParam);
      if (!access.student) return sendError(res, access.decision.message, access.decision.status);
      student = (await Student.findById(access.student._id)
        .select('_id fullName registerNumber year section department')
        .populate('department', 'name code')
        .lean()) as any;
    }

    const goals = (await StudentGoal.find({ student: student._id })
      .sort({ targetDate: 1, updatedAt: -1 })
      .lean()) as any[];

    // Derived, grouped-by-domain plan view (the growth plan IS the goal set).
    const byCategory = GOAL_CATEGORIES.map((category: GoalCategory) => {
      const inCategory = goals.filter((g) => g.category === category);
      return {
        category,
        label: category,
        goals: inCategory.map((g) =>
          toWireGoal(g, student, deriveActionState({ dueDate: g.targetDate, status: g.status }))
        ),
      };
    });

    return sendSuccess(res, {
      student: {
        id: toId(student._id),
        fullName: label(student.fullName),
        registerNumber: label(student.registerNumber),
        departmentName: label((student.department as any)?.name),
        year: typeof student.year === 'number' ? student.year : null,
        section: label(student.section),
      },
      byCategory,
      planProgress: derivePlanProgress(goals as any),
      progressPolicy: { note: PLAN_PROGRESS_POLICY_NOTE },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getStudentGrowthPlan error:', err);
    return sendError(res, 'Failed to load the growth plan.', 500);
  }
}
