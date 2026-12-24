import { Router } from 'express';
import {
  requestPasswordReset,
  getPublicResetStatus,
  getMyResetRequests,
  listPasswordResetRequests,
  getPasswordResetHistory,
  completePasswordReset,
  rejectPasswordReset,
} from './password-reset.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorizeExact } from '../../middleware/rbac.middleware.js';
import { createPolicyLimiter } from '../../middleware/endpoint-rate-limit.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

const resetRequestLimiter = createPolicyLimiter('passwordReset');

/**
 * Public endpoints intentionally require the two identity factors (register
 * number + registered email) instead of a session: a locked-out student cannot
 * obtain a token. The limiter and strict identity check prevent enumeration.
 */
router.post('/request', resetRequestLimiter, requestPasswordReset);
router.post('/status', resetRequestLimiter, getPublicResetStatus);

/**
 * Signed-in students may read ONLY their own requests. The controller resolves
 * the Student record from the verified token, never from a request parameter.
 */
router.get('/my', authenticate, authorizeExact(ROLES.STUDENT), getMyResetRequests);

/**
 * Every privileged route uses `authorizeExact` so DIRECTOR — which inherits
 * `authorize(ROLES.ADMIN)` elsewhere — is refused here. Each controller also
 * re-checks the role before touching data.
 */
router.get(
  '/admin/requests',
  authenticate,
  authorizeExact(ROLES.ADMIN),
  listPasswordResetRequests
);
router.get(
  '/admin/history',
  authenticate,
  authorizeExact(ROLES.ADMIN),
  getPasswordResetHistory
);
router.post(
  '/admin/:id/complete',
  authenticate,
  authorizeExact(ROLES.ADMIN),
  completePasswordReset
);
router.post(
  '/admin/:id/reject',
  authenticate,
  authorizeExact(ROLES.ADMIN),
  rejectPasswordReset
);

export default router;
