import { Router } from 'express';
import { getStudentGrowthTimeline } from './growth-timeline.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

/**
 * Student Growth Timeline routes (Step 4).
 *
 * Read-only: the timeline is an aggregation of existing records and never
 * creates, updates or deletes anything. Every role passes the route guard;
 * per-student authorisation is enforced inside the controller.
 */
const router = Router();

router.use(authenticate);

router.get(
  '/student/:studentId',
  authorize(ROLES.STUDENT, ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN, ROLES.PRINCIPAL),
  getStudentGrowthTimeline
);

export default router;
