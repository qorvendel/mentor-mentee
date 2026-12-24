import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { sendError } from '../../utils/response.js';
import { ROLES } from '../../config/constants.js';
import { isValidId } from '../../services/localId.js';
import {
  buildStudentsExcel,
  buildFacultyExcel,
  buildMentorsExcel,
  buildFacultyAndMentorsExcel,
  type ExcelExportResult,
} from './admin-excel-export.service.js';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function isAdminExportAllowed(role?: string): boolean {
  return role === ROLES.ADMIN || role === ROLES.DIRECTOR;
}

function sendWorkbookResponse(res: Response, result: ExcelExportResult) {
  res.setHeader('Content-Type', XLSX_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
  res.setHeader('X-Export-Row-Count', String(result.rowCount));
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(result.buffer);
}

export async function exportAdminStudentsExcelHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isAdminExportAllowed(req.user.role)) {
    return sendError(res, 'Admin authorization is required for this export.', 403);
  }

  try {
    const query = req.query as Record<string, any>;
    const departmentId = String(query.departmentId || '').trim() || undefined;
    if (departmentId && !isValidId(departmentId)) {
      return sendError(res, 'Invalid departmentId filter.', 400);
    }

    const batchId = String(query.batchId || '').trim() || undefined;
    const search = String(query.search || '').trim() || undefined;
    const rawIsActive = query.isActive !== undefined ? String(query.isActive).trim().toLowerCase() : '';
    const isActive =
      rawIsActive === 'true' || rawIsActive === '1'
        ? true
        : rawIsActive === 'false' || rawIsActive === '0'
        ? false
        : undefined;

    const result = await buildStudentsExcel({ departmentId, batchId, search, isActive });

    await logAudit({
      userId: req.user.id,
      action: 'EXPORT_STUDENTS_EXCEL',
      entity: 'STUDENT',
      details: {
        rowCount: result.rowCount,
        filtered: Boolean(departmentId || batchId || search || typeof isActive === 'boolean'),
      },
      req,
    });

    return sendWorkbookResponse(res, result);
  } catch (err: any) {
    console.error('exportAdminStudentsExcelHandler error:', err?.message || err);
    return sendError(res, 'Failed to generate students Excel export.', 500);
  }
}

export async function exportAdminFacultyExcelHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isAdminExportAllowed(req.user.role)) {
    return sendError(res, 'Admin authorization is required for this export.', 403);
  }

  try {
    const query = req.query as Record<string, any>;
    const departmentId = String(query.departmentId || '').trim() || undefined;
    if (departmentId && !isValidId(departmentId)) {
      return sendError(res, 'Invalid departmentId filter.', 400);
    }
    const search = String(query.search || '').trim() || undefined;

    const result = await buildFacultyExcel({ departmentId, search });

    await logAudit({
      userId: req.user.id,
      action: 'EXPORT_FACULTY_EXCEL',
      entity: 'FACULTY',
      details: {
        rowCount: result.rowCount,
        filtered: Boolean(departmentId || search),
      },
      req,
    });

    return sendWorkbookResponse(res, result);
  } catch (err: any) {
    console.error('exportAdminFacultyExcelHandler error:', err?.message || err);
    return sendError(res, 'Failed to generate faculty Excel export.', 500);
  }
}

export async function exportAdminMentorsExcelHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isAdminExportAllowed(req.user.role)) {
    return sendError(res, 'Admin authorization is required for this export.', 403);
  }

  try {
    const query = req.query as Record<string, any>;
    const departmentId = String(query.departmentId || '').trim() || undefined;
    if (departmentId && !isValidId(departmentId)) {
      return sendError(res, 'Invalid departmentId filter.', 400);
    }
    const search = String(query.search || '').trim() || undefined;

    const result = await buildMentorsExcel({ departmentId, search });

    await logAudit({
      userId: req.user.id,
      action: 'EXPORT_MENTORS_EXCEL',
      entity: 'MENTOR_ASSIGNMENT',
      details: {
        mentorCount: result.rowCount,
        filtered: Boolean(departmentId || search),
      },
      req,
    });

    return sendWorkbookResponse(res, result);
  } catch (err: any) {
    console.error('exportAdminMentorsExcelHandler error:', err?.message || err);
    return sendError(res, 'Failed to generate mentors Excel export.', 500);
  }
}

export async function exportAdminFacultyAndMentorsExcelHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isAdminExportAllowed(req.user.role)) {
    return sendError(res, 'Admin authorization is required for this export.', 403);
  }

  try {
    const query = req.query as Record<string, any>;
    const departmentId = String(query.departmentId || '').trim() || undefined;
    if (departmentId && !isValidId(departmentId)) {
      return sendError(res, 'Invalid departmentId filter.', 400);
    }
    const search = String(query.search || '').trim() || undefined;

    const result = await buildFacultyAndMentorsExcel({ departmentId, search });

    await logAudit({
      userId: req.user.id,
      action: 'EXPORT_FACULTY_AND_MENTORS_EXCEL',
      entity: 'FACULTY',
      details: {
        facultyCount: result.rowCount,
        mentorCount: result.mentorCount ?? 0,
        filtered: Boolean(departmentId || search),
      },
      req,
    });

    return sendWorkbookResponse(res, result);
  } catch (err: any) {
    console.error('exportAdminFacultyAndMentorsExcelHandler error:', err?.message || err);
    return sendError(res, 'Failed to generate faculty and mentors Excel export.', 500);
  }
}
