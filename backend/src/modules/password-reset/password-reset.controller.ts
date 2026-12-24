import { Response } from 'express';
import bcrypt from 'bcryptjs';
import {
  PasswordResetRequest,
  PasswordResetHistory,
  PASSWORD_RESET_STATUS,
  type PasswordResetStatus,
  User,
  Student,
  Department,
  Notification,
} from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES, NOTIFICATION_TYPES } from '../../config/constants.js';
import { parseEmail, joinErrors } from '../../utils/validation.util.js';
import { notificationDedupeKey } from '../../models/Notification.model.js';
import { invalidateAllSessions } from '../../services/session-security.service.js';
import { resolveTemporaryPassword } from '../../utils/temporary-password.util.js';
import { isValidId } from '../../services/localId.js';
import { toIdString } from '../../utils/access.util.js';
import { appendPasswordResetHistory } from '../../services/mongoDomain.service.js';
import { isMongoPersistenceStrict } from '../../mongodb/connection.js';
import { escapeHtml, sendEmail } from '../../services/email.service.js';

const REQUEST_MESSAGE =
  'Your password reset request has been sent to the Admin. Please wait for approval.';

/** Serialise request creation per student so two simultaneous submits cannot both create a pending row. */
const pendingRequestLocks = new Set<string>();

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function iso(value: any): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toRequestRow(row: any) {
  return {
    id: String(row._id),
    studentId: toIdString(row.studentId),
    studentName: row.studentName || '',
    registerNumber: row.registerNumber || '',
    department: toIdString(row.department),
    departmentName: row.departmentName || null,
    departmentCode: row.departmentCode || null,
    year: typeof row.year === 'number' ? row.year : null,
    section: row.section || null,
    email: row.email || null,
    requestedAt: iso(row.requestedAt),
    status: row.status || PASSWORD_RESET_STATUS.PENDING,
    processedBy: toIdString(row.processedBy),
    processedByName: row.processedByName || null,
    processedAt: iso(row.processedAt),
    remarks: row.remarks || null,
  };
}

/** Append a workflow event without breaking an already-committed reset action. */
async function recordResetHistory(input: Parameters<typeof appendPasswordResetHistory>[0]): Promise<void> {
  try {
    await appendPasswordResetHistory(input);
  } catch (err: any) {
    console.error('password reset history write failed:', err);
    if (isMongoPersistenceStrict()) throw err;
  }
}

const RESET_ACTION_ORDER: Record<string, number> = { REQUESTED: 0, COMPLETED: 2, REJECTED: 2 };

/** Present one history event in the unchanged admin history response shape. */
function toHistoryRow(event: any, request?: any) {
  const base = request ? toRequestRow(request) : null;
  const requestId = toIdString(event.requestId ?? event.request);
  return {
    id: requestId || base?.id || '',
    studentId: toIdString(event.studentId ?? event.student) || base?.studentId || '',
    studentName: event.studentName || base?.studentName || '',
    registerNumber: event.registerNumber || base?.registerNumber || '',
    department: base?.department ?? null,
    departmentName: base?.departmentName ?? null,
    departmentCode: base?.departmentCode ?? null,
    year: base?.year ?? null,
    section: base?.section ?? null,
    email: base?.email ?? null,
    requestedAt: iso(event.requestedAt) || base?.requestedAt || null,
    status: event.status || base?.status || PASSWORD_RESET_STATUS.PENDING,
    processedBy: toIdString(event.processedBy) || base?.processedBy || null,
    processedByName: event.processedByName || base?.processedByName || null,
    processedAt: iso(event.completedAt) || base?.processedAt || null,
    remarks: event.remarks || base?.remarks || null,
    action: event.action || null,
    actor: toIdString(event.actor),
    actorRole: event.actorRole || null,
    temporaryPasswordDelivered: Boolean(event.temporaryPasswordDelivered),
    forcePasswordChangeAtNextLogin: Boolean(event.forcePasswordChangeAtNextLogin),
  };
}

/** Verify the two identity factors supplied by a student without leaking which one failed. */
async function resolveStudent(registerNumber: unknown, email: unknown) {
  const reg = typeof registerNumber === 'string' ? registerNumber.trim().toUpperCase() : '';
  const mailResult = parseEmail(email, true);
  if (!reg || reg.length > 40 || !mailResult.ok) return null;

  const student: any = await Student.findOne({
    registerNumber: { $regex: new RegExp(`^${escapeRegex(reg)}$`, 'i') },
  });
  if (!student) return null;

  const user: any = await User.findById(student.user);
  if (!user || user.role !== ROLES.STUDENT || user.isActive === false || student.isActive === false) {
    return null;
  }

  const mail = String(mailResult.value).toLowerCase();
  const registeredEmails = [user.email, student.email]
    .filter(Boolean)
    .map((value: any) => String(value).toLowerCase());
  if (!registeredEmails.includes(mail)) return null;

  return { student, user, mail };
}

async function notifyAdmins(
  adminTitle: string,
  adminMessage: string,
  requestId: string,
  actionUrl?: string,
  emailDetails?: {
    studentName: string;
    registerNumber: string;
    departmentName?: string | null;
    email?: string | null;
    requestedAt?: string | null;
  }
): Promise<void> {
  const admins: any[] = await User.find({ role: ROLES.ADMIN, isActive: true });
  for (const admin of admins) {
    await Notification.create({
      user: admin._id,
      title: adminTitle,
      message: adminMessage,
      type: NOTIFICATION_TYPES.PASSWORD_RESET_REQUEST,
      isRead: false,
      relatedEntity: 'PASSWORD_RESET_REQUEST',
      relatedEntityId: requestId,
      dedupeKey:
        notificationDedupeKey(
          admin._id,
          NOTIFICATION_TYPES.PASSWORD_RESET_REQUEST,
          'PASSWORD_RESET_REQUEST',
          requestId
        ) || undefined,
      ...(actionUrl ? { actionUrl } : {}),
    });

    const adminEmail = typeof admin.email === 'string' ? admin.email.trim() : '';
    if (adminEmail && emailDetails) {
      const subject = 'Password reset request submitted - KSRCE Mentor-Mentee System';
      const text = [
        'A student has requested a password reset in the Digital Mentor-Mentee Management System.',
        '',
        `Student: ${emailDetails.studentName || '-'}`,
        `Register Number: ${emailDetails.registerNumber || '-'}`,
        `Department: ${emailDetails.departmentName || '-'}`,
        `Registered Email: ${emailDetails.email || '-'}`,
        `Requested At: ${emailDetails.requestedAt || '-'}`,
        '',
        'Please review this request in the Admin dashboard. No password was changed by this request.',
      ].join('\n');
      const html = `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#1f2937;">
          <h2 style="margin:0 0 12px;">Password reset request submitted</h2>
          <p>A student has requested a password reset in the Digital Mentor-Mentee Management System.</p>
          <table style="border-collapse:collapse;">
            <tr><td style="padding:4px 12px 4px 0;"><strong>Student</strong></td><td>${escapeHtml(emailDetails.studentName || '-')}</td></tr>
            <tr><td style="padding:4px 12px 4px 0;"><strong>Register Number</strong></td><td>${escapeHtml(emailDetails.registerNumber || '-')}</td></tr>
            <tr><td style="padding:4px 12px 4px 0;"><strong>Department</strong></td><td>${escapeHtml(emailDetails.departmentName || '-')}</td></tr>
            <tr><td style="padding:4px 12px 4px 0;"><strong>Registered Email</strong></td><td>${escapeHtml(emailDetails.email || '-')}</td></tr>
            <tr><td style="padding:4px 12px 4px 0;"><strong>Requested At</strong></td><td>${escapeHtml(emailDetails.requestedAt || '-')}</td></tr>
          </table>
          <p style="margin-top:16px;">Please review this request in the Admin dashboard. No password was changed by this request.</p>
        </div>`;
      try {
        await sendEmail({ to: adminEmail, subject, text, html });
      } catch (err) {
        console.error('[email] Admin password-reset request notification failed.', err);
      }
    }
  }
}

/** PUBLIC: a student requests an admin-controlled password reset. */
export async function requestPasswordReset(req: any, res: Response) {
  const { registerNumber, email } = req.body || {};
  const identity = await resolveStudent(registerNumber, email);
  if (!identity) {
    return sendError(
      res,
      'The register number and email address do not match an active student account.',
      400
    );
  }

  const { student, user, mail } = identity;
  const lockKey = String(student._id);
  if (pendingRequestLocks.has(lockKey)) {
    return sendSuccess(
      res,
      { request: null, duplicate: true },
      'A password reset request is already pending for this student. Please wait for approval.'
    );
  }
  pendingRequestLocks.add(lockKey);
  try {
    const pending: any = await PasswordResetRequest.findOne({
      studentId: student._id,
      status: PASSWORD_RESET_STATUS.PENDING,
    });
    if (pending) {
      return sendSuccess(
        res,
        { request: toRequestRow(pending), duplicate: true },
        'A password reset request is already pending for this student. Please wait for approval.'
      );
    }

    const department: any = student.department
      ? await Department.findById(student.department)
      : null;
    const created: any = await PasswordResetRequest.create({
      studentId: student._id,
      studentName: student.fullName || user.fullName || '',
      registerNumber: student.registerNumber,
      department: student.department || student.departmentId || undefined,
      departmentName: department?.name || null,
      departmentCode: department?.code || null,
      year: student.year,
      section: student.section,
      email: mail,
      requestedAt: new Date(),
      status: PASSWORD_RESET_STATUS.PENDING,
    });

    await notifyAdmins(
      'Password Reset Request',
      'A student has requested a password reset.',
      String(created._id),
      '/admin',
      {
        studentName: created.studentName || student.fullName || user.fullName || '',
        registerNumber: created.registerNumber || student.registerNumber || '',
        departmentName: department?.name || created.departmentName || null,
        email: mail,
        requestedAt: iso(created.requestedAt),
      }
    );

    await logAudit({
      userId: String(user._id),
      action: 'CREATE_PASSWORD_RESET_REQUEST',
      entity: 'PASSWORD_RESET_REQUEST',
      entityId: String(created._id),
      details: { registerNumber: student.registerNumber },
      req,
    });

    await recordResetHistory({
      requestId: String(created._id),
      studentId: String(student._id),
      studentName: created.studentName,
      registerNumber: created.registerNumber,
      action: 'REQUESTED',
      status: PASSWORD_RESET_STATUS.PENDING,
      requestedAt: created.requestedAt instanceof Date ? created.requestedAt : new Date(created.requestedAt),
      actor: String(user._id),
      actorRole: ROLES.STUDENT,
    });

    return sendSuccess(res, { request: toRequestRow(created), duplicate: false }, REQUEST_MESSAGE, 201);
  } catch (err: any) {
    console.error('requestPasswordReset error:', err);
    return sendError(res, 'Could not submit your password reset request. Please try again.', 500);
  } finally {
    pendingRequestLocks.delete(lockKey);
  }
}

/** PUBLIC: status lookup after a student proves register number + email ownership. */
export async function getPublicResetStatus(req: any, res: Response) {
  const identity = await resolveStudent(req.body?.registerNumber, req.body?.email);
  if (!identity) {
    return sendError(
      res,
      'The register number and email address do not match an active student account.',
      400
    );
  }
  try {
    const rows: any[] = await PasswordResetRequest.find({ studentId: identity.student._id })
      .sort({ requestedAt: -1 })
      .limit(10);
    return sendSuccess(res, {
      registerNumber: identity.student.registerNumber,
      requests: rows.map(toRequestRow),
      latest: rows.length ? toRequestRow(rows[0]) : null,
    });
  } catch (err: any) {
    console.error('getPublicResetStatus error:', err);
    return sendError(res, 'Could not load the password reset request status.', 500);
  }
}

/** AUTHENTICATED STUDENT: own requests only, scoped by the verified token identity. */
export async function getMyResetRequests(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.STUDENT) {
    return sendError(res, 'Only students can view their own password reset requests.', 403);
  }
  try {
    let student: any = null;
    if (isValidId(req.user.studentId || '')) {
      student = await Student.findById(req.user.studentId!);
    }
    if (!student) student = await Student.findOne({ user: req.user.id });
    if (!student) return sendError(res, 'Student record not found.', 404);

    const rows: any[] = await PasswordResetRequest.find({ studentId: student._id }).sort({
      requestedAt: -1,
    });
    return sendSuccess(res, { requests: rows.map(toRequestRow), latest: rows.length ? toRequestRow(rows[0]) : null });
  } catch (err: any) {
    console.error('getMyResetRequests error:', err);
    return sendError(res, 'Could not load your password reset requests.', 500);
  }
}

function refuseUnlessAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.user || req.user.role !== ROLES.ADMIN) {
    sendError(res, 'You are not authorized to perform this operation.', 403);
    return true;
  }
  return false;
}

async function findRequest(id: string): Promise<any | null> {
  if (!isValidId(id)) return null;
  return PasswordResetRequest.findById(id);
}

function validateNewPassword(value: unknown): { ok: boolean; error?: string } {
  if (typeof value !== 'string' || value.length < 8) {
    return { ok: false, error: 'Temporary password must be at least 8 characters long.' };
  }
  if (
    !/[A-Z]/.test(value) ||
    !/[a-z]/.test(value) ||
    !/[0-9]/.test(value) ||
    !/[^A-Za-z0-9]/.test(value)
  ) {
    return {
      ok: false,
      error:
        'Temporary password must contain an uppercase letter, a lowercase letter, a number and a special character.',
    };
  }
  return { ok: true };
}

/** ADMIN: pending/completed/rejected request queue. */
export async function listPasswordResetRequests(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;
  try {
    const q: any = req.query || {};
    const status = typeof q.status === 'string' ? q.status.trim().toUpperCase() : '';
    const allowedStatuses = Object.values(PASSWORD_RESET_STATUS) as string[];
    const filter: Record<string, any> = {};
    if (allowedStatuses.includes(status)) filter.status = status;
    const search = typeof q.search === 'string' ? q.search.trim() : '';
    if (search) {
      const pattern = new RegExp(escapeRegex(search), 'i');
      filter.$or = [
        { studentName: { $regex: pattern } },
        { registerNumber: { $regex: pattern } },
        { departmentName: { $regex: pattern } },
        { email: { $regex: pattern } },
      ];
    }

    const all: any[] = await PasswordResetRequest.find(filter).sort({ requestedAt: -1 });
    const rows = all.map(toRequestRow);
    return sendSuccess(res, {
      requests: rows,
      summary: {
        total: rows.length,
        pending: rows.filter((r) => r.status === PASSWORD_RESET_STATUS.PENDING).length,
        completed: rows.filter((r) => r.status === PASSWORD_RESET_STATUS.COMPLETED).length,
        rejected: rows.filter((r) => r.status === PASSWORD_RESET_STATUS.REJECTED).length,
      },
    });
  } catch (err: any) {
    console.error('listPasswordResetRequests error:', err);
    return sendError(res, 'Could not load password reset requests.', 500);
  }
}

/**
 * ADMIN: permanent reset history. The dedicated append-only history collection
 * is authoritative; older requests that predate it are still shown from the
 * request store, so no data migration is needed. The response contract is
 * unchanged, with `action`/`events` added for audit detail.
 */
export async function getPasswordResetHistory(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;
  try {
    const q: any = req.query || {};
    const actionFilter = typeof q.action === 'string' ? q.action.trim().toUpperCase() : '';
    const statusFilter = typeof q.status === 'string' ? q.status.trim().toUpperCase() : '';
    const search = typeof q.search === 'string' ? q.search.trim().toLowerCase() : '';

    const [requests, events] = await Promise.all([
      PasswordResetRequest.find({}).sort({ requestedAt: -1 }).lean(),
      PasswordResetHistory.find({}).sort({ requestedAt: -1 }).lean(),
    ]);
    const requestsById = new Map<string, any>(
      (requests as any[]).map((row: any) => [String(row._id), row])
    );

    const eventsByRequest = new Map<string, any[]>();
    for (const event of events as any[]) {
      const key = toIdString(event.requestId ?? event.request);
      if (!key) continue;
      if (!eventsByRequest.has(key)) eventsByRequest.set(key, []);
      eventsByRequest.get(key)!.push(event);
    }

    const ids = new Set<string>([
      ...requestsById.keys(),
      ...eventsByRequest.keys(),
    ]);
    const mapped = [...ids].map((id) => {
      const request = requestsById.get(id);
      const requestEvents = (eventsByRequest.get(id) || []).slice().sort((a: any, b: any) => {
        const timeDiff =
          new Date(iso(a.createdAt) || iso(a.requestedAt) || 0).getTime() -
          new Date(iso(b.createdAt) || iso(b.requestedAt) || 0).getTime();
        return timeDiff !== 0 ? timeDiff : (RESET_ACTION_ORDER[a.action] ?? 1) - (RESET_ACTION_ORDER[b.action] ?? 1);
      });
      const finalEvent =
        requestEvents.find((event: any) => event.action === 'COMPLETED') ||
        requestEvents.find((event: any) => event.action === 'REJECTED') ||
        requestEvents[requestEvents.length - 1];

      if (!finalEvent) {
        const legacy = toRequestRow(request);
        return {
          ...legacy,
          action: request?.status || PASSWORD_RESET_STATUS.PENDING,
          actor: legacy.processedBy || '',
          actorRole: legacy.processedBy ? ROLES.ADMIN : ROLES.STUDENT,
          events: [],
        };
      }
      return {
        ...toHistoryRow(finalEvent, request),
        events: requestEvents.map((event: any) => toHistoryRow(event, request)),
      };
    });

    const filtered = mapped.filter((row: any) => {
      if (actionFilter && String(row.action).toUpperCase() !== actionFilter) return false;
      if (statusFilter && String(row.status).toUpperCase() !== statusFilter) return false;
      if (search) {
        const haystack = [row.studentName, row.registerNumber, row.processedByName, row.remarks]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
    filtered.sort((a: any, b: any) => String(b.requestedAt || '').localeCompare(String(a.requestedAt || '')));

    return sendSuccess(res, {
      history: filtered,
      summary: {
        total: filtered.length,
        completed: filtered.filter((r: any) => r.status === PASSWORD_RESET_STATUS.COMPLETED).length,
        rejected: filtered.filter((r: any) => r.status === PASSWORD_RESET_STATUS.REJECTED).length,
        pending: filtered.filter((r: any) => r.status === PASSWORD_RESET_STATUS.PENDING).length,
      },
      filters: { action: actionFilter, status: statusFilter, search: q.search || '' },
    });
  } catch (err: any) {
    console.error('getPasswordResetHistory error:', err);
    return sendError(res, 'Could not load password reset history.', 500);
  }
}

/** ADMIN: reset a student's password for one Pending request. */
export async function completePasswordReset(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;
  const { newPassword, forcePasswordChange, remarks } = req.body || {};
  const errors: string[] = [];
  if (newPassword !== undefined && newPassword !== null && String(newPassword).trim() !== '') {
    const check = validateNewPassword(newPassword);
    if (!check.ok) errors.push(check.error!);
  }
  if (forcePasswordChange !== undefined && typeof forcePasswordChange !== 'boolean') {
    errors.push('forcePasswordChange must be a boolean.');
  }
  if (errors.length) return sendError(res, joinErrors(errors), 400, errors);

  try {
    const requestRow: any = await findRequest(String(req.params.id || ''));
    if (!requestRow) return sendError(res, 'Password reset request not found.', 404);
    if (requestRow.status !== PASSWORD_RESET_STATUS.PENDING) {
      return sendError(res, 'Only pending password reset requests can be processed.', 409);
    }

    const student: any = await Student.findById(requestRow.studentId);
    if (!student) return sendError(res, 'Student record not found.', 404);
    const user: any = await User.findById(student.user);
    if (!user || user.role !== ROLES.STUDENT) {
      return sendError(res, 'Student user account not found.', 404);
    }

    const { password: effectivePassword, generated } = resolveTemporaryPassword(newPassword);
    // A temporary credential should always be changed at first login unless an
    // Admin explicitly opts out for a hand-delivered password.
    const mustChange = typeof forcePasswordChange === 'boolean' ? forcePasswordChange : true;

    user.passwordHash = await bcrypt.hash(effectivePassword, 10);
    user.mustChangePassword = mustChange;
    await user.save();
    await invalidateAllSessions(String(user._id));

    requestRow.status = PASSWORD_RESET_STATUS.COMPLETED as PasswordResetStatus;
    requestRow.processedBy = req.user!.id;
    requestRow.processedByName = req.user!.fullName || 'System admin';
    requestRow.processedAt = new Date();
    requestRow.remarks =
      typeof remarks === 'string' && remarks.trim()
        ? remarks.trim().slice(0, 500)
        : generated
          ? 'Password reset completed with a securely generated temporary password.'
          : 'Password reset completed with an Admin-provided temporary password.';
    await requestRow.save();

    await recordResetHistory({
      requestId: String(requestRow._id),
      studentId: String(requestRow.studentId),
      studentName: requestRow.studentName,
      registerNumber: requestRow.registerNumber,
      action: 'COMPLETED',
      status: PASSWORD_RESET_STATUS.COMPLETED,
      requestedAt: requestRow.requestedAt,
      completedAt: requestRow.processedAt || new Date(),
      actor: req.user!.id,
      actorRole: ROLES.ADMIN,
      processedBy: req.user!.id,
      processedByName: requestRow.processedByName,
      remarks: requestRow.remarks,
      temporaryPasswordDelivered: true,
      forcePasswordChangeAtNextLogin: mustChange,
      passwordHashUpdatedAt: new Date(),
    });

    await Notification.create({
      user: user._id,
      title: 'Password reset completed',
      message: 'Your password has been reset by the Admin.',
      type: NOTIFICATION_TYPES.PASSWORD_RESET_COMPLETED,
      isRead: false,
      relatedEntity: 'PASSWORD_RESET_REQUEST',
      relatedEntityId: String(requestRow._id),
      dedupeKey:
        notificationDedupeKey(
          user._id,
          NOTIFICATION_TYPES.PASSWORD_RESET_COMPLETED,
          'PASSWORD_RESET_REQUEST',
          String(requestRow._id)
        ) || undefined,
      actionUrl: '/login',
    });

    const studentEmail = [user.email, student.email, requestRow.email]
      .map((value: any) => (typeof value === 'string' ? value.trim() : ''))
      .find(Boolean);
    if (studentEmail) {
      const subject = 'Your password has been reset - KSRCE Mentor-Mentee System';
      const text = [
        'Your Digital Mentor-Mentee Management System password has been reset by the Admin.',
        '',
        `Register Number: ${requestRow.registerNumber || student.registerNumber || '-'}`,
        `Processed At: ${iso(requestRow.processedAt) || '-'}`,
        '',
        'For security, the temporary password is not included in this email. Please collect it from the Admin through the approved process and sign in to change your password.',
      ].join('\n');
      const html = `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#1f2937;">
          <h2 style="margin:0 0 12px;">Password reset completed</h2>
          <p>Your Digital Mentor-Mentee Management System password has been reset by the Admin.</p>
          <table style="border-collapse:collapse;">
            <tr><td style="padding:4px 12px 4px 0;"><strong>Register Number</strong></td><td>${escapeHtml(requestRow.registerNumber || student.registerNumber || '-')}</td></tr>
            <tr><td style="padding:4px 12px 4px 0;"><strong>Processed At</strong></td><td>${escapeHtml(iso(requestRow.processedAt) || '-')}</td></tr>
          </table>
          <p style="margin-top:16px;">For security, the temporary password is not included in this email. Please collect it from the Admin through the approved process and sign in to change your password.</p>
        </div>`;
      try {
        await sendEmail({ to: studentEmail, subject, text, html });
      } catch (err) {
        console.error('[email] Student password-reset completion notification failed.', err);
      }
    }

    await logAudit({
      userId: req.user!.id,
      action: 'COMPLETE_PASSWORD_RESET',
      entity: 'PASSWORD_RESET_REQUEST',
      entityId: String(requestRow._id),
      details: {
        registerNumber: requestRow.registerNumber,
        studentUserId: String(user._id),
        generated,
        mustChangePassword: mustChange,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        request: toRequestRow(requestRow),
        temporaryPassword: effectivePassword,
        generated,
        mustChangePassword: mustChange,
      },
      'Password reset completed. Share the temporary password with the student securely.'
    );
  } catch (err: any) {
    console.error('completePasswordReset error:', err);
    return sendError(res, 'Failed to complete the password reset.', 500);
  }
}

/** ADMIN: reject a pending request, with an auditable reason. */
export async function rejectPasswordReset(req: AuthRequest, res: Response) {
  if (refuseUnlessAdmin(req, res)) return;
  const remarks = typeof req.body?.remarks === 'string' ? req.body.remarks.trim() : '';
  if (!remarks) return sendError(res, 'A rejection reason is required.', 400);

  try {
    const requestRow: any = await findRequest(String(req.params.id || ''));
    if (!requestRow) return sendError(res, 'Password reset request not found.', 404);
    if (requestRow.status !== PASSWORD_RESET_STATUS.PENDING) {
      return sendError(res, 'Only pending password reset requests can be rejected.', 409);
    }

    // studentId is a Student id, so resolve the user through the student record.
    const student: any = await Student.findById(requestRow.studentId);
    const account: any = student ? await User.findById(student.user) : null;

    requestRow.status = PASSWORD_RESET_STATUS.REJECTED as PasswordResetStatus;
    requestRow.processedBy = req.user!.id;
    requestRow.processedByName = req.user!.fullName || 'System admin';
    requestRow.processedAt = new Date();
    requestRow.remarks = remarks.slice(0, 500);
    await requestRow.save();

    await recordResetHistory({
      requestId: String(requestRow._id),
      studentId: String(requestRow.studentId),
      studentName: requestRow.studentName,
      registerNumber: requestRow.registerNumber,
      action: 'REJECTED',
      status: PASSWORD_RESET_STATUS.REJECTED,
      requestedAt: requestRow.requestedAt,
      completedAt: requestRow.processedAt || new Date(),
      actor: req.user!.id,
      actorRole: ROLES.ADMIN,
      processedBy: req.user!.id,
      processedByName: requestRow.processedByName,
      remarks: requestRow.remarks,
    });

    if (account) {
      await Notification.create({
        user: account._id,
        title: 'Password reset request rejected',
        message: 'Your password reset request was rejected by the Admin.',
        type: NOTIFICATION_TYPES.PASSWORD_RESET_REJECTED,
        isRead: false,
        relatedEntity: 'PASSWORD_RESET_REQUEST',
        relatedEntityId: String(requestRow._id),
        dedupeKey:
          notificationDedupeKey(
            account._id,
            NOTIFICATION_TYPES.PASSWORD_RESET_REJECTED,
            'PASSWORD_RESET_REQUEST',
            String(requestRow._id)
          ) || undefined,
        actionUrl: '/login',
      });
    }

    await logAudit({
      userId: req.user!.id,
      action: 'REJECT_PASSWORD_RESET',
      entity: 'PASSWORD_RESET_REQUEST',
      entityId: String(requestRow._id),
      details: { registerNumber: requestRow.registerNumber, remarks: requestRow.remarks },
      req,
    });

    return sendSuccess(res, { request: toRequestRow(requestRow) }, 'Password reset request rejected.');
  } catch (err: any) {
    console.error('rejectPasswordReset error:', err);
    return sendError(res, 'Failed to reject the password reset request.', 500);
  }
}
