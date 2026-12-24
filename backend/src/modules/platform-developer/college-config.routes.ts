import { Router } from 'express';
import {
  getCollegeConfig,
  updateCollegeConfig,
  getThemePresets,
  validateThemeColors,
} from './college-config.controller.js';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorizeExact } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';

const router = Router();

// Public read: college configuration (used by login page, dashboard, PDF, etc.).
router.get('/college-config', getCollegeConfig);
router.get('/theme-presets', getThemePresets);

// Platform Developer-only: college configuration management.
router.put(
  '/college-config',
  authenticate,
  authorizeExact(ROLES.PLATFORM_DEVELOPER),
  updateCollegeConfig
);
router.post(
  '/college-config/validate-colors',
  authenticate,
  authorizeExact(ROLES.PLATFORM_DEVELOPER),
  validateThemeColors
);

export default router;
