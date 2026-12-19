import { Response, NextFunction } from 'express';
import { AuthRequest } from './auth.middleware.js';
import { sendError } from '../utils/response.js';
import { Role, ROLES, isLeadershipRole } from '../config/constants.js';

/**
 * Role gate for a route.
 *
 * DIRECTOR is operationally equivalent to ADMIN, and also inherits the
 * institution-wide surfaces that were written for PRINCIPAL. It is therefore
 * added to every route that admits ANY leadership role, regardless of which
 * leadership constants the call site lists. That keeps existing
 * `authorize(ROLES.ADMIN)` / `authorize(ROLES.ADMIN, ROLES.PRINCIPAL)` routes
 * working without duplicating the full list at every mount point.
 *
 * PRINCIPAL is deliberately NOT added to Admin-only routes: the Principal is the
 * established college-wide READ-ONLY role, and broadening it would grant write
 * and account-management access it never had. Admin routes that also list
 * PRINCIPAL already admit it explicitly.
 */
export function authorize(...allowedRoles: Role[]) {
  const admitsLeadership = allowedRoles.some((role) => isLeadershipRole(role));
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return sendError(res, 'Unauthenticated user.', 401);
    }

    const allowed =
      allowedRoles.includes(req.user.role) ||
      (admitsLeadership && req.user.role === ROLES.DIRECTOR);

    if (!allowed) {
      return sendError(
        res,
        'You are not authorized to perform this operation.',
        403
      );
    }

    next();
  };
}

/**
 * Exact role gate. Unlike `authorize`, this does NOT expand an Admin/Principal
 * route to the other leadership roles. It exists for the one surface where that
 * equivalence must not apply: Admin-only management of Director accounts.
 */
export function authorizeExact(...allowedRoles: Role[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return sendError(res, 'Unauthenticated user.', 401);
    }
    if (!allowedRoles.includes(req.user.role)) {
      return sendError(res, 'You are not authorized to perform this operation.', 403);
    }
    next();
  };
}

export function enforceDepartmentScope(departmentIdExtractor: (req: AuthRequest) => string | undefined) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return sendError(res, 'Unauthenticated user.', 401);
    }

    // Admin, Principal and Director have global institutional scope.
    if (req.user.role === ROLES.ADMIN || req.user.role === ROLES.PRINCIPAL || req.user.role === ROLES.DIRECTOR) {
      return next();
    }

    // HOD is scoped to their department
    if (req.user.role === ROLES.HOD) {
      const targetDeptId = departmentIdExtractor(req);
      if (targetDeptId && targetDeptId !== req.user.departmentId) {
        return sendError(res, 'Access restricted: Department boundary violation.', 403);
      }
    }

    next();
  };
}
