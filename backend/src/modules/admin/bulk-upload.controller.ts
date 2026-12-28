import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { ROLES, isLeadershipRole } from '../../config/constants.js';
import {
  generateStudentTemplate,
  generateFacultyTemplate,
  generateStudentCsvTemplate,
  generateFacultyCsvTemplate,
  validateStudentExcel,
  validateFacultyExcel,
  validateStudentCsv,
  validateFacultyCsv,
  executeStudentImport,
  executeFacultyImport,
  generateErrorReport,
  type FacultyDepartmentMapping,
} from './bulk-upload.service.js';

/** A single JSON-row submission must not monopolise the event loop. */
const MAX_BULK_ROWS = 1000;

/* -------------------------------------------------------------------------
 * Multer in-memory upload handler for .xlsx and .csv files
 * ------------------------------------------------------------------------- */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB cap
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const isXlsxExt = /\.xlsx$/i.test(file.originalname);
    const isCsvExt = /\.csv$/i.test(file.originalname);
    const validMimes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'application/octet-stream',
      'application/zip',
      'text/csv',
      'text/plain',
    ];
    if (isXlsxExt || isCsvExt || validMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only Excel (.xlsx) and CSV (.csv) files are supported.'));
    }
  },
});

export const bulkUploadFileMiddleware = (req: Request, res: Response, next: NextFunction) => {
  upload.single('file')(req, res, (err: any) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return sendError(res, 'File exceeds the maximum 10 MB upload ceiling.', 400);
        }
        return sendError(res, `Upload error: ${err.message}`, 400);
      }
      return sendError(res, err.message || 'Invalid file uploaded.', 400);
    }
    next();
  });
};

/**
 * Admin department mapping decisions arrive as a JSON field on the same
 * multipart request as the file (FormData sends every field as a string).
 */
function parseFacultyMappings(req: AuthRequest): FacultyDepartmentMapping[] {
  const raw = req.body?.mappings;
  if (!raw) return [];
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error('Department mappings must be valid JSON.');
    }
  }
  if (!Array.isArray(value)) {
    throw new Error('Department mappings must be an array.');
  }
  return value as FacultyDepartmentMapping[];
}

/* -------------------------------------------------------------------------
 * 1. Download Templates
 * ------------------------------------------------------------------------- */

export async function downloadStudentTemplateHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to download this template.', 403);
  }
  try {
    const isCsv = String(req.query.format || '').toLowerCase() === 'csv';
    const buffer = isCsv ? await generateStudentCsvTemplate() : await generateStudentTemplate();
    res.setHeader(
      'Content-Type',
      isCsv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="KSRCE_Student_Bulk_Upload_Template.${isCsv ? 'csv' : 'xlsx'}"`
    );
    return res.send(buffer);
  } catch (err: any) {
    console.error('downloadStudentTemplateHandler error:', err);
    return sendError(res, 'Failed to generate student template.', 500);
  }
}

export async function downloadFacultyTemplateHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to download this template.', 403);
  }
  try {
    const isCsv = String(req.query.format || '').toLowerCase() === 'csv';
    const buffer = isCsv ? await generateFacultyCsvTemplate() : await generateFacultyTemplate();
    res.setHeader(
      'Content-Type',
      isCsv ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="KSRCE_Faculty_Bulk_Upload_Template.${isCsv ? 'csv' : 'xlsx'}"`
    );
    return res.send(buffer);
  } catch (err: any) {
    console.error('downloadFacultyTemplateHandler error:', err);
    return sendError(res, 'Failed to generate faculty template.', 500);
  }
}

/* -------------------------------------------------------------------------
 * 2. Validate Excel Uploads (Preview)
 * ------------------------------------------------------------------------- */

export async function validateStudentsHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to validate student imports.', 403);
  }
  if (!req.file || !req.file.buffer) {
    return sendError(res, 'Please select an Excel (.xlsx) or CSV (.csv) file to upload.', 400);
  }
  const isCsv = /\.csv$/i.test(req.file.originalname);
  if (!isCsv && !/\.xlsx$/i.test(req.file.originalname)) {
    return sendError(res, 'Only .xlsx and .csv files are supported.', 400);
  }

  try {
    const result = isCsv
      ? await validateStudentCsv(req.file.buffer)
      : await validateStudentExcel(req.file.buffer);
    return sendSuccess(res, result, 'Student upload validated successfully.');
  } catch (err: any) {
    console.error('validateStudentsHandler error:', err);
    return sendError(res, err.message || 'Failed to parse student Excel file.', 400);
  }
}

export async function validateFacultyHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to validate faculty imports.', 403);
  }
  if (!req.file || !req.file.buffer) {
    return sendError(res, 'Please select an Excel (.xlsx) or CSV (.csv) file to upload.', 400);
  }
  const isCsv = /\.csv$/i.test(req.file.originalname);
  if (!isCsv && !/\.xlsx$/i.test(req.file.originalname)) {
    return sendError(res, 'Only .xlsx and .csv files are supported.', 400);
  }

  try {
    const options = {
      mappings: parseFacultyMappings(req),
      adminUserId: req.user!.id,
      req,
    };
    const result = isCsv
      ? await validateFacultyCsv(req.file.buffer, options)
      : await validateFacultyExcel(req.file.buffer, options);
    return sendSuccess(res, result, 'Faculty upload validated successfully.');
  } catch (err: any) {
    console.error('validateFacultyHandler error:', err);
    return sendError(res, err.message || 'Failed to parse faculty Excel file.', 400);
  }
}

/* -------------------------------------------------------------------------
 * 3. Execute Imports
 * ------------------------------------------------------------------------- */

export async function importStudentsHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to execute student bulk import.', 403);
  }

  let rowsToImport = req.body.rows;

  // If a file was uploaded directly instead of pre-validated rows
  if ((!rowsToImport || !Array.isArray(rowsToImport)) && req.file?.buffer) {
    try {
      const validation = /\.csv$/i.test(req.file.originalname)
        ? await validateStudentCsv(req.file.buffer)
        : await validateStudentExcel(req.file.buffer);
      rowsToImport = validation.rows;
    } catch (err: any) {
      console.error('importStudentsHandler validation error:', err);
      return sendError(res, err.message || 'Failed to parse student upload.', 400);
    }
  }

  if (!rowsToImport || !Array.isArray(rowsToImport) || rowsToImport.length === 0) {
    return sendError(res, 'No student rows provided for import.', 400);
  }
  if (rowsToImport.length > MAX_BULK_ROWS) {
    return sendError(res, `Bulk import is limited to ${MAX_BULK_ROWS} rows per request.`, 413);
  }

  try {
    const result = await executeStudentImport(rowsToImport, req.user!.id, req);
    return sendSuccess(res, result, 'Student bulk import executed successfully.');
  } catch (err: any) {
    console.error('importStudentsHandler error:', err);
    return sendError(res, 'Failed to execute student bulk import.', 500);
  }
}

export async function importFacultyHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to execute faculty bulk import.', 403);
  }

  let rowsToImport = req.body.rows;

  if ((!rowsToImport || !Array.isArray(rowsToImport)) && req.file?.buffer) {
    try {
      const validation = /\.csv$/i.test(req.file.originalname)
        ? await validateFacultyCsv(req.file.buffer)
        : await validateFacultyExcel(req.file.buffer);
      rowsToImport = validation.rows;
    } catch (err: any) {
      console.error('importFacultyHandler validation error:', err);
      return sendError(res, err.message || 'Failed to parse faculty upload.', 400);
    }
  }

  if (!rowsToImport || !Array.isArray(rowsToImport) || rowsToImport.length === 0) {
    return sendError(res, 'No faculty rows provided for import.', 400);
  }
  if (rowsToImport.length > MAX_BULK_ROWS) {
    return sendError(res, `Bulk import is limited to ${MAX_BULK_ROWS} rows per request.`, 413);
  }

  try {
    const result = await executeFacultyImport(rowsToImport, req.user!.id, req);
    return sendSuccess(res, result, 'Faculty bulk import executed successfully.');
  } catch (err: any) {
    console.error('importFacultyHandler error:', err);
    return sendError(res, 'Failed to execute faculty bulk import.', 500);
  }
}

/* -------------------------------------------------------------------------
 * 4. Download Error Report
 * ------------------------------------------------------------------------- */

export async function downloadErrorReportHandler(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'You are not authorized to download error reports.', 403);
  }

  const { results, rows, type = 'STUDENTS' } = req.body || {};
  const inputRows =
    Array.isArray(rows) && rows.length > 0
      ? rows
      : Array.isArray(results) && results.length > 0
      ? results
      : [];

  if (inputRows.length === 0) {
    return sendError(res, 'No issue records provided for the error report.', 400);
  }
  if (inputRows.length > MAX_BULK_ROWS) {
    return sendError(res, `Error reports are limited to ${MAX_BULK_ROWS} rows per request.`, 413);
  }

  // Strictly filter for records that failed validation
  const invalidRows = inputRows.filter((r: any) => {
    const s = String(r.status || '').toUpperCase();
    return s === 'INVALID' || s === 'FAILED';
  });

  if (invalidRows.length === 0) {
    return sendError(res, 'No invalid records found in this upload.', 400);
  }

  try {
    const normalizedType = type === 'FACULTY' ? 'FACULTY' : 'STUDENTS';
    const buffer = await generateErrorReport(invalidRows, normalizedType);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="KSRCE_Bulk_Upload_${normalizedType}_Invalid_Records_Report.xlsx"`
    );
    return res.send(buffer);
  } catch (err: any) {
    console.error('downloadErrorReportHandler error:', err);
    return sendError(res, err?.message || 'Failed to generate error report.', 500);
  }
}
