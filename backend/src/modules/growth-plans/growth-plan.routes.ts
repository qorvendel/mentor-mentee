import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import { SystemSetting } from '../../models/index.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import {
  createGrowthPlan,
  deleteGrowthPlan,
  getGrowthPlans,
  getStudentGrowthPlan,
  updateGrowthPlan,
} from './growth-plan.controller.js';

const router = Router();

router.use(authenticate);

// Public status check for all roles to conditionally render Growth Plan UI
router.get(
  '/status',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  async (_req, res) => {
    try {
      const setting = await SystemSetting.findOne({ key: 'my_growth_plan_enabled' });
      const enabled = setting ? setting.value === 'ENABLED' : false;
      return sendSuccess(res, { enabled });
    } catch (err: any) {
      return sendSuccess(res, { enabled: false });
    }
  }
);

// Admin/Director toggle guard: when disabled, blocks all other callers with 403.
// Directors hold the same operational capabilities as Admin; the Principal stays
// on the read-only path and is subject to the toggle like every other role.
router.use(async (req: any, res: any, next: any) => {
  if (req.user?.role === ROLES.ADMIN || req.user?.role === ROLES.DIRECTOR) {
    return next();
  }
  try {
    const setting = await SystemSetting.findOne({ key: 'my_growth_plan_enabled' });
    const enabled = setting ? setting.value === 'ENABLED' : false;
    if (!enabled) {
      return sendError(res, 'My Growth Plan is currently disabled by Administrator.', 403);
    }
  } catch (err: any) {
    return sendError(res, 'My Growth Plan is currently disabled by Administrator.', 403);
  }
  next();
});

router.get('/', authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT), getGrowthPlans);
router.get(
  '/student/:studentId',
  authorize(ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT),
  getStudentGrowthPlan
);
router.post('/', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), createGrowthPlan);
router.patch('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), updateGrowthPlan);
router.delete('/:id', authorize(ROLES.ADMIN, ROLES.HOD, ROLES.FACULTY), deleteGrowthPlan);

export default router;
