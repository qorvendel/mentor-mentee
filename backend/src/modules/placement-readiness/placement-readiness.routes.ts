import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getPreparationList,
  getStudentPreparation,
  updatePreparationItem,
} from './placement-readiness.controller.js';

/**
 * ============================================================================
 * /api/placement-readiness — Placement Readiness Tracker (Step 12)
 * ============================================================================
 *
 * AUTHORISATION IS ENFORCED HERE AND RE-CHECKED IN EVERY HANDLER.
 *
 *   GET /students         FACULTY, HOD, ADMIN, PRINCIPAL (STUDENT refused):
 *                         the mentee-wise / department overview. Scope is
 *                         resolved on the SERVER (FACULTY assigned mentees,
 *                         HOD own department, ADMIN/PRINCIPAL institution-wide).
 *   GET /student/:id      Every role. STUDENT self only, FACULTY assigned
 *                         mentees only, HOD own department, ADMIN institution-
 *                         wide, PRINCIPAL institution-wide READ-ONLY (explicit
 *                         branch in the handler).
 *   PUT /student/:id/     STUDENT (own record only), FACULTY, HOD, ADMIN.
 *   items/:category       PRINCIPAL is refused by role. The handler re-checks
 *                         the student through the central access util and
 *                         refuses the two server-derived categories outright.
 */
const router = Router();

router.use(authenticate);

router.get(
  '/students',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY),
  getPreparationList
);

router.get('/student/:studentId', getStudentPreparation);

router.put(
  '/student/:studentId/items/:category',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  updatePreparationItem
);

export default router;
