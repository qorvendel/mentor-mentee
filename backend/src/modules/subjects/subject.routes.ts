import { Router } from 'express';
import {
  getSubjects,
  exportSubjects,
  getSubjectMeta,
  getSubjectById,
  createSubject,
  updateSubject,
  setSubjectStatus,
  deleteSubject,
} from './subject.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

/**
 * ============================================================================
 * /api/admin/subjects & /api/hod/subjects — Subject catalogue
 * ============================================================================
 *
 * Accessible by ADMIN (institutional-wide) and HOD (department-scoped).
 * Server-side RBAC guards every route so unauthorized roles (Student / Faculty)
 * are rejected with 403, and unauthenticated requests are rejected with 401.
 */

const router = Router();

router.use(authenticate);
// Router-wide guard: ADMIN and HOD only.
router.use(authorize(ROLES.ADMIN, ROLES.HOD));

// Filter vocabulary for the management screen.
router.get('/meta', getSubjectMeta);

router.get('/', getSubjects);
router.get('/export', exportSubjects);
router.post('/', createSubject);

router.get('/:subjectId', getSubjectById);
router.put('/:subjectId', updateSubject);
router.patch('/:subjectId/status', setSubjectStatus);
router.delete('/:subjectId', deleteSubject);

export default router;
