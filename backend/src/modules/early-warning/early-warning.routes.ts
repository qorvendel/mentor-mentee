import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getEarlyWarningAlerts,
  exportEarlyWarningAlerts,
  updateEarlyWarningFollowUp,
  getEarlyWarningSettings,
  updateEarlyWarningSettings,
} from './early-warning.controller.js';

/**
 * ============================================================================
 * /api/early-warning — consolidated at-risk dashboard + mentor follow-up
 * ============================================================================
 *
 * AUTHORISATION IS ENFORCED HERE AND RE-CHECKED IN EVERY HANDLER.
 *
 *   GET  /alerts      ADMIN, PRINCIPAL, HOD, FACULTY, STUDENT — each handler
 *                     resolves the caller's student scope on the SERVER
 *                     (STUDENT own record, FACULTY assigned mentees, HOD own
 *                     department, ADMIN/PRINCIPAL institution-wide).
 *   POST /follow-ups  ADMIN, HOD, FACULTY only. PRINCIPAL is view-only and
 *                     STUDENT cannot record mentoring follow-ups. The handler
 *                     additionally passes the student through the central
 *                     `loadAccessibleStudent` check, so a mentor may only touch
 *                     their own mentees and a HOD only their own department.
 *   GET/PUT /settings ADMIN only — the configurable severity banding.
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED; no attendance route exists here.
 */
const router = Router();

router.use(authenticate);

// Consolidated, role-scoped at-risk dashboard (read-only).
router.get(
  '/alerts',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getEarlyWarningAlerts
);

// Universal export (xlsx, csv, pdf) for slow learner alerts
router.get(
  '/export',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  exportEarlyWarningAlerts
);

// Mentor / HOD / Admin follow-up on one alert.
router.post(
  '/follow-ups',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY),
  updateEarlyWarningFollowUp
);

// Configurable, transparent severity banding (Admin).
router.get('/settings', authorize(ROLES.ADMIN), getEarlyWarningSettings);
router.put('/settings', authorize(ROLES.ADMIN), updateEarlyWarningSettings);

export default router;
