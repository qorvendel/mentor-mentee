import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  getLeaderboard,
  getStudentLeaderboardDetail,
} from './leaderboard.controller.js';

const router = Router();

router.use(authenticate);

// Step 6: PRINCIPAL was added to the LIST route as read-only (college-wide,
// identical data to ADMIN/STUDENT). The per-student DETAIL route deliberately
// stays closed to PRINCIPAL — mirrors the Step 5 analytics policy
// (`canOpenStudentProfile: false`): the Principal sees the institution-wide
// ranking but never opens an individual student record.
router.get('/', authorize(ROLES.STUDENT, ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN, ROLES.PRINCIPAL), getLeaderboard);
router.get('/student/:studentId', authorize(ROLES.STUDENT, ROLES.FACULTY, ROLES.HOD, ROLES.ADMIN), getStudentLeaderboardDetail);

export default router;