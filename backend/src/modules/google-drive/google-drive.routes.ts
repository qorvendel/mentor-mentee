import { Router } from 'express';
import { authenticate } from '../../middleware/auth.middleware.js';
import { authorizeExact } from '../../middleware/rbac.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  GOOGLE_DRIVE_OAUTH_AUTHORIZE_SUBPATH,
  GOOGLE_DRIVE_OAUTH_CALLBACK_SUBPATH,
} from './google-drive.config.js';
import {
  disconnectIntegration,
  getStatus,
  handleOAuthCallback,
  listQueue,
  optionalDriveMultipartUpload,
  retryAllJobs,
  retryJob,
  startOAuthAuthorization,
  uploadFile,
} from './google-drive.controller.js';

const router = Router();

/**
 * Public browser redirect target invoked by Google OAuth 2.0 after consent.
 * Protected by single-use CSRF `state`, PKCE `S256`, and strict local-dev gating.
 * Full derived URL (port 5050): http://localhost:5050/api/google-drive/oauth/callback
 */
router.get(GOOGLE_DRIVE_OAUTH_CALLBACK_SUBPATH, handleOAuthCallback);

// All management, OAuth-initiation, upload, and retry endpoints are Admin-only.
router.use(authenticate, authorizeExact(ROLES.ADMIN));

router.get('/status', getStatus);
router.get(GOOGLE_DRIVE_OAUTH_AUTHORIZE_SUBPATH, startOAuthAuthorization);
router.post('/disconnect', disconnectIntegration);
router.post('/upload', optionalDriveMultipartUpload, uploadFile);
router.get('/queue', listQueue);
router.post('/queue/retry-all', retryAllJobs);
router.post('/queue/:jobId/retry', retryJob);

export default router;
