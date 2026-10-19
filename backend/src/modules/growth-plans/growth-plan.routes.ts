import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  createGrowthPlan,
  deleteGrowthPlan,
  getGrowthPlans,
  getStudentGrowthPlan,
  updateGrowthPlan,
} from './growth-plan.controller.js';

/**
 * ============================================================================
 * /api/growth-plans — Student Growth Plan (Step 10)
 * ============================================================================
 *
 * AUTHORISATION IS ENFORCED HERE AND RE-CHECKED IN EVERY HANDLER.
 *
 *   GET          ADMIN, PRINCIPAL, HOD, FACULTY, STUDENT — each handler
 *                resolves the caller's student scope on the SERVER (STUDENT
 *                own record, FACULTY assigned mentees, HOD own department,
 *                ADMIN/PRINCIPAL institution-wide).
 *   GET /student/:studentId — same five roles; the target student passes the
 *                central `loadAccessibleStudent` check (explicit PRINCIPAL
 *                read branch in the handler).
 *   POST/PATCH/  ADMIN, HOD, FACULTY only. PRINCIPAL is view-only and STUDENT
 *   DELETE       cannot edit goals. Handlers additionally pass the student
 *                through the central access check, so a mentor may only set
 *                goals for their own mentees and a HOD only their department.
 *
 * WHAT THE CLIENT MAY SEND: studentId, category (one of the 5 mentoring
 * domains), title, description, targetDate ("YYYY-MM-DD"), note, and (PATCH)
 * status. Everything else — status on create, completion identity, createdBy,
 * and any derived progress — is refused or stamped server-side.
 */
const router = Router();

router.use(authenticate);

router.get('/', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT), getGrowthPlans);
router.get(
  '/student/:studentId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getStudentGrowthPlan
);
router.post('/', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), createGrowthPlan);
router.patch('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), updateGrowthPlan);
router.delete('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), deleteGrowthPlan);

export default router;
