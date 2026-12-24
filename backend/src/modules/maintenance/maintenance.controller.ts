/**
 * Public maintenance status endpoint.
 *
 * Returns the current maintenance configuration (enabled, title, message,
 * optional ETA and contact). Intentionally unauthenticated so the
 * Maintenance Page can render for visitors and non-admin users without
 * triggering a redirect loop, and intentionally exempt from maintenance
 * enforcement so it can never 503 on itself.
 */

import { Request, Response } from 'express';
import { sendSuccess, sendError } from '../../utils/response.js';
import { getMaintenanceConfig } from '../../utils/maintenance.util.js';

export async function getMaintenanceStatus(_req: Request, res: Response) {
  try {
    const config = await getMaintenanceConfig();
    return sendSuccess(
      res,
      {
        enabled: config.enabled,
        title: config.title,
        message: config.message,
        eta: config.eta,
        contact: config.contact,
        updatedAt: config.updatedAt,
      },
      config.enabled ? 'System is under maintenance.' : 'System is operational.'
    );
  } catch (err: any) {
    console.error('getMaintenanceStatus error:', err);
    return sendError(res, 'Failed to retrieve maintenance status.', 500);
  }
}
