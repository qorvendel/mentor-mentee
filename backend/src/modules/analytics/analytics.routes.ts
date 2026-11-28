import { Router } from 'express';

import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import { getAnalyticsOverview, getAnalyticsStudents } from './analytics.controller.js';

/**
 * ============================================================================
 * /api/analytics — institution analytics (STEP 5)
 * ============================================================================
 *
 * Mounted as its own router (rather than inside an existing CRUD router) so the
 * whole read-only surface is auditable in one place and cannot inherit a looser
 * guard from a neighbouring route.
 *
 * `authenticate` then `authorize(ADMIN, PRINCIPAL, HOD, FACULTY)` is the
 * SERVER-side guarantee that a STUDENT never reaches the aggregation code at
 * all. A token, not a browser state, decides what is readable.
 *
 * PRINCIPAL is included because it is the institution-wide leadership role and
 * already holds the equivalent read reach on `/api/admin/overview`, the
 * Step-2 early-warning surface and the Step-4 growth timeline. It stays
 * read-only here by construction: there is no write route on this router.
 *
 * FACULTY is included because a mentor's permitted data (their assigned
 * mentees) is a legitimate scope of the same engine; the controller narrows
 * every query to those mentees.
 */
const router = Router();

router.use(authenticate);

router.get(
  '/overview',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY),
  getAnalyticsOverview
);

router.get(
  '/students',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY),
  getAnalyticsStudents
);

export default router;
