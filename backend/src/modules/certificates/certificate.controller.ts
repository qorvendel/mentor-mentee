import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { Student, StudentDocument, StudentProgress } from '../../models/index.js';
import { ROLES } from '../../config/constants.js';
import { checkStudentAccess, loadAccessibleStudent } from '../../utils/access.util.js';
import { deriveRecordPermissions, RECORD_STATES } from '../../utils/record-permission.util.js';
import { buildUnifiedProgressRecords } from '../student-progress/student-progress.controller.js';
import { isValidId } from '../../services/localId.js';
import { loadCertificateHistory } from './certificate.service.js';

/**
 * ACHIEVEMENT & CERTIFICATE INTELLIGENCE (STEP 13) — HTTP surface
 * ===========================================================================
 * SCOPE (enforced HERE, on the server, never only in the UI)
 * ---------------------------------------------------------------------------
 *   STUDENT   -> own certificates only (read; review/edit stays with the
 *                existing record-permission state machine)
 *   FACULTY   -> certificates of ACTIVE mentees only
 *   HOD       -> certificates of students in their own department
 *   ADMIN     -> institution-wide
 *   PRINCIPAL -> institution-wide, READ-ONLY (explicit branch; no mutation
 *                route exists on this router at all)
 *
 * WHAT THIS SURFACE ADDS (and what it deliberately does not)
 * ---------------------------------------------------------------------------
 *   - `GET /student/:studentId` — the DE-DUPLICATED certificate archive with
 *     full details (title, category, issuing organisation, event date, upload
 *     date, verification status, reviewer, rejection reason, file links and an
 *     honest fileAvailable flag), reusing the SAME `buildUnifiedProgressRecords`
 *     merge the mentor review screen and Record Book use, so one physical
 *     certificate referenced by both stores is listed ONCE here and there.
 *   - `GET /record/:recordId/history` — the per-record status timeline,
 *     DERIVED from the immutable AuditLog. It never computes or implies a
 *     verification decision; it reports what the audit trail recorded.
 *
 * Points, ranks and leaderboard eligibility are NOT computed here: only the
 * leaderboard engine awards points, and only for server-verified records. A
 * pending or rejected certificate contributes nothing to it, whatever this
 * surface displays.
 */

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

/* ==========================================================================
 * GET /api/certificates/student/:studentId
 * ========================================================================== */

export async function getStudentCertificates(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentId = String((req.params as any)?.studentId || '').trim();
    if (!studentId) return sendError(res, 'studentId is required.', 400);

    let student: any = null;
    let scopeLabel = '';

    if (user.role === ROLES.PRINCIPAL) {
      if (isValidId(studentId)) student = await Student.findById(studentId);
      if (!student) student = await Student.findOne({ registerNumber: studentId.toUpperCase() });
      if (!student) return sendError(res, 'Student record not found.', 404);
      scopeLabel = 'Institution-wide (read-only)';
    } else {
      const loaded = await loadAccessibleStudent(user, studentId);
      if (!loaded.student) return sendError(res, loaded.decision.message, loaded.decision.status);
      student = loaded.student;
      scopeLabel =
        user.role === ROLES.STUDENT
          ? 'Your own record'
          : user.role === ROLES.HOD
            ? 'Own department'
            : user.role === ROLES.FACULTY
              ? 'Assigned mentee'
              : 'Institution-wide';
    }

    // The single de-duplication authority: one physical certificate that lives
    // in BOTH stores (documents + progress ledger) comes back as ONE row.
    const unified = await buildUnifiedProgressRecords(student._id);

    const q = req.query as Record<string, string>;
    const statusFilter = (q.status || '').trim();
    const categoryFilter = (q.category || '').trim().toLowerCase();
    const search = (q.search || '').trim().toLowerCase();

    if (statusFilter && !(RECORD_STATES as readonly string[]).includes(statusFilter)) {
      return sendError(
        res,
        `status must be one of: ${RECORD_STATES.join(', ')}.`,
        400
      );
    }

    const certificates = unified
      .filter((row) => {
        if (statusFilter && String(row.status) !== statusFilter) return false;
        if (categoryFilter && String(row.rawCategory || '').trim().toLowerCase() !== categoryFilter)
          return false;
        if (search) {
          const haystack = `${row.activityName} ${row.eventName} ${row.organization} ${row.fileName}`.toLowerCase();
          if (!haystack.includes(search)) return false;
        }
        return true;
      })
      .map((row) => {
        const permissions = deriveRecordPermissions(row.status, user.role);
        const isDocument = row.source === 'DOCUMENT';
        return {
          id: row._id,
          source: row.source,
          sourceLabel: isDocument ? 'Student Documents' : 'My Progress & Achievements',
          title: row.activityName,
          category: row.rawCategory,
          organization: row.organization,
          eventName: row.eventName,
          eventDate: row.date,
          level: row.level,
          description: row.description,
          status: row.status,
          statusLabel: permissions.label,
          stateExplanation: permissions.explanation,
          rejectionReason: row.rejectionReason,
          reviewerName: row.reviewerName,
          reviewedAt: row.reviewedAt ? new Date(row.reviewedAt).toISOString() : null,
          uploadedAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
          fileName: row.fileName,
          // Safe, AUTHENTICATED file access — never a raw filesystem path and
          // never a public URL: the document endpoints re-check the caller.
          certificateUrl: row.certificateUrl,
          fileUrlView: isDocument
            ? `/api/documents/${row._id}/file`
            : row.certificateUrl || '',
          fileUrlDownload: isDocument
            ? `/api/documents/${row._id}/download`
            : row.certificateUrl || '',
          fileAvailable: row.fileAvailable,
          historyUrl: `/api/certificates/record/${encodeURIComponent(row._id)}/history`,
          permissions,
        };
      });

    // Summary over the FULL (pre-filter) archive, so filters never lie about
    // what exists. "Other" is the honest remainder (Editing / Submitted).
    const byStatus: Record<string, number> = {};
    for (const state of RECORD_STATES) byStatus[state] = 0;
    for (const row of unified) {
      const s = String(row.status);
      byStatus[s] = (byStatus[s] || 0) + 1;
    }

    const presentStatuses = RECORD_STATES.filter((s) => byStatus[s] > 0).map((s) => ({
      value: s,
      label: deriveRecordPermissions(s, user.role).label,
    }));
    const presentCategories = [
      ...new Set(
        unified
          .map((r) => String(r.rawCategory || '').trim())
          .filter((c) => c.length > 0)
      ),
    ].sort();

    const department: any = student.department || {};

    return sendSuccess(res, {
      scope: { role: user.role, label: scopeLabel },
      student: {
        id: toId(student._id),
        fullName: student.fullName || '',
        registerNumber: student.registerNumber || '',
        departmentName: department.name || '',
      },
      certificates,
      summary: {
        total: unified.length,
        verified: byStatus['Verified'] || 0,
        pending: byStatus['Pending'] || 0,
        rejected: byStatus['Rejected'] || 0,
        other: unified.length - (byStatus['Verified'] || 0) - (byStatus['Pending'] || 0) - (byStatus['Rejected'] || 0),
        fileAvailable: unified.filter((r) => r.fileAvailable).length,
        fileMissing: unified.filter((r) => !r.fileAvailable).length,
      },
      filters: {
        statuses: presentStatuses,
        categories: presentCategories,
        active: { status: statusFilter, category: q.category || '', search: q.search || '' },
      },
      policy: {
        dedupe:
          'One physical certificate referenced by both stores (Student Documents and My Progress) is listed once here, using the same de-duplication the mentor review screen and Record Book use.',
        verification:
          'Verification status is the persisted record state. Only a server-verified (Verified) record can earn leaderboard points; pending or rejected records earn none.',
        files:
          'File links go through authenticated endpoints that re-check the caller; a missing file is reported as unavailable, never as a broken success.',
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getStudentCertificates error:', err);
    return sendError(res, 'Failed to load the certificate archive.', 500);
  }
}

/* ==========================================================================
 * GET /api/certificates/record/:recordId/history
 * ========================================================================== */

export async function getRecordHistory(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const recordId = String((req.params as any)?.recordId || '').trim();
    if (!recordId || !isValidId(recordId)) {
      return sendError(res, 'A valid record id is required.', 400);
    }

    // Resolve the record in BOTH certificate stores. A record that no longer
    // exists is a plain 404 — its audit history belongs to the ADMIN audit
    // trail surface, and this endpoint never serves data for a record it
    // cannot resolve AND authorise.
    const doc = (await StudentDocument.findById(recordId)) as any;
    const progress = doc ? null : ((await StudentProgress.findById(recordId)) as any);
    const record = doc || progress;
    if (!record) return sendError(res, 'Certificate record not found.', 404);

    const source = doc ? 'DOCUMENT' : 'PROGRESS';
    const studentId = toId(record.studentId);
    const student = await Student.findById(studentId);
    if (!student) return sendError(res, 'The owning student record no longer exists.', 404);

    let allowed = false;
    if (user.role === ROLES.PRINCIPAL) {
      allowed = true; // institution-wide read, consistent with Step 12
    } else {
      const access = await checkStudentAccess(user, student);
      allowed = access.allowed;
      if (!allowed) return sendError(res, access.message, access.status);
    }

    const entities = source === 'DOCUMENT' ? ['DOCUMENT'] : ['STUDENT_PROGRESS'];
    const history = await loadCertificateHistory(recordId, entities);
    const permissions = deriveRecordPermissions(record.verificationStatus, user.role);

    return sendSuccess(res, {
      scope: {
        role: user.role,
        label:
          user.role === ROLES.PRINCIPAL
            ? 'Institution-wide (read-only)'
            : user.role === ROLES.STUDENT
              ? 'Your own record'
              : user.role === ROLES.HOD
                ? 'Own department'
                : user.role === ROLES.FACULTY
                  ? 'Assigned mentee'
                  : 'Institution-wide',
      },
      record: {
        id: recordId,
        source,
        sourceLabel: source === 'DOCUMENT' ? 'Student Documents' : 'My Progress & Achievements',
        title: record.title || record.activityName || '',
        category: record.category || '',
        status: record.verificationStatus,
        statusLabel: permissions.label,
        fileName: record.fileName || '',
        fileAvailable: Boolean(record.fileUrl || record.certificateUrl),
        uploadedAt: record.uploadedAt || record.createdAt
          ? new Date((record.uploadedAt || record.createdAt) as any).toISOString()
          : null,
        rejectionReason: record.rejectionReason || '',
        reviewerName: record.reviewerName || '',
      },
      history,
      policy:
        'This timeline is derived from the immutable audit trail; it is never stored on the certificate itself and no client can edit it. An action the audit trail does not contain is omitted, never invented.',
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('getRecordHistory error:', err);
    return sendError(res, 'Failed to load the certificate history.', 500);
  }
}
