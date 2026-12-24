import { Router } from 'express';
import {
  updateSemesterRemarks,
} from './student-one-time-edit.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorizeExact } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

// Student one-time semester edit (remarks only).
// CGPA/SGPA/arrears are faculty-owned and require an Academic Edit Request.
router.patch(
  '/students/:id/semester/:semesterNumber/one-time-edit',
  authenticate,
  authorizeExact(ROLES.STUDENT),
  updateSemesterRemarks
);

export default router;
