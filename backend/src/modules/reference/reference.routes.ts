import { Router } from 'express';
import {
  getReferenceDepartments,
  getReferenceBatches,
  getReferenceCounts,
} from './reference.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

/**
 * ============================================================================
 * /api/reference — lookup lists for institutional roles only
 * ============================================================================
 *
 * `authenticate` + `authorize(ADMIN, PRINCIPAL, HOD, FACULTY, STUDENT)`.
 * PLATFORM_DEVELOPER is excluded: these surfaces expose institutional counts
 * and reference data that belong to the college tenant, not the Qorvendel
 * developer branding surface.
 *
 * Anonymous callers are rejected with 401 by `authenticate`; PLATFORM_DEVELOPER
 * callers are rejected with 403 by `authorize`.
 */
const router = Router();

router.use(authenticate, authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT));

router.get('/departments', getReferenceDepartments);
router.get('/batches', getReferenceBatches);
router.get('/counts', getReferenceCounts);

export default router;