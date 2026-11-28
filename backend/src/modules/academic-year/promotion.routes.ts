import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorize } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import { getPromotions, confirmPromotion } from './promotion.controller.js';

/**
 * ============================================================================
 * /api/academic-year — promotion status and the Admin confirmation
 * ============================================================================
 *
 * Read:  ADMIN + HOD   (a HOD needs the status to interpret their preview)
 * Write: ADMIN only     (the confirmation is an institutional decision)
 *
 * Every other role is rejected by `authorize`, and an anonymous caller by
 * `authenticate`.
 */
const router = Router();

router.use(authenticate);

router.get('/promotions', authorize(ROLES.ADMIN, ROLES.HOD), getPromotions);
router.post('/promotions', authorize(ROLES.ADMIN), confirmPromotion);

export default router;
