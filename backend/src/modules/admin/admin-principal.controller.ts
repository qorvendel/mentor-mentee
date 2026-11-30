/**
 * PRINCIPAL ACCOUNT MANAGEMENT — ADMIN-ONLY
 * ---------------------------------------------------------------------------
 * Multiple independent `User` rows may carry `role: 'PRINCIPAL'`. Every one of
 * them receives the same existing role-based permissions and the same Principal
 * dashboard; this module only provisions and manages their identities.
 *
 * Rules enforced here (not in the frontend):
 *   - every handler re-checks `req.user.role === ADMIN`, so these functions
 *     remain Admin-only even if mounted on another router;
 *   - role is always written as PRINCIPAL and can never be changed here;
 *   - usernames and emails are globally unique and validated before insert;
 *   - passwords are bcrypt-hashed; generated/reset values are returned ONCE in
 *     the provisioning response and are never written to the audit trail;
 *   - password resets and status changes are strictly per target user id, and
 *     they bump `tokenVersion` so a stale session cannot silently return;
 *   - nothing here deletes a User. Deactivation is the removal path, preserving
 *     audit history and accountability for every Principal account.
 */
import { Response } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { parseEmail, joinErrors } from '../../utils/validation.util.js';
import { isValidId } from '../../services/localId.js';
import { resolveTemporaryPassword } from '../../utils/temporary-password.util.js';

/** Same policy as `/auth/change-password`, applied to admin-supplied credentials. */
const MIN_PASSWORD_LENGTH = 8;
const USERNAME_RE = /^[a-z0-9._-]{2,40}$/i;

export interface PrincipalRow {
  id: string;
  username: string;
  full_name: string;
  email: string;
  is_active: 0 | 1;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string | null;
  /** One-time hand-off only; never persisted on the row. */
  temporaryPassword?: string;
}

function refuseUnlessAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.user || req.user.role !== ROLES.ADMIN) {
    sendError(res, 'You are not authorized to perform this operation.', 403);
    return true;
  }
  return false;
}

function toPrincipalRow(user: any): PrincipalRow {
  return {
    id: String(user._id),
    username: user.username || '',
    full_name: user.fullName || '',
    email: user.email || '',
    is_active: user.isActive === false ? 0 : 1,
    must_change_password: user.mustChangePassword === true,
    last_login_at: user.lastLoginAt ? new Date(user.lastLoginAt).toISOString() : null,
    created_at: user.createdAt ? new Date(user.createdAt).toISOString() : null,
  };
}

function bumpTokenVersion(user: any): void {
  user.tokenVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion + 1 : 1;
}

function passwordProblems(value: unknown): string[] {
  const password = typeof value === 'string' ? value : '';
  const errors: string[] = [];
  if (password.length < MIN_PASSWORD_LENGTH) {
    errors.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    errors.push(
      'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.'
    );
  }
  return errors;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive to match the login lookup: `Principal` and `principal` are one identity. */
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
  if (base.length < 2) base = 'principal';
  if (!(await isUsernameTaken(base))) return base;
  for (let i = 2; i < 500; i++) {
    const candidate = `${base}${i}`;
    if (!(await isUsernameTaken(candidate))) return candidate;
  }
  return `${base}${Date.now()}`;
}

async function findPrincipal(principalId: string): Promise<any | null> {
  if (!isValidId(principalId)) return null;
  const user: any = await User.findById(principalId);
  if (!user || user.role !== ROLES.PRINCIPAL) return null;
  return user;
}

/* ------------------------------------------------------------------ LIST */

/**
 * GET /api/admin/principals
 * Every PRINCIPAL account. Counts are derived from the same list so the Admin
 * surface cannot disagree with the store.
 */
export async function getPrincipalList(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;
  try {
    const users: any[] = await User.find({ role: ROLES.PRINCIPAL }).sort({ fullName: 1 });
    const principals = users.map(toPrincipalRow);
    const active = principals.filter((p) => p.is_active === 1).length;
    return sendSuccess(res, {
      principals,
      summary: { total: principals.length, active, inactive: principals.length - active },
    });
  } catch (err: any) {
    console.error('getPrincipalList error:', err);
    return sendError(res, 'Failed to fetch Principal accounts.', 500);
  }
}

/* ---------------------------------------------------------------- CREATE */

/**
 * POST /api/admin/principals
 * Body: fullName, email [, username] [, password] [, isActive]
 *
 * Omitting `password` generates a unique temporary password. Every new
 * Principal is flagged `mustChangePassword` so the institution never becomes
 * the permanent holder of a shared credential.
 */
export async function createPrincipal(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const { fullName, email, username, password, isActive } = req.body || {};
  const errors: string[] = [];
  if (typeof fullName !== 'string' || !fullName.trim()) errors.push('Full name is required.');

  const emailCheck = parseEmail(email, true);
  if (!emailCheck.ok) errors.push(emailCheck.error!);

  const explicitUsername =
    username !== undefined && username !== null && String(username).trim() !== ''
      ? String(username).trim().toLowerCase()
      : '';
  if (explicitUsername && !USERNAME_RE.test(explicitUsername)) {
    errors.push('Username may only contain letters, digits, dots, dashes and underscores.');
  }

  const hasPassword = password !== undefined && password !== null && String(password).trim() !== '';
  if (hasPassword) errors.push(...passwordProblems(String(password).trim()));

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
    const uName = explicitUsername || (await deriveUsername(mail.split('@')[0] || 'principal'));

    const { password: effectivePassword, generated } = resolveTemporaryPassword(password);
    const passwordHash = await bcrypt.hash(effectivePassword, 10);

    const user: any = await User.create({
      username: uName,
      passwordHash,
      role: ROLES.PRINCIPAL,
      email: mail,
      fullName: name,
      isActive: isActive === false ? false : true,
      mustChangePassword: true,
    });

    await logAudit({
      userId: req.user!.id,
      action: 'CREATE_PRINCIPAL',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: uName, fullName: name, email: mail, role: ROLES.PRINCIPAL },
      req,
    });

    const row = toPrincipalRow(user);
    if (generated) row.temporaryPassword = effectivePassword;
    return sendSuccess(res, row, 'Principal account created successfully.', 201);
  } catch (err: any) {
    console.error('createPrincipal error:', err);
    if (err?.code === 11000 || /must be unique/i.test(err?.message || '')) {
      return sendError(res, 'Username or Email already registered.', 409);
    }
    return sendError(res, 'Failed to create Principal account.', 500);
  }
}

/* ---------------------------------------------------------------- UPDATE */

/**
 * PUT /api/admin/principals/:principalId
 * Body: fullName, email, isActive (all optional). Username and role are not
 * mutable here; identity remains stable for audit accountability.
 */
export async function updatePrincipal(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const principalId = req.params.principalId as string;
  const { fullName, email, isActive } = req.body || {};
  const errors: string[] = [];

  if (fullName !== undefined && (typeof fullName !== 'string' || !fullName.trim())) {
    errors.push('Full name cannot be empty.');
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
    const user = await findPrincipal(principalId);
    if (!user) return sendError(res, 'Principal account not found.', 404);

    if (mail && (await isEmailTaken(mail, principalId))) {
      return sendError(res, 'Email already registered.', 409);
    }

    if (fullName !== undefined) user.fullName = String(fullName).trim();
    if (mail !== undefined && mail !== user.email) {
      user.email = mail;
      // Email is a signed token claim; revoke tokens issued with the old value.
      bumpTokenVersion(user);
    }
    if (isActive !== undefined && isActive !== user.isActive) {
      user.isActive = isActive;
      bumpTokenVersion(user);
    }
    user.role = ROLES.PRINCIPAL;
    await user.save();

    await logAudit({
      userId: req.user!.id,
      action: 'UPDATE_PRINCIPAL',
      entity: 'USER',
      entityId: String(user._id),
      details: { fullName: user.fullName, email: user.email, isActive: user.isActive !== false },
      req,
    });

    return sendSuccess(res, toPrincipalRow(user), 'Principal account updated successfully.');
  } catch (err: any) {
    console.error('updatePrincipal error:', err);
    if (err?.code === 11000 || /must be unique/i.test(err?.message || '')) {
      return sendError(res, 'Email already registered.', 409);
    }
    return sendError(res, 'Failed to update Principal account.', 500);
  }
}

/* --------------------------------------------------------------- STATUS */

/**
 * PATCH /api/admin/principals/:principalId/status
 * Body: { isActive: boolean }. Only this target account is flipped. No other
 * Principal's session or credential is touched.
 */
export async function setPrincipalStatus(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const principalId = req.params.principalId as string;
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') {
    return sendError(res, 'Status must be a boolean.', 400);
  }

  try {
    const user = await findPrincipal(principalId);
    if (!user) return sendError(res, 'Principal account not found.', 404);

    if (user.isActive !== isActive) {
      user.isActive = isActive;
      // Deactivation and reactivation both revoke old tokens. Without the bump,
      // a token issued before deactivation would become valid again on the
      // next activation.
      bumpTokenVersion(user);
      await user.save();
    }

    await logAudit({
      userId: req.user!.id,
      action: isActive ? 'ACTIVATE_PRINCIPAL' : 'DEACTIVATE_PRINCIPAL',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: user.username, fullName: user.fullName, isActive },
      req,
    });

    return sendSuccess(
      res,
      toPrincipalRow(user),
      isActive
        ? 'Principal account activated successfully.'
        : 'Principal account deactivated. Other Principal accounts are unaffected.'
    );
  } catch (err: any) {
    console.error('setPrincipalStatus error:', err);
    return sendError(res, 'Failed to update Principal status.', 500);
  }
}

/* -------------------------------------------------------- RESET PASSWORD */

/**
 * POST /api/admin/principals/:principalId/reset-password
 *
 * Generates a fresh one-time password for exactly this account. The value is
 * returned once in the response, stored only as a bcrypt hash, and never added
 * to an audit record. The target's existing sessions are revoked immediately.
 */
export async function resetPrincipalPassword(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;

  const principalId = req.params.principalId as string;
  try {
    const user = await findPrincipal(principalId);
    if (!user) return sendError(res, 'Principal account not found.', 404);

    const temporaryPassword = generateResetPassword();
    user.passwordHash = await bcrypt.hash(temporaryPassword, 10);
    user.mustChangePassword = true;
    bumpTokenVersion(user);
    await user.save();

    await logAudit({
      userId: req.user!.id,
      action: 'RESET_PRINCIPAL_PASSWORD',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: user.username, fullName: user.fullName },
      req,
    });

    const row = toPrincipalRow(user);
    row.temporaryPassword = temporaryPassword;
    return sendSuccess(res, row, 'Principal password reset. The temporary password is shown once.');
  } catch (err: any) {
    console.error('resetPrincipalPassword error:', err);
    return sendError(res, 'Failed to reset Principal password.', 500);
  }
}

/** `resolveTemporaryPassword(undefined)` guarantees a policy-compliant value. */
function generateResetPassword(): string {
  return resolveTemporaryPassword(undefined).password;
}
