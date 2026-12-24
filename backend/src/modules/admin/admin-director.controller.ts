/**
 * DIRECTOR ACCOUNT MANAGEMENT — ADMIN-ONLY
 * ---------------------------------------------------------------------------
 * Directors are independent institutional leadership accounts with the same
 * administrative/institutional permissions as Admin. (The Principal keeps its
 * separate college-wide READ-ONLY contract.) This module ONLY provisions and
 * manages Director identities, credentials and status; it does not define a
 * separate permission set. Every DIRECTOR token is resolved by the existing
 * authentication system and receives the same role-based access as Admin
 * through the shared authorization helpers.
 *
 * Rules enforced here (not in the frontend):
 *   - every handler re-checks that the caller is an Admin;
 *   - role is always written as DIRECTOR and cannot be changed through this API;
 *   - usernames and emails are globally unique, matching the login lookup;
 *   - every new Director gets a unique server-generated CSPRNG temporary
 *     password (bcrypt hashed, mustChangePassword=true, returned once);
 *     hashed, never stored in plain text) and must change it at first login;
 *   - status changes and password resets revoke the target's existing sessions;
 *   - management actions and Director logins are written to the audit trail,
 *     which backs the per-Director activity log endpoint.
 */
import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { AuditLog, User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { generateTemporaryPassword } from '../../utils/temporary-password.util.js';
import { parseEmail, joinErrors } from '../../utils/validation.util.js';
import { isValidId } from '../../services/localId.js';
import { invalidateAllSessions } from '../../services/session-security.service.js';

const USERNAME_RE = /^[a-z0-9._-]{2,40}$/i;

export interface DirectorRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  designation: string;
  is_active: 0 | 1;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string | null;
  /** One-time hand-off only; never persisted on the row or written to audit. */
  temporaryPassword?: string;
}

function refuseUnlessAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.user || req.user.role !== ROLES.ADMIN) {
    sendError(res, 'You are not authorized to perform this operation.', 403);
    return true;
  }
  return false;
}

function designationOf(user: any): string {
  return String(user?.designation || 'Director');
}

function toDirectorRow(user: any): DirectorRow {
  return {
    id: String(user._id),
    username: user.username || '',
    full_name: user.fullName || '',
    email: user.email || '',
    designation: designationOf(user),
    is_active: user.isActive === false ? 0 : 1,
    must_change_password: user.mustChangePassword === true,
    last_login_at: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
    created_at: user.createdAt ? new Date(user.createdAt).toISOString() : null,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive to match the login lookup: `Director` and `director` are one identity. */
async function isUsernameTaken(username: string, excludeUserId?: string): Promise<boolean> {
  const existing = await User.findOne({
    username: { $regex: new RegExp(`^${escapeRegex(username)}$`, 'i') },
  });
  return Boolean(existing && (!excludeUserId || String(existing._id) !== String(excludeUserId)));
}

async function isEmailTaken(email: string, excludeUserId?: string): Promise<boolean> {
  const existing = await User.findOne({ email });
  return Boolean(existing && (!excludeUserId || String(existing._id) !== String(excludeUserId)));
}

async function deriveUsername(emailLocal: string): Promise<string> {
  let base = emailLocal.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  if (base.length < 2) base = 'director';
  if (!(await isUsernameTaken(base))) return base;
  for (let i = 2; i < 500; i++) {
    const candidate = `${base}${i}`;
    if (!(await isUsernameTaken(candidate))) return candidate;
  }
  return `${base}${Date.now()}`;
}

async function findDirector(directorId: string): Promise<any | null> {
  if (!isValidId(directorId)) return null;
  const user: any = await User.findById(directorId);
  if (!user || user.role !== ROLES.DIRECTOR) return null;
  return user;
}

/** Parse list/filter query params shared by the collection endpoints. */
function parseListOptions(query: Record<string, any>) {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const rawLimit = parseInt(String(query.limit ?? '25'), 10) || 25;
  const limit = Math.min(100, Math.max(1, rawLimit));
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  const status = typeof query.status === 'string' ? query.status.trim().toLowerCase() : 'all';
  return { page, limit, search, status: ['active', 'inactive'].includes(status) ? status : 'all' };
}

/* ------------------------------------------------------------------ LIST */

/**
 * GET /api/admin/directors?page=1&limit=25&search=&status=all
 * Server-side search, status filtering and pagination over all DIRECTOR users.
 */
export async function getDirectorList(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const { page, limit, search, status } = parseListOptions(req.query as Record<string, any>);
  try {
    const all: any[] = await User.find({ role: ROLES.DIRECTOR }).sort({ fullName: 1 });
    const q = search.toLowerCase();
    const matches = all.filter((u) => {
      if (status === 'active' && u.isActive === false) return false;
      if (status === 'inactive' && u.isActive !== false) return false;
      if (!q) return true;
      return [u.fullName, u.email, u.username, designationOf(u)]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });

    const total = matches.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const directors = matches.slice((safePage - 1) * limit, safePage * limit).map(toDirectorRow);
    const active = all.filter((u) => u.isActive !== false).length;

    return sendSuccess(res, {
      directors,
      total,
      page: safePage,
      limit,
      pages,
      summary: { total: all.length, active, inactive: all.length - active },
    });
  } catch (err: any) {
    console.error('getDirectorList error:', err);
    return sendError(res, 'Failed to fetch Director accounts.', 500);
  }
}

/* ---------------------------------------------------------------- CREATE */

/** POST /api/admin/directors — creates one independent Director login. */
export async function createDirector(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const { fullName, email, username, designation, isActive } = req.body || {};
  const errors: string[] = [];
  if (typeof fullName !== 'string' || !fullName.trim()) errors.push('Full name is required.');

  const emailCheck = parseEmail(email, true);
  if (!emailCheck.ok) errors.push(emailCheck.error!);

  const cleanDesignation = typeof designation === 'string' && designation.trim()
    ? designation.trim().slice(0, 100)
    : 'Director';

  const explicitUsername =
    username !== undefined && username !== null && String(username).trim() !== ''
      ? String(username).trim().toLowerCase()
      : '';
  if (explicitUsername && !USERNAME_RE.test(explicitUsername)) {
    errors.push('Username may only contain letters, digits, dots, dashes and underscores.');
  }

  if (isActive !== undefined && typeof isActive !== 'boolean') {
    errors.push('Status must be a boolean.');
  }
  if (errors.length) return sendError(res, joinErrors(errors), 400, errors);

  const mail = String(emailCheck.value).toLowerCase();
  const name = String(fullName).trim();

  try {
    if (await isEmailTaken(mail)) {
      return sendError(res, 'Email already registered.', 409);
    }
    if (explicitUsername && (await isUsernameTaken(explicitUsername))) {
      return sendError(res, 'Username already registered.', 409);
    }
    const uName = explicitUsername || (await deriveUsername(mail.split('@')[0] || 'director'));

    // Each Director receives a unique cryptographically random temporary
    // password. It is bcrypt hashed here and never persisted in plain text.
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);

    const user: any = await User.create({
      username: uName,
      passwordHash,
      role: ROLES.DIRECTOR,
      email: mail,
      fullName: name,
      designation: cleanDesignation,
      isActive: isActive === false ? false : true,
      mustChangePassword: true,
    });

    await logAudit({
      userId: req.user!.id,
      action: 'CREATE_DIRECTOR',
      entity: 'USER',
      entityId: String(user._id),
      details: {
        username: uName,
        fullName: name,
        email: mail,
        designation: cleanDesignation,
        role: ROLES.DIRECTOR,
      },
      req,
    });

    const row = toDirectorRow(user);
    // Surfaced exactly once so the Admin can deliver the one-time credential
    // out of band. It is never stored in plain text or written to audit logs.
    row.temporaryPassword = temporaryPassword;
    return sendSuccess(res, row, 'Director account created successfully.', 201);
  } catch (err: any) {
    console.error('createDirector error:', err);
    if (err?.code === 11000 || /must be unique/i.test(err?.message || '')) {
      return sendError(res, 'Username or Email already registered.', 409);
    }
    return sendError(res, 'Failed to create Director account.', 500);
  }
}

/* ---------------------------------------------------------------- UPDATE */

/** PUT /api/admin/directors/:directorId — editable identity fields only. */
export async function updateDirector(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const directorId = req.params.directorId as string;
  const { fullName, email, designation, isActive } = req.body || {};
  const errors: string[] = [];

  if (fullName !== undefined && (typeof fullName !== 'string' || !fullName.trim())) {
    errors.push('Full name cannot be empty.');
  }
  if (designation !== undefined && typeof designation !== 'string') {
    errors.push('Designation must be text.');
  }
  let mail: string | undefined;
  if (email !== undefined) {
    const emailCheck = parseEmail(email, true);
    if (!emailCheck.ok) errors.push(emailCheck.error!);
    else mail = String(emailCheck.value).toLowerCase();
  }
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    errors.push('Status must be a boolean.');
  }
  if (errors.length) return sendError(res, joinErrors(errors), 400, errors);

  try {
    const user = await findDirector(directorId);
    if (!user) return sendError(res, 'Director account not found.', 404);

    if (mail && (await isEmailTaken(mail, directorId))) {
      return sendError(res, 'Email already registered.', 409);
    }

    let revokeSessions = false;
    if (fullName !== undefined) user.fullName = String(fullName).trim();
    if (designation !== undefined) {
      user.designation = String(designation).trim().slice(0, 100) || 'Director';
    }
    if (mail !== undefined && mail !== user.email) {
      user.email = mail;
      // Email is a signed token claim; revoke tokens issued with the old value.
      revokeSessions = true;
    }
    if (isActive !== undefined && isActive !== user.isActive) {
      user.isActive = isActive;
      revokeSessions = true;
    }
    user.role = ROLES.DIRECTOR;
    await user.save();
    if (revokeSessions) await invalidateAllSessions(String(user._id));

    await logAudit({
      userId: req.user!.id,
      action: 'UPDATE_DIRECTOR',
      entity: 'USER',
      entityId: String(user._id),
      details: {
        fullName: user.fullName,
        email: user.email,
        designation: designationOf(user),
        isActive: user.isActive !== false,
      },
      req,
    });

    return sendSuccess(res, toDirectorRow(user), 'Director account updated successfully.');
  } catch (err: any) {
    console.error('updateDirector error:', err);
    if (err?.code === 11000 || /must be unique/i.test(err?.message || '')) {
      return sendError(res, 'Email already registered.', 409);
    }
    return sendError(res, 'Failed to update Director account.', 500);
  }
}

/* --------------------------------------------------------------- STATUS */

/** PATCH /api/admin/directors/:directorId/status — flips only this account. */
export async function setDirectorStatus(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const directorId = req.params.directorId as string;
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') {
    return sendError(res, 'Status must be a boolean.', 400);
  }

  try {
    const user = await findDirector(directorId);
    if (!user) return sendError(res, 'Director account not found.', 404);

    if (user.isActive !== isActive) {
      user.isActive = isActive;
      // Both directions revoke old tokens: a token issued before deactivation
      // must not silently become valid again on reactivation.
      await user.save();
      await invalidateAllSessions(String(user._id));
    }

    await logAudit({
      userId: req.user!.id,
      action: isActive ? 'ACTIVATE_DIRECTOR' : 'DEACTIVATE_DIRECTOR',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: user.username, fullName: user.fullName, isActive },
      req,
    });

    return sendSuccess(
      res,
      toDirectorRow(user),
      isActive
        ? 'Director account activated successfully.'
        : 'Director account deactivated. Other Director accounts are unaffected.'
    );
  } catch (err: any) {
    console.error('setDirectorStatus error:', err);
    return sendError(res, 'Failed to update Director status.', 500);
  }
}

/* -------------------------------------------------------- RESET PASSWORD */

/** POST /api/admin/directors/:directorId/reset-password — issues a new one-time password. */
export async function resetDirectorPassword(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const directorId = req.params.directorId as string;
  try {
    const user = await findDirector(directorId);
    if (!user) return sendError(res, 'Director account not found.', 404);

    const temporaryPassword = generateTemporaryPassword();
    user.passwordHash = await bcrypt.hash(temporaryPassword, 10);
    user.mustChangePassword = true;
    await user.save();
    await invalidateAllSessions(String(user._id));

    await logAudit({
      userId: req.user!.id,
      action: 'RESET_DIRECTOR_PASSWORD',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: user.username, fullName: user.fullName },
      req,
    });

    const row = toDirectorRow(user);
    row.temporaryPassword = temporaryPassword;
    return sendSuccess(
      res,
      row,
      'Director password reset to a one-time temporary password. It must be changed at next login.'
    );
  } catch (err: any) {
    console.error('resetDirectorPassword error:', err);
    return sendError(res, 'Failed to reset Director password.', 500);
  }
}

/* ------------------------------------------------------------- ACTIVITY */

/**
 * GET /api/admin/directors/:directorId/activity
 *
 * Returns management events that targeted this account (entityId) plus events
 * produced by the Director's own sessions (LOGIN, PASSWORD changes, etc.). The
 * general audit trail remains the immutable source; this is a focused view.
 */
export async function getDirectorActivity(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const directorId = req.params.directorId as string;
  if (!isValidId(directorId)) return sendError(res, 'Invalid Director id.', 400);

  const rawLimit = parseInt(String(req.query?.limit ?? '50'), 10);
  const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 50));

  try {
    const user = await findDirector(directorId);
    if (!user) return sendError(res, 'Director account not found.', 404);

    const logs: any[] = await AuditLog.find({
      $or: [{ entityId: directorId }, { user: directorId }],
    })
      .sort({ createdAt: -1 })
      .limit(limit);

    const activity = logs.map((a: any) => ({
      id: String(a._id),
      action: a.action,
      entity: a.entity,
      entity_id: a.entityId || null,
      details: a.details || null,
      user_id: a.user ? String(a.user) : '',
      user_name: a.userName || 'System',
      user_role: a.role || 'SYSTEM',
      ip_address: a.ipAddress || null,
      created_at: a.createdAt ? new Date(a.createdAt).toISOString() : null,
    }));

    return sendSuccess(res, {
      directorId,
      activity,
      total: activity.length,
    });
  } catch (err: any) {
    console.error('getDirectorActivity error:', err);
    return sendError(res, 'Failed to fetch Director activity log.', 500);
  }
}
