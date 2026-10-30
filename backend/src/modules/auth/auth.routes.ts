import { Router } from 'express';
import { login, getMe, changePassword, updateProfile, updatePreferences } from './auth.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { loginRateLimit } from '../../middleware/login-rate-limit.middleware.js';
import { User } from '../../models/index.js';
import { sendSuccess } from '../../utils/response.js';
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
      return res.status(401).json({ success: false, message: 'Unauthenticated' });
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
    return sendSuccess(res, { loggedOut: true }, 'Logged out successfully.');
  }
});

export default router;

