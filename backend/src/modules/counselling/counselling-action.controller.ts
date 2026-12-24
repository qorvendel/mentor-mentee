import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { CounsellingRecord, MentorActionItem, Notification, Student } from '../../models/index.js';
import {
  ACTION_SOURCE_LABEL,
  ACTION_STATUSES,
  ACTION_STATUS_LABEL,
  DUE_STATES,
  DUE_STATE_LABEL,
  isActionStatus,
  type DueState,
} from '../../models/MentorActionItem.model.js';
import { ROLES } from '../../config/constants.js';
import { buildScopedStudentFilter, loadAccessibleStudent } from '../../utils/access.util.js';
import {
  matchesRecordScope,
  parseRecordScopeQuery,
  resolveRecordScope,
  scopeErrorMessage,
} from '../../utils/recordScope.util.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { isValidId } from '../../services/localId.js';
import {
  AUTO_FOLLOW_UP_TYPES,
  deriveActionState,
  FOLLOW_UP_DUE_SOON_DAYS,
  isValidCalendarDate,
  syncFollowUpNotifications,
  type ActionState,
} from '../follow-ups/follow-up.service.js';

/**
 * ============================================================================
 * COUNSELLING ACTION TRACKER (Step 15) — HTTP surface
 * ============================================================================
 * The task's Step 15 asks for tracking the ACTIONS that come out of a
 * counselling discussion. Those actions are NOT a new collection: they are
 * `MentorActionItem` rows with `source: 'COUNSELLING_ACTION'`, sharing the one
 * overdue engine, the one reminder scheduler and the one tracker list with
 * Step 9's follow-ups. This router is the ONLY writer of that source — the
 * follow-up router refuses to create, edit or delete a counselling action (and
 * this router refuses to touch a follow-up), so the boundary the model
 * documents is enforced, not merely stated.
 *
 * WHAT IS LINKED AND WHAT IS NOT
 * ---------------------------------------------------------------------------
 * A counselling action is raised FROM one `CounsellingRecord`, stored as a
 * LINK (`counsellingRecord`), and the tracker exposes only the record's
 * NON-NARRATIVE identity: id, session date and the 5-domain categories. The
 * record's narrative (concern reason, observations, challenge, action plan,
 * corrective action, feedback, remarks) is NEVER copied onto the action, NEVER
 * selected by this module and NEVER returned — an action is mentor-authored
 * task text, not a window into the confidential record.
 *
 * AUTHORISATION
 * ---------------------------------------------------------------------------
 *   GET          ADMIN, PRINCIPAL, HOD, FACULTY, STUDENT — the caller's student
 *                scope is resolved on the SERVER (STUDENT own record, FACULTY
 *                assigned mentees, HOD own department, ADMIN/PRINCIPAL
 *                institution-wide).
 *   POST/PATCH/  ADMIN, HOD, FACULTY only; PRINCIPAL is view-only and STUDENT
 *   DELETE       cannot drive actions. Every write additionally passes the
 *                action's / record's student through the CENTRAL
 *                `loadAccessibleStudent` check, so a mentor can only act on
 *                their own mentees and a HOD only on their own department.
 *                The student id is ALWAYS derived from the linked record on
 *                create and from the stored item on update/delete — never from
 *                the request body.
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
 * Resolve the Student filter for the caller's role.
 *
 * Deliberately a LOCAL copy of the follow-up surface's resolver: it keeps the
 * Step 9 wording byte-for-byte (its suite asserts on it) while this surface
 * describes counselling actions. PRINCIPAL is handled explicitly so the
 * Principal keeps institution-wide READ while every write route refuses them.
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
          description: 'Every counselling action across all departments.',
          canManage: true,
        },
      };
    case ROLES.DIRECTOR:
      return {
        studentFilter: {},
        scope: {
          role: 'DIRECTOR',
          label: 'Institution-wide',
          description: 'Every counselling action across all departments.',
          canManage: true,
        },
      };
    case ROLES.PRINCIPAL:
      return {
        studentFilter: {},
        scope: {
          role: 'PRINCIPAL',
          label: 'Institution-wide (read-only)',
          description: 'Every counselling action across all departments. Editing is not available.',
          canManage: false,
        },
      };
    case ROLES.HOD:
      return {
        studentFilter: await buildScopedStudentFilter(user),
        scope: {
          role: 'HOD',
          label: 'Own department',
          description: 'Counselling actions for students in your own department only.',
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
          description: 'Counselling actions recorded for you. Editing is not available.',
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

/**
 * The ONLY record fields this module ever reads. Selecting the narrative
 * fields into memory would risk leaking them; not selecting them makes a leak
 * impossible by construction.
 */
const RECORD_SAFE_SELECT =
  '_id student studentId sessionDate date categories category recordKind department departmentId departmentCode academicYear';

function recordSummary(record: any) {
  if (!record) return null;
  return {
    id: toId(record._id),
    sessionDate: label(record.sessionDate) || label(record.date),
    categories: Array.isArray(record.categories) ? record.categories.map((c: any) => label(c)) : [],
    recordKind: label(record.recordKind) || 'INDIVIDUAL',
    ...(record.departmentId ? { departmentId: String(record.departmentId) } : {}),
    ...(record.departmentCode ? { departmentCode: record.departmentCode } : {}),
    ...(record.academicYear ? { academicYear: record.academicYear } : {}),
  };
}

function toWireAction(item: any, student: any, state: ActionState, record: any) {
  const dept: any = student?.department || {};
  return {
    _id: toId(item._id),
    source: 'COUNSELLING_ACTION',
    sourceLabel: ACTION_SOURCE_LABEL.COUNSELLING_ACTION,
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
    // NON-NARRATIVE record identity only. `linkedRecordMissing` is honest about
    // a link that points at a record that no longer exists.
    counsellingRecord: recordSummary(record),
    linkedRecordMissing: Boolean(item.counsellingRecord) && !record,
    createdByName: label(item.createdByName),
    completedAt: label(item.completedAt) || null,
    updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : null,
  };
}

/* ==========================================================================
 * GET /api/counselling/actions
 * ========================================================================== */

export async function getCounsellingActions(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const q = req.query as Record<string, string>;
    const { pageNum, limitNum } = parsePaging(q.page, q.limit, 25);
    const search = (q.search || '').trim().toLowerCase();
    const statusFilter = (q.status || '').trim();
    const dueStateFilter = (q.dueState || '').trim();
    const studentFilterParam = (q.studentId || '').trim();
    const requestedScope = parseRecordScopeQuery(q);
    // Role pinning alone must not hide legacy actions whose linked record has no
    // stored scope; only an explicit department/year request narrows the list.
    const hasScopeFilter = Object.keys(requestedScope).length > 0;
    const recordScope = hasScopeFilter ? await resolveRecordScope(user, requestedScope) : {};

    if (statusFilter && !isActionStatus(statusFilter)) {
      return sendError(res, `status must be one of: ${ACTION_STATUSES.join(', ')}.`, 400);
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

    const items = (await MentorActionItem.find({
      student: { $in: scopedIds },
      source: 'COUNSELLING_ACTION',
    })
      .sort({ dueDate: 1, updatedAt: -1 })
      .lean()) as any[];

    const studentById = new Map<string, any>(scopedStudents.map((s) => [toId(s._id), s]));

    // ---- linked records: SAFE projection only (never the narrative) ---------
    const recordIds = Array.from(new Set(items.map((i) => toId(i.counsellingRecord)).filter(Boolean)));
    const records = recordIds.length
      ? ((await CounsellingRecord.find({ _id: { $in: recordIds } })
          .select(RECORD_SAFE_SELECT)
          .lean()) as any[])
      : [];
    const recordById = new Map<string, any>(records.map((r) => [toId(r._id), r]));

    const derived = items.map((item) => ({
      item,
      student: studentById.get(toId(item.student)) || null,
      state: deriveActionState(item),
      record: recordById.get(toId(item.counsellingRecord)) || null,
    }));

    // Department/year filters are applied to the linked record's SAFE projection
    // only. No narrative field is read, selected or returned by this surface.
    const scoped = hasScopeFilter
      ? derived.filter((d) => matchesRecordScope(d.record, recordScope))
      : derived;

    // ---- summary over the full scoped set (before display filters) ----------
    const studentsAffected = new Set(scoped.map((d) => toId(d.item.student)).filter(Boolean));
    const summary = {
      total: scoped.length,
      byStatus: Object.fromEntries(
        ACTION_STATUSES.map((s) => [s, scoped.filter((d) => d.item.status === s).length])
      ) as Record<string, number>,
      byDueState: Object.fromEntries(
        DUE_STATES.map((ds) => [ds, scoped.filter((d) => d.state.dueState === ds).length])
      ) as Record<string, number>,
      overdue: scoped.filter((d) => d.state.isOverdue).length,
      dueSoon: scoped.filter(
        (d) => d.state.dueState === 'DUE_TODAY' || d.state.dueState === 'DUE_SOON'
      ).length,
      studentsAffected: studentsAffected.size,
      withLinkedRecord: scoped.filter((d) => Boolean(d.item.counsellingRecord) && Boolean(d.record)).length,
      missingLinkedRecord: scoped.filter((d) => Boolean(d.item.counsellingRecord) && !d.record).length,
    };

    // ---- display filters ----------------------------------------------------
    const filtered = scoped.filter((d) => {
      if (statusFilter && d.item.status !== statusFilter) return false;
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
      return new Date(b.item.updatedAt || 0).getTime() - new Date(a.item.updatedAt || 0).getTime();
    });

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limitNum));
    const start = (pageNum - 1) * limitNum;
    const pageItems = filtered.slice(start, start + limitNum);

    return sendSuccess(res, {
      scope,
      items: pageItems.map((d) => toWireAction(d.item, d.student, d.state, d.record)),
      summary,
      filters: {
        statuses: ACTION_STATUSES.map((s) => ({ value: s, label: ACTION_STATUS_LABEL[s] })),
        dueStates: DUE_STATES.map((ds) => ({ value: ds, label: DUE_STATE_LABEL[ds] })),
      },
      privacyPolicy: {
        note:
          'A counselling action is mentor-authored task text linked to one counselling ' +
          'record. Only the record\u2019s id, session date, 5-domain categories and department/' +
          'session identity are ever exposed here; the record\u2019s narrative (concern, ' +
          'observations, action plan, corrective action, feedback, remarks) is never read ' +
          'or returned by this surface.',
      },
      reminderPolicy: {
        dueSoonDays: FOLLOW_UP_DUE_SOON_DAYS,
        note:
          'Urgency is derived on the server from the stored due date and the real calendar — ' +
          'never stored or client-supplied. In-app reminders go to the student\u2019s active ' +
          'mentor (falling back to the creator when no mentor is assigned) while an action is ' +
          'open and due within this horizon or overdue; closing or rescheduling it removes its ' +
          'reminder. No email or SMS is sent.',
      },
      pagination: { page: pageNum, limit: limitNum, total, pages, hasMore: pageNum < pages },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    const scopeError = scopeErrorMessage(err);
    if (scopeError) return sendError(res, scopeError.message, scopeError.statusCode);
    console.error('getCounsellingActions error:', err);
    return sendError(res, 'Failed to load counselling actions.', 500);
  }
}

/* ==========================================================================
 * Shared write-validation + loaders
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

/** Load one action, enforce the source boundary and authorise against ITS student. */
async function loadAccessibleAction(user: NonNullable<AuthRequest['user']>, id: string) {
  if (!isValidId(id)) {
    return {
      item: null,
      student: null,
      error: { status: 400, message: 'Counselling action id is malformed.' },
    };
  }
  const item = (await MentorActionItem.findById(id).lean()) as any;
  if (!item) {
    return { item: null, student: null, error: { status: 404, message: 'Counselling action not found.' } };
  }
  if (String(item.source || 'FOLLOW_UP') !== 'COUNSELLING_ACTION') {
    return {
      item: null,
      student: null,
      error: {
        status: 409,
        message: 'This record is a follow-up; manage it from the follow-up centre.',
      },
    };
  }
  const { student, decision } = await loadAccessibleStudent(user, toId(item.student));
  if (!student) {
    return { item: null, student: null, error: { status: decision.status, message: decision.message } };
  }
  return { item, student, error: null };
}

async function reloadWireAction(actionId: string) {
  const item = (await MentorActionItem.findById(actionId).lean()) as any;
  if (!item) return null;
  const student = (await Student.findById(toId(item.student))
    .select('_id fullName registerNumber year section department')
    .populate('department', 'name code')
    .lean()) as any;
  const record = item.counsellingRecord
    ? ((await CounsellingRecord.findOne({ _id: toId(item.counsellingRecord) })
        .select(RECORD_SAFE_SELECT)
        .lean()) as any)
    : null;
  return toWireAction(item, student, deriveActionState(item), record);
}

/* ==========================================================================
 * POST /api/counselling/actions
 * ========================================================================== */

export async function createCounsellingAction(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const body = (req.body || {}) as any;

    // Fields the client may NOT set: the student comes from the linked record,
    // the source is this router, the status starts OPEN.
    if (body.status !== undefined || body.source !== undefined || body.studentId !== undefined) {
      return sendError(
        res,
        'status, source and studentId are derived by the server on create; send only counsellingRecordId, title, description, dueDate and note.',
        400
      );
    }
    if (body.counsellingRecordId === undefined || typeof body.counsellingRecordId !== 'string' || !body.counsellingRecordId.trim()) {
      return sendError(res, 'counsellingRecordId is required.', 400);
    }
    if (!isValidId(body.counsellingRecordId.trim())) {
      return sendError(res, 'counsellingRecordId must be a valid counselling record id.', 400);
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

    const record = (await CounsellingRecord.findById(body.counsellingRecordId.trim())
      .select(RECORD_SAFE_SELECT)
      .lean()) as any;
    if (!record) return sendError(res, 'Counselling record not found.', 404);

    // The student is taken from the RECORD, never from the body.
    const studentId = toId(record.student) || toId(record.studentId);
    if (!studentId) return sendError(res, 'Counselling record has no student to act on.', 409);

    const { student, decision } = await loadAccessibleStudent(user, studentId);
    if (!student) return sendError(res, decision.message, decision.status);

    const created = (await MentorActionItem.create({
      source: 'COUNSELLING_ACTION',
      student: student._id,
      counsellingRecord: record._id,
      title: body.title.trim(),
      description: typeof body.description === 'string' ? body.description.trim() : '',
      dueDate: body.dueDate.trim(),
      status: 'OPEN',
      note,
      createdBy: user.id,
      createdByName: user.fullName || user.username || '',
      updatedAt: new Date().toISOString(),
    })) as any;

    logAudit({
      userId: user.id,
      action: 'COUNSELLING_ACTION_CREATE',
      entity: 'MentorActionItem',
      entityId: toId(created?._id),
      details: {
        student: toId(student._id),
        counsellingRecord: toId(record._id),
        title: created?.title,
        dueDate: created?.dueDate,
      },
      req,
    });

    // Arm this action's reminder right away (idempotent). Failure here must not
    // fail the create.
    try {
      await syncFollowUpNotifications({ itemIds: [toId(created?._id)] });
    } catch (syncErr: any) {
      console.error('counselling action reminder sync after create failed:', syncErr?.message || syncErr);
    }

    return sendSuccess(
      res,
      { item: await reloadWireAction(toId(created?._id)) },
      'Counselling action created.',
      201
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid counselling action record.', 400);
    }
    console.error('createCounsellingAction error:', err);
    return sendError(res, 'Failed to create the counselling action.', 500);
  }
}

/* ==========================================================================
 * PATCH /api/counselling/actions/:id
 * ========================================================================== */

export async function updateCounsellingAction(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const body = (req.body || {}) as any;

    // Immutable identity: the source, the linked record and the student can
    // never be re-pointed from a PATCH (that would move an action onto another
    // student's confidential record).
    for (const locked of ['source', 'counsellingRecord', 'counsellingRecordId', 'studentId', 'student']) {
      if (body[locked] !== undefined) {
        return sendError(res, `${locked} is derived by the server and cannot be changed.`, 400);
      }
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
      return sendError(res, 'Send at least one of: status, title, description, dueDate, note.', 400);
    }

    const loaded = await loadAccessibleAction(user, id);
    if (loaded.error) return sendError(res, loaded.error.message, loaded.error.status);
    const item = loaded.item!;

    const $set: Record<string, any> = {};
    const $unset: Record<string, any> = {};
    if (body.title !== undefined) $set.title = body.title.trim();
    if (body.description !== undefined) $set.description = body.description.trim();
    if (body.dueDate !== undefined) $set.dueDate = body.dueDate.trim();
    if (body.note !== undefined) $set.note = body.note.trim();
    if (body.status !== undefined && body.status !== item.status) {
      // No action is ever completed implicitly: only this authorised, explicit
      // status transition writes the completion stamp, and it is server-stamped
      // from the token, never the body.
      $set.status = body.status;
      if (body.status === 'COMPLETED') {
        $set.completedAt = new Date().toISOString();
        $set.completedBy = user.id;
      } else {
        $unset.completedAt = '';
        $unset.completedBy = '';
      }
    }

    const update: Record<string, any> = { $set: { ...$set, updatedAt: new Date().toISOString() } };
    if (Object.keys($unset).length > 0) update.$unset = $unset;
    await MentorActionItem.updateOne({ _id: item._id }, update);

    logAudit({
      userId: user.id,
      action: 'COUNSELLING_ACTION_UPDATE',
      entity: 'MentorActionItem',
      entityId: toId(item._id),
      details: {
        student: toId(item.student),
        counsellingRecord: toId(item.counsellingRecord),
        changed: [...Object.keys($set), ...Object.keys($unset)],
        status: $set.status ?? item.status,
      },
      req,
    });

    try {
      await syncFollowUpNotifications({ itemIds: [toId(item._id)] });
    } catch (syncErr: any) {
      console.error('counselling action reminder sync after update failed:', syncErr?.message || syncErr);
    }

    return sendSuccess(
      res,
      { item: await reloadWireAction(toId(item._id)) },
      'Counselling action updated.'
    );
  } catch (err: any) {
    if (err?.name === 'ValidationError') {
      const first = Object.values(err.errors || {})[0] as { message?: string } | undefined;
      return sendError(res, first?.message || 'Invalid counselling action record.', 400);
    }
    console.error('updateCounsellingAction error:', err);
    return sendError(res, 'Failed to update the counselling action.', 500);
  }
}

/* ==========================================================================
 * DELETE /api/counselling/actions/:id
 * ========================================================================== */

export async function deleteCounsellingAction(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const id = String((req.params as any)?.id || '');
    const loaded = await loadAccessibleAction(user, id);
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
      action: 'COUNSELLING_ACTION_DELETE',
      entity: 'MentorActionItem',
      entityId: toId(item._id),
      details: {
        student: toId(item.student),
        counsellingRecord: toId(item.counsellingRecord),
        title: item.title,
      },
      req,
    });

    return sendSuccess(
      res,
      { deleted: true, removedReminders: stale?.deletedCount || 0 },
      'Counselling action deleted.'
    );
  } catch (err: any) {
    console.error('deleteCounsellingAction error:', err);
    return sendError(res, 'Failed to delete the counselling action.', 500);
  }
}
