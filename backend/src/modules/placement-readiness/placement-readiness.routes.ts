import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getPreparationList,
  getStudentPreparation,
  updatePreparationItem,
} from './placement-readiness.controller.js';
import {
  createControlTask,
  deleteControlTask,
  getControlMeta,
  getStudentTasks,
  listControlTasks,
  listVerificationSubmissions,
  reorderControlTasks,
  reviewVerificationSubmission,
  streamEvidenceFile,
  submitStudentTaskEvidence,
  toggleControlTaskStatus,
  updateControlTask,
  updateStudentTaskCompletion,
} from './placement-readiness-control.controller.js';
import { handlePlacementEvidenceUpload } from './placement-readiness-evidence.util.js';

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

// ---- Placement Readiness Control (ADMIN, PRINCIPAL, HOD) ----
router.get(
  '/control/meta',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  getControlMeta
);
router.get(
  '/control/tasks',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  listControlTasks
);
router.post(
  '/control/tasks',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  createControlTask
);
router.patch(
  '/control/tasks/reorder',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  reorderControlTasks
);
router.put(
  '/control/tasks/:taskId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  updateControlTask
);
router.patch(
  '/control/tasks/:taskId/status',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  toggleControlTaskStatus
);
router.delete(
  '/control/tasks/:taskId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  deleteControlTask
);

// ---- Verification Queue & Evidence Streaming (ADMIN, PRINCIPAL, HOD + scoped file view) ----
router.get(
  '/verification/submissions',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  listVerificationSubmissions
);
router.patch(
  '/verification/submissions/:studentId/:taskId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD),
  reviewVerificationSubmission
);
router.get(
  '/evidence/:studentId/:taskId/file/:itemId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  streamEvidenceFile
);

// ---- Dynamic Student Task Readiness & Evidence Submissions (Years 1-4 + Dept scoped) ----
router.get('/student/:studentId/tasks', getStudentTasks);
router.post(
  '/student/:studentId/tasks/:taskId/evidence',
  authorize(ROLES.STUDENT),
  handlePlacementEvidenceUpload,
  submitStudentTaskEvidence
);
router.put(
  '/student/:studentId/tasks/:taskId/evidence',
  authorize(ROLES.STUDENT),
  handlePlacementEvidenceUpload,
  submitStudentTaskEvidence
);
router.put(
  '/student/:studentId/tasks/:taskId',
  authorize(ROLES.STUDENT),
  updateStudentTaskCompletion
);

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
