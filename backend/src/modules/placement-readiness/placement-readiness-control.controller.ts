import crypto from 'node:crypto';
import path from 'node:path';
import { Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import {
  Department,
  PlacementReadinessCompletion,
  PlacementReadinessTask,
  Student,
} from '../../models/index.js';
import {
  PLACEMENT_EVIDENCE_TYPES,
  PLACEMENT_EVIDENCE_TYPE_LABEL,
  PLACEMENT_TASK_ACADEMIC_YEARS,
  PLACEMENT_TASK_DEFAULT_CATEGORIES,
  PLACEMENT_TASK_YEAR_LABEL,
  PLACEMENT_URL_RULES,
  PLACEMENT_URL_RULE_LABEL,
  academicYearToTargetYears,
  normalisePlacementEvidenceType,
  normalisePlacementTaskAcademicYear,
  normalisePlacementTaskTitle,
  normalisePlacementUrlRule,
  resolveTaskEvidenceConfig,
  type PlacementEvidenceType,
  type PlacementTaskAcademicYear,
  type PlacementUrlRule,
} from '../../models/PlacementReadinessTask.model.js';
import {
  PLACEMENT_VERIFICATION_STATUSES,
  PLACEMENT_VERIFICATION_STATUS_LABEL,
  normalisePlacementVerificationStatus,
  resolveEffectiveVerificationStatus,
  type IPlacementEvidenceItem,
  type IPlacementSubmissionHistoryEntry,
  type PlacementVerificationStatus,
} from '../../models/PlacementReadinessCompletion.model.js';
import { resolveAuthorizedDepartmentIds } from '../subjects/subject.controller.js';
import { loadAccessibleStudent } from '../../utils/access.util.js';
import { isValidId, toLocalId } from '../../services/localId.js';
import { syncUploadedFileMetadata } from '../../services/mongoDomain.service.js';
import { isMongoPersistenceStrict } from '../../mongodb/connection.js';
import { locateStoredUpload } from '../../config/storage.js';
import {
  buildControlDashboardData,
  buildStudentDynamicTasksView,
  buildVerificationSubmissionsData,
  canUserManageTask,
  ensureDefaultPlacementReadinessTasks,
  hasOverlappingDuplicateTask,
  isTaskApplicableToStudent,
  serializeControlTask,
  toId,
  withSerializedLock,
} from './placement-readiness-control.service.js';
import {
  cleanupUploadedTempFiles,
  validateAndNormalizeEvidenceUrl,
  validateUploadedPdfFile,
} from './placement-readiness-evidence.util.js';

const CONTROL_READ_ROLES = new Set<string>([ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.DIRECTOR, ROLES.HOD]);
const CONTROL_WRITE_ROLES = new Set<string>([ROLES.ADMIN, ROLES.DIRECTOR, ROLES.HOD]);

function isControlReadRole(role: unknown): role is string {
  return typeof role === 'string' && CONTROL_READ_ROLES.has(role);
}

function isControlWriteRole(role: unknown): role is string {
  return typeof role === 'string' && CONTROL_WRITE_ROLES.has(role);
}

function requireControlWriteUser(
  user: AuthRequest['user'],
  res: Response,
  genericMessage: string
): NonNullable<AuthRequest['user']> | null {
  if (!user) {
    sendError(res, 'Authentication required.', 401);
    return null;
  }
  if (user.role === ROLES.PRINCIPAL) {
    sendError(
      res,
      'Access denied: the Principal role is strictly read-only and may not modify placement readiness tasks or verify submissions.',
      403
    );
    return null;
  }
  if (!isControlWriteRole(user.role)) {
    sendError(res, genericMessage, 403);
    return null;
  }
  return user;
}

async function resolveDepartmentChoice(params: {
  role: string;
  authorizedDeptIds: string[];
  rawScope?: unknown;
  rawDepartmentId?: unknown;
}): Promise<
  | {
      ok: true;
      departmentScope: 'ALL' | 'DEPARTMENT';
      departmentId: string | null;
      departmentCode: string;
      departmentName: string;
    }
  | { ok: false; status: number; message: string }
> {
  const scopeStr = String(params.rawScope ?? '').trim().toUpperCase();
  const rawDept = params.rawDepartmentId !== undefined && params.rawDepartmentId !== null
    ? String(params.rawDepartmentId).trim()
    : '';
  const deptUpper = rawDept.toUpperCase();

  if (params.role === ROLES.HOD) {
    if (params.authorizedDeptIds.length === 0) {
      return {
        ok: false,
        status: 403,
        message: 'Access denied: no authorized department is linked to your HOD account.',
      };
    }
    if (scopeStr === 'ALL' || deptUpper === 'ALL') {
      return {
        ok: false,
        status: 403,
        message:
          'Access denied: HODs can only manage Placement Readiness tasks for their authorized department.',
      };
    }

    let chosenDeptId = rawDept;
    if (!chosenDeptId) {
      if (params.authorizedDeptIds.length === 1) {
        chosenDeptId = params.authorizedDeptIds[0];
      } else {
        return {
          ok: false,
          status: 400,
          message: 'Department is required when your account manages multiple departments.',
        };
      }
    }

    if (!isValidId(chosenDeptId)) {
      return { ok: false, status: 400, message: 'Invalid department identifier.' };
    }
    if (!params.authorizedDeptIds.includes(chosenDeptId)) {
      return {
        ok: false,
        status: 403,
        message: 'Access denied: you are not authorized to manage tasks for another department.',
      };
    }

    const deptDoc = (await Department.findById(chosenDeptId).lean()) as any;
    if (!deptDoc) {
      return { ok: false, status: 404, message: 'Selected department was not found.' };
    }

    return {
      ok: true,
      departmentScope: 'DEPARTMENT',
      departmentId: toId(deptDoc._id),
      departmentCode: String(deptDoc.code || ''),
      departmentName: String(deptDoc.name || ''),
    };
  }

  if (params.role !== ROLES.ADMIN && params.role !== ROLES.DIRECTOR) {
    return {
      ok: false,
      status: 403,
      message: 'Access denied: you are not authorized to choose global placement readiness scope.',
    };
  }

  // ADMIN & DIRECTOR: allow either ALL departments or any valid specific department.
  if (scopeStr === 'ALL' || deptUpper === 'ALL' || (!rawDept && scopeStr !== 'DEPARTMENT')) {
    return {
      ok: true,
      departmentScope: 'ALL',
      departmentId: null,
      departmentCode: 'ALL',
      departmentName: 'All Departments',
    };
  }

  if (!rawDept || !isValidId(rawDept)) {
    return { ok: false, status: 400, message: 'A valid department must be selected.' };
  }

  const deptDoc = (await Department.findById(rawDept).lean()) as any;
  if (!deptDoc) {
    return { ok: false, status: 404, message: 'Selected department was not found.' };
  }

  return {
    ok: true,
    departmentScope: 'DEPARTMENT',
    departmentId: toId(deptDoc._id),
    departmentCode: String(deptDoc.code || ''),
    departmentName: String(deptDoc.name || ''),
  };
}

function parseStrictBoolean(value: unknown, fallback: boolean, field: string): { ok: true; value: boolean } | { ok: false; message: string } {
  if (value === undefined || value === null) return { ok: true, value: fallback };
  if (typeof value === 'boolean') return { ok: true, value };
  if (value === 'true' || value === '1') return { ok: true, value: true };
  if (value === 'false' || value === '0') return { ok: true, value: false };
  return { ok: false, message: `${field} must be true or false.` };
}

/* ==========================================================================
 * GET /api/placement-readiness/control/meta
 * ========================================================================== */

export async function getControlMeta(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);
  if (!isControlReadRole(user.role)) {
    return sendError(res, 'Access denied: Placement Readiness Control is limited to Admin, Principal, and HOD.', 403);
  }

  try {
    await ensureDefaultPlacementReadinessTasks();
    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    if (user.role === ROLES.HOD && authorizedDeptIds.length === 0) {
      return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
    }

    const allDepartments = (await Department.find({}).sort({ name: 1 }).lean()) as any[];
    const departments = (
      user.role === ROLES.HOD
        ? allDepartments.filter((d) => authorizedDeptIds.includes(toId(d._id)))
        : allDepartments
    ).map((d) => ({
      id: toId(d._id),
      code: String(d.code || ''),
      name: String(d.name || ''),
    }));

    return sendSuccess(res, {
      academicYears: PLACEMENT_TASK_ACADEMIC_YEARS.map((value) => ({
        value,
        label: PLACEMENT_TASK_YEAR_LABEL[value],
        targetYears: academicYearToTargetYears(value),
      })),
      departments,
      categories: [...PLACEMENT_TASK_DEFAULT_CATEGORIES],
      evidenceTypes: PLACEMENT_EVIDENCE_TYPES.map((value) => ({
        value,
        label: PLACEMENT_EVIDENCE_TYPE_LABEL[value],
      })),
      urlValidationRules: PLACEMENT_URL_RULES.map((value) => ({
        value,
        label: PLACEMENT_URL_RULE_LABEL[value],
      })),
      verificationStatuses: PLACEMENT_VERIFICATION_STATUSES.map((value) => ({
        value,
        label: PLACEMENT_VERIFICATION_STATUS_LABEL[value],
      })),
      capabilities: {
        canManageAllDepartments: user.role === ROLES.ADMIN || user.role === ROLES.DIRECTOR,
        canManageTasks: CONTROL_WRITE_ROLES.has(user.role),
        canVerifySubmissions: CONTROL_WRITE_ROLES.has(user.role),
        isReadOnly: user.role === ROLES.PRINCIPAL,
        authorizedDepartmentIds: authorizedDeptIds,
        role: user.role,
      },
    });
  } catch (err: any) {
    console.error('getControlMeta error:', err);
    return sendError(res, 'Failed to load Placement Readiness Control metadata.', 500);
  }
}

/* ==========================================================================
 * GET /api/placement-readiness/control/tasks
 * ========================================================================== */

export async function listControlTasks(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);
  if (!isControlReadRole(user.role)) {
    return sendError(res, 'Access denied: Placement Readiness Control is limited to Admin, Principal, and HOD.', 403);
  }

  try {
    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    if (user.role === ROLES.HOD && authorizedDeptIds.length === 0) {
      return sendError(res, 'Access denied: no authorized department is linked to your HOD account.', 403);
    }

    const q = (req.query || {}) as Record<string, string>;

    let academicYearFilter: PlacementTaskAcademicYear | null = null;
    if (q.academicYear && q.academicYear.trim() !== '' && q.academicYear.toUpperCase() !== 'ALL') {
      const parsed = normalisePlacementTaskAcademicYear(q.academicYear);
      if (!parsed) {
        return sendError(res, 'Invalid academicYear filter.', 400);
      }
      academicYearFilter = parsed;
    }

    let departmentFilter: string | null = null;
    if (q.departmentId && q.departmentId.trim() !== '') {
      const rawDept = q.departmentId.trim();
      if (rawDept.toUpperCase() === 'ALL') {
        departmentFilter = 'ALL';
      } else {
        if (!isValidId(rawDept)) {
          return sendError(res, 'Invalid departmentId filter.', 400);
        }
        if (user.role === ROLES.HOD && !authorizedDeptIds.includes(rawDept)) {
          return sendError(res, 'Access denied: cannot inspect tasks outside your authorized department.', 403);
        }
        departmentFilter = rawDept;
      }
    }

    const includeArchived =
      String(q.includeArchived || '').toLowerCase() === 'true' ||
      String(q.status || '').toUpperCase() === 'ARCHIVED';

    const result = await buildControlDashboardData({
      role: user.role,
      authorizedDeptIds,
      academicYearFilter,
      departmentFilter,
      categoryFilter: q.category || '',
      statusFilter: q.status || 'ALL',
      search: q.search || '',
      includeArchived,
    });

    return sendSuccess(res, result);
  } catch (err: any) {
    console.error('listControlTasks error:', err);
    return sendError(res, 'Failed to load Placement Readiness tasks.', 500);
  }
}

/* ==========================================================================
 * POST /api/placement-readiness/control/tasks
 * ========================================================================== */

export async function createControlTask(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(
    req.user,
    res,
    'Access denied: only Admin, Director, or HOD may create placement readiness tasks.'
  );
  if (!user) return;

  try {
    const body = (req.body || {}) as Record<string, any>;
    const title = typeof body.title === 'string' ? body.title.trim().replace(/\s+/g, ' ') : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    const category = typeof body.category === 'string' ? body.category.trim().replace(/\s+/g, ' ') : '';

    if (title.length < 2 || title.length > 120) {
      return sendError(res, 'Task title is required and must be between 2 and 120 characters.', 400);
    }
    if (description.length < 3 || description.length > 1000) {
      return sendError(res, 'Task description is required and must be between 3 and 1000 characters.', 400);
    }
    if (category.length < 2 || category.length > 60) {
      return sendError(res, 'Task category is required and must be between 2 and 60 characters.', 400);
    }

    const academicYear = normalisePlacementTaskAcademicYear(body.academicYear ?? 'ALL_YEARS');
    if (!academicYear) {
      return sendError(
        res,
        `academicYear must be one of: ${PLACEMENT_TASK_ACADEMIC_YEARS.join(', ')}.`,
        400
      );
    }
    const targetYears = academicYearToTargetYears(academicYear);

    const reqParsed = parseStrictBoolean(body.isRequired, true, 'isRequired');
    if (!reqParsed.ok) return sendError(res, reqParsed.message, 400);
    const activeParsed = parseStrictBoolean(body.isActive, true, 'isActive');
    if (!activeParsed.ok) return sendError(res, activeParsed.message, 400);

    let evidenceType: PlacementEvidenceType = 'PDF_OR_URL';
    if (body.evidenceType !== undefined && body.evidenceType !== null && String(body.evidenceType).trim() !== '') {
      const parsedEvidence = normalisePlacementEvidenceType(body.evidenceType);
      if (!parsedEvidence) {
        return sendError(
          res,
          `evidenceType must be one of: ${PLACEMENT_EVIDENCE_TYPES.join(', ')}.`,
          400
        );
      }
      evidenceType = parsedEvidence;
    }

    let urlValidationRule: PlacementUrlRule = 'ANY_URL';
    if (body.urlValidationRule !== undefined && body.urlValidationRule !== null && String(body.urlValidationRule).trim() !== '') {
      const parsedRule = normalisePlacementUrlRule(body.urlValidationRule);
      if (!parsedRule) {
        return sendError(
          res,
          `urlValidationRule must be one of: ${PLACEMENT_URL_RULES.join(', ')}.`,
          400
        );
      }
      urlValidationRule = evidenceType === 'PDF_UPLOAD' ? 'ANY_URL' : parsedRule;
    }

    const evidenceInstructions =
      typeof body.evidenceInstructions === 'string' ? body.evidenceInstructions.trim().slice(0, 400) : '';

    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    const deptResult = await resolveDepartmentChoice({
      role: user.role,
      authorizedDeptIds,
      rawScope: body.departmentScope,
      rawDepartmentId: body.departmentId ?? body.department,
    });
    if (!deptResult.ok) {
      return sendError(res, deptResult.message, deptResult.status);
    }

    let explicitOrder: number | null = null;
    if (body.displayOrder !== undefined && body.displayOrder !== null && body.displayOrder !== '') {
      const n = Number(body.displayOrder);
      if (!Number.isInteger(n) || n < 1 || n > 10000) {
        return sendError(res, 'displayOrder must be an integer between 1 and 10000.', 400);
      }
      explicitOrder = n;
    }

    const created = await withSerializedLock('placement-readiness-control:tasks', async () => {
      await ensureDefaultPlacementReadinessTasks();

      const dup = await hasOverlappingDuplicateTask({
        title,
        departmentScope: deptResult.departmentScope,
        departmentId: deptResult.departmentId,
        targetYears,
      });
      if (dup) {
        return { conflict: true as const };
      }

      let displayOrder = explicitOrder;
      if (displayOrder === null) {
        const last = (await PlacementReadinessTask.find({ isArchived: { $ne: true } })
          .sort({ displayOrder: -1 })
          .limit(1)
          .lean()) as any[];
        displayOrder = (Number(last[0]?.displayOrder || 0) || 0) + 1;
      }

      const actorName = user.fullName || user.username || '';
      const doc = await PlacementReadinessTask.create({
        title,
        normalizedTitle: normalisePlacementTaskTitle(title),
        description,
        academicYear,
        targetYears,
        departmentScope: deptResult.departmentScope,
        department: deptResult.departmentId ? toLocalId(deptResult.departmentId) : undefined,
        departmentCode: deptResult.departmentCode,
        departmentName: deptResult.departmentName,
        category,
        evidenceType,
        urlValidationRule,
        evidenceInstructions,
        isRequired: reqParsed.value,
        isActive: activeParsed.value,
        displayOrder,
        isArchived: false,
        isSystemDefault: false,
        createdBy: user.id ? toLocalId(user.id) : undefined,
        createdByName: actorName,
        updatedBy: user.id ? toLocalId(user.id) : undefined,
        updatedByName: actorName,
      });

      return { conflict: false as const, doc };
    });

    if (created.conflict) {
      return sendError(
        res,
        'A task with this title already exists for the selected academic year and department scope.',
        409
      );
    }

    logAudit({
      userId: user.id,
      action: 'PLACEMENT_TASK_CREATE',
      entity: 'PlacementReadinessTask',
      entityId: toId(created.doc._id),
      details: {
        title,
        academicYear,
        departmentScope: deptResult.departmentScope,
        departmentId: deptResult.departmentId,
        category,
        evidenceType,
        urlValidationRule,
      },
      req,
    });

    return sendSuccess(
      res,
      { task: serializeControlTask(created.doc, true) },
      'Placement readiness task created.',
      201
    );
  } catch (err: any) {
    console.error('createControlTask error:', err);
    return sendError(res, 'Failed to create placement readiness task.', 500);
  }
}

/* ==========================================================================
 * PUT /api/placement-readiness/control/tasks/:taskId
 * ========================================================================== */

export async function updateControlTask(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(
    req.user,
    res,
    'Access denied: only Admin, Director, or HOD may edit placement readiness tasks.'
  );
  if (!user) return;

  try {
    const taskId = String((req.params as any)?.taskId || '').trim();
    if (!isValidId(taskId)) {
      return sendError(res, 'Invalid taskId.', 400);
    }

    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    const existing = (await PlacementReadinessTask.findById(taskId).lean()) as any;
    if (!existing) {
      return sendError(res, 'Placement readiness task not found.', 404);
    }
    if (existing.isArchived === true) {
      return sendError(res, 'Archived tasks cannot be edited.', 409);
    }
    if (!canUserManageTask(user.role, authorizedDeptIds, existing)) {
      return sendError(
        res,
        'Access denied: you do not have permission to modify this placement readiness task.',
        403
      );
    }

    const body = (req.body || {}) as Record<string, any>;
    const title =
      body.title !== undefined
        ? String(body.title).trim().replace(/\s+/g, ' ')
        : String(existing.title || '');
    const description =
      body.description !== undefined
        ? String(body.description).trim()
        : String(existing.description || '');
    const category =
      body.category !== undefined
        ? String(body.category).trim().replace(/\s+/g, ' ')
        : String(existing.category || '');

    if (title.length < 2 || title.length > 120) {
      return sendError(res, 'Task title must be between 2 and 120 characters.', 400);
    }
    if (description.length < 3 || description.length > 1000) {
      return sendError(res, 'Task description must be between 3 and 1000 characters.', 400);
    }
    if (category.length < 2 || category.length > 60) {
      return sendError(res, 'Task category must be between 2 and 60 characters.', 400);
    }

    const academicYear =
      body.academicYear !== undefined
        ? normalisePlacementTaskAcademicYear(body.academicYear)
        : (existing.academicYear as PlacementTaskAcademicYear);
    if (!academicYear) {
      return sendError(
        res,
        `academicYear must be one of: ${PLACEMENT_TASK_ACADEMIC_YEARS.join(', ')}.`,
        400
      );
    }
    const targetYears = academicYearToTargetYears(academicYear);

    const reqParsed = parseStrictBoolean(body.isRequired, existing.isRequired !== false, 'isRequired');
    if (!reqParsed.ok) return sendError(res, reqParsed.message, 400);
    const activeParsed = parseStrictBoolean(body.isActive, existing.isActive !== false, 'isActive');
    if (!activeParsed.ok) return sendError(res, activeParsed.message, 400);

    const prevEvidenceCfg = resolveTaskEvidenceConfig(existing);
    let evidenceType: PlacementEvidenceType = prevEvidenceCfg.evidenceType;
    if (body.evidenceType !== undefined) {
      const parsedEvidence = normalisePlacementEvidenceType(body.evidenceType);
      if (!parsedEvidence) {
        return sendError(
          res,
          `evidenceType must be one of: ${PLACEMENT_EVIDENCE_TYPES.join(', ')}.`,
          400
        );
      }
      evidenceType = parsedEvidence;
    }

    let urlValidationRule: PlacementUrlRule = prevEvidenceCfg.urlValidationRule;
    if (body.urlValidationRule !== undefined) {
      const parsedRule = normalisePlacementUrlRule(body.urlValidationRule);
      if (!parsedRule) {
        return sendError(
          res,
          `urlValidationRule must be one of: ${PLACEMENT_URL_RULES.join(', ')}.`,
          400
        );
      }
      urlValidationRule = parsedRule;
    }
    if (evidenceType === 'PDF_UPLOAD') {
      urlValidationRule = 'ANY_URL';
    }

    const evidenceInstructions =
      body.evidenceInstructions !== undefined
        ? String(body.evidenceInstructions || '').trim().slice(0, 400)
        : String(existing.evidenceInstructions || '');

    let displayOrder = Number(existing.displayOrder || 1);
    if (body.displayOrder !== undefined && body.displayOrder !== null && body.displayOrder !== '') {
      const n = Number(body.displayOrder);
      if (!Number.isInteger(n) || n < 1 || n > 10000) {
        return sendError(res, 'displayOrder must be an integer between 1 and 10000.', 400);
      }
      displayOrder = n;
    }

    const hasDeptChange =
      body.departmentScope !== undefined ||
      body.departmentId !== undefined ||
      body.department !== undefined;

    const deptResult = hasDeptChange
      ? await resolveDepartmentChoice({
          role: user.role,
          authorizedDeptIds,
          rawScope: body.departmentScope,
          rawDepartmentId: body.departmentId ?? body.department,
        })
      : {
          ok: true as const,
          departmentScope: existing.departmentScope === 'DEPARTMENT' ? ('DEPARTMENT' as const) : ('ALL' as const),
          departmentId: existing.departmentScope === 'DEPARTMENT' ? toId(existing.department) : null,
          departmentCode: String(existing.departmentCode || 'ALL'),
          departmentName: String(existing.departmentName || 'All Departments'),
        };

    if (!deptResult.ok) {
      return sendError(res, deptResult.message, deptResult.status);
    }

    const updated = await withSerializedLock('placement-readiness-control:tasks', async () => {
      const dup = await hasOverlappingDuplicateTask({
        title,
        departmentScope: deptResult.departmentScope,
        departmentId: deptResult.departmentId,
        targetYears,
        excludeTaskId: taskId,
      });
      if (dup) {
        return { conflict: true as const };
      }

      const actorName = user.fullName || user.username || '';
      const setPayload: Record<string, any> = {
        title,
        normalizedTitle: normalisePlacementTaskTitle(title),
        description,
        academicYear,
        targetYears,
        departmentScope: deptResult.departmentScope,
        departmentCode: deptResult.departmentCode,
        departmentName: deptResult.departmentName,
        category,
        evidenceType,
        urlValidationRule,
        evidenceInstructions,
        isRequired: reqParsed.value,
        isActive: activeParsed.value,
        displayOrder,
        updatedBy: user.id ? toLocalId(user.id) : undefined,
        updatedByName: actorName,
      };
      if (deptResult.departmentScope === 'DEPARTMENT' && deptResult.departmentId) {
        setPayload.department = toLocalId(deptResult.departmentId);
      } else {
        setPayload.department = null;
      }

      await PlacementReadinessTask.updateOne({ _id: existing._id }, { $set: setPayload });
      const fresh = await PlacementReadinessTask.findById(existing._id).lean();
      return { conflict: false as const, doc: fresh };
    });

    if (updated.conflict) {
      return sendError(
        res,
        'Another task with this title already exists for the selected academic year and department scope.',
        409
      );
    }

    logAudit({
      userId: user.id,
      action: 'PLACEMENT_TASK_UPDATE',
      entity: 'PlacementReadinessTask',
      entityId: taskId,
      details: {
        fromTitle: existing.title,
        toTitle: title,
        fromAcademicYear: existing.academicYear,
        toAcademicYear: academicYear,
        fromActive: existing.isActive,
        toActive: activeParsed.value,
      },
      req,
    });

    return sendSuccess(
      res,
      { task: serializeControlTask(updated.doc, true) },
      'Placement readiness task updated.'
    );
  } catch (err: any) {
    console.error('updateControlTask error:', err);
    return sendError(res, 'Failed to update placement readiness task.', 500);
  }
}

/* ==========================================================================
 * PATCH /api/placement-readiness/control/tasks/:taskId/status
 * ========================================================================== */

export async function toggleControlTaskStatus(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(req.user, res, 'Access denied.');
  if (!user) return;

  try {
    const taskId = String((req.params as any)?.taskId || '').trim();
    if (!isValidId(taskId)) return sendError(res, 'Invalid taskId.', 400);

    const parsed = parseStrictBoolean(req.body?.isActive, true, 'isActive');
    if (!parsed.ok || req.body?.isActive === undefined) {
      return sendError(res, 'isActive (boolean) is required.', 400);
    }

    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    const existing = (await PlacementReadinessTask.findById(taskId).lean()) as any;
    if (!existing) return sendError(res, 'Placement readiness task not found.', 404);
    if (existing.isArchived === true) return sendError(res, 'Archived tasks cannot be reactivated.', 409);
    if (!canUserManageTask(user.role, authorizedDeptIds, existing)) {
      return sendError(res, 'Access denied: cannot change status of this task.', 403);
    }

    const fresh = await withSerializedLock('placement-readiness-control:tasks', async () => {
      await PlacementReadinessTask.updateOne(
        { _id: existing._id },
        {
          $set: {
            isActive: parsed.value,
            updatedBy: user.id ? toLocalId(user.id) : undefined,
            updatedByName: user.fullName || user.username || '',
          },
        }
      );
      return PlacementReadinessTask.findById(existing._id).lean();
    });

    logAudit({
      userId: user.id,
      action: 'PLACEMENT_TASK_STATUS_CHANGE',
      entity: 'PlacementReadinessTask',
      entityId: taskId,
      details: { title: existing.title, isActive: parsed.value },
      req,
    });

    return sendSuccess(
      res,
      { task: serializeControlTask(fresh, true) },
      parsed.value ? 'Task activated.' : 'Task deactivated.'
    );
  } catch (err: any) {
    console.error('toggleControlTaskStatus error:', err);
    return sendError(res, 'Failed to update task status.', 500);
  }
}

/* ==========================================================================
 * PATCH /api/placement-readiness/control/tasks/reorder
 * ========================================================================== */

export async function reorderControlTasks(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(req.user, res, 'Access denied.');
  if (!user) return;

  try {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : null;
    if (!rawItems || rawItems.length === 0) {
      return sendError(res, 'items array of { taskId, displayOrder } is required.', 400);
    }

    const parsedItems: Array<{ taskId: string; displayOrder: number }> = [];
    for (const item of rawItems) {
      const taskId = String(item?.taskId || '').trim();
      const displayOrder = Number(item?.displayOrder);
      if (!isValidId(taskId) || !Number.isInteger(displayOrder) || displayOrder < 1 || displayOrder > 10000) {
        return sendError(res, 'Each item requires a valid taskId and integer displayOrder >= 1.', 400);
      }
      parsedItems.push({ taskId, displayOrder });
    }

    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    const outcome = await withSerializedLock('placement-readiness-control:tasks', async () => {
      for (const item of parsedItems) {
        const doc = (await PlacementReadinessTask.findById(item.taskId).lean()) as any;
        if (!doc) return { ok: false as const, status: 404, message: `Task ${item.taskId} not found.` };
        if (doc.isArchived === true) return { ok: false as const, status: 409, message: 'Archived tasks cannot be reordered.' };
        if (!canUserManageTask(user.role, authorizedDeptIds, doc)) {
          return { ok: false as const, status: 403, message: 'Access denied: cannot reorder unauthorized task.' };
        }
      }

      const actorName = user.fullName || user.username || '';
      for (const item of parsedItems) {
        await PlacementReadinessTask.updateOne(
          { _id: toLocalId(item.taskId) },
          {
            $set: {
              displayOrder: item.displayOrder,
              updatedBy: user.id ? toLocalId(user.id) : undefined,
              updatedByName: actorName,
            },
          }
        );
      }
      return { ok: true as const };
    });

    if (!outcome.ok) {
      return sendError(res, outcome.message, outcome.status);
    }

    logAudit({
      userId: user.id,
      action: 'PLACEMENT_TASK_REORDER',
      entity: 'PlacementReadinessTask',
      details: { updatedCount: parsedItems.length },
      req,
    });

    return sendSuccess(res, { updatedCount: parsedItems.length }, 'Task order updated.');
  } catch (err: any) {
    console.error('reorderControlTasks error:', err);
    return sendError(res, 'Failed to reorder placement readiness tasks.', 500);
  }
}

/* ==========================================================================
 * DELETE /api/placement-readiness/control/tasks/:taskId
 * ========================================================================== */

export async function deleteControlTask(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(
    req.user,
    res,
    'Access denied: only Admin, Director, or HOD may delete placement readiness tasks.'
  );
  if (!user) return;

  try {
    const taskId = String((req.params as any)?.taskId || '').trim();
    if (!isValidId(taskId)) return sendError(res, 'Invalid taskId.', 400);

    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    const existing = (await PlacementReadinessTask.findById(taskId).lean()) as any;
    if (!existing) return sendError(res, 'Placement readiness task not found.', 404);
    if (!canUserManageTask(user.role, authorizedDeptIds, existing)) {
      return sendError(
        res,
        'Access denied: you do not have permission to delete this placement readiness task.',
        403
      );
    }

    const result = await withSerializedLock('placement-readiness-control:tasks', async () => {
      const completionCount = await PlacementReadinessCompletion.countDocuments({
        task: existing._id,
      });

      if (completionCount > 0) {
        const actorName = user.fullName || user.username || '';
        await PlacementReadinessTask.updateOne(
          { _id: existing._id },
          {
            $set: {
              isArchived: true,
              isActive: false,
              archivedAt: new Date(),
              archivedBy: user.id ? toLocalId(user.id) : undefined,
              archivedByName: actorName,
              updatedBy: user.id ? toLocalId(user.id) : undefined,
              updatedByName: actorName,
            },
          }
        );
        const archivedDoc = await PlacementReadinessTask.findById(existing._id).lean();
        return {
          archived: true,
          preservedCompletionRecords: completionCount,
          task: serializeControlTask(archivedDoc, true),
        };
      }

      await PlacementReadinessTask.deleteOne({ _id: existing._id });
      return {
        archived: false,
        preservedCompletionRecords: 0,
        task: null,
      };
    });

    logAudit({
      userId: user.id,
      action: result.archived ? 'PLACEMENT_TASK_ARCHIVE' : 'PLACEMENT_TASK_DELETE',
      entity: 'PlacementReadinessTask',
      entityId: taskId,
      details: {
        title: existing.title,
        archived: result.archived,
        preservedCompletionRecords: result.preservedCompletionRecords,
      },
      req,
    });

    return sendSuccess(
      res,
      result,
      result.archived
        ? `Task archived to preserve ${result.preservedCompletionRecords} historical student completion record(s).`
        : 'Placement readiness task deleted.'
    );
  } catch (err: any) {
    console.error('deleteControlTask error:', err);
    return sendError(res, 'Failed to delete placement readiness task.', 500);
  }
}

/* ==========================================================================
 * STUDENT TASK VIEW & COMPLETION TRACKING
 * ========================================================================== */

async function resolveStudentForTasks(user: NonNullable<AuthRequest['user']>, rawParam: string) {
  let target = rawParam.trim();
  if ((target === 'self' || target === 'me') && user.studentId) {
    target = String(user.studentId);
  }

  // Handle multi-department HOD transparently in addition to central loadAccessibleStudent.
  if (user.role === ROLES.HOD) {
    let student: any = null;
    if (isValidId(target)) student = await Student.findById(target);
    if (!student) student = await Student.findOne({ registerNumber: target.toUpperCase() });
    if (!student) return { student: null, status: 404, message: 'Student record not found.' };

    const authDepts = await resolveAuthorizedDepartmentIds(user);
    const sDept = toId(student.departmentId || student.department);
    if (!sDept || !authDepts.includes(sDept)) {
      return {
        student: null,
        status: 403,
        message: 'Access denied: you can only view students in your authorized department.',
      };
    }
    return { student, status: 200, message: '' };
  }

  const loaded = await loadAccessibleStudent(user, target);
  if (!loaded.student) {
    return { student: null, status: loaded.decision.status, message: loaded.decision.message };
  }
  return { student: loaded.student, status: 200, message: '' };
}

function parseSubmittedUrlInputs(body: Record<string, any>): Array<{ rawUrl: unknown; label: string }> {
  const out: Array<{ rawUrl: unknown; label: string }> = [];

  if (body.urls !== undefined && body.urls !== null && body.urls !== '') {
    let parsed: unknown = body.urls;
    if (typeof parsed === 'string') {
      const trimmed = parsed.trim();
      if (trimmed.startsWith('[')) {
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          throw new Error('urls payload must be a valid JSON array.');
        }
      } else {
        parsed = [trimmed];
      }
    }
    if (!Array.isArray(parsed)) {
      throw new Error('urls must be an array.');
    }
    for (const entry of parsed) {
      if (typeof entry === 'string') {
        if (entry.trim()) out.push({ rawUrl: entry, label: '' });
      } else if (entry && typeof entry === 'object') {
        const rawUrl = (entry as any).url;
        const label = typeof (entry as any).label === 'string' ? (entry as any).label.trim().slice(0, 80) : '';
        if (rawUrl !== undefined && String(rawUrl).trim() !== '') {
          out.push({ rawUrl, label });
        }
      } else {
        throw new Error('Each item in urls must be a URL string or { url, label } object.');
      }
    }
  }

  if (body.externalUrl !== undefined && body.externalUrl !== null && String(body.externalUrl).trim() !== '') {
    const label =
      typeof body.externalUrlLabel === 'string'
        ? body.externalUrlLabel.trim().slice(0, 80)
        : typeof body.label === 'string'
          ? body.label.trim().slice(0, 80)
          : '';
    out.push({ rawUrl: body.externalUrl, label });
  }

  return out;
}

function parseKeepExistingIds(body: Record<string, any>): string[] {
  const raw = body.keepItemIds ?? body.keepExistingIds;
  if (raw === undefined || raw === null || raw === '') return [];
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        return Array.isArray(arr) ? arr.map((v) => String(v || '').trim()).filter(Boolean) : [];
      } catch {
        return [];
      }
    }
    return trimmed.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

/* GET /api/placement-readiness/student/:studentId/tasks */
export async function getStudentTasks(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentParam = String((req.params as any)?.studentId || '').trim();
    if (!studentParam) return sendError(res, 'studentId is required.', 400);

    const resolved = await resolveStudentForTasks(user, studentParam);
    if (!resolved.student) {
      return sendError(res, resolved.message, resolved.status);
    }

    const student = resolved.student;
    if ((!student.department || typeof student.department === 'string') && (student.departmentId || student.department)) {
      const dept = (await Department.findById(student.departmentId || student.department).lean()) as any;
      if (dept) {
        student.departmentName = dept.name || '';
      }
    }

    const payload = await buildStudentDynamicTasksView(student);
    return sendSuccess(res, {
      ...payload,
      canUpdateCompletion: false,
      canSubmitEvidence: user.role === ROLES.STUDENT,
    });
  } catch (err: any) {
    console.error('getStudentTasks error:', err);
    return sendError(res, 'Failed to load student placement readiness tasks.', 500);
  }
}

/**
 * Direct completion toggling by students is permanently prohibited.
 * Placement readiness tasks require evidence submission and authorized reviewer verification.
 */
export async function updateStudentTaskCompletion(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  const studentParam = String((req.params as any)?.studentId || '').trim();
  const taskId = String((req.params as any)?.taskId || '').trim();

  logAudit({
    userId: user.id,
    action: 'PLACEMENT_TASK_UNAUTHORIZED_COMPLETION_ATTEMPT',
    entity: 'PlacementReadinessCompletion',
    entityId: `${studentParam}::${taskId}`,
    details: {
      role: user.role,
      attemptedStatus: req.body?.status ?? null,
    },
    req,
  });

  return sendError(
    res,
    'Tasks cannot be marked Completed or Verified directly. Submit required evidence and await verification from Admin, Principal, or HOD.',
    403
  );
}

/* POST & PUT /api/placement-readiness/student/:studentId/tasks/:taskId/evidence */
export async function submitStudentTaskEvidence(req: AuthRequest, res: Response) {
  const user = req.user;
  const uploadedFiles = Array.isArray(req.files) ? (req.files as Express.Multer.File[]) : [];
  const abort = (status: number, message: string) => {
    cleanupUploadedTempFiles(uploadedFiles);
    return sendError(res, message, status);
  };

  if (!user) return abort(401, 'Authentication required.');
  if (user.role !== ROLES.STUDENT) {
    return abort(403, 'Only students can submit placement readiness evidence for their own tasks.');
  }

  try {
    const body = (req.body || {}) as Record<string, any>;

    // Explicit guard against status/verification spoofing in student payloads.
    const spoofedVer = String(body.verificationStatus || '').trim().toUpperCase();
    const spoofedStatus = String(body.status || '').trim().toUpperCase();
    if (
      spoofedVer === 'VERIFIED' ||
      spoofedStatus === 'VERIFIED' ||
      spoofedStatus === 'COMPLETED'
    ) {
      logAudit({
        userId: user.id,
        action: 'PLACEMENT_EVIDENCE_SELF_VERIFY_BLOCKED',
        entity: 'PlacementReadinessCompletion',
        entityId: String((req.params as any)?.taskId || ''),
        details: { spoofedVer, spoofedStatus },
        req,
      });
      return abort(
        403,
        'Students cannot mark or verify their own submissions as Verified or Completed.'
      );
    }

    const studentParam = String((req.params as any)?.studentId || '').trim();
    const taskId = String((req.params as any)?.taskId || '').trim();
    if (!studentParam) return abort(400, 'studentId is required.');
    if (!isValidId(taskId)) return abort(400, 'Invalid taskId.');

    const resolved = await resolveStudentForTasks(user, studentParam);
    if (!resolved.student) {
      return abort(resolved.status, resolved.message);
    }
    const student = resolved.student;
    const studentId = toId(student._id);

    const taskDoc = (await PlacementReadinessTask.findById(taskId).lean()) as any;
    if (!taskDoc) {
      return abort(404, 'Placement readiness task not found.');
    }
    if (taskDoc.isArchived === true || taskDoc.isActive === false) {
      return abort(409, 'This task is currently inactive or archived and cannot accept submissions.');
    }
    if (!isTaskApplicableToStudent(taskDoc, student)) {
      return abort(403, 'This task is not assigned to your academic year and department.');
    }

    const evCfg = resolveTaskEvidenceConfig(taskDoc);
    const key = `${studentId}::${taskId}`;
    const existingPreCheck = (await PlacementReadinessCompletion.findOne({
      studentTaskKey: key,
    }).lean()) as any;

    if (resolveEffectiveVerificationStatus(existingPreCheck) === 'VERIFIED') {
      return abort(409, 'This task has already been verified and is locked against modifications.');
    }

    let rawUrlInputs: Array<{ rawUrl: unknown; label: string }>;
    try {
      rawUrlInputs = parseSubmittedUrlInputs(body);
    } catch (e: any) {
      return abort(400, e?.message || 'Invalid URL list format.');
    }

    const now = new Date();
    const validatedPdfItems: IPlacementEvidenceItem[] = [];
    for (const file of uploadedFiles) {
      const checkPdf = validateUploadedPdfFile(file);
      if (!checkPdf.ok) {
        return abort(400, checkPdf.message);
      }
      validatedPdfItems.push({
        itemId: crypto.randomUUID(),
        kind: 'PDF',
        label: checkPdf.fileName,
        fileName: checkPdf.fileName,
        storedFileName: checkPdf.storedFileName,
        fileUrl: checkPdf.fileUrl,
        fileType: checkPdf.fileType,
        fileSize: checkPdf.fileSize,
        contentHash: checkPdf.contentHash,
        submittedAt: now,
      });
    }

    const validatedUrlItems: IPlacementEvidenceItem[] = [];
    const seenUrls = new Set<string>();
    for (const entry of rawUrlInputs) {
      const checkUrl = validateAndNormalizeEvidenceUrl(entry.rawUrl, evCfg.urlValidationRule);
      if (!checkUrl.ok) {
        return abort(400, checkUrl.message);
      }
      if (seenUrls.has(checkUrl.url)) continue;
      seenUrls.add(checkUrl.url);
      validatedUrlItems.push({
        itemId: crypto.randomUUID(),
        kind: 'URL',
        label: entry.label || checkUrl.domain,
        url: checkUrl.url,
        domain: checkUrl.domain,
        submittedAt: now,
      });
    }

    // Support retaining existing evidence items when editing `MULTIPLE` submissions.
    const keepIds = new Set(parseKeepExistingIds(body));
    const existingItems: IPlacementEvidenceItem[] = Array.isArray(existingPreCheck?.evidenceItems)
      ? existingPreCheck.evidenceItems
      : [];
    const keptItems =
      evCfg.evidenceType === 'MULTIPLE' && keepIds.size > 0
        ? existingItems.filter((it) => keepIds.has(String(it.itemId)))
        : [];

    const keptPdfs = keptItems.filter((it) => it.kind === 'PDF');
    const keptUrls = keptItems.filter((it) => it.kind === 'URL');

    const totalPdfs = keptPdfs.length + validatedPdfItems.length;
    const totalUrls = keptUrls.length + validatedUrlItems.length;

    if (evCfg.evidenceType === 'PDF_UPLOAD') {
      if (validatedUrlItems.length > 0 || totalUrls > 0) {
        return abort(400, 'This task accepts a PDF upload only; external URLs are not permitted.');
      }
      if (validatedPdfItems.length !== 1) {
        return abort(400, 'Please upload exactly one valid PDF file for this task.');
      }
    } else if (evCfg.evidenceType === 'EXTERNAL_URL') {
      if (uploadedFiles.length > 0 || totalPdfs > 0) {
        return abort(400, 'This task requires an External URL only; file uploads are not permitted.');
      }
      if (validatedUrlItems.length !== 1) {
        return abort(400, 'Please submit exactly one valid external URL for this task.');
      }
    } else if (evCfg.evidenceType === 'PDF_OR_URL') {
      const total = totalPdfs + totalUrls;
      if (total === 0) {
        return abort(400, 'Please upload one PDF file OR submit one valid external URL.');
      }
      if (total !== 1 || totalPdfs > 1 || totalUrls > 1) {
        return abort(400, 'Submit either one PDF file OR one external URL for this task.');
      }
    } else if (evCfg.evidenceType === 'MULTIPLE') {
      const combined = [...keptItems, ...validatedPdfItems, ...validatedUrlItems];
      if (combined.length === 0) {
        return abort(400, 'Attach at least one PDF file or external URL as evidence.');
      }
      if (combined.length > 8) {
        return abort(400, 'A maximum of 8 evidence items can be attached to a single task.');
      }
    }

    const combinedEvidence: IPlacementEvidenceItem[] = [
      ...keptItems,
      ...validatedPdfItems,
      ...validatedUrlItems,
    ];

    const studentRemarks =
      typeof body.studentRemarks === 'string' ? body.studentRemarks.trim().slice(0, 500) : '';

    const studentDeptId = toId(student.departmentId || student.department);
    let deptName = String(student.departmentName || '');
    if (!deptName && studentDeptId) {
      const dept = (await Department.findById(studentDeptId).lean()) as any;
      deptName = String(dept?.name || '');
    }

    const actorName = user.fullName || user.username || '';

    const outcome = await withSerializedLock(`placement-completion:${key}`, async () => {
      const freshExisting = (await PlacementReadinessCompletion.findOne({
        studentTaskKey: key,
      }).lean()) as any;

      const statusBefore = resolveEffectiveVerificationStatus(freshExisting);
      if (statusBefore === 'VERIFIED') {
        return { lockedVerified: true as const };
      }

      const prevCount = Number(freshExisting?.submissionCount || 0);
      const nextCount = prevCount + 1;
      const action: 'SUBMITTED' | 'UPDATED' | 'RESUBMITTED' =
        statusBefore === 'REJECTED' ? 'RESUBMITTED' : prevCount > 0 ? 'UPDATED' : 'SUBMITTED';

      const prevHistory: IPlacementSubmissionHistoryEntry[] = Array.isArray(
        freshExisting?.submissionHistory
      )
        ? [...freshExisting.submissionHistory]
        : [];

      const historyEntry: IPlacementSubmissionHistoryEntry = {
        historyId: crypto.randomUUID(),
        version: nextCount,
        action,
        statusBefore,
        statusAfter: 'PENDING_VERIFICATION',
        actorId: user.id ? toLocalId(user.id) : '',
        actorName,
        actorRole: ROLES.STUDENT,
        remarks: studentRemarks,
        evidenceSnapshot: combinedEvidence,
        createdAt: now,
      };

      await PlacementReadinessCompletion.findOneAndUpdate(
        { studentTaskKey: key },
        {
          $set: {
            student: toLocalId(studentId),
            task: toLocalId(taskId),
            studentTaskKey: key,
            status: 'PENDING',
            verificationStatus: 'PENDING_VERIFICATION',
            submissionStatus: nextCount > 1 ? 'RESUBMITTED' : 'SUBMITTED',
            evidenceItems: combinedEvidence,
            submissionCount: nextCount,
            submittedAt: now,
            studentRemarks,
            completedAt: null,
            verifiedBy: null,
            verifiedByName: '',
            verifiedByRole: '',
            verifiedAt: null,
            rejectedBy: null,
            rejectedByName: '',
            rejectedByRole: '',
            rejectedAt: null,
            reviewerRemarks: '',
            submissionHistory: [...prevHistory, historyEntry],
            lastUpdatedAt: now,
            updatedBy: user.id ? toLocalId(user.id) : undefined,
            updatedByName: actorName,
            taskTitleSnapshot: String(taskDoc.title || ''),
            taskDescriptionSnapshot: String(taskDoc.description || ''),
            taskCategorySnapshot: String(taskDoc.category || ''),
            taskEvidenceTypeSnapshot: evCfg.evidenceType,
            taskRequiredSnapshot: taskDoc.isRequired !== false,
            academicYearAtUpdate: Number.isFinite(Number(student.year)) ? Number(student.year) : null,
            studentDepartmentIdSnapshot: studentDeptId,
            studentDepartmentNameSnapshot: deptName,
          },
        },
        { upsert: true, new: true }
      );

      return { lockedVerified: false as const, action, version: nextCount };
    });

    if (outcome.lockedVerified) {
      return abort(409, 'This task has already been verified and cannot be modified.');
    }

    // The PDF bytes remain in the placement evidence upload directory. Only the
    // storage reference and checksum are mirrored, keyed by storageKey so a
    // resubmission of the same file updates one Mongo row instead of inserting
    // a duplicate metadata record.
    for (const item of validatedPdfItems) {
      try {
        await syncUploadedFileMetadata({
          originalName: String(item.fileName || item.storedFileName || 'evidence.pdf'),
          storedName: String(item.storedFileName || item.fileName || 'evidence.pdf'),
          fileUrl: String(item.fileUrl || ''),
          mimeType: String(item.fileType || 'application/pdf'),
          size: Number(item.fileSize) || 0,
          checksum: item.contentHash,
          uploadedBy: user.id,
          ownerModel: 'MongoPlacementReadinessCompletion',
          metadata: {
            sourceModel: 'PlacementReadinessCompletion',
            studentId,
            taskId,
            itemId: item.itemId,
            submissionVersion: outcome.version,
          },
        });
      } catch (err: any) {
        console.error('placement evidence Mongo metadata projection failed:', err);
        if (isMongoPersistenceStrict()) throw err;
      }
    }

    logAudit({
      userId: user.id,
      action: `PLACEMENT_EVIDENCE_${outcome.action}`,
      entity: 'PlacementReadinessCompletion',
      entityId: key,
      details: {
        studentId,
        taskId,
        taskTitle: taskDoc.title,
        evidenceType: evCfg.evidenceType,
        itemCount: combinedEvidence.length,
        version: outcome.version,
        verificationStatus: 'PENDING_VERIFICATION',
      },
      req,
    });

    student.departmentName = deptName;
    const payload = await buildStudentDynamicTasksView(student);
    return sendSuccess(
      res,
      {
        ...payload,
        canUpdateCompletion: false,
        canSubmitEvidence: true,
      },
      outcome.action === 'RESUBMITTED'
        ? 'Evidence resubmitted for verification.'
        : outcome.action === 'UPDATED'
          ? 'Submitted evidence updated and queued for verification.'
          : 'Evidence submitted for verification.'
    );
  } catch (err: any) {
    cleanupUploadedTempFiles(uploadedFiles);
    console.error('submitStudentTaskEvidence error:', err);
    return sendError(res, 'Failed to submit task evidence.', 500);
  }
}

/* ==========================================================================
 * VERIFICATION WORKFLOW (ADMIN, PRINCIPAL, HOD)
 * ========================================================================== */

/* GET /api/placement-readiness/verification/submissions */
export async function listVerificationSubmissions(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);
  if (!isControlReadRole(user.role)) {
    return sendError(
      res,
      'Access denied: only Admin, Principal, or HOD may access Placement Readiness Verification.',
      403
    );
  }

  try {
    const authorizedDeptIds =
      user.role === ROLES.HOD ? await resolveAuthorizedDepartmentIds(user) : [];

    if (user.role === ROLES.HOD && authorizedDeptIds.length === 0) {
      return sendError(
        res,
        'Access denied: no authorized department is linked to your HOD account.',
        403
      );
    }

    const q = (req.query || {}) as Record<string, string>;

    let statusFilter = 'ALL';
    if (q.status && q.status.trim() !== '' && q.status.toUpperCase() !== 'ALL') {
      const parsed = normalisePlacementVerificationStatus(q.status);
      if (!parsed) {
        return sendError(res, 'Invalid verification status filter.', 400);
      }
      statusFilter = parsed;
    }

    let academicYearFilter: PlacementTaskAcademicYear | null = null;
    if (q.academicYear && q.academicYear.trim() !== '' && q.academicYear.toUpperCase() !== 'ALL') {
      const parsedYear = normalisePlacementTaskAcademicYear(q.academicYear);
      if (!parsedYear) return sendError(res, 'Invalid academicYear filter.', 400);
      academicYearFilter = parsedYear;
    }

    let departmentFilter: string | null = null;
    if (q.departmentId && q.departmentId.trim() !== '' && q.departmentId.toUpperCase() !== 'ALL') {
      const rawDept = q.departmentId.trim();
      if (!isValidId(rawDept)) return sendError(res, 'Invalid departmentId filter.', 400);
      if (user.role === ROLES.HOD && !authorizedDeptIds.includes(rawDept)) {
        return sendError(
          res,
          'Access denied: HODs cannot inspect verification submissions outside their authorized department.',
          403
        );
      }
      departmentFilter = rawDept;
    }

    let taskIdFilter: string | null = null;
    if (q.taskId && q.taskId.trim() !== '' && q.taskId.toUpperCase() !== 'ALL') {
      if (!isValidId(q.taskId.trim())) return sendError(res, 'Invalid taskId filter.', 400);
      taskIdFilter = q.taskId.trim();
    }

    const data = await buildVerificationSubmissionsData({
      role: user.role,
      authorizedDeptIds,
      statusFilter,
      departmentFilter,
      academicYearFilter,
      taskIdFilter,
      search: q.search || '',
      page: q.page ? Number(q.page) : 1,
      limit: q.limit ? Number(q.limit) : 25,
    });

    return sendSuccess(res, data);
  } catch (err: any) {
    console.error('listVerificationSubmissions error:', err);
    return sendError(res, 'Failed to load verification submissions.', 500);
  }
}

/* PATCH /api/placement-readiness/verification/submissions/:studentId/:taskId */
export async function reviewVerificationSubmission(req: AuthRequest, res: Response) {
  const user = requireControlWriteUser(
    req.user,
    res,
    'Access denied: only Admin, Director, or HOD may verify or reject placement evidence.'
  );
  if (!user) return;

  try {
    const studentIdParam = String((req.params as any)?.studentId || '').trim();
    const taskId = String((req.params as any)?.taskId || '').trim();
    if (!isValidId(studentIdParam)) return sendError(res, 'Invalid studentId.', 400);
    if (!isValidId(taskId)) return sendError(res, 'Invalid taskId.', 400);

    const body = (req.body || {}) as Record<string, any>;
    const rawDecision = String(body.decision ?? body.verificationStatus ?? '')
      .trim()
      .toUpperCase();

    let decision: 'APPROVE' | 'REJECT' | null = null;
    if (rawDecision === 'APPROVE' || rawDecision === 'APPROVED' || rawDecision === 'VERIFY' || rawDecision === 'VERIFIED') {
      decision = 'APPROVE';
    } else if (rawDecision === 'REJECT' || rawDecision === 'REJECTED') {
      decision = 'REJECT';
    }
    if (!decision) {
      return sendError(res, 'decision must be APPROVE (VERIFIED) or REJECT (REJECTED).', 400);
    }

    const remarks = String(body.remarks ?? body.reason ?? body.rejectionReason ?? '').trim();
    if (remarks.length > 500) {
      return sendError(res, 'Verification remarks must not exceed 500 characters.', 400);
    }
    if (decision === 'REJECT' && remarks.length < 3) {
      return sendError(
        res,
        'A rejection reason (at least 3 characters) is required when rejecting evidence.',
        400
      );
    }

    const student = (await Student.findById(studentIdParam).lean()) as any;
    if (!student) return sendError(res, 'Student record not found.', 404);

    if (student.user && toId(student.user) === toId(user.id)) {
      return sendError(res, 'Users cannot approve or verify their own submissions.', 403);
    }

    const studentDeptId = toId(student.departmentId || student.department);
    if (user.role === ROLES.HOD) {
      const authorizedDeptIds = await resolveAuthorizedDepartmentIds(user);
      if (!studentDeptId || !authorizedDeptIds.includes(studentDeptId)) {
        return sendError(
          res,
          'Access denied: HODs can only review submissions from their authorized department.',
          403
        );
      }
    }

    const key = `${toId(student._id)}::${taskId}`;
    const actorName = user.fullName || user.username || '';
    const now = new Date();

    const outcome = await withSerializedLock(`placement-completion:${key}`, async () => {
      const completion = (await PlacementReadinessCompletion.findOne({
        studentTaskKey: key,
      }).lean()) as any;

      if (!completion) {
        return { ok: false as const, status: 404, message: 'No evidence submission found for this task.' };
      }

      const currentStatus = resolveEffectiveVerificationStatus(completion);
      if (currentStatus === 'NOT_SUBMITTED' || !Array.isArray(completion.evidenceItems) || completion.evidenceItems.length === 0) {
        return {
          ok: false as const,
          status: 400,
          message: 'Cannot verify a task before the student submits required evidence.',
        };
      }
      if (currentStatus === 'VERIFIED') {
        return {
          ok: false as const,
          status: 409,
          message: 'This evidence submission has already been verified.',
        };
      }
      if (currentStatus === 'REJECTED') {
        return {
          ok: false as const,
          status: 409,
          message: 'This submission was already rejected and is awaiting student resubmission.',
        };
      }

      const nextVerStatus: PlacementVerificationStatus =
        decision === 'APPROVE' ? 'VERIFIED' : 'REJECTED';
      const prevHistory: IPlacementSubmissionHistoryEntry[] = Array.isArray(
        completion.submissionHistory
      )
        ? [...completion.submissionHistory]
        : [];
      const version = Number(completion.submissionCount || prevHistory.length || 1);

      const historyEntry: IPlacementSubmissionHistoryEntry = {
        historyId: crypto.randomUUID(),
        version,
        action: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        statusBefore: currentStatus,
        statusAfter: nextVerStatus,
        actorId: user.id ? toLocalId(user.id) : '',
        actorName,
        actorRole: user.role,
        remarks,
        evidenceSnapshot: completion.evidenceItems,
        createdAt: now,
      };

      const setFields: Record<string, any> = {
        verificationStatus: nextVerStatus,
        status: decision === 'APPROVE' ? 'COMPLETED' : 'PENDING',
        completedAt: decision === 'APPROVE' ? now : null,
        reviewerRemarks: remarks,
        submissionHistory: [...prevHistory, historyEntry],
        lastUpdatedAt: now,
        updatedBy: user.id ? toLocalId(user.id) : undefined,
        updatedByName: actorName,
      };

      if (decision === 'APPROVE') {
        setFields.verifiedBy = user.id ? toLocalId(user.id) : undefined;
        setFields.verifiedByName = actorName;
        setFields.verifiedByRole = user.role;
        setFields.verifiedAt = now;
        setFields.rejectedBy = null;
        setFields.rejectedByName = '';
        setFields.rejectedByRole = '';
        setFields.rejectedAt = null;
      } else {
        setFields.rejectedBy = user.id ? toLocalId(user.id) : undefined;
        setFields.rejectedByName = actorName;
        setFields.rejectedByRole = user.role;
        setFields.rejectedAt = now;
      }

      await PlacementReadinessCompletion.updateOne(
        { _id: completion._id },
        { $set: setFields }
      );

      return { ok: true as const, verificationStatus: nextVerStatus };
    });

    if (!outcome.ok) {
      return sendError(res, outcome.message, outcome.status);
    }

    logAudit({
      userId: user.id,
      action: decision === 'APPROVE' ? 'PLACEMENT_EVIDENCE_APPROVE' : 'PLACEMENT_EVIDENCE_REJECT',
      entity: 'PlacementReadinessCompletion',
      entityId: key,
      details: {
        studentId: toId(student._id),
        registerNumber: student.registerNumber,
        taskId,
        decision,
        verificationStatus: outcome.verificationStatus,
        remarks,
        reviewerRole: user.role,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        submissionKey: key,
        studentId: toId(student._id),
        taskId,
        verificationStatus: outcome.verificationStatus,
        verificationStatusLabel: PLACEMENT_VERIFICATION_STATUS_LABEL[outcome.verificationStatus],
        remarks,
        reviewedByName: actorName,
        reviewedByRole: user.role,
        reviewedAt: now.toISOString(),
      },
      decision === 'APPROVE'
        ? 'Placement readiness evidence approved and marked Verified.'
        : 'Placement readiness evidence rejected. The student can now resubmit.'
    );
  } catch (err: any) {
    console.error('reviewVerificationSubmission error:', err);
    return sendError(res, 'Failed to process verification decision.', 500);
  }
}

/* GET /api/placement-readiness/evidence/:studentId/:taskId/file/:itemId */
export async function streamEvidenceFile(req: AuthRequest, res: Response) {
  const user = req.user;
  if (!user) return sendError(res, 'Authentication required.', 401);

  try {
    const studentParam = String((req.params as any)?.studentId || '').trim();
    const taskId = String((req.params as any)?.taskId || '').trim();
    const itemId = String((req.params as any)?.itemId || '').trim();

    if (!studentParam || !isValidId(taskId) || !itemId) {
      return sendError(res, 'Invalid evidence file reference.', 400);
    }

    const resolved = await resolveStudentForTasks(user, studentParam);
    if (!resolved.student) {
      return sendError(res, resolved.message, resolved.status);
    }

    const studentId = toId(resolved.student._id);
    const key = `${studentId}::${taskId}`;
    const completion = (await PlacementReadinessCompletion.findOne({
      studentTaskKey: key,
    }).lean()) as any;

    if (!completion) {
      return sendError(res, 'Submission record not found.', 404);
    }

    const activeItems: IPlacementEvidenceItem[] = Array.isArray(completion.evidenceItems)
      ? completion.evidenceItems
      : [];
    const historyItems: IPlacementEvidenceItem[] = Array.isArray(completion.submissionHistory)
      ? completion.submissionHistory.flatMap((h: IPlacementSubmissionHistoryEntry) =>
          Array.isArray(h.evidenceSnapshot) ? h.evidenceSnapshot : []
        )
      : [];

    const match = [...activeItems, ...historyItems].find(
      (it) => String(it?.itemId || '') === itemId && it.kind === 'PDF'
    );
    if (!match || !match.fileUrl) {
      return sendError(res, 'Submitted PDF evidence file not found.', 404);
    }

    const located = locateStoredUpload(match.fileUrl, {
      fileName: match.fileName,
      fileSize: match.fileSize,
      fileType: match.fileType || 'application/pdf',
    });

    if (!located?.path) {
      return sendError(res, 'Stored PDF file is unavailable on the server.', 404);
    }

    const wantsDownload = req.query.download === '1' || req.query.download === 'true';
    const safeName = path.basename(match.fileName || 'evidence.pdf').replace(/["\r\n]/g, '_');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${wantsDownload ? 'attachment' : 'inline'}; filename="${safeName}"`
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(located.path);
  } catch (err: any) {
    console.error('streamEvidenceFile error:', err);
    return sendError(res, 'Failed to stream evidence file.', 500);
  }
}
