import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getMarkEntryPermission,
  updateMarkEntryPermission,
  getInternalMarks,
  getInstitutionalMarksOverview,
  updateInternalMarks,
  listMarkUpdateRequests,
  createMarkUpdateRequest,
  approveMarkUpdateRequest,
  rejectMarkUpdateRequest,
} from './internal-marks.controller.js';
import { getStudentPerformance } from '../academic-performance/academic-performance.controller.js';

const router = Router();

router.use(authenticate);

// ---- ADMIN: mark-entry permission (enable/disable, mark types, duration) ----
router.get('/permission', authorize(ROLES.ADMIN), getMarkEntryPermission);
router.put('/permission', authorize(ROLES.ADMIN), updateMarkEntryPermission);

// ---- Academic Performance Intelligence (read-only, scope enforced per student)
// Registered BEFORE the generic /student/:studentId read so the more specific
// path is unambiguous. Same role & loadAccessibleStudent authorisation as the read below.
router.get(
  '/student/:studentId/performance',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getStudentPerformance
);

// ---- Institutional Marks Overview (Admin, Principal, HOD view-only) ----
router.get(
  '/overview',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  getInstitutionalMarksOverview
);

// ---- Subject-wise internal marks (scope enforced per student in the handler) ----
router.get(
  '/student/:studentId',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getInternalMarks
);
router.put(
  '/student/:studentId',
  authorize(ROLES.HOD, ROLES.ADMIN),
  updateInternalMarks
);

// ---- Correction requests: mentor raises, Admin decides ----
router.get(
  '/update-requests',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  listMarkUpdateRequests
);
router.post(
  '/update-requests',
  authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN),
  createMarkUpdateRequest
);
router.patch(
  '/update-requests/:requestId/approve',
  authorize(ROLES.ADMIN),
  approveMarkUpdateRequest
);
router.patch('/update-requests/:requestId/reject', authorize(ROLES.ADMIN), rejectMarkUpdateRequest);

export default router;
