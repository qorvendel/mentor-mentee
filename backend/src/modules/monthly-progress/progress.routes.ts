import { Router } from 'express';
import {
  getMonthlyProgress,
  getAllMonthlyProgress,
  createMonthlyProgress,
} from './progress.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

router.use(authenticate);

// Scoped ledger declared BEFORE `/:studentId` so an empty path is never
// swallowed by the dynamic student route.
router.get(
  '/',
  authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY, ROLES.PRINCIPAL),
  getAllMonthlyProgress
);

router.get('/:studentId', getMonthlyProgress);
router.post('/', authorize(ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN), createMonthlyProgress);

export default router;
