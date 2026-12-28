/**
 * ============================================================================
 * MAINTENANCE MODE ENFORCEMENT MIDDLEWARE
 * ============================================================================
 *
 * Mounted at `/api`. When maintenance is ON, every business API is refused
 * with HTTP 503 unless:
 *   * the path is on the allowlist (auth, health, maintenance status,
 *     admin settings), or
 *   * the caller is an authenticated ADMIN, determined from the signed JWT
 *     role claim — never from a client-supplied role or bypass flag.
 *
 * Full session validation (token revocation, active status, versioning)
 * still happens in each route's own `authenticate` middleware, so this
 * layer never grants access on its own. It only decides who may reach that
 * layer while maintenance is ON.
 *
 * Admin login, logout, session validation, admin maintenance-status
 * retrieval and admin maintenance-mode updates all remain available.
 */

import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { sendError } from '../utils/response.js';
import { ROLES } from '../config/constants.js';
import { JWT_SECRET } from './auth.middleware.js';
import { getMaintenanceConfig } from '../utils/maintenance.util.js';

/** Paths always reachable, even while maintenance is ON. */
const MAINTENANCE_ALLOWLIST_PREFIXES = ['/auth/', '/maintenance/status'];
const MAINTENANCE_ALLOWLIST_EXACT = ['/admin/settings'];

function maintenanceMessage(message: string | null | undefined): string {
  return (message && message.trim()) || 'The system is temporarily unavailable for maintenance. Please try again later.';
}

/**
 * Extract the bearer token from the request, without performing any session
 * validation (that is the route's `authenticate` middleware's job).
 */
function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.split(' ')[1];
}

/**
 * Maintenance enforcement. Non-admin callers (authenticated or not) receive
 * HTTP 503 on every non-allowlisted business API while maintenance is ON.
 */
export async function enforceMaintenance(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  // Health checks are always available.
  if (req.path === '/health' || req.path === '/health/mongodb') {
    return next();
  }

  // The public maintenance status endpoint is always reachable so the
  // frontend can render the Maintenance Page without authentication.
  if (req.path === '/maintenance/status') {
    return next();
  }

  const config = await getMaintenanceConfig();
  if (!config.enabled) {
    return next();
  }

  // Maintenance ON. Authentication routes stay available so an Admin can
  // log in, validate a session and log out during maintenance.
  if (MAINTENANCE_ALLOWLIST_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
    return next();
  }

  // Admin settings: an Admin can read the status and toggle the switch.
  // Route-level `authenticate` + `authorize(ADMIN)` still guard this path,
  // so non-admins receive 401/403 from the route guard, not 503 from here.
  if (MAINTENANCE_ALLOWLIST_EXACT.includes(req.path)) {
    return next();
  }

  // Everything else during maintenance is Admin-only. Verify the signed
  // bearer token just enough to read the role claim. An invalid or expired
  // token falls through to 503 (safe default: no bypass).
  const token = bearerToken(req);
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] }) as { role?: string };
      if (decoded.role === ROLES.ADMIN) {
        return next();
      }
    } catch {
      // Invalid / expired token — fall through to 503.
    }
  }

  sendError(res, maintenanceMessage(config.message), 503);
  return;
}
