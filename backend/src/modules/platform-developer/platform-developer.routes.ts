import { Router } from 'express';
import {
  provisionDeveloper,
  getDeveloperProfile,
  changeDeveloperPassword,
  developerStatus,
} from './platform-developer.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorizeExact } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

// Public read-only provisioning status (no secrets).
router.get('/status', developerStatus);

// --- Platform Developer-only routes ---
// Provision the developer account. Requires PLATFORM_DEVELOPER_INITIAL_PASSWORD
// env var. Only works when no developer account exists yet (self-bootstrapping).
router.post('/provision', authenticate, authorizeExact(ROLES.PLATFORM_DEVELOPER), provisionDeveloper);

// Developer profile (Developer-only).
router.get('/me', authenticate, authorizeExact(ROLES.PLATFORM_DEVELOPER), getDeveloperProfile);

// Developer password change (Developer-only, requires current password).
router.post('/change-password', authenticate, authorizeExact(ROLES.PLATFORM_DEVELOPER), changeDeveloperPassword);

export default router;
