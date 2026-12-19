import {
  Department,
  Placement,
  PlacementReadinessCompletion,
  PlacementReadinessTask,
  Student,
  SystemSetting,
} from '../../models/index.js';
import {
  DEFAULT_PLACEMENT_READINESS_TASKS,
  PLACEMENT_TASK_ACADEMIC_YEARS,
  PLACEMENT_TASK_YEAR_LABEL,
  academicYearToTargetYears,
  normalisePlacementTaskTitle,
  resolveTaskEvidenceConfig,
  type IPlacementReadinessTask,
  type PlacementTaskAcademicYear,
} from '../../models/PlacementReadinessTask.model.js';
import {
  PLACEMENT_VERIFICATION_STATUS_LABEL,
  resolveEffectiveVerificationStatus,
  type IPlacementEvidenceItem,
  type IPlacementSubmissionHistoryEntry,
  type PlacementVerificationStatus,
} from '../../models/PlacementReadinessCompletion.model.js';
import { ROLES } from '../../config/constants.js';
import { isFinalYearStudent, FINAL_YEAR } from '../../utils/placement.util.js';
import { toLocalId } from '../../services/localId.js';

export const PLACEMENT_TASKS_SEEDED_KEY = 'placement_readiness_tasks_seeded';

/**
 * In-process keyed serializer so concurrent reads/writes against the same
 * control scope or `(student, task)` completion key never interleave.
 */
const mutexQueues = new Map<string, Promise<unknown>>();

export async function withSerializedLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = mutexQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  mutexQueues.set(key, previous.then(() => current, () => current));
  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (mutexQueues.get(key) === current) {
      mutexQueues.delete(key);
    }
  }
}

export const toId = (value: unknown): string => {
  if (!value) return '';
  if (typeof value === 'object' && value !== null && '_id' in (value as Record<string, unknown>)) {
    return String((value as Record<string, unknown>)._id || '');
  }
  return String(value);
};

/**
 * Seeds the 20 standard placement readiness tasks once if the catalogue has not
 * yet been initialized. Respects intentional admin deletions on subsequent boots.
 */
export async function ensureDefaultPlacementReadinessTasks(): Promise<number> {
  return withSerializedLock('placement-readiness-control:seed', async () => {
    const existingCount = await PlacementReadinessTask.countDocuments();
    if (existingCount > 0) {
      const marker = await SystemSetting.findOne({ key: PLACEMENT_TASKS_SEEDED_KEY }).lean();
      if (!marker) {
        await SystemSetting.create({
          key: PLACEMENT_TASKS_SEEDED_KEY,
          value: 'true',
          description: 'Marks whether default Placement Readiness tasks were initialized',
        });
      }
      return 0;
    }

    const marker = await SystemSetting.findOne({ key: PLACEMENT_TASKS_SEEDED_KEY }).lean();
    if (marker && String((marker as any).value).toLowerCase() === 'true') {
      return 0;
    }

    let inserted = 0;
    for (const seed of DEFAULT_PLACEMENT_READINESS_TASKS) {
      await PlacementReadinessTask.create({
        title: seed.title,
        normalizedTitle: normalisePlacementTaskTitle(seed.title),
        description: seed.description,
        academicYear: seed.academicYear,
        targetYears: academicYearToTargetYears(seed.academicYear),
        departmentScope: 'ALL',
        departmentCode: 'ALL',
        departmentName: 'All Departments',
        category: seed.category,
        evidenceType: seed.evidenceType,
        urlValidationRule: seed.urlValidationRule || 'ANY_URL',
        evidenceInstructions: seed.evidenceInstructions || '',
        isRequired: seed.isRequired,
        isActive: seed.isActive,
        displayOrder: seed.displayOrder,
        isArchived: false,
        isSystemDefault: true,
        createdByName: 'Institutional Default',
        updatedByName: 'Institutional Default',
      } as Partial<IPlacementReadinessTask>);
      inserted++;
    }

    await SystemSetting.findOneAndUpdate(
      { key: PLACEMENT_TASKS_SEEDED_KEY },
      {
        $set: {
          key: PLACEMENT_TASKS_SEEDED_KEY,
          value: 'true',
          description: 'Marks whether default Placement Readiness tasks were initialized',
        },
      },
      { upsert: true, new: true }
    );

    return inserted;
  });
}

export function resolveTaskTargetYears(task: any): number[] {
  if (Array.isArray(task?.targetYears) && task.targetYears.length > 0) {
    return task.targetYears
      .map((y: unknown) => Number(y))
      .filter((y: number) => Number.isInteger(y) && y >= 1 && y <= 4);
  }
  const academicYear = String(task?.academicYear || 'ALL_YEARS') as PlacementTaskAcademicYear;
  return academicYearToTargetYears(academicYear);
}

/** True when a non-archived active task applies to a given student's year and department. */
export function isTaskApplicableToStudent(task: any, student: any): boolean {
  if (!task || task.isArchived === true || task.isActive === false) return false;

  const studentDeptId = toId(student?.departmentId || student?.department);
  if (task.departmentScope === 'DEPARTMENT') {
    const taskDeptId = toId(task.department);
    if (!studentDeptId || !taskDeptId || studentDeptId !== taskDeptId) {
      return false;
    }
  }

  const studentYear = Number.isFinite(Number(student?.year)) ? Number(student.year) : null;
  const targetYears = resolveTaskTargetYears(task);

  if (studentYear === null) {
    // Only institution-wide All-Years tasks apply when a student's year is not yet recorded.
    return String(task.academicYear) === 'ALL_YEARS' || targetYears.length >= 4;
  }

  return targetYears.includes(studentYear);
}

export function canUserManageTask(
  role: string,
  authorizedDeptIds: string[],
  task: any
): boolean {
  if (role === ROLES.ADMIN || role === ROLES.PRINCIPAL || role === ROLES.DIRECTOR) return true;
  if (role !== ROLES.HOD) return false;
  if (!task || task.departmentScope !== 'DEPARTMENT') return false;
  const taskDeptId = toId(task.department);
  return Boolean(taskDeptId && authorizedDeptIds.includes(taskDeptId));
}

export function studentYearLabelFor(year: number | null): string {
  if (year === 1) return 'First Year';
  if (year === 2) return 'Second Year';
  if (year === 3) return 'Third Year';
  if (year === 4) return 'Final Year';
  return 'Not recorded';
}

export function serializeEvidenceItemForApi(
  item: IPlacementEvidenceItem,
  studentId: string,
  taskId: string
) {
  const base = {
    itemId: String(item.itemId || ''),
    kind: item.kind === 'PDF' ? ('PDF' as const) : ('URL' as const),
    label: String(item.label || ''),
    submittedAt: item.submittedAt ? new Date(item.submittedAt).toISOString() : null,
  };
  if (item.kind === 'PDF') {
    const fileId = encodeURIComponent(String(item.itemId || ''));
    return {
      ...base,
      fileName: String(item.fileName || 'evidence.pdf'),
      fileType: String(item.fileType || 'application/pdf'),
      fileSize: Number(item.fileSize || 0),
      viewUrl: `/api/placement-readiness/evidence/${encodeURIComponent(studentId)}/${encodeURIComponent(taskId)}/file/${fileId}`,
      downloadUrl: `/api/placement-readiness/evidence/${encodeURIComponent(studentId)}/${encodeURIComponent(taskId)}/file/${fileId}?download=1`,
    };
  }
  return {
    ...base,
    url: String(item.url || ''),
    domain: String(item.domain || ''),
  };
}

export function serializeSubmissionHistoryForApi(
  history: unknown,
  studentId: string,
  taskId: string
) {
  if (!Array.isArray(history)) return [];
  return history.map((entry: IPlacementSubmissionHistoryEntry) => ({
    historyId: String(entry.historyId || ''),
    version: Number(entry.version || 1),
    action: entry.action || 'SUBMITTED',
    statusBefore: entry.statusBefore || 'NOT_SUBMITTED',
    statusBeforeLabel:
      PLACEMENT_VERIFICATION_STATUS_LABEL[entry.statusBefore as PlacementVerificationStatus] ||
      String(entry.statusBefore || 'Not Submitted'),
    statusAfter: entry.statusAfter || 'PENDING_VERIFICATION',
    statusAfterLabel:
      PLACEMENT_VERIFICATION_STATUS_LABEL[entry.statusAfter as PlacementVerificationStatus] ||
      String(entry.statusAfter || 'Pending Verification'),
    actorName: String(entry.actorName || ''),
    actorRole: String(entry.actorRole || ''),
    remarks: String(entry.remarks || ''),
    evidenceSnapshot: Array.isArray(entry.evidenceSnapshot)
      ? entry.evidenceSnapshot.map((it) => serializeEvidenceItemForApi(it, studentId, taskId))
      : [],
    createdAt: entry.createdAt ? new Date(entry.createdAt).toISOString() : null,
  }));
}

export interface TaskControlStats {
  applicableStudents: number;
  completedCount: number;
  pendingCount: number;
  pendingVerificationCount: number;
  rejectedCount: number;
  notSubmittedCount: number;
}

export function serializeControlTask(
  task: any,
  canManage: boolean,
  stats?: TaskControlStats
) {
  const academicYear = (task.academicYear || 'ALL_YEARS') as PlacementTaskAcademicYear;
  const evCfg = resolveTaskEvidenceConfig(task);
  return {
    id: toId(task._id),
    title: String(task.title || ''),
    description: String(task.description || ''),
    academicYear,
    academicYearLabel: PLACEMENT_TASK_YEAR_LABEL[academicYear] || academicYear,
    targetYears: resolveTaskTargetYears(task),
    departmentScope: task.departmentScope === 'DEPARTMENT' ? 'DEPARTMENT' : 'ALL',
    departmentId: task.departmentScope === 'DEPARTMENT' ? toId(task.department) : null,
    departmentCode: task.departmentScope === 'DEPARTMENT' ? String(task.departmentCode || '') : 'ALL',
    departmentName:
      task.departmentScope === 'DEPARTMENT'
        ? String(task.departmentName || 'Department')
        : 'All Departments',
    category: String(task.category || 'General'),
    evidenceType: evCfg.evidenceType,
    evidenceTypeLabel: evCfg.evidenceTypeLabel,
    urlValidationRule: evCfg.urlValidationRule,
    urlValidationRuleLabel: evCfg.urlValidationRuleLabel,
    evidenceInstructions: evCfg.evidenceInstructions,
    isRequired: task.isRequired !== false,
    isActive: task.isActive !== false,
    displayOrder: Number(task.displayOrder || 1),
    isArchived: task.isArchived === true,
    archivedAt: task.archivedAt ? new Date(task.archivedAt).toISOString() : null,
    isSystemDefault: Boolean(task.isSystemDefault),
    canManage,
    completionStats: stats || {
      applicableStudents: 0,
      completedCount: 0,
      pendingCount: 0,
      pendingVerificationCount: 0,
      rejectedCount: 0,
      notSubmittedCount: 0,
    },
    createdByName: String(task.createdByName || ''),
    updatedByName: String(task.updatedByName || ''),
    createdAt: task.createdAt ? new Date(task.createdAt).toISOString() : null,
    updatedAt: task.updatedAt ? new Date(task.updatedAt).toISOString() : null,
  };
}

/**
 * Checks whether a non-archived task with an identical normalized title
 * overlaps the target department scope and academic years.
 */
export async function hasOverlappingDuplicateTask(params: {
  title: string;
  departmentScope: 'ALL' | 'DEPARTMENT';
  departmentId: string | null;
  targetYears: number[];
  excludeTaskId?: string;
}): Promise<boolean> {
  const norm = normalisePlacementTaskTitle(params.title);
  if (!norm) return false;

  const candidates = (await PlacementReadinessTask.find({
    normalizedTitle: norm,
    isArchived: { $ne: true },
  }).lean()) as any[];

  for (const row of candidates) {
    if (params.excludeTaskId && toId(row._id) === params.excludeTaskId) continue;

    const rowDeptScope = row.departmentScope === 'DEPARTMENT' ? 'DEPARTMENT' : 'ALL';
    const rowDeptId = rowDeptScope === 'DEPARTMENT' ? toId(row.department) : null;

    const deptOverlaps =
      params.departmentScope === 'ALL'
        ? rowDeptScope === 'ALL'
        : rowDeptScope === 'ALL' || rowDeptId === params.departmentId;

    if (!deptOverlaps) continue;

    const existingYears = new Set(resolveTaskTargetYears(row));
    const yearsOverlap = params.targetYears.some((y) => existingYears.has(y));
    if (yearsOverlap) return true;
  }

  return false;
}

export interface ControlSummaryPayload {
  totalTasks: number;
  activeTasks: number;
  inactiveTasks: number;
  archivedTasks: number;
  requiredTasks: number;
  optionalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  pendingVerificationSubmissions: number;
  verifiedSubmissions: number;
  rejectedSubmissions: number;
  scopedStudents: number;
}

export async function buildControlDashboardData(options: {
  role: string;
  authorizedDeptIds: string[];
  academicYearFilter?: PlacementTaskAcademicYear | null;
  departmentFilter?: string | null;
  categoryFilter?: string;
  statusFilter?: string;
  search?: string;
  includeArchived?: boolean;
}) {
  await ensureDefaultPlacementReadinessTasks();

  const [allTasksRaw, departmentsRaw, studentsRaw, completionsRaw] = await Promise.all([
    PlacementReadinessTask.find({}).sort({ displayOrder: 1, createdAt: 1 }).lean() as unknown as Promise<any[]>,
    Department.find({}).lean() as unknown as Promise<any[]>,
    Student.find({ isActive: true })
      .select('_id department departmentId year isActive')
      .lean() as unknown as Promise<any[]>,
    PlacementReadinessCompletion.find({}).lean() as unknown as Promise<any[]>,
  ]);

  const deptById = new Map<string, any>(departmentsRaw.map((d) => [toId(d._id), d]));

  // Scope tasks visible in Control view: Admin/Principal see all; HOD sees own authorized dept tasks + global ALL tasks.
  const scopedTasks = allTasksRaw.filter((t) => {
    if (options.role === ROLES.ADMIN || options.role === ROLES.PRINCIPAL || options.role === ROLES.DIRECTOR) return true;
    if (t.departmentScope !== 'DEPARTMENT') return true;
    return options.authorizedDeptIds.includes(toId(t.department));
  });

  // Scope students used for completion aggregates: Admin/Principal institution-wide; HOD own authorized dept(s).
  const scopedStudents = studentsRaw.filter((s) => {
    if (options.role === ROLES.ADMIN || options.role === ROLES.PRINCIPAL || options.role === ROLES.DIRECTOR) return true;
    const sDept = toId(s.departmentId || s.department);
    return Boolean(sDept && options.authorizedDeptIds.includes(sDept));
  });
  const scopedStudentIds = new Set(scopedStudents.map((s) => toId(s._id)));

  // Map `<studentId>::<taskId>` -> effective verification status. ONLY `VERIFIED` counts as completed.
  const verifiedKeys = new Set<string>();
  const pendingVerificationKeys = new Set<string>();
  const rejectedKeys = new Set<string>();
  const verifiedCountByTask = new Map<string, number>();

  for (const c of completionsRaw) {
    const sid = toId(c.student);
    if (!scopedStudentIds.has(sid)) continue;
    const tid = toId(c.task);
    const pairKey = `${sid}::${tid}`;
    const eff = resolveEffectiveVerificationStatus(c);
    if (eff === 'VERIFIED') {
      verifiedKeys.add(pairKey);
      verifiedCountByTask.set(tid, (verifiedCountByTask.get(tid) || 0) + 1);
    } else if (eff === 'PENDING_VERIFICATION') {
      pendingVerificationKeys.add(pairKey);
    } else if (eff === 'REJECTED') {
      rejectedKeys.add(pairKey);
    }
  }

  const nonArchived = scopedTasks.filter((t) => t.isArchived !== true);
  const archivedTasks = scopedTasks.filter((t) => t.isArchived === true);

  let totalCompletedSlots = 0;
  let totalPendingSlots = 0;
  let totalPendingVerificationSlots = 0;
  let totalRejectedSlots = 0;
  const perTaskStats = new Map<string, TaskControlStats>();

  for (const t of scopedTasks) {
    const tid = toId(t._id);
    if (t.isArchived === true) {
      const historicalVerified = verifiedCountByTask.get(tid) || 0;
      perTaskStats.set(tid, {
        applicableStudents: 0,
        completedCount: historicalVerified,
        pendingCount: 0,
        pendingVerificationCount: 0,
        rejectedCount: 0,
        notSubmittedCount: 0,
      });
      continue;
    }

    let applicable = 0;
    let verified = 0;
    let pendingVerify = 0;
    let rejected = 0;
    for (const s of scopedStudents) {
      if (t.isActive !== false && isTaskApplicableToStudent(t, s)) {
        applicable++;
        const k = `${toId(s._id)}::${tid}`;
        if (verifiedKeys.has(k)) {
          verified++;
        } else if (pendingVerificationKeys.has(k)) {
          pendingVerify++;
        } else if (rejectedKeys.has(k)) {
          rejected++;
        }
      }
    }
    const pending = Math.max(0, applicable - verified);
    const notSubmitted = Math.max(0, applicable - verified - pendingVerify - rejected);
    perTaskStats.set(tid, {
      applicableStudents: applicable,
      completedCount: verified,
      pendingCount: pending,
      pendingVerificationCount: pendingVerify,
      rejectedCount: rejected,
      notSubmittedCount: notSubmitted,
    });
    if (t.isActive !== false) {
      totalCompletedSlots += verified;
      totalPendingSlots += pending;
      totalPendingVerificationSlots += pendingVerify;
      totalRejectedSlots += rejected;
    }
  }

  // Apply table filters cleanly without distorting the KPI summary counts.
  const searchNorm = (options.search || '').trim().toLowerCase();
  const statusUpper = (options.statusFilter || 'ALL').trim().toUpperCase();
  const categoryNorm = (options.categoryFilter || '').trim().toLowerCase();

  const filtered = scopedTasks.filter((t) => {
    const isArchived = t.isArchived === true;
    if (statusUpper === 'ARCHIVED') {
      if (!isArchived) return false;
    } else if (!options.includeArchived && isArchived) {
      return false;
    }

    if (statusUpper === 'ACTIVE' && (isArchived || t.isActive === false)) return false;
    if (statusUpper === 'INACTIVE' && (isArchived || t.isActive !== false)) return false;

    if (options.academicYearFilter && options.academicYearFilter !== 'ALL_YEARS') {
      const wantYears = academicYearToTargetYears(options.academicYearFilter);
      const taskYears = resolveTaskTargetYears(t);
      if (!wantYears.some((y) => taskYears.includes(y))) return false;
    }

    if (options.departmentFilter) {
      if (options.departmentFilter === 'ALL') {
        if (t.departmentScope !== 'ALL') return false;
      } else {
        const matchExact =
          t.departmentScope === 'DEPARTMENT' && toId(t.department) === options.departmentFilter;
        const includeAllScoped = t.departmentScope === 'ALL' && options.role === ROLES.HOD;
        if (!matchExact && !includeAllScoped) return false;
      }
    }

    if (categoryNorm && categoryNorm !== 'all' && String(t.category || '').toLowerCase() !== categoryNorm) {
      return false;
    }

    if (searchNorm) {
      const hay = `${t.title || ''} ${t.description || ''} ${t.category || ''} ${t.departmentCode || ''} ${t.departmentName || ''}`.toLowerCase();
      if (!hay.includes(searchNorm)) return false;
    }

    return true;
  });

  // Sort predictably by displayOrder ascending, then creation timestamp.
  filtered.sort((a, b) => {
    const orderDiff = Number(a.displayOrder || 0) - Number(b.displayOrder || 0);
    if (orderDiff !== 0) return orderDiff;
    return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
  });

  // Backfill latest dept name if needed
  const serializedTasks = filtered.map((t) => {
    const tid = toId(t._id);
    if (t.departmentScope === 'DEPARTMENT' && (!t.departmentName || !t.departmentCode)) {
      const d = deptById.get(toId(t.department));
      if (d) {
        t.departmentName = d.name;
        t.departmentCode = d.code;
      }
    }
    return serializeControlTask(
      t,
      canUserManageTask(options.role, options.authorizedDeptIds, t),
      perTaskStats.get(tid)
    );
  });

  const activeTasksList = nonArchived.filter((t) => t.isActive !== false);
  const inactiveTasksList = nonArchived.filter((t) => t.isActive === false);

  const summary: ControlSummaryPayload = {
    totalTasks: nonArchived.length,
    activeTasks: activeTasksList.length,
    inactiveTasks: inactiveTasksList.length,
    archivedTasks: archivedTasks.length,
    requiredTasks: nonArchived.filter((t) => t.isRequired !== false).length,
    optionalTasks: nonArchived.filter((t) => t.isRequired === false).length,
    completedTasks: totalCompletedSlots,
    pendingTasks: totalPendingSlots,
    pendingVerificationSubmissions: totalPendingVerificationSlots,
    verifiedSubmissions: totalCompletedSlots,
    rejectedSubmissions: totalRejectedSlots,
    scopedStudents: scopedStudents.length,
  };

  const categoriesSet = new Set<string>();
  for (const t of nonArchived) {
    if (t.category) categoriesSet.add(String(t.category));
  }

  return {
    summary,
    tasks: serializedTasks,
    categories: Array.from(categoriesSet).sort(),
  };
}

function buildSubmissionStatusLabel(
  completion: any,
  effStatus: PlacementVerificationStatus
): {
  submissionStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'RESUBMITTED';
  submissionStatusLabel: string;
} {
  const count = Number(completion?.submissionCount || 0);
  if (count > 1 || completion?.submissionStatus === 'RESUBMITTED') {
    return {
      submissionStatus: 'RESUBMITTED',
      submissionStatusLabel: count > 1 ? `Resubmitted (v${count})` : 'Resubmitted',
    };
  }
  const hasEvidence = Array.isArray(completion?.evidenceItems) && completion.evidenceItems.length > 0;
  if (count === 1 || completion?.submissionStatus === 'SUBMITTED' || hasEvidence) {
    return { submissionStatus: 'SUBMITTED', submissionStatusLabel: 'Submitted' };
  }
  if (effStatus === 'VERIFIED') {
    return { submissionStatus: 'SUBMITTED', submissionStatusLabel: 'Legacy Verified' };
  }
  return { submissionStatus: 'NOT_SUBMITTED', submissionStatusLabel: 'Not Submitted' };
}

export async function buildStudentDynamicTasksView(student: any) {
  await ensureDefaultPlacementReadinessTasks();

  const studentId = toId(student._id);
  const studentYear = Number.isFinite(Number(student.year)) ? Number(student.year) : null;
  const studentDeptId = toId(student.departmentId || student.department);

  const [allTasksRaw, completionsRaw, placementDoc] = await Promise.all([
    PlacementReadinessTask.find({}).sort({ displayOrder: 1, createdAt: 1 }).lean() as unknown as Promise<any[]>,
    PlacementReadinessCompletion.find({ student: toLocalId(studentId) }).lean() as unknown as Promise<any[]>,
    isFinalYearStudent(student)
      ? (Placement.findOne({ student: toLocalId(studentId) }).lean() as unknown as Promise<any>)
      : Promise.resolve(null),
  ]);

  const completionByTaskId = new Map<string, any>(
    completionsRaw.map((c) => [toId(c.task), c])
  );

  const applicableActiveTasks = allTasksRaw
    .filter((t) => isTaskApplicableToStudent(t, student))
    .sort((a, b) => {
      const d = Number(a.displayOrder || 0) - Number(b.displayOrder || 0);
      if (d !== 0) return d;
      return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
    });

  const applicableTaskIdSet = new Set(applicableActiveTasks.map((t) => toId(t._id)));

  const tasks = applicableActiveTasks.map((t) => {
    const tid = toId(t._id);
    const completion = completionByTaskId.get(tid);
    const evCfg = resolveTaskEvidenceConfig(t);
    const verificationStatus = resolveEffectiveVerificationStatus(completion);
    const status = verificationStatus === 'VERIFIED' ? 'COMPLETED' : 'PENDING';
    const { submissionStatus, submissionStatusLabel } = buildSubmissionStatusLabel(
      completion,
      verificationStatus
    );

    const rawItems: IPlacementEvidenceItem[] = Array.isArray(completion?.evidenceItems)
      ? completion.evidenceItems
      : [];

    return {
      taskId: tid,
      title: String(t.title || ''),
      description: String(t.description || ''),
      category: String(t.category || 'General'),
      academicYear: t.academicYear || 'ALL_YEARS',
      academicYearLabel:
        PLACEMENT_TASK_YEAR_LABEL[(t.academicYear || 'ALL_YEARS') as PlacementTaskAcademicYear] ||
        'All Years',
      targetYears: resolveTaskTargetYears(t),
      departmentScope: t.departmentScope === 'DEPARTMENT' ? 'DEPARTMENT' : 'ALL',
      departmentName:
        t.departmentScope === 'DEPARTMENT'
          ? String(t.departmentName || 'Department')
          : 'All Departments',
      evidenceType: evCfg.evidenceType,
      evidenceTypeLabel: evCfg.evidenceTypeLabel,
      urlValidationRule: evCfg.urlValidationRule,
      urlValidationRuleLabel: evCfg.urlValidationRuleLabel,
      evidenceInstructions: evCfg.evidenceInstructions,
      isRequired: t.isRequired !== false,
      displayOrder: Number(t.displayOrder || 1),
      status,
      verificationStatus,
      verificationStatusLabel: PLACEMENT_VERIFICATION_STATUS_LABEL[verificationStatus],
      submissionStatus,
      submissionStatusLabel,
      submissionCount: Number(completion?.submissionCount || 0),
      submittedAt: completion?.submittedAt ? new Date(completion.submittedAt).toISOString() : null,
      completedAt:
        verificationStatus === 'VERIFIED' && (completion?.completedAt || completion?.verifiedAt)
          ? new Date(completion.verifiedAt || completion.completedAt).toISOString()
          : null,
      verifiedAt: completion?.verifiedAt ? new Date(completion.verifiedAt).toISOString() : null,
      verifiedByName: completion?.verifiedByName ? String(completion.verifiedByName) : null,
      verifiedByRole: completion?.verifiedByRole ? String(completion.verifiedByRole) : null,
      rejectedAt: completion?.rejectedAt ? new Date(completion.rejectedAt).toISOString() : null,
      rejectedByName: completion?.rejectedByName ? String(completion.rejectedByName) : null,
      reviewerRemarks: completion?.reviewerRemarks ? String(completion.reviewerRemarks) : '',
      studentRemarks: completion?.studentRemarks ? String(completion.studentRemarks) : '',
      evidenceItems: rawItems.map((it) => serializeEvidenceItemForApi(it, studentId, tid)),
      submissionHistory: serializeSubmissionHistoryForApi(
        completion?.submissionHistory,
        studentId,
        tid
      ),
      canSubmitEvidence: verificationStatus !== 'VERIFIED',
      lastUpdatedAt: completion?.lastUpdatedAt ? new Date(completion.lastUpdatedAt).toISOString() : null,
      updatedByName: completion?.updatedByName ? String(completion.updatedByName) : null,
    };
  });

  // Preserve historical submission & verification rows for archived or out-of-scope tasks.
  const taskById = new Map<string, any>(allTasksRaw.map((t) => [toId(t._id), t]));
  const historicalCompletions = completionsRaw
    .filter((c) => {
      if (applicableTaskIdSet.has(toId(c.task))) return false;
      const eff = resolveEffectiveVerificationStatus(c);
      return eff !== 'NOT_SUBMITTED' || Number(c.submissionCount || 0) > 0;
    })
    .map((c) => {
      const tid = toId(c.task);
      const taskDoc = taskById.get(tid);
      const eff = resolveEffectiveVerificationStatus(c);
      const rawItems: IPlacementEvidenceItem[] = Array.isArray(c.evidenceItems) ? c.evidenceItems : [];
      return {
        taskId: tid,
        title: String(c.taskTitleSnapshot || taskDoc?.title || 'Archived Task'),
        description: String(c.taskDescriptionSnapshot || taskDoc?.description || ''),
        category: String(c.taskCategorySnapshot || taskDoc?.category || 'General'),
        evidenceType: String(
          c.taskEvidenceTypeSnapshot ||
            (taskDoc ? resolveTaskEvidenceConfig(taskDoc).evidenceType : 'PDF_OR_URL')
        ),
        status: eff === 'VERIFIED' ? 'COMPLETED' : 'PENDING',
        verificationStatus: eff,
        verificationStatusLabel: PLACEMENT_VERIFICATION_STATUS_LABEL[eff],
        isArchived: taskDoc ? taskDoc.isArchived === true : true,
        submittedAt: c.submittedAt ? new Date(c.submittedAt).toISOString() : null,
        completedAt: c.completedAt ? new Date(c.completedAt).toISOString() : null,
        verifiedAt: c.verifiedAt ? new Date(c.verifiedAt).toISOString() : null,
        verifiedByName: c.verifiedByName ? String(c.verifiedByName) : null,
        reviewerRemarks: c.reviewerRemarks ? String(c.reviewerRemarks) : '',
        evidenceItems: rawItems.map((it) => serializeEvidenceItemForApi(it, studentId, tid)),
        submissionHistory: serializeSubmissionHistoryForApi(c.submissionHistory, studentId, tid),
        lastUpdatedAt: c.lastUpdatedAt ? new Date(c.lastUpdatedAt).toISOString() : null,
        academicYearAtUpdate: c.academicYearAtUpdate ?? null,
      };
    });

  const totalTasks = tasks.length;
  const verifiedTasks = tasks.filter((t) => t.verificationStatus === 'VERIFIED').length;
  const pendingVerificationTasks = tasks.filter(
    (t) => t.verificationStatus === 'PENDING_VERIFICATION'
  ).length;
  const rejectedTasks = tasks.filter((t) => t.verificationStatus === 'REJECTED').length;
  const notSubmittedTasks = tasks.filter((t) => t.verificationStatus === 'NOT_SUBMITTED').length;
  const pendingTasks = totalTasks - verifiedTasks;
  const requiredTotal = tasks.filter((t) => t.isRequired).length;
  const requiredCompleted = tasks.filter(
    (t) => t.isRequired && t.verificationStatus === 'VERIFIED'
  ).length;
  const progressPercent = totalTasks > 0 ? Math.round((verifiedTasks / totalTasks) * 100) : 0;

  const deptObj: any = student.department || {};
  return {
    student: {
      id: studentId,
      fullName: String(student.fullName || ''),
      registerNumber: String(student.registerNumber || ''),
      year: studentYear,
      yearLabel: studentYearLabelFor(studentYear),
      section: String(student.section || ''),
      departmentId: studentDeptId || null,
      departmentName: String(deptObj.name || student.departmentName || ''),
      isFinalYear: isFinalYearStudent(student),
      finalYearRule: FINAL_YEAR,
    },
    progress: {
      totalTasks,
      completedTasks: verifiedTasks,
      verifiedTasks,
      pendingTasks,
      pendingVerificationTasks,
      rejectedTasks,
      notSubmittedTasks,
      requiredTotal,
      requiredCompleted,
      progressPercent,
    },
    tasks,
    historicalCompletions,
    finalYearPlacementSummary: placementDoc
      ? {
          overallStatus: placementDoc.overallStatus || 'NOT_STARTED',
          placed: Boolean(placementDoc.placed),
          placedCompanyName: String(placementDoc.placedCompanyName || placementDoc.companyName || ''),
          trainingStatus: placementDoc.trainingStatus || 'NOT_STARTED',
          interviewStatus: placementDoc.interviewStatus || 'NOT_SCHEDULED',
        }
      : null,
    generatedAt: new Date().toISOString(),
  };
}

export async function buildVerificationSubmissionsData(options: {
  role: string;
  authorizedDeptIds: string[];
  statusFilter?: string;
  departmentFilter?: string | null;
  academicYearFilter?: PlacementTaskAcademicYear | null;
  taskIdFilter?: string | null;
  search?: string;
  page?: number;
  limit?: number;
}) {
  await ensureDefaultPlacementReadinessTasks();

  const [completionsRaw, tasksRaw, studentsRaw, departmentsRaw] = await Promise.all([
    PlacementReadinessCompletion.find({}).lean() as unknown as Promise<any[]>,
    PlacementReadinessTask.find({}).sort({ displayOrder: 1 }).lean() as unknown as Promise<any[]>,
    Student.find({ isActive: true })
      .select('_id fullName registerNumber department departmentId departmentCode departmentName year section')
      .lean() as unknown as Promise<any[]>,
    Department.find({}).sort({ name: 1 }).lean() as unknown as Promise<any[]>,
  ]);

  const deptById = new Map<string, any>(departmentsRaw.map((d) => [toId(d._id), d]));
  const taskById = new Map<string, any>(tasksRaw.map((t) => [toId(t._id), t]));
  const studentById = new Map<string, any>(studentsRaw.map((s) => [toId(s._id), s]));

  // Scope submissions to authorized departments for HOD; Admin/Principal inspect institution-wide.
  const scopedRows: Array<{
    completion: any;
    student: any;
    deptDoc: any;
    deptId: string;
    task: any;
    effStatus: PlacementVerificationStatus;
  }> = [];

  for (const c of completionsRaw) {
    const sid = toId(c.student);
    const tid = toId(c.task);
    const student = studentById.get(sid);
    if (!student) continue;

    const deptId = toId(student.departmentId || student.department);
    if (options.role === ROLES.HOD) {
      if (!deptId || !options.authorizedDeptIds.includes(deptId)) continue;
    }

    const effStatus = resolveEffectiveVerificationStatus(c);
    const hasEvidence = Array.isArray(c.evidenceItems) && c.evidenceItems.length > 0;
    const hasHistory = Array.isArray(c.submissionHistory) && c.submissionHistory.length > 0;
    if (effStatus === 'NOT_SUBMITTED' && !hasEvidence && !hasHistory) continue;

    const task = taskById.get(tid);
    const deptDoc = deptById.get(deptId) || null;
    scopedRows.push({ completion: c, student, deptDoc, deptId, task, effStatus });
  }

  const summary = {
    totalSubmissions: scopedRows.length,
    pendingVerification: scopedRows.filter((r) => r.effStatus === 'PENDING_VERIFICATION').length,
    verified: scopedRows.filter((r) => r.effStatus === 'VERIFIED').length,
    rejected: scopedRows.filter((r) => r.effStatus === 'REJECTED').length,
  };

  const statusUpper = String(options.statusFilter || 'ALL').trim().toUpperCase();
  const searchNorm = String(options.search || '').trim().toLowerCase();
  const wantYears =
    options.academicYearFilter && options.academicYearFilter !== 'ALL_YEARS'
      ? new Set(academicYearToTargetYears(options.academicYearFilter))
      : null;

  const filtered = scopedRows.filter((row) => {
    if (statusUpper && statusUpper !== 'ALL' && row.effStatus !== statusUpper) {
      return false;
    }
    if (options.departmentFilter && row.deptId !== options.departmentFilter) {
      return false;
    }
    if (wantYears) {
      const sYear = Number(row.student.year);
      if (!Number.isInteger(sYear) || !wantYears.has(sYear)) return false;
    }
    if (options.taskIdFilter && toId(row.completion.task) !== options.taskIdFilter) {
      return false;
    }
    if (searchNorm) {
      const taskTitle = String(row.task?.title || row.completion.taskTitleSnapshot || '');
      const hay = `${row.student.fullName || ''} ${row.student.registerNumber || ''} ${taskTitle} ${row.completion.reviewerRemarks || ''}`.toLowerCase();
      if (!hay.includes(searchNorm)) return false;
    }
    return true;
  });

  // Pending Verification queue rises to the top cleanly, newest first.
  const rankOrder: Record<PlacementVerificationStatus, number> = {
    PENDING_VERIFICATION: 0,
    REJECTED: 1,
    VERIFIED: 2,
    NOT_SUBMITTED: 3,
  };

  filtered.sort((a, b) => {
    const rankDiff = rankOrder[a.effStatus] - rankOrder[b.effStatus];
    if (rankDiff !== 0) return rankDiff;
    const tA = new Date(a.completion.submittedAt || a.completion.lastUpdatedAt || 0).getTime();
    const tB = new Date(b.completion.submittedAt || b.completion.lastUpdatedAt || 0).getTime();
    return tB - tA;
  });

  const page = Math.max(1, Number(options.page || 1));
  const limit = Math.min(100, Math.max(1, Number(options.limit || 25)));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, pages);
  const slice = filtered.slice((safePage - 1) * limit, safePage * limit);

  const submissions = slice.map((row) => {
    const c = row.completion;
    const s = row.student;
    const sid = toId(s._id);
    const tid = toId(c.task);
    const sYear = Number.isFinite(Number(s.year)) ? Number(s.year) : null;
    const evCfg = row.task
      ? resolveTaskEvidenceConfig(row.task)
      : resolveTaskEvidenceConfig({
          title: c.taskTitleSnapshot,
          evidenceType: c.taskEvidenceTypeSnapshot,
        });
    const { submissionStatus, submissionStatusLabel } = buildSubmissionStatusLabel(
      c,
      row.effStatus
    );
    const rawItems: IPlacementEvidenceItem[] = Array.isArray(c.evidenceItems) ? c.evidenceItems : [];

    return {
      submissionKey: String(c.studentTaskKey || `${sid}::${tid}`),
      studentId: sid,
      taskId: tid,
      student: {
        id: sid,
        fullName: String(s.fullName || ''),
        registerNumber: String(s.registerNumber || ''),
        departmentId: row.deptId || null,
        departmentCode: String(row.deptDoc?.code || s.departmentCode || ''),
        departmentName: String(row.deptDoc?.name || s.departmentName || c.studentDepartmentNameSnapshot || ''),
        year: sYear,
        yearLabel: studentYearLabelFor(sYear),
        section: String(s.section || ''),
      },
      task: {
        id: tid,
        title: String(row.task?.title || c.taskTitleSnapshot || 'Placement Task'),
        category: String(row.task?.category || c.taskCategorySnapshot || 'General'),
        evidenceType: evCfg.evidenceType,
        evidenceTypeLabel: evCfg.evidenceTypeLabel,
        urlValidationRule: evCfg.urlValidationRule,
        isRequired: row.task ? row.task.isRequired !== false : c.taskRequiredSnapshot !== false,
        isArchived: row.task ? row.task.isArchived === true : true,
      },
      verificationStatus: row.effStatus,
      verificationStatusLabel: PLACEMENT_VERIFICATION_STATUS_LABEL[row.effStatus],
      submissionStatus,
      submissionStatusLabel,
      submissionCount: Number(c.submissionCount || 0),
      submittedAt: c.submittedAt ? new Date(c.submittedAt).toISOString() : null,
      lastUpdatedAt: c.lastUpdatedAt ? new Date(c.lastUpdatedAt).toISOString() : null,
      studentRemarks: String(c.studentRemarks || ''),
      verifiedAt: c.verifiedAt ? new Date(c.verifiedAt).toISOString() : null,
      verifiedBy: c.verifiedBy ? toId(c.verifiedBy) : null,
      verifiedByName: String(c.verifiedByName || ''),
      verifiedByRole: String(c.verifiedByRole || ''),
      rejectedAt: c.rejectedAt ? new Date(c.rejectedAt).toISOString() : null,
      rejectedBy: c.rejectedBy ? toId(c.rejectedBy) : null,
      rejectedByName: String(c.rejectedByName || ''),
      rejectedByRole: String(c.rejectedByRole || ''),
      reviewerRemarks: String(c.reviewerRemarks || ''),
      evidenceItems: rawItems.map((it) => serializeEvidenceItemForApi(it, sid, tid)),
      submissionHistory: serializeSubmissionHistoryForApi(c.submissionHistory, sid, tid),
    };
  });

  const scopedDepts = (
    options.role === ROLES.HOD
      ? departmentsRaw.filter((d) => options.authorizedDeptIds.includes(toId(d._id)))
      : departmentsRaw
  ).map((d) => ({
    id: toId(d._id),
    code: String(d.code || ''),
    name: String(d.name || ''),
  }));

  const scopedTaskOptions = tasksRaw
    .filter((t) => {
      if (t.isArchived === true) return false;
      if (options.role === ROLES.ADMIN || options.role === ROLES.PRINCIPAL || options.role === ROLES.DIRECTOR) return true;
      return t.departmentScope !== 'DEPARTMENT' || options.authorizedDeptIds.includes(toId(t.department));
    })
    .map((t) => ({
      id: toId(t._id),
      title: String(t.title || ''),
    }));

  return {
    summary,
    submissions,
    pagination: {
      page: safePage,
      limit,
      total,
      pages,
      hasMore: safePage < pages,
    },
    filters: {
      departments: scopedDepts,
      tasks: scopedTaskOptions,
      academicYears: PLACEMENT_TASK_ACADEMIC_YEARS.map((value) => ({
        value,
        label: PLACEMENT_TASK_YEAR_LABEL[value],
      })),
    },
  };
}
