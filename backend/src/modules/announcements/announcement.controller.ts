/**
 * ANNOUNCEMENTS — HTTP SURFACE
 * ============================================================================
 *
 *   GET    /api/announcements        visible announcements (or all for managers)
 *   GET    /api/announcements/:id    one announcement
 *   POST   /api/announcements        create (Admin / Director)
 *   PATCH  /api/announcements/:id    update (Admin / Director)
 *   DELETE /api/announcements/:id    delete (Admin / Director)
 *
 * The announcement store was only a prepared Mongoose schema before Phase 5.
 * This controller uses the local/hybrid facade so the same API works with the
 * local JSON fallback and with MongoDB as the source of truth. Audience rules
 * are enforced here, from the verified token, not from client query parameters.
 */
import { Response } from 'express';
import {
  Announcement,
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_STATUSES,
  type AnnouncementAudience,
} from '../../models/index.js';
import { ROLES } from '../../config/constants.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { isValidId, toLocalId } from '../../services/localId.js';
import { sendError, sendSuccess } from '../../utils/response.js';

const STATUSES: string[] = [...ANNOUNCEMENT_STATUSES];
const PRIORITIES: string[] = [...ANNOUNCEMENT_PRIORITIES];
const AUDIENCES: string[] = [...ANNOUNCEMENT_AUDIENCES];
const ALL_ROLES: string[] = Object.values(ROLES);

function isManager(role: unknown): boolean {
  return role === ROLES.ADMIN || role === ROLES.DIRECTOR;
}

function iso(value: any): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function dateInput(value: any): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function idList(value: any): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item)).filter((item) => isValidId(item)))];
}

function roleList(value: any): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => String(item).toUpperCase()).filter((item) => ALL_ROLES.includes(item)))];
}

function asString(value: any, max: number): string {
  return String(value ?? '').trim().slice(0, max);
}

function row(doc: any) {
  return {
    id: String(doc._id),
    _id: String(doc._id),
    title: doc.title,
    body: doc.body,
    category: doc.category || null,
    audience: doc.audience || 'ALL',
    roles: roleList(doc.roles),
    departments: idList(doc.departments),
    priority: doc.priority || 'NORMAL',
    status: doc.status || 'DRAFT',
    publishedBy: doc.publishedBy ? String(doc.publishedBy) : null,
    publishedAt: iso(doc.publishedAt),
    startsAt: iso(doc.startsAt),
    endsAt: iso(doc.endsAt),
    attachments: idList(doc.attachments),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

/** A notice is visible only once published, inside its window and to its audience. */
function isVisibleTo(announcement: any, req: AuthRequest): boolean {
  if (isManager(req.user?.role)) return true;
  if (announcement.status !== 'PUBLISHED') return false;

  const now = Date.now();
  if (announcement.startsAt && new Date(announcement.startsAt).getTime() > now) return false;
  if (announcement.endsAt && new Date(announcement.endsAt).getTime() < now) return false;

  const audience = announcement.audience || 'ALL';
  if (audience === 'ALL') return true;
  const role = String(req.user?.role || '');
  if (audience === 'ROLES') return roleList(announcement.roles).includes(role);
  if (audience === 'DEPARTMENTS') {
    const departments = idList(announcement.departments);
    const own = [req.user?.departmentId, ...(req.user?.departmentIds || [])].filter(Boolean) as string[];
    return own.some((id) => departments.includes(id));
  }
  return false;
}

function parsePaging(query: any) {
  const pageValue = Number.parseInt(String(query?.page ?? '1'), 10);
  const limitValue = Number.parseInt(String(query?.limit ?? '50'), 10);
  return {
    page: Number.isFinite(pageValue) && pageValue > 0 ? pageValue : 1,
    limit: Number.isFinite(limitValue) ? Math.min(100, Math.max(1, limitValue)) : 50,
  };
}

function filterText(query: any, key: string): string {
  const value = query?.[key];
  return typeof value === 'string' ? value.trim() : '';
}

/** GET /api/announcements — role/target-aware list with search and pagination. */
export async function getAnnouncements(req: AuthRequest, res: Response) {
  try {
    const q = req.query || {};
    const { page: requestedPage, limit } = parsePaging(q);
    const status = filterText(q, 'status').toUpperCase();
    const category = filterText(q, 'category').toLowerCase();
    const priority = filterText(q, 'priority').toUpperCase();
    const audience = filterText(q, 'audience').toUpperCase();
    const search = filterText(q, 'search').toLowerCase();

    const documents = await Announcement.find({}).sort({ publishedAt: -1, createdAt: -1 });
    const visible = (documents as any[])
      .map(row)
      .filter((item) => isVisibleTo(item, req))
      .filter((item) => !status || status === 'ALL' || item.status === status)
      .filter((item) => !category || String(item.category || '').toLowerCase().includes(category))
      .filter((item) => !priority || item.priority === priority)
      .filter((item) => !audience || item.audience === audience)
      .filter((item) => {
        if (!search) return true;
        return [item.title, item.body, item.category, item.priority]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(search);
      });

    const pages = Math.max(1, Math.ceil(visible.length / limit));
    const page = Math.min(requestedPage, pages);
    const start = (page - 1) * limit;

    return sendSuccess(res, {
      announcements: visible.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total: visible.length,
        pages,
        hasMore: page < pages,
      },
      filters: { status, category, priority, audience, search: filterText(q, 'search') },
    });
  } catch (err: any) {
    console.error('getAnnouncements error:', err);
    return sendError(res, 'Could not load announcements.', 500);
  }
}

/** GET /api/announcements/:id — a single notice, still audience-checked. */
export async function getAnnouncementById(req: AuthRequest, res: Response) {
  try {
    const { id } = req.params;
    if (!isValidId(id)) return sendError(res, 'Invalid announcement id.', 400);
    const document: any = await Announcement.findById(toLocalId(id));
    if (!document) return sendError(res, 'Announcement not found.', 404);

    const item = row(document);
    if (!isVisibleTo(item, req)) {
      return sendError(res, 'You are not authorized to view this announcement.', 403);
    }
    return sendSuccess(res, { announcement: item });
  } catch (err: any) {
    console.error('getAnnouncementById error:', err);
    return sendError(res, 'Could not load the announcement.', 500);
  }
}

function validatedValues(body: any, existing?: any) {
  const title = body.title === undefined ? existing?.title : asString(body.title, 200);
  const announcementBody = body.body === undefined ? existing?.body : asString(body.body, 5000);
  if (!title || !announcementBody) {
    return { error: 'Title and body are required.' };
  }

  const audience = body.audience === undefined ? existing?.audience || 'ALL' : asString(body.audience, 30).toUpperCase();
  const status = body.status === undefined ? existing?.status || 'DRAFT' : asString(body.status, 30).toUpperCase();
  const priority = body.priority === undefined ? existing?.priority || 'NORMAL' : asString(body.priority, 30).toUpperCase();
  if (!AUDIENCES.includes(audience)) return { error: `Audience must be one of: ${AUDIENCES.join(', ')}.` };
  if (!STATUSES.includes(status)) return { error: `Status must be one of: ${STATUSES.join(', ')}.` };
  if (!PRIORITIES.includes(priority)) return { error: `Priority must be one of: ${PRIORITIES.join(', ')}.` };

  const rawRoles = body.roles === undefined ? existing?.roles : body.roles;
  const roles = idList(rawRoles).length
    ? idList(rawRoles)
    : Array.isArray(rawRoles)
      ? [...new Set(rawRoles.map((role: any) => String(role).toUpperCase()).filter((role: string) => ALL_ROLES.includes(role)))]
      : [];
  if (Array.isArray(rawRoles) && roles.length !== rawRoles.length) {
    return { error: 'Target roles must be valid institutional roles.' };
  }

  const startsAt = body.startsAt === undefined ? dateInput(existing?.startsAt) : dateInput(body.startsAt);
  const endsAt = body.endsAt === undefined ? dateInput(existing?.endsAt) : dateInput(body.endsAt);
  if (body.startsAt !== undefined && body.startsAt !== null && body.startsAt !== '' && !startsAt) {
    return { error: 'startsAt must be a valid date.' };
  }
  if (body.endsAt !== undefined && body.endsAt !== null && body.endsAt !== '' && !endsAt) {
    return { error: 'endsAt must be a valid date.' };
  }
  if (startsAt && endsAt && startsAt.getTime() > endsAt.getTime()) {
    return { error: 'startsAt must be before endsAt.' };
  }

  const publishedAt =
    status === 'PUBLISHED'
      ? body.publishedAt !== undefined
        ? dateInput(body.publishedAt) || new Date()
        : dateInput(existing?.publishedAt) || new Date()
      : null;

  const values: Record<string, any> = {
    title,
    body: announcementBody,
    category: asString(body.category === undefined ? existing?.category : body.category, 100),
    audience: audience as AnnouncementAudience,
    roles,
    departments: idList(body.departments === undefined ? existing?.departments : body.departments),
    attachments: idList(body.attachments === undefined ? existing?.attachments : body.attachments),
    priority,
    status,
    publishedAt,
    startsAt,
    endsAt,
  };
  if (Array.isArray(body.departments) && values.departments.length !== body.departments.length) {
    return { error: 'Target departments must be valid ids.' };
  }
  if (Array.isArray(body.attachments) && values.attachments.length !== body.attachments.length) {
    return { error: 'Attachments must be valid uploaded file ids.' };
  }
  if (roles.length === 0 && audience === 'ROLES') return { error: 'At least one target role is required.' };
  if (values.departments.length === 0 && audience === 'DEPARTMENTS') {
    return { error: 'At least one target department is required.' };
  }
  return { values };
}

/** POST /api/announcements — Admin / Director only. */
export async function createAnnouncement(req: AuthRequest, res: Response) {
  const parsed = validatedValues(req.body || {});
  if (parsed.error || !parsed.values) return sendError(res, parsed.error || 'Invalid announcement.', 400);

  try {
    const created: any = await Announcement.create({
      ...parsed.values,
      publishedBy: req.user?.id ? toLocalId(req.user.id) : undefined,
    });
    await logAudit({
      userId: req.user?.id,
      action: 'CREATE_ANNOUNCEMENT',
      entity: 'ANNOUNCEMENT',
      entityId: String(created._id),
      details: { title: created.title, status: created.status, audience: created.audience },
      req,
    });
    return sendSuccess(res, { announcement: row(created) }, 'Announcement created successfully.', 201);
  } catch (err: any) {
    console.error('createAnnouncement error:', err);
    return sendError(res, 'Could not create the announcement.', 500);
  }
}

/** PATCH /api/announcements/:id — Admin / Director only. */
export async function updateAnnouncement(req: AuthRequest, res: Response) {
  const { id } = req.params;
  if (!isValidId(id)) return sendError(res, 'Invalid announcement id.', 400);

  try {
    const existing: any = await Announcement.findById(toLocalId(id));
    if (!existing) return sendError(res, 'Announcement not found.', 404);

    const parsed = validatedValues(req.body || {}, existing);
    if (parsed.error || !parsed.values) return sendError(res, parsed.error || 'Invalid announcement.', 400);

    const wasPublished = existing.status === 'PUBLISHED';
    Object.assign(existing, parsed.values);
    if (parsed.values.status === 'PUBLISHED' && !wasPublished && existing.publishedAt) {
      existing.publishedAt = new Date();
      existing.publishedBy = req.user?.id ? toLocalId(req.user.id) : existing.publishedBy;
    }
    if (parsed.values.status !== 'PUBLISHED') existing.publishedAt = null;
    await existing.save();

    await logAudit({
      userId: req.user?.id,
      action: 'UPDATE_ANNOUNCEMENT',
      entity: 'ANNOUNCEMENT',
      entityId: String(existing._id),
      details: { title: existing.title, status: existing.status },
      req,
    });
    return sendSuccess(res, { announcement: row(existing) }, 'Announcement updated successfully.');
  } catch (err: any) {
    console.error('updateAnnouncement error:', err);
    return sendError(res, 'Could not update the announcement.', 500);
  }
}

/** DELETE /api/announcements/:id — Admin / Director only. */
export async function deleteAnnouncement(req: AuthRequest, res: Response) {
  const { id } = req.params;
  if (!isValidId(id)) return sendError(res, 'Invalid announcement id.', 400);

  try {
    const deleted: any = await Announcement.findByIdAndDelete(toLocalId(id));
    if (!deleted) return sendError(res, 'Announcement not found.', 404);
    await logAudit({
      userId: req.user?.id,
      action: 'DELETE_ANNOUNCEMENT',
      entity: 'ANNOUNCEMENT',
      entityId: String(deleted._id),
      details: { title: deleted.title },
      req,
    });
    return sendSuccess(res, { id: String(deleted._id) }, 'Announcement deleted successfully.');
  } catch (err: any) {
    console.error('deleteAnnouncement error:', err);
    return sendError(res, 'Could not delete the announcement.', 500);
  }
}
