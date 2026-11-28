import { Response } from 'express';
import { generateStudentPdf, isStudentPdfMode, type StudentPdfMode } from './pdf.service.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError } from '../../utils/response.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { Student } from '../../models/index.js';
import { ROLES } from '../../config/constants.js';
import { checkStudentAccess } from '../../utils/access.util.js';
import { isValidId, toLocalId, type LocalId } from '../../services/localId.js';
import { PdfConcurrencyLimiter, readPdfConcurrencyLimit } from './pdf-concurrency.js';

// Each dossier render spawns Chrome and decodes embedded evidence. Without a
// cap, concurrent downloads can exhaust memory and stall unrelated requests.
const pdfConcurrency = new PdfConcurrencyLimiter(readPdfConcurrencyLimit());

export async function downloadStudentPdf(req: AuthRequest, res: Response) {
  const studentId = req.params.studentId as string;

  // Three download modes share this endpoint; the default stays the complete
  // record book so every existing caller is unchanged. An unknown mode is
  // rejected rather than silently coerced, so a typo cannot download a report
  // the caller did not intend.
  const requestedMode = (req.query.mode as string | undefined) ?? 'full';
  if (!isStudentPdfMode(requestedMode)) {
    return sendError(
      res,
      'Invalid PDF mode. Expected one of: full, internal, mentor-documents.',
      400
    );
  }
  const mode: StudentPdfMode = requestedMode;

  try {
    let student = null;
    if (isValidId(studentId)) {
      student = await Student.findById(studentId);
    }
    if (!student) {
      student = await Student.findOne({ registerNumber: studentId });
    }

    if (!student) {
      return sendError(res, 'Student record not found.', 404);
    }

    // The Principal is institutionally READ-ONLY: it views summaries and
    // drill-downs but never downloads or exports individual student reports.
    // This must stay BEFORE the shared access check, which allows the Principal
    // to read student records for dashboards.
    if (req.user?.role === ROLES.PRINCIPAL) {
      return sendError(res, 'Access denied: the Principal role is read-only and may not download student reports.', 403);
    }

    // Object-level authorisation for EVERY remaining role. The previous
    // role-specific branches covered STUDENT and HOD but had no FACULTY branch,
    // so any authenticated faculty member could download any student's complete
    // dossier by changing the id/register number in the URL. The shared helper
    // applies the same rules as the student detail endpoint: owner, assigned
    // mentor, own department, or Admin.
    const access = await checkStudentAccess(req.user, student);
    if (!access.allowed) {
      return sendError(res, access.message, access.status);
    }

    const slot = pdfConcurrency.tryAcquire();
    if (!slot.acquired) {
      res.setHeader('Retry-After', String(slot.retryAfterSeconds));
      return sendError(res, 'The PDF renderer is busy. Please retry shortly.', 429);
    }
    let pdfBytes: Uint8Array | Buffer;
    try {
      pdfBytes = await generateStudentPdf(student._id.toString(), mode);
    } finally {
      pdfConcurrency.release();
    }

    await logAudit({
      userId: req.user!.id,
      action: 'GENERATE_PDF',
      entity: 'STUDENT_PDF',
      entityId: student._id.toString(),
      details: { registerNumber: student.registerNumber, mode },
      req,
    });

    const safeRegNo = student.registerNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename =
      mode === 'internal'
        ? `KSRCE_Internal_Assessment_${safeRegNo}.pdf`
        : mode === 'mentor-documents'
          ? `KSRCE_Mentor_Documents_${safeRegNo}.pdf`
          : `KSRCE_Mentee_${safeRegNo}_Dossier.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', pdfBytes.byteLength);
    // The PDF is regenerated per request and its layout can change between
    // backend versions; never let a browser or intermediary replay a previously
    // downloaded copy for the same URL (the "old PDF served after a restart"
    // failure mode).
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    return res.end(Buffer.from(pdfBytes));
  } catch (err: any) {
    console.error('downloadStudentPdf error:', err);
    return sendError(res, 'Unable to generate PDF report. Please try again.', 500);
  }
}
