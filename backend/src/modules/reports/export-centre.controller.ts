import { Response } from 'express';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import {
  buildExportCatalogue,
  buildExportFile,
  EXPORT_POLICY,
  EXPORT_FORMATS,
} from './export-centre.service.js';

/**
 * SMART REPORTS & EXPORT CENTRE (STEP 17) — HTTP surface
 * ===========================================================================
 * Two endpoints:
 *   - GET /api/reports/exports              → the ROLE-AWARE catalogue (what the
 *     caller may generate, with the server-computed scope banner and columns).
 *   - GET /api/reports/exports/:reportId    → the actual file bytes.
 *
 * The client never states its own scope and never names a report it may not
 * run: the catalogue is filtered by the authenticated role and the download
 * re-checks the same rule server-side, so a crafted request is refused.
 */

export async function getExportCatalogue(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const { scope, items } = buildExportCatalogue(user);
    return sendSuccess(res, {
      scope,
      items,
      policy: EXPORT_POLICY,
      formats: EXPORT_FORMATS,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getExportCatalogue error:', err);
    return sendError(res, 'Failed to load the report catalogue.', 500);
  }
}

export async function downloadReportExport(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  const reportId = String(req.params.reportId || '').trim();
  const format = String((req.query as any).format || 'xlsx').trim().toLowerCase();

  if (!reportId) return sendError(res, 'A report id is required.', 400);
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) {
    return sendError(res, `format must be one of: ${EXPORT_FORMATS.join(', ')}.`, 400);
  }

  try {
    const built = await buildExportFile(user, reportId, format);

    await logAudit({
      userId: String(user.id),
      action: `EXPORT_REPORT_${built.filename.split('.').pop()?.toUpperCase() || 'FILE'}`,
      entity: 'REPORT_EXPORT',
      entityId: reportId,
      details: {
        reportId,
        format,
        filename: built.filename,
        rowCount: built.rowCount,
        scopeRole: user.role,
      },
      req: req as any,
    });

    res.setHeader('Content-Type', built.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);
    res.setHeader('Content-Length', String(built.buffer.length));
    // A small, non-PII echo of the row count so the UI can confirm the export.
    res.setHeader('X-Export-Row-Count', String(built.rowCount));
    return res.send(built.buffer);
  } catch (err: any) {
    const status = Number(err?.status) || (String(err?.message || '').startsWith('Unknown report') ? 404 : 500);
    if (status >= 500) console.error('downloadReportExport error:', err);
    return sendError(
      res,
      status >= 500 ? 'Failed to generate the export.' : err?.message || 'Failed to generate the export.',
      status
    );
  }
}
