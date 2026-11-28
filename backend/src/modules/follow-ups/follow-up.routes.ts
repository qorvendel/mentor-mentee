import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  createFollowUp,
  deleteFollowUp,
  getFollowUps,
  updateFollowUp,
} from './follow-up.controller.js';

/**
 * ============================================================================
 * /api/follow-ups — Smart Follow-up & Reminder (Step 9)
 * ============================================================================
 *
 * AUTHORISATION IS ENFORCED HERE AND RE-CHECKED IN EVERY HANDLER.
 *
 *   GET          ADMIN, PRINCIPAL, HOD, FACULTY, STUDENT — each handler
 *                resolves the caller's student scope on the SERVER (STUDENT
 *                own record, FACULTY assigned mentees, HOD own department,
 *                ADMIN/PRINCIPAL institution-wide).
 *   POST/PATCH/  ADMIN, HOD, FACULTY only. PRINCIPAL is view-only and STUDENT
 *   DELETE       cannot edit follow-ups. Handlers additionally pass the item's
 *                student through the central `loadAccessibleStudent` check, so
 *                a mentor may only act on their own mentees and a HOD only on
 *                their own department.
 *
 * The router only ever CREATES `FOLLOW_UP`-sourced items; the Step 15
 * counselling actions share the same stored model but are written by their own
 * counselling router, so a follow-up request can never mint a counselling
 * record (and vice versa).
 */
const router = Router();

router.use(authenticate);

router.get(
  '/',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getFollowUps
);

router.post('/', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), createFollowUp);

router.patch('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), updateFollowUp);

router.delete('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), deleteFollowUp);

export default router;
