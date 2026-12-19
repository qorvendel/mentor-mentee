import { Response } from 'express';
import {
  Notification,
  Student,
  Faculty,
  User,
  Department,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { syncMeetingNotifications } from './notification.service.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';
import { resolveFacultyIdForUser, toIdString } from '../../utils/access.util.js';
import { NOTIFICATION_TYPES, ROLES } from '../../config/constants.js';
import { logAudit } from '../../middleware/audit.middleware.js';

const MAX_TITLE = 150;
const MAX_MESSAGE = 2000;

/**
 * Human-readable labels for the stored notification categories. The label is
 * computed server-side (never guessed by the client) so every role sees the
 * same words. An unknown/future type is humanised rather than hidden — the
 * centre never silently drops a notice it does not recognise.
 */
const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  MEETING_REMINDER: 'Meeting reminder',
  MEETING_REMINDER_FRIDAY: 'Meeting reminder',
  MEETING_TODAY_SATURDAY: 'Meeting today',
  MEETING_PENDING: 'Pending meeting update',
  PENDING_MEETING_UPDATE: 'Pending meeting update',
  MENTOR_ASSIGNMENT: 'Mentor assignment',
  REASSIGNMENT: 'Mentor reassignment',
  PROFILE_COMPLETION: 'Profile completion',
  SYSTEM_ANNOUNCEMENT: 'System announcement',
  FACULTY_NOTIFICATION: 'Department notice',
  FOLLOW_UP_DUE_SOON: 'Follow-up due soon',
  FOLLOW_UP_OVERDUE: 'Follow-up overdue',
  PASSWORD_RESET_REQUEST: 'Password reset request',
  PASSWORD_RESET_COMPLETED: 'Password reset completed',
  PASSWORD_RESET_REJECTED: 'Password reset rejected',
  GENERAL: 'General',
};

function notificationTypeLabel(type: unknown): string {
  const t = String(type || 'GENERAL');
  if (NOTIFICATION_TYPE_LABELS[t]) return NOTIFICATION_TYPE_LABELS[t];
  return t
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** Normalise any stored date (Date | ISO string) to an ISO string, or null. */
function isoOf(value: any): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Owner filter for one verified token id. A handful of pre-normalisation rows
 * in the file store embed the whole User document under `user` instead of its
 * id; those notices still belong to that person and must not become invisible.
 * Matching both forms keeps the boundary structural — no request parameter
 * ever reaches this filter.
 */
function recipientFilter(userObjId: any): Record<string, any> {
  return {
    $or: [{ user: userObjId }, { 'user._id': userObjId }],
  };
}

/** Owner id for the API contract, including legacy embedded-User rows. */
function ownerIdOf(row: any): string {
  if (row?.user && typeof row.user === 'object') {
    return String(row.user._id || row.user.id || '');
  }
  return String(row?.user || '');
}

/**
 * Fill `department_name` on rows that carry a `department` id. One lookup for
 * the whole batch — the department is stored as an id so a rename is picked up
 * on the next read instead of being frozen into every old notification.
 */
async function attachDepartmentNames(rows: Array<{ department?: string | null; department_name?: string | null }>): Promise<void> {
  const ids = [...new Set(rows.map((r) => r.department).filter(Boolean))] as string[];
  if (ids.length === 0) return;
  const depts = await Department.find({ _id: { $in: ids } }).lean();
  const nameById = new Map<string, string>(
    (depts as any[]).map((d) => [String(d._id), String(d.name || '')])
  );
  for (const row of rows) {
    row.department_name = row.department ? nameById.get(String(row.department)) || null : null;
  }
}

/**
 * GET /api/notifications — the caller's OWN in-app inbox (the Notification
 * Centre read).
 *
 * Recipient authorization is structural: every query is filtered by
 * `user: <the authenticated user>` and the id is taken from the verified token,
 * never from the request, so a caller can never read another person's feed.
 *
 * Optional query parameters (all validated + clamped server-side):
 *   - `unread=1`  → only unread rows
 *   - `type=<TYPE>` → only that stored category
 *   - `page` (≥1) / `limit` (1..100)
 *
 * The response keeps the original `notifications` + `unreadCount` keys (the
 * bell dropdown depends on them) and adds:
 *   - `summary`    → total/unread/read + per-type counts over the caller's
 *                    FULL set, never just the page being shown
 *   - `filters`    → the distinct types the caller actually has
 *   - `pagination` → page/limit/total/pages/hasMore
 */
export async function getUserNotifications(req: AuthRequest, res: Response) {
  try {
    const userId = req.user!.id;
    const userObjId = isValidId(userId) ? toLocalId(userId) : userId;
    const owner = recipientFilter(userObjId);

    const q: any = req.query || {};
    const unreadOnly = q.unread === '1' || q.unread === 'true' || q.unread === true;
    const typeFilter =
      typeof q.type === 'string' && q.type.trim() ? q.type.trim() : '';
    const parsedPage = Number.parseInt(String(q.page ?? '1'), 10);
    const parsedLimit = Number.parseInt(String(q.limit ?? '50'), 10);
    let page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 50;

    // Summary over the caller's FULL set — never just the page.
    const allRows = (await Notification.find(owner)
      .select('type isRead')
      .lean()) as any[];
    const total = allRows.length;
    const unread = allRows.filter((r) => !r.isRead).length;
    const countByType = new Map<string, number>();
    for (const r of allRows) {
      const t = String(r.type || 'GENERAL');
      countByType.set(t, (countByType.get(t) || 0) + 1);
    }
    const byType = [...countByType.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([value, count]) => ({ type: value, label: notificationTypeLabel(value), count }));

    const listFilter: Record<string, any> = { ...owner };
    if (typeFilter) listFilter.type = typeFilter;
    if (unreadOnly) listFilter.isRead = false;

    const filteredTotal = await Notification.countDocuments(listFilter);
    const pages = Math.max(1, Math.ceil(filteredTotal / limit));
    // Keep the page inside range so a deep link or a shrinking inbox never
    // strands the caller on a blank page.
    if (page > pages) page = pages;

    const rawNotifications = await Notification.find(listFilter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const notifications = rawNotifications.map((n: any) => ({
      id: n._id.toString(),
      _id: n._id.toString(),
      user_id: ownerIdOf(n),
      title: n.title,
      message: n.message,
      type: n.type,
      typeLabel: notificationTypeLabel(n.type),
      is_read: n.isRead ? 1 : 0,
      related_entity: n.relatedEntity || null,
      related_entity_id: n.relatedEntityId || null,
      // Stored by some producers; never guess a destination on the client.
      action_url: n.actionUrl || null,
      created_at: isoOf(n.createdAt),
      // Faculty -> department notices carry their author and department here.
      // Every other notification type returns null for both.
      faculty_name: n.facultyName || null,
      department: n.department ? String(n.department) : null,
      department_name: null as string | null,
    }));

    await attachDepartmentNames(notifications);

    return sendSuccess(res, {
      notifications,
      unreadCount: unread,
      summary: {
        total,
        unread,
        read: total - unread,
        byType,
      },
      filters: {
        types: byType.map((t) => ({ value: t.type, label: t.label, count: t.count })),
      },
      pagination: {
        page,
        limit,
        total: filteredTotal,
        pages,
        hasMore: page < pages,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getUserNotifications error:', err);
    return sendError(res, 'Failed to fetch notifications.', 500);
  }
}

/**
 * POST /api/notifications/faculty — FACULTY only.
 *
 * A faculty member sends a notice about **their own** department. The
 * department is taken from the sender's stored Faculty record and is never
 * read from the request body, so a caller cannot address another department:
 * a `departmentId` that disagrees with the sender's own is refused 400
 * (cross-department rejection) before anything is written.
 *
 * Delivery reuses the existing Notification collection — one document per
 * recipient, so each recipient keeps their own read/unread state:
 *   - every ACTIVE HOD of that department (the primary recipient)
 *   - every ACTIVE Admin (the existing Admin "System Notifications" feed, so
 *     notification activity is visible without touching any authorization rule)
 *
 * Refused when the sender has no Faculty record / department (403) or when the
 * department has no active HOD (409) — a notice nobody can act on is not
 * silently accepted.
 */
export async function sendFacultyNotification(req: AuthRequest, res: Response) {
  try {
    const user = req.user!;
    if (user.role !== ROLES.FACULTY) {
      return sendError(res, 'Only faculty members can send department notifications.', 403);
    }

    const body = req.body || {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!title) return sendError(res, 'Title is required.', 400);
    if (title.length > MAX_TITLE) {
      return sendError(res, `Title must be ${MAX_TITLE} characters or fewer.`, 400);
    }
    if (!message) return sendError(res, 'Message is required.', 400);
    if (message.length > MAX_MESSAGE) {
      return sendError(res, `Message must be ${MAX_MESSAGE} characters or fewer.`, 400);
    }

    const facultyId = await resolveFacultyIdForUser(user);
    const faculty = facultyId ? await Faculty.findById(facultyId).populate('user') : null;
    if (!faculty) {
      return sendError(res, 'Your account is not linked to a faculty record, so it cannot send department notifications.', 403);
    }

    const departmentId =
      toIdString((faculty as any).department) || toIdString(user.departmentId) || null;
    if (!departmentId) {
      return sendError(res, 'Your account is not linked to a department, so it cannot send department notifications.', 403);
    }

    // Cross-department rejection: the body may echo a department back, but it
    // can only ever be the sender's own. Anything else is a hard 400.
    const requested = body.departmentId ?? body.department ?? null;
    if (requested !== null && requested !== undefined && requested !== '') {
      if (toIdString(requested) !== departmentId) {
        return sendError(
          res,
          'Cross-department notifications are not allowed. You can only notify your own department.',
          400
        );
      }
    }

    const department = await Department.findById(departmentId);
    if (!department) return sendError(res, 'Department not found.', 404);

    const hods = await User.find({ role: ROLES.HOD, department: departmentId, isActive: true });
    if (hods.length === 0) {
      return sendError(
        res,
        `No active HOD is appointed for ${department.name}. The notification was not sent.`,
        409
      );
    }
    const admins = await User.find({ role: ROLES.ADMIN, isActive: true });

    const facultyName =
      ((faculty as any).user as any)?.fullName || user.fullName || 'Faculty';
    const recipients = [...(hods as any[]), ...(admins as any[])];

    const createdIds: string[] = [];
    for (const recipient of recipients) {
      const doc: any = await Notification.create({
        user: recipient._id,
        title,
        message,
        type: NOTIFICATION_TYPES.FACULTY_NOTIFICATION,
        isRead: false,
        department: (department as any)._id,
        facultyId,
        facultyName,
        // One document per recipient so each keeps its own read state. The
        // role says which job this copy does: the HOD copy is the actionable
        // one, the Admin copy is the activity feed.
        recipientRole: recipient.role,
        relatedEntity: 'FACULTY',
        relatedEntityId: facultyId,
      });
      createdIds.push(String(doc._id));
    }

    await logAudit({
      userId: user.id,
      action: 'CREATE_FACULTY_NOTIFICATION',
      entity: 'NOTIFICATION',
      entityId: createdIds[0] || null,
      details: {
        departmentId,
        hodRecipients: hods.length,
        adminRecipients: admins.length,
        title,
      },
      req,
    } as any);

    return sendSuccess(
      res,
      {
        id: createdIds[0] || null,
        title,
        message,
        type: NOTIFICATION_TYPES.FACULTY_NOTIFICATION,
        faculty_id: facultyId,
        faculty_name: facultyName,
        department_id: departmentId,
        department_name: department.name,
        is_read: false,
        created_at: isoOf(new Date()),
        hod_recipients: hods.length,
        admin_recipients: admins.length,
        recipient_count: recipients.length,
      },
      'Notification sent to your department HOD.',
      201
    );
  } catch (err: any) {
    console.error('sendFacultyNotification error:', err);
    return sendError(res, 'Failed to send the notification.', 500);
  }
}

/**
 * GET /api/notifications/sent — FACULTY only.
 *
 * The notices this caller authored. Scoped by the sender's own faculty record
 * id, so a faculty member can never list another faculty member's notices.
 * Only the HOD copy of each send is listed: every recipient (HOD, Admin) gets
 * its own document, and without this filter one send would appear once per
 * recipient. `is_read` here reflects whether the HOD has opened it.
 */
export async function getSentFacultyNotifications(req: AuthRequest, res: Response) {
  try {
    const facultyId = await resolveFacultyIdForUser(req.user!);
    if (!facultyId) {
      // No Faculty record => nothing could have been sent. Empty, not an error.
      return sendSuccess(res, { notifications: [], unreadCount: 0, totalCount: 0 });
    }

    const filter = {
      facultyId,
      type: NOTIFICATION_TYPES.FACULTY_NOTIFICATION,
      recipientRole: ROLES.HOD,
    };
    const rows = await Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean();
    const unreadCount = await Notification.countDocuments({ ...filter, isRead: false });
    const totalCount = await Notification.countDocuments(filter);

    const notifications = (rows as any[]).map((n) => ({
      id: String(n._id),
      title: n.title || '',
      message: n.message || '',
      type: n.type || '',
      is_read: Boolean(n.isRead),
      faculty_name: n.facultyName || '',
      faculty_id: n.facultyId || facultyId,
      department: n.department ? String(n.department) : null,
      department_name: null as string | null,
      created_at: isoOf(n.createdAt),
    }));

    await attachDepartmentNames(notifications);

    return sendSuccess(res, { notifications, unreadCount, totalCount });
  } catch (err: any) {
    console.error('getSentFacultyNotifications error:', err);
    return sendError(res, 'Failed to fetch sent notifications.', 500);
  }
}

export async function markNotificationAsRead(req: AuthRequest, res: Response) {
  const id = req.params.id as string;

  try {
    const userId = req.user!.id;
    const userObjId = isValidId(userId) ? toLocalId(userId) : userId;
    const owner = recipientFilter(userObjId);

    if (id === 'all') {
      // The local store stamps updatedAt on every matched row, so modifiedCount
      // is a MATCH count, not a "became read" count. Count the unread rows first
      // and report how many actually changed.
      const toMark = await Notification.countDocuments({ ...owner, isRead: false });
      await Notification.updateMany({ ...owner }, { isRead: true });
      return sendSuccess(res, { marked: toMark }, 'All notifications marked as read.');
    }

    const targetId = isValidId(id) ? toLocalId(id) : id;
    const unreadTarget = await Notification.findOne({ _id: targetId, ...owner, isRead: false });
    await Notification.updateOne({ _id: targetId, ...owner }, { isRead: true });

    // Still a 200 for a foreign/missing/already-read id (a self-scoped no-op),
    // but the caller now gets an honest count of newly-read rows.
    return sendSuccess(res, { marked: unreadTarget ? 1 : 0 }, 'Notification marked as read.');
  } catch (err: any) {
    console.error('markNotificationAsRead error:', err);
    return sendError(res, 'Failed to update notification.', 500);
  }
}

/** Auto-generated meeting notice types — these are the ones we keep in sync. */
/**
 * Manual re-sync endpoint (admin/HOD).
 *
 * The actual synchronisation lives in `notification.service.ts` so that the
 * automatic scheduler and this endpoint run byte-identical logic. This handler
 * only exposes it over HTTP.
 *
 * The legacy `triggerType` body field is accepted but ignored, because the
 * wording is derived from the stored `Meeting.meetingDate` rather than from a
 * manual trigger choice.
 */
export async function triggerSaturdayReminders(req: AuthRequest, res: Response) {
  try {
    const result = await syncMeetingNotifications();
    return sendSuccess(
      res,
      result,
      `Meeting notifications synchronised from database records: ${result.createdCount} created, ${result.updatedCount} updated, ${result.clearedCount} cleared.`
    );
  } catch (err: any) {
    console.error('triggerSaturdayReminders error:', err);
    return sendError(res, 'Failed to synchronise meeting notifications.', 500);
  }
}