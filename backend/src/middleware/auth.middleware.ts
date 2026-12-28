import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { sendError } from '../utils/response.js';
import { Role } from '../config/constants.js';
import { isProduction } from '../config/security.js';
import { isSessionRevoked } from '../services/session-security.service.js';

/**
 * Resolve the shared JWT signing secret.
 *
 * Security posture: there is NO hardcoded fallback secret shipped in source.
 *   - `JWT_SECRET` from the environment is always used when present
 *     (see `backend/.env.example`; the deployed host must set it).
 *   - In `NODE_ENV === 'production'` a missing secret fails the process at boot
 *     instead of silently trusting a known string that an attacker could use to
 *     forge tokens.
 *   - In development a missing secret falls back to a RANDOM per-process value
 *     (never a shipped literal), so sessions simply do not survive a restart and
 *     the console explains what to configure.
 */
function resolveJwtSecret(): string {
  const configured = (process.env.JWT_SECRET || '').trim();
  if (configured) return configured;
  if (isProduction()) {
    throw new Error(
      'JWT_SECRET is required in production. Set it to a strong random value before starting the server.'
    );
  }
  console.warn(
    '[security] JWT_SECRET is not set. Using a random development-only secret; sessions will not survive a restart. Set JWT_SECRET before deploying.'
  );
  return crypto.randomBytes(48).toString('hex');
}

export const JWT_SECRET = resolveJwtSecret();

export interface AuthUser {
  id: string;
  username: string;
  role: Role;
  email: string;
  fullName: string;
  departmentId: string | null;
  departmentIds?: string[];
  facultyId?: string | null;
  studentId?: string | null;
  /**
   * Present (true) only on a token issued to an account that still has to
   * choose a new password. Absent/false means the account is fully usable.
   */
  mustChangePassword?: boolean;
  /**
   * Token version for revocation. If present, must match the user's current tokenVersion.
   */
  tokenVersion?: number;
  /** Random per-session id used by the hashed logout denylist. */
  jti?: string;
  /** Expiry claim added by jsonwebtoken; used to bound denylist records. */
  exp?: number;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
  /** Signed claims already verified by enforcePasswordChange earlier in the chain. */
  authClaims?: AuthUser;
}

import { User } from '../models/index.js';

export function authenticate(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return sendError(res, 'Authentication token missing or invalid.', 401);
  }

  const token = authHeader.split(' ')[1];
  try {
    // The global password-change gate already verified this same token for most
    // routes; reuse those signed claims instead of verifying it twice.
    const decoded = req.authClaims || (jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthUser);
    // Enforce server-side revocation/versioning against current user state
    void (async () => {
      try {
        // A logout writes only a hash of `jti`; compare the signed value here.
        // Legacy tokens have no jti and are covered by the version check below.
        if (await isSessionRevoked(decoded)) {
          return sendError(res, 'Session expired or invalid authentication token.', 401);
        }
        const user: any = await User.findById(decoded.id);
        if (!user) {
          return sendError(res, 'Session expired or invalid authentication token.', 401);
        }
        if (!user.isActive) {
          return sendError(res, 'Your institutional account has been deactivated. Please contact administrator.', 403);
        }
        const currentVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
        const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
        if (tokenVersion !== currentVersion) {
          return sendError(res, 'Session expired or invalid authentication token.', 401);
        }
        req.user = decoded;
        return next();
      } catch (err: any) {
        return sendError(res, 'Session expired or invalid authentication token.', 401);
      }
    })();
    return;
  } catch (err: any) {
    return sendError(res, 'Session expired or invalid authentication token.', 401);
  }
}

export function optionalAuthenticate(req: AuthRequest, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = req.authClaims || (jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthUser);
    void (async () => {
      try {
        if (await isSessionRevoked(decoded)) {
          return next();
        }
        const user: any = await User.findById(decoded.id);
        if (!user || !user.isActive) {
          return next();
        }
        const currentVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion : 0;
        const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
        if (tokenVersion !== currentVersion) {
          return next();
        }
        req.user = decoded;
        return next();
      } catch (err: any) {
        return next();
      }
    })();
    return;
  } catch {
    // Proceed without user attached if token is invalid or expired
  }
  next();
}

/**
 * ============================================================================
 * Mandatory first-login password change
 * ============================================================================
 *
 * Mounted at `/api` BEFORE every business router. When a bearer token carries
 * the `mustChangePassword` claim, every `/api` route is refused with 403 except
 * the small allow-list below (health, login, the current-user lookup and the
 * change-password endpoint itself). This is the SERVER-side guarantee: a
 * Principal (or any account flagged the same way) cannot reach the college
 * dashboard, reference data, or any other protected route until the password
 * has been changed, no matter what the client renders.
 *
 * Requests with no token, or with an invalid/expired token, are passed through:
 * the route's own `authenticate` middleware answers those with 401, and public
 * routes keep working. The claim is trusted because it is signed; the flag is
 * only ever set true at provisioning and is dropped from the freshly issued
 * token on a successful change.
 */
const PASSWORD_CHANGE_ALLOWLIST = new Set<string>([
  '/health',
  '/health/mongodb',
  '/auth/login',
  '/auth/me',
  '/auth/change-password',
  // Allow logout so a must-change-password session can still be revoked/cleared
  // server-side instead of being trapped by the password-change gate.
  '/auth/logout',
]);

export function enforcePasswordChange(req: AuthRequest, res: Response, next: NextFunction) {
  if (PASSWORD_CHANGE_ALLOWLIST.has(req.path)) return next();

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthUser;
    req.authClaims = decoded;
    if (decoded.mustChangePassword === true) {
      return sendError(
        res,
        'Password change required. Please set a new password before continuing.',
        403
      );
    }
  } catch {
    // Invalid or expired token: let the route's own authenticate answer 401.
  }
  next();
}

/**
 * Public Guest demo accounts are strictly read-only and isolated.
 * - Only /auth/me, /auth/logout, and /guest/* are accessible.
 * - All mutations are blocked except POST /auth/logout.
 * - Prevents any access to real student/staff/admin data or management APIs.
 */
const GUEST_ALLOWED_PATHS = [
  '/auth/me',
  '/auth/logout',
  '/guest/',
  '/guest/dashboard',
  '/guest/features',
];

function isGuestAllowedPath(path: string): boolean {
  if (GUEST_ALLOWED_PATHS.includes(path)) return true;
  return path.startsWith('/guest/');
}

export function enforceGuestReadOnly(req: AuthRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();

  const token = authHeader.split(' ')[1];
  try {
    const decoded = req.authClaims || (jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as AuthUser);
    req.authClaims = decoded;
    if (decoded.role !== 'GUEST') return next();
  } catch {
    return next();
  }

  if (!isGuestAllowedPath(req.path)) {
    return sendError(res, 'Guest demo access is limited to isolated demonstration data.', 403);
  }

  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  if (method === 'POST' && req.path === '/auth/logout') return next();

  return sendError(res, 'Guest demo access is read-only. This action is not permitted.', 403);
}
