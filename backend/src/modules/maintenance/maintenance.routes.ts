import { Router } from 'express';
import { getMaintenanceStatus } from './maintenance.controller.js';

const router = Router();

// Public: no authentication required, never blocked by maintenance mode.
// Mounted at /api/maintenance by backend/src/index.ts.
router.get('/status', getMaintenanceStatus);

export default router;
