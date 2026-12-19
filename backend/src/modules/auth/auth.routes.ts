import { Router } from 'express';
import { login, loginGuest, getMe, changePassword, updateProfile, updatePreferences } from './auth.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { loginRateLimit } from '../../middleware/login-rate-limit.middleware.js';
import { User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import {
  invalidateAllSessions,
  revokeSession,
} from '../../services/session-security.service.js';
import type { AuthRequest } from '../../middleware/auth.middleware.js';

const router = Router();

router.post('/login', loginRateLimit, login);
router.post('/guest-login', loginRateLimit, loginGuest);
router.get('/me', authenticate, getMe);
router.post('/change-password', authenticate, changePassword);
router.put('/profile', authenticate, updateProfile);
router.put('/preferences', authenticate, updatePreferences);

// Logout: revoke the exact session when the token carries a `jti`; legacy
// tokens (issued before session ids existed) fall back to the original global
// version bump so no old token can survive a logout.
router.post('/logout', authenticate, async (req: AuthRequest, res: any) => {
  try {
    if (!req.user) {
      return sendError(res, 'Unauthenticated.', 401);
    }
    const user = await User.findById(req.user.id);
    if (!user) {
      return sendError(res, 'Session expired or invalid authentication token.', 401);
    }

    // Only a hash of the signed id is written; the raw bearer token is never
    // stored, logged or returned.
    const sessionRevoked = await revokeSession(req.user, 'logout');
    let scope = 'session';
    if (!sessionRevoked) {
      const version = await invalidateAllSessions(String(user._id));
      if (version === null) {
        return sendError(res, 'Session expired or invalid authentication token.', 401);
      }
      scope = 'all-sessions';
    }

    await logAudit({
      userId: user._id.toString(),
      action: 'LOGOUT',
      entity: 'USER',
      entityId: user._id.toString(),
      details: { scope },
      req,
    });
    return sendSuccess(res, { loggedOut: true, scope }, 'Logged out successfully.');
  } catch (err: any) {
    // Never claim a logout succeeded when revocation was not persisted — the
    // token would still be accepted until expiry. Let the caller retry.
    console.error('logout error:', err);
    return sendError(res, 'Could not complete logout. Please try again.', 500);
  }
});

export default router;

