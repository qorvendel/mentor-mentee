import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { sendUniversalExport, type UniversalExportTable } from '../../utils/universal-export.util.js';
import * as snhService from './snh.service.js';

function handleSnhReadError(res: Response, err: any, fallbackMessage: string) {
  if (err instanceof snhService.SnhAccessError) {
    return sendError(res, err.message, err.statusCode);
  }
  return sendError(res, fallbackMessage, 500);
}

/** GET /api/snh/dashboard */
export async function getDashboard(req: AuthRequest, res: Response) {
  try {
    const scope = await snhService.resolveSnhReadScope(req.user, {
      department: typeof req.query?.department === 'string' ? req.query.department : undefined,
    });
    const data = await snhService.getSnhDashboardStats(scope.scopedDeptIds);
    return sendSuccess(res, data, 'SNH dashboard statistics retrieved successfully.');
  } catch (err: any) {
    console.error('getSnhDashboard error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch SNH dashboard data.');
  }
}

/** GET /api/snh/mentors */
export async function getMentors(req: AuthRequest, res: Response) {
  try {
    const { search, department, capacityStatus } = req.query as Record<string, string>;
    const scope = await snhService.resolveSnhReadScope(req.user, { department });
    const mentors = await snhService.getSnhMentors({
      search,
      department,
      capacityStatus: capacityStatus as any,
      scopedDeptIds: scope.scopedDeptIds,
    });
    return sendSuccess(res, { mentors, total: mentors.length }, 'SNH mentors retrieved.');
  } catch (err: any) {
    console.error('getSnhMentors error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch SNH mentors.');
  }
}

/** GET /api/snh/mentors/:mentorId/mentees */
export async function getMentorMentees(req: AuthRequest, res: Response) {
  try {
    const mentorId = req.params.mentorId as string;
    const { search = '' } = req.query as Record<string, string>;
    const scope = await snhService.resolveSnhReadScope(req.user);
    const data = await snhService.getSnhMentorMentees(mentorId, search, scope.scopedDeptIds);
    return sendSuccess(res, data, 'Mentor mentees retrieved.');
  } catch (err: any) {
    console.error('getSnhMentorMentees error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch mentor mentees.');
  }
}

/** GET /api/snh/students */
export async function getStudents(req: AuthRequest, res: Response) {
  try {
    const { search, department, assignmentStatus, page = '1', limit = '50' } = req.query as Record<
      string,
      string
    >;
    const scope = await snhService.resolveSnhReadScope(req.user, { department });
    const data = await snhService.getSnhStudents({
      search,
      department,
      assignmentStatus: assignmentStatus as any,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      scopedDeptIds: scope.scopedDeptIds,
    });
    return sendSuccess(res, data, 'SNH students retrieved.');
  } catch (err: any) {
    console.error('getSnhStudents error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch SNH students.');
  }
}

/** POST /api/snh/allocate */
export async function allocateMentees(req: AuthRequest, res: Response) {
  try {
    const { mentorId, studentIds, notes } = req.body;
    if (!mentorId || !studentIds) {
      return sendError(res, 'mentorId and studentIds array are required.', 400);
    }

    const adminUserId = req.user?.id;
    if (!adminUserId) {
      return sendError(res, 'Unauthenticated user.', 401);
    }

    const result = await snhService.allocateSnhMentees({
      mentorId,
      studentIds,
      adminUserId,
      notes,
      req,
    });

    return sendSuccess(res, result, 'SNH mentees allocated successfully.', 201);
  } catch (err: any) {
    console.error('allocateSnhMentees error:', err);
    return sendError(res, err.message || 'Failed to allocate SNH mentees.', 400);
  }
}

/** POST /api/snh/records */
export async function createRecord(req: AuthRequest, res: Response) {
  try {
    const { studentId, mentorId, assignedFrom, notes } = req.body;
    const adminUserId = req.user?.id;
    if (!adminUserId) return sendError(res, 'Unauthenticated user.', 401);

    const result = await snhService.createSnhRecord({
      studentId,
      mentorId,
      assignedFrom,
      notes,
      adminUserId,
      req,
    });

    return sendSuccess(res, result, 'SNH record created successfully.', 201);
  } catch (err: any) {
    console.error('createSnhRecord error:', err);
    return sendError(res, err.message || 'Failed to create SNH record.', 400);
  }
}

/** PUT /api/snh/records/:id */
export async function updateRecord(req: AuthRequest, res: Response) {
  try {
    const assignmentId = req.params.id as string;
    const adminUserId = req.user?.id;
    if (!adminUserId) return sendError(res, 'Unauthenticated user.', 401);

    const updated = await snhService.updateSnhRecord(assignmentId, req.body, adminUserId, req);
    return sendSuccess(res, updated, 'SNH record updated successfully.');
  } catch (err: any) {
    console.error('updateSnhRecord error:', err);
    return sendError(res, err.message || 'Failed to update SNH record.', 400);
  }
}

/** DELETE /api/snh/records/:id */
export async function deleteRecord(req: AuthRequest, res: Response) {
  try {
    const assignmentId = req.params.id as string;
    const adminUserId = req.user?.id;
    if (!adminUserId) return sendError(res, 'Unauthenticated user.', 401);

    const result = await snhService.deleteSnhRecord(assignmentId, adminUserId, req);
    return sendSuccess(res, result, 'SNH record deleted successfully.');
  } catch (err: any) {
    console.error('deleteSnhRecord error:', err);
    return sendError(res, err.message || 'Failed to delete SNH record.', 400);
  }
}

/** GET /api/snh/records */
export async function getRecords(req: AuthRequest, res: Response) {
  try {
    const { search, department, status, mentorId, page = '1', limit = '50' } = req.query as Record<
      string,
      string
    >;
    const scope = await snhService.resolveSnhReadScope(req.user, { department, mentorId });
    const data = await snhService.getSnhRecords({
      search,
      department,
      status,
      mentorId,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
      scopedDeptIds: scope.scopedDeptIds,
    });
    return sendSuccess(res, data, 'SNH records retrieved.');
  } catch (err: any) {
    console.error('getSnhRecords error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch SNH records.');
  }
}

/** GET /api/snh/records/:id */
export async function getRecordById(req: AuthRequest, res: Response) {
  try {
    const assignmentId = req.params.id as string;
    const scope = await snhService.resolveSnhReadScope(req.user);
    const data = await snhService.getSnhRecordById(assignmentId, scope.scopedDeptIds);
    return sendSuccess(res, data, 'SNH record details retrieved.');
  } catch (err: any) {
    console.error('getSnhRecordById error:', err);
    return handleSnhReadError(res, err, 'Failed to fetch SNH record details.');
  }
}

/** GET /api/snh/export */
export async function exportSnhRecords(req: AuthRequest, res: Response) {
  try {
    const { search, department, status, mentorId, format = 'xlsx' } = req.query as Record<
      string,
      string
    >;

    const validFormat = String(format).trim().toLowerCase();
    if (!['xlsx', 'csv', 'pdf'].includes(validFormat)) {
      return sendError(res, 'format must be one of: xlsx, csv, pdf.', 400);
    }

    const scope = await snhService.resolveSnhReadScope(req.user, { department, mentorId });
    const data = await snhService.getSnhRecords({
      search,
      department,
      status,
      mentorId,
      page: 1,
      limit: 10000,
      scopedDeptIds: scope.scopedDeptIds,
    });

    const rows = (data.records || []).map((r: any) => [
      r.student_name,
      r.register_number,
      r.student_department_code,
      r.mentor_name,
      r.mentor_employee_id,
      r.mentor_department_code,
      r.is_cross_department ? 'Cross-Department' : 'Same-Department',
      r.status,
      r.assigned_from ? String(r.assigned_from).split('T')[0] : '',
      r.assigned_by_name || 'Admin',
      r.notes || '',
    ]);

    const headers = [
      'Student Name',
      'Register Number',
      'Student Department',
      'Mentor Name',
      'Mentor Employee ID',
      'Mentor Department',
      'Allocation Type',
      'Status',
      'Assigned Date',
      'Assigned By',
      'Notes',
    ];

    const scopeSuffix =
      scope.scopedDeptCodes.length > 0 ? ` (${scope.scopedDeptCodes.join(', ')})` : '';
    const table: UniversalExportTable = {
      title: 'SNH Cross-Department Mentor Allocations',
      subtitle: 'Science & Humanities First-Year Mentoring Management Master',
      scopeLabel: `SNH Allocations${scopeSuffix}`,
      scopeDescription: `${rows.length} allocation record(s)`,
      columns: headers,
      rows,
      orientation: 'landscape',
    };

    return await sendUniversalExport(res, table, validFormat as any, 'SNH_Mentor_Allocations');
  } catch (err: any) {
    console.error('exportSnhRecords error:', err);
    return handleSnhReadError(res, err, 'Failed to export SNH records.');
  }
}
