import { Router } from 'express';
import { login, getMe, changePassword, updateProfile, updatePreferences } from './auth.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { loginRateLimit } from '../../middleware/login-rate-limit.middleware.js';
import { User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';

const router = Router();

router.post('/login', loginRateLimit, login);
router.get('/me', authenticate, getMe);
router.post('/change-password', authenticate, changePassword);
router.put('/profile', authenticate, updateProfile);
router.put('/preferences', authenticate, updatePreferences);

// Logout: invalidate current tokens by incrementing tokenVersion
router.post('/logout', authenticate, async (req: AuthRequest, res: any) => {
  try {
    if (!req.user) {
      return sendError(res, 'Unauthenticated.', 401);
    }
    const user = await User.findById(req.user.id);
    if (user) {
      user.tokenVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion + 1 : 1;
      await user.save();
      await logAudit({
        userId: user._id.toString(),
        action: 'LOGOUT',
        entity: 'USER',
        entityId: user._id.toString(),
        req,
      });
    }
    return sendSuccess(res, { loggedOut: true }, 'Logged out successfully.');
  } catch (err: any) {
    // Never claim a logout succeeded when tokenVersion was not persisted — the
    // token would still be accepted until expiry. Let the caller retry.
    console.error('logout error:', err);
    return sendError(res, 'Could not complete logout. Please try again.', 500);
  }
});

export default router;

