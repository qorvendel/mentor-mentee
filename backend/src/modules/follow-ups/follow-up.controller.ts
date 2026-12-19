import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { Student, MentorActionItem, Notification } from '../../models/index.js';
import {
  ACTION_SOURCES,
  ACTION_SOURCE_LABEL,
  ACTION_STATUSES,
  ACTION_STATUS_LABEL,
  DUE_STATES,
  DUE_STATE_LABEL,
  isActionSource,
  isActionStatus,
  type DueState,
} from '../../models/MentorActionItem.model.js';
import { ROLES } from '../../config/constants.js';
import { buildScopedStudentFilter, loadAccessibleStudent } from '../../utils/access.util.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { isValidId } from '../../services/localId.js';
import {
  AUTO_FOLLOW_UP_TYPES,
  FOLLOW_UP_DUE_SOON_DAYS,
  deriveActionState,
  isValidCalendarDate,
  syncFollowUpNotifications,
  type ActionState,
} from './follow-up.service.js';

/**
 * SMART FOLLOW-UP & REMINDER — HTTP surface
 * ===========================================================================
 * SCOPE (enforced HERE, on the server, never only in the UI)
 * ---------------------------------------------------------------------------
 *   STUDENT   -> own action items, READ-ONLY
 *   FACULTY   -> items of their ACTIVE mentees only
 *   HOD       -> items of students in their own department
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (writes refused by the route)
 *
 * WRITES (create/update/delete) are ADMIN/HOD/FACULTY only and additionally
 * pass the student through the CENTRAL `loadAccessibleStudent` check, so a
 * mentor may only act on their own mentees and a HOD only their department.
 *
 * WHAT THE CLIENT MAY SEND: a student id, a title, a description, a
 * "YYYY-MM-DD" due date, a note and a validated status. Everything else is
 * derived or stamped server-side: `status` on create is always OPEN, `source`
 * is always FOLLOW_UP on this router, `createdBy`/`createdByName` come from the
 * token, and the overdue/urgency state is never accepted from the client.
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

interface ActionScope {
  role: string;
  label: string;
  description: string;
  /** True for ADMIN/HOD/FACULTY: the route already refused STUDENT/PRINCIPAL. */
  canManage: boolean;
}

/**
 * Resolve the Student filter for the caller's role. PRINCIPAL is handled
 * explicitly (like the early-warning surface) so the Principal keeps their
 * institution-wide READ visibility while every write route refuses them.
 */
async function resolveActionScope(
  user: NonNullable<AuthRequest['user']>
): Promise<{ studentFilter: Record<string, any>; scope: ActionScope }> {
  switch (user.role) {
    case ROLES.ADMIN:
      return {
        studentFilter: {},
        scope: {
          role: 'ADMIN',
          label: 'Institution-wide',
          description: 'Every follow-up across all departments.',
          canManage: true,
        },
      };
    case ROLES.DIRECTOR:
      return {
        studentFilter: {},
        scope: {
          role: 'DIRECTOR',
          label: 'Institution-wide',
          description: 'Every follow-up across all departments.',
          canManage: true,
        },
      };
    case ROLES.PRINCIPAL:
      return {
        studentFilter: {},
        scope: {
          role: 'PRINCIPAL',
          label: 'Institution-wide (read-only)',
          description: 'Every follow-up across all departments. Editing is not available.',
          canManage: false,
        },
      };
    case ROLES.HOD:
      return {
        studentFilter: await buildScopedStudentFilter(user),
        scope: {
          role: 'HOD',
          label: 'Own department',
          description: 'Follow-ups of students in your own department only.',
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
          description: 'Follow-ups recorded about you. Editing is not available.',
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

function toWireItem(item: any, student: any, state: ActionState) {
  const dept: any = student?.department || {};
  return {
    _id: toId(item._id),
    source: label(item.source) || 'FOLLOW_UP',
    sourceLabel:
      ACTION_SOURCE_LABEL[item.source as keyof typeof ACTION_SOURCE_LABEL] ||
      ACTION_SOURCE_LABEL.FOLLOW_UP,
    title: label(item.title),
    description: label(item.description),
    dueDate: label(item.dueDate),
    status: label(item.status),
    statusLabel: state.statusLabel,
    note: label(item.note),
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
    createdByName: label(item.createdByName),
    completedAt: label(item.completedAt) || null,
    updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : null,
  };
}

/* ==========================================================================
 * GET /api/follow-ups
 * ========================================================================== */

export async function getFollowUps(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const q = req.query as Record<string, string>;
    const { pageNum, limitNum } = parsePaging(q.page, q.limit, 25);
    const search = (q.search || '').trim().toLowerCase();
    const statusFilter = (q.status || '').trim();
    const sourceFilter = (q.source || '').trim();
    const dueStateFilter = (q.dueState || '').trim();
    const studentFilterParam = (q.studentId || '').trim();

    if (statusFilter && !isActionStatus(statusFilter)) {
      return sendError(res, `status must be one of: ${ACTION_STATUSES.join(', ')}.`, 400);
    }
    if (sourceFilter && !isActionSource(sourceFilter)) {
      return sendError(res, `source must be one of: ${ACTION_SOURCES.join(', ')}.`, 400);
    }
    if (dueStateFilter && !(DUE_STATES as readonly string[]).includes(dueStateFilter)) {
      return sendError(res, `dueState must be one of: ${DUE_STATES.join(', ')}.`, 400);
    }

    const { studentFilter, scope } = await resolveActionScope(user);

    // ---- resolve the scoped student set (ONE source for filter + identity) --
    let scopedStudents: any[];
    if (studentFilterParam) {
      // Optional drill-down to ONE student. The requested id is re-checked
      // against the caller's scope here, never trusted from the query string.
      if (!isValidId(studentFilterParam)) {
        return sendError(res, 'studentId must be a valid student id.', 400);
      }
      if (user.role === ROLES.PRINCIPAL) {
        // The Principal holds institution-wide READ but `checkStudentAccess`
        // has no PRINCIPAL branch (it is a per-student WRITE-era helper), so
        // the read here follows the same explicit pattern as the scope above.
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
      // ADMIN/PRINCIPAL: empty filter (institution-wide). HOD: own department.
      // FACULTY: assigned mentees. STUDENT: own record only. Every case comes
      // from the same central helper, so the list cannot out-scope the writes.
      scopedStudents = (await Student.find(studentFilter)
        .select('_id fullName registerNumber year section department')
        .populate('department', 'name code')
        .lean()) as any[];
    }
    const scopedIds = scopedStudents.map((s) => s._id);
    const items = (await MentorActionItem.find({ student: { $in: scopedIds } })
      .sort({ dueDate: 1, updatedAt: -1 })
      .lean()) as any[];

    // ---- student identity for the wire (batched from the scoped load) -------
    const studentById = new Map<string, any>(scopedStudents.map((s) => [toId(s._id), s]));

    // ---- derive urgency for EVERY scoped item (never stored) ----------------
    const derived = items.map((item) => ({
      item,
      student: studentById.get(toId(item.student)) || null,
      state: deriveActionState(item),
    }));

    // ---- summary over the full scoped set (before display filters) ----------
    const summary = {
      total: derived.length,
      byStatus: Object.fromEntries(
        ACTION_STATUSES.map((s) => [s, derived.filter((d) => d.item.status === s).length])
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
      if (statusFilter && d.item.status !== statusFilter) return false;
      if (sourceFilter && d.item.source !== sourceFilter) return false;
      if (dueStateFilter && d.state.dueState !== dueStateFilter) return false;
      if (search) {
        const haystack = `${label(d.item.title)} ${label(d.student?.fullName)} ${label(
          d.student?.registerNumber
        )}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const byDue = DUE_STATE_ORDER[a.state.dueState] - DUE_STATE_ORDER[b.state.dueState];
      if (byDue !== 0) return byDue;
      const byDate = label(a.item.dueDate).localeCompare(label(b.item.dueDate));
      if (byDate !== 0) return byDate;
      return (
        new Date(b.item.updatedAt || 0).getTime() - new Date(a.item.updatedAt || 0).getTime()
      );
    });

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limitNum));
    const start = (pageNum - 1) * limitNum;
    const pageItems = filtered.slice(start, start + limitNum);

    return sendSuccess(res, {
      scope,
      items: pageItems.map((d) => toWireItem(d.item, d.student, d.state)),
      summary,
      filters: {
        statuses: ACTION_STATUSES.map((s) => ({ value: s, label: ACTION_STATUS_LABEL[s] })),
        dueStates: DUE_STATES.map((ds) => ({ value: ds, label: DUE_STATE_LABEL[ds] })),
        sources: ACTION_SOURCES.map((s) => ({ value: s, label: ACTION_SOURCE_LABEL[s] })),
      },
      reminderPolicy: {
        dueSoonDays: FOLLOW_UP_DUE_SOON_DAYS,
        note:
          'Urgency is derived on the server from the stored due date and the real ' +
          'calendar — never stored or client-supplied. In-app reminders go to the ' +
          "student's active mentor (falling back to the creator when no mentor is " +
          'assigned) while an item is open and due within this horizon or overdue; ' +
          'closing or rescheduling an item removes its reminder. No email or SMS is sent.',
      },
      pagination: { page: pageNum, limit: limitNum, total, pages, hasMore: pageNum < pages },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getFollowUps error:', err);
    return sendError(res, 'Failed to load follow-ups.', 500);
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
  if (body.dueDate !== undefined && !isValidCalendarDate(body.dueDate)) {
    return 'dueDate must be a valid calendar date in YYYY-MM-DD format.';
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

/** Load one item and authorise the caller against ITS student (never the body). */
async function loadAccessibleItem(user: NonNullable<AuthRequest['user']>, id: string) {
  if (!isValidId(id)) {
    return { item: null, student: null, error: { status: 400, message: 'Follow-up id is malformed.' } };
  }
  const item = (await MentorActionItem.findById(id).lean()) as any;
  if (!item) {
    return { item: null, student: null, error: { status: 404, message: 'Follow-up not found.' } };
  }
  // Step 15 boundary: counselling actions share this collection but are written
  // ONLY by the counselling router. A follow-up request may never touch one.
  if (String(item.source || 'FOLLOW_UP') !== 'FOLLOW_UP') {
    return {
      item: null,
      student: null,
      error: {
        status: 409,
        message: 'This record is a counselling action; manage it from the counselling action tracker.',
      },
    };
  }
  const { student, decision } = await loadAccessibleStudent(user, toId(item.student));
  if (!student) {
    return { item: null, student: null, error: { status: decision.status, message: decision.message } };
  }
  return { item, student, error: null };
}

async function reloadWireItem(itemId: string) {
  const item = (await MentorActionItem.findById(itemId).lean()) as any;
  if (!item) return null;
  const student = (await Student.findById(toId(item.student))
    .select('_id fullName registerNumber year section department')
    .populate('department', 'name code')
    .lean()) as any;
  return toWireItem(item, student, deriveActionState(item));
}

/* ==========================================================================
 * POST /api/follow-ups
 * ========================================================================== */

export async function createFollowUp(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const body = (req.body || {}) as any;

    // Fields the client may NOT set on create are ignored, not trusted.
    if (body.status !== undefined || body.source !== undefined) {
      // Silent ignoring would hide the mistake; say it plainly.
      return sendError(
        res,
        'status and source are derived by the server on create; send only studentId, title, description, dueDate and note.',
        400
      );
    }
    if (body.studentId === undefined || typeof body.studentId !== 'string' || !body.studentId.trim()) {
      return sendError(res, 'studentId is required.', 400);
    }
    if (typeof body.title !== 'string' || !body.title.trim()) {
      return sendError(res, 'A title is required.', 400);
    }
    if (body.title.trim().length > 200) {
      return sendError(res, 'title must be at most 200 characters.', 400);
    }
    if (!isValidCalendarDate(body.dueDate)) {
      return sendError(res, 'dueDate must be a valid calendar date in YYYY-MM-DD format.', 400);
    }
    if (body.description !== undefined && (typeof body.description !== 'string' || body.description.length > 2000)) {
      return sendError(res, 'description must be a string of at most 2000 characters.', 400);
    }
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 1000) return sendError(res, 'note must be at most 1000 characters.', 400);

    const { student, decision } = await loadAccessibleStudent(user, body.studentId.trim());
    if (!student) return sendError(res, decision.message, decision.status);

    const created = (await MentorActionItem.create({
      source: 'FOLLOW_UP',
      student: student._id,
      title: body.title.trim(),
      description: typeof body.description === 'string' ? body.description.trim() : '',
      dueDate: body.dueDate.trim(),
      status: 'OPEN',
      note,
      createdBy: user.id,
      createdByName: user.fullName || user.username || '',
      // The local store's INSERT path stamps createdAt but not updatedAt;
      // set it explicitly so the "last updated" detail is truthful immediately
      // (the same convention the early-warning follow-up upsert uses).
      updatedAt: new Date().toISOString(),
    })) as any;

    logAudit({
      userId: user.id,
      action: 'FOLLOW_UP_CREATE',
      entity: 'MentorActionItem',
      entityId: toId(created?._id),
      details: {
        student: toId(student._id),
        title: created?.title,
        dueDate: created?.dueDate,
      },
      req,
    });

    // Arm this item's reminder right away (idempotent; the scheduled sweep
    // keeps it correct afterwards). Failure here must not fail the create.
    try {
      await syncFollowUpNotifications({ itemIds: [toId(created?._id)] });
    } catch (syncErr: any) {
      console.error('follow-up reminder sync after create failed:', syncErr?.message || syncErr);
    }

    return sendSuccess(
      res,
      { item: await reloadWireItem(toId(created?._id)) },
      'Follow-up created.',
      201
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid follow-up record.', 400);
    }
    console.error('createFollowUp error:', err);
    return sendError(res, 'Failed to create the follow-up.', 500);
  }
}

/* ==========================================================================
 * PATCH /api/follow-ups/:id
 * ========================================================================== */

export async function updateFollowUp(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const body = (req.body || {}) as any;

    // `source` is the Step 15 boundary: a follow-up may never be re-labelled
    // into a counselling action (or vice versa) from this router.
    if (body.source !== undefined) {
      return sendError(res, 'source is derived by the server and cannot be changed.', 400);
    }

    const invalid = validateOptionalFields(body);
    if (invalid) return sendError(res, invalid, 400);
    if (
      body.status === undefined &&
      body.title === undefined &&
      body.description === undefined &&
      body.dueDate === undefined &&
      body.note === undefined
    ) {
      return sendError(
        res,
        'Send at least one of: status, title, description, dueDate, note.',
        400
      );
    }

    const loaded = await loadAccessibleItem(user, id);
    if (loaded.error) return sendError(res, loaded.error.message, loaded.error.status);
    const item = loaded.item!;

    const $set: Record<string, any> = {};
    const $unset: Record<string, any> = {};
    if (body.title !== undefined) $set.title = body.title.trim();
    if (body.description !== undefined) $set.description = body.description.trim();
    if (body.dueDate !== undefined) $set.dueDate = body.dueDate.trim();
    if (body.note !== undefined) $set.note = body.note.trim();
    if (body.status !== undefined && body.status !== item.status) {
      $set.status = body.status;
      if (body.status === 'COMPLETED') {
        // Completion identity is server-stamped from the token, never the body.
        $set.completedAt = new Date().toISOString();
        $set.completedBy = user.id;
      } else {
        // Re-opening removes the completion stamp entirely; the item is no
        // longer done, so the field must not linger as a null tombstone.
        $unset.completedAt = '';
        $unset.completedBy = '';
      }
    }

    const update: Record<string, any> = { $set };
    if (Object.keys($unset).length > 0) update.$unset = $unset;
    await MentorActionItem.updateOne({ _id: item._id }, update);

    logAudit({
      userId: user.id,
      action: 'FOLLOW_UP_UPDATE',
      entity: 'MentorActionItem',
      entityId: toId(item._id),
      details: {
        student: toId(item.student),
        changed: [...Object.keys($set), ...Object.keys($unset)],
        status: $set.status ?? item.status,
      },
      req,
    });

    // Keep the reminder set in step with the new state immediately.
    try {
      await syncFollowUpNotifications({ itemIds: [toId(item._id)] });
    } catch (syncErr: any) {
      console.error('follow-up reminder sync after update failed:', syncErr?.message || syncErr);
    }

    return sendSuccess(
      res,
      { item: await reloadWireItem(toId(item._id)) },
      'Follow-up updated.'
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid follow-up record.', 400);
    }
    console.error('updateFollowUp error:', err);
    return sendError(res, 'Failed to update the follow-up.', 500);
  }
}

/* ==========================================================================
 * DELETE /api/follow-ups/:id
 * ========================================================================== */

export async function deleteFollowUp(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const loaded = await loadAccessibleItem(user, id);
    if (loaded.error) return sendError(res, loaded.error.message, loaded.error.status);
    const item = loaded.item!;

    await MentorActionItem.deleteMany({ _id: item._id });

    // A deleted action must not leave reminder notices pointing at nothing.
    const stale = await Notification.deleteMany({
      relatedEntity: 'FOLLOW_UP',
      relatedEntityId: toId(item._id),
      type: { $in: [...AUTO_FOLLOW_UP_TYPES] },
    });

    logAudit({
      userId: user.id,
      action: 'FOLLOW_UP_DELETE',
      entity: 'MentorActionItem',
      entityId: toId(item._id),
      details: { student: toId(item.student), title: item.title },
      req,
    });

    return sendSuccess(
      res,
      {
        deleted: true,
        removedReminders: stale?.deletedCount || 0,
      },
      'Follow-up deleted.'
    );
  } catch (err: any) {
    console.error('deleteFollowUp error:', err);
    return sendError(res, 'Failed to delete the follow-up.', 500);
  }
}
