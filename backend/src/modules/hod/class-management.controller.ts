import { Response } from 'express';
import { User, Student, Faculty, Department, Batch } from '../../models/index.js';
import { ClassRecord, MAX_CLASS_ADVISORS } from '../../models/ClassRecord.model.js';
import { AcademicYearPromotion } from '../../models/AcademicYearPromotion.model.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { ValidationError } from '../../services/localModel.js';
import { isValidId } from '../../services/localId.js';
import {
  currentAcademicYear,
  getStudyYear,
  normalizeAcademicYear,
  studentMatchesBatchYear,
} from '../../utils/academicYear.util.js';
import {
  academicYearOptions,
  attachClassRecords,
  classAdvisorIdsOf,
  classAdvisorNamesOf,
  deriveCourseDuration,
  isValidSection,
  isValidSession,
  nextSession,
  normaliseSection,
  previousSession,
  studyYearDisplayName,
} from './class-management.service.js';

/**
 * ============================================================================
 * HOD — YEAR-WISE CLASS MANAGEMENT (create / edit / promotion readiness)
 * ============================================================================
 *
 * `getClassesForYear` in `hod.controller.ts` still owns the DERIVED class list
 * (study year + section grouped from the stored students). This controller
 * adds the management layer on top of it:
 *
 *   GET    /class-management/meta               — derived option lists
 *   POST   /class-management/classes            — create a class
 *   PUT    /class-management/classes/:classId   — edit a class
 *   GET    /class-management/promotion/preview  — next-session readiness
 *
 * Every handler is department-scoped from the authenticated HOD token (never
 * from a body or query parameter), validates on the server, and writes nothing
 * outside `class_records.json`. Students, faculty, batches and past class
 * records are only ever read.
 */

interface ClassScope {
  departmentId: string;
  department: any;
  faculty: any[];
  students: any[];
  batches: any[];
}

/**
 * HOD-only department scope. A token without a department is refused outright
 * (fail closed) rather than treated as institution-wide, exactly like the
 * analytics scope in `hod.controller.ts`.
 */
async function loadClassScope(req: AuthRequest, res: Response): Promise<ClassScope | null> {
  const user = req.user;
  if (!user || user.role !== ROLES.HOD) {
    sendError(res, 'Access denied. HOD access required.', 403);
    return null;
  }
  if (!user.departmentId) {
    sendError(res, 'Your account is not linked to a department. HOD access requires one.', 403);
    return null;
  }

  const department = await Department.findById(user.departmentId);
  if (!department) {
    sendError(res, 'Department not found.', 404);
    return null;
  }

  const departmentId = String(department._id);
  const [faculty, students, batches] = await Promise.all([
    Faculty.find({ department: departmentId }).populate('user').lean(),
    Student.find({ department: departmentId }).populate('batch').lean(),
    Batch.find({}).lean(),
  ]);

  return { departmentId, department, faculty, students, batches };
}

/** The department-scoped class roster for a study year (+ optional session). */
function studentsOfSection(
  students: any[],
  year: number,
  section: string,
  academicYearForCalendar?: string
): any[] {
  return students.filter((s: any) =>
    studentMatchesBatchYear(s, { year, section, academicYearForCalendar })
  );
}

// ---------------------------------------------------------------------------
// GET /class-management/meta
// ---------------------------------------------------------------------------

/**
 * Option lists for the Class Management page. EVERY list is derived from
 * stored data — the Batch master fixes the course duration (and therefore how
 * many study years exist), the batches plus the current calendar fix the
 * academic sessions, and the department's own students/records fix the
 * sections. Nothing is hardcoded.
 */
export async function getClassManagementMeta(req: AuthRequest, res: Response): Promise<any> {
  try {
    const scope = await loadClassScope(req, res);
    if (!scope) return;

    const records = (await ClassRecord.find({ department: scope.departmentId }).lean()) as any[];

    const courseDuration = deriveCourseDuration(scope.batches);
    const years = Array.from({ length: courseDuration }, (_, i) => i + 1);

    const sectionSet = new Set<string>();
    for (const student of scope.students) {
      const section = normaliseSection(student.section);
      if (section) sectionSet.add(section);
    }
    for (const record of records) {
      const section = normaliseSection(record.section);
      if (section) sectionSet.add(section);
    }
    const sections = sectionSet.size > 0 ? [...sectionSet].sort() : ['A'];

    const faculty = scope.faculty.map((f: any) => ({
      id: String(f._id),
      fullName: String(f.user?.fullName || ''),
      designation: String(f.designation || ''),
      isActive: f.isActive !== false,
    }));
    faculty.sort((a: any, b: any) => a.fullName.localeCompare(b.fullName));

    const batches = scope.batches
      .map((b: any) => ({
        id: String(b._id),
        name: String(b.name || ''),
        startYear: b.startYear ?? null,
        endYear: b.endYear ?? null,
        isActive: b.isActive !== false,
      }))
      .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));

    const latestPromotion = await AcademicYearPromotion.findOne({}).sort({ confirmedAt: -1 }).lean();

    return sendSuccess(res, {
      department: {
        id: scope.departmentId,
        name: String(scope.department?.name || ''),
        code: String(scope.department?.code || ''),
      },
      courseDuration,
      years: years.map((year) => ({ year, label: studyYearDisplayName(year) })),
      academicYears: academicYearOptions(
        scope.batches,
        records.map((r: any) => r.academicYear)
      ),
      currentAcademicYear: currentAcademicYear(),
      sections,
      batches,
      faculty,
      managedClassCount: records.length,
      promotion: latestPromotion
        ? {
            academicYear: String((latestPromotion as any).academicYear),
            fromAcademicYear: String((latestPromotion as any).fromAcademicYear),
            confirmedAt: (latestPromotion as any).confirmedAt,
            confirmedByName: String((latestPromotion as any).confirmedByName || ''),
          }
        : null,
    });
  } catch (err: any) {
    console.error('getClassManagementMeta error:', err);
    return sendError(res, 'Failed to load class management options.', 500);
  }
}

// ---------------------------------------------------------------------------
// POST /class-management/classes
// ---------------------------------------------------------------------------

interface ClassPayload {
  academicYear: string;
  yearOfStudy: number;
  section: string;
  /** New multi-select contract: 1..3 faculty ids of the HOD's department. */
  classAdvisorIds?: string[] | null;
  /** Legacy single-select field, still accepted for old clients/tests. */
  classAdvisorId?: string | null;
  batchId?: string | null;
}

type AdvisorResolution =
  | { ok: true; ids: string[] }
  | { ok: false; status: number; code: string; message: string };

/**
 * Normalise the advisor selection from either the multi-select or the legacy
 * single field. Duplicates are silently folded (the UI never offers a selected
 * faculty again), the hard limit is re-checked here, and a class creation must
 * have at least one advisor. An existing legacy class with no advisor may still
 * be edited without being forced to add one.
 */
function resolveAdvisorIds(
  payload: Partial<ClassPayload>,
  fallbackIds: string[],
  options: { supplied: boolean; requireAtLeastOne: boolean }
): AdvisorResolution {
  const hasArray = Object.prototype.hasOwnProperty.call(payload, 'classAdvisorIds') && payload.classAdvisorIds !== undefined;
  const hasSingle = Object.prototype.hasOwnProperty.call(payload, 'classAdvisorId') && payload.classAdvisorId !== undefined;

  let raw: unknown[];
  if (hasArray) {
    if (payload.classAdvisorIds === null) raw = [];
    else if (!Array.isArray(payload.classAdvisorIds)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CLASS_ADVISORS',
        message: 'classAdvisorIds must be an array of faculty ids.',
      };
    } else raw = payload.classAdvisorIds;
  } else if (hasSingle) {
    raw = payload.classAdvisorId === null || payload.classAdvisorId === '' ? [] : [payload.classAdvisorId];
  } else {
    raw = options.supplied ? [] : fallbackIds;
  }

  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    const id = String(entry ?? '').trim();
    if (!id) continue;
    if (!isValidId(id)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CLASS_ADVISOR',
        message: 'Class advisor must be an existing faculty member of your department.',
      };
    }
    if (seen.has(id)) continue; // prevent duplicate faculty selection
    seen.add(id);
    ids.push(id);
  }

  if (ids.length > MAX_CLASS_ADVISORS) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_CLASS_ADVISORS',
      message: 'Maximum 3 class advisors allowed.',
    };
  }
  if (ids.length === 0 && options.requireAtLeastOne) {
    return {
      ok: false,
      status: 400,
      code: 'CLASS_ADVISOR_REQUIRED',
      message: 'At least one class advisor is required.',
    };
  }
  return { ok: true, ids };
}

interface ValidatedClassValue {
  academicYear: string;
  yearOfStudy: number;
  section: string;
  classAdvisorIds: string[];
  classAdvisorNames: string[];
  classAdvisorId: string | null;
  classAdvisorName: string;
  batchId: string | null;
}

/**
 * Validate a create/edit payload against the DERIVED academic structure.
 * Returns `{ ok: false, message }` on the first problem, so the same rules
 * back both endpoints and the 400/403/409 status the caller sees.
 */
async function validateClassPayload(
  scope: ClassScope,
  payload: Partial<ClassPayload>,
  options: {
    ignoreRecordId?: string;
    /** Existing advisor ids, used when an edit does not touch the selection. */
    existingAdvisorIds?: string[];
    /** Legacy no-advisor rows are grandfathered when the selection is untouched. */
    requireAdvisors?: boolean;
  } = {}
): Promise<{ ok: true; value: ValidatedClassValue } | { ok: false; status: number; code: string; message: string }> {
  const academicYear = normalizeAcademicYear(payload.academicYear);
  if (!isValidSession(academicYear)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_ACADEMIC_YEAR',
      message: 'Academic year must be a consecutive session such as 2026-2027.',
    };
  }

  const courseDuration = deriveCourseDuration(scope.batches);
  const yearOfStudy = Number(payload.yearOfStudy);
  if (!Number.isInteger(yearOfStudy) || yearOfStudy < 1 || yearOfStudy > courseDuration) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_YEAR_OF_STUDY',
      message: `Year of study must be between 1 and ${courseDuration} (derived from the batch master).`,
    };
  }

  const section = normaliseSection(payload.section);
  if (!isValidSection(section)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_SECTION',
      message: 'Section must be a letter such as A, B or C.',
    };
  }

  const advisorTouched =
    Object.prototype.hasOwnProperty.call(payload, 'classAdvisorIds') ||
    Object.prototype.hasOwnProperty.call(payload, 'classAdvisorId');
  const resolved = resolveAdvisorIds(payload, options.existingAdvisorIds || [], {
    supplied: advisorTouched,
    requireAtLeastOne: options.requireAdvisors !== false,
  });
  if (!resolved.ok) return resolved;

  const classAdvisorIds = resolved.ids;
  const classAdvisorNames: string[] = [];
  for (const id of classAdvisorIds) {
    const advisor = await Faculty.findOne({ _id: id, department: scope.departmentId });
    if (!advisor) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_CLASS_ADVISOR',
        message: 'Class advisor must be an existing faculty member of your department.',
      };
    }
    const name = String(
      scope.faculty.find((f: any) => String(f._id) === id)?.user?.fullName ||
        (advisor as any)?.user?.fullName ||
        ''
    );
    classAdvisorNames.push(name);
  }

  let batchId: string | null = null;
  const batchInput = payload.batchId ? String(payload.batchId).trim() : '';
  if (batchInput) {
    const batch = await Batch.findById(batchInput);
    if (!batch) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_BATCH',
        message: 'Associated batch does not exist.',
      };
    }
    batchId = String((batch as any)._id);
  }

  const duplicate = await ClassRecord.findOne({
    department: scope.departmentId,
    academicYear,
    yearOfStudy,
    section,
  });
  if (duplicate && String((duplicate as any)._id) !== String(options.ignoreRecordId || '')) {
    return {
      ok: false,
      status: 409,
      code: 'CLASS_ALREADY_EXISTS',
      message: `A ${studyYearDisplayName(yearOfStudy)} Section ${section} class already exists for ${academicYear}.`,
    };
  }

  return {
    ok: true,
    value: {
      academicYear,
      yearOfStudy,
      section,
      classAdvisorIds,
      classAdvisorNames,
      classAdvisorId: classAdvisorIds[0] || null,
      classAdvisorName: classAdvisorNames[0] || '',
      batchId,
    },
  };
}

function recordRow(record: any) {
  const advisorIds = classAdvisorIdsOf(record);
  const advisorNames = classAdvisorNamesOf(record);
  return {
    id: String(record._id),
    department: String(record.department),
    academicYear: String(record.academicYear),
    yearOfStudy: Number(record.yearOfStudy),
    section: String(record.section),
    classAdvisorIds: advisorIds,
    classAdvisorNames: advisorNames,
    classAdvisorId: advisorIds[0] || null,
    classAdvisorName: advisorNames[0] || '',
    batchId: record.batch ? String(record.batch) : null,
    batchName: String(record.batchName || ''),
    status: String(record.status || 'ACTIVE'),
    createdByName: String(record.createdByName || ''),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Create one class for the caller's own department. */
export async function createClassRecord(req: AuthRequest, res: Response): Promise<any> {
  try {
    const scope = await loadClassScope(req, res);
    if (!scope) return;

    const body = req.body || {};
    const validated = await validateClassPayload(scope, body);
    if (!validated.ok) {
      return sendError(res, validated.message, validated.status, { code: validated.code });
    }

    const batchName = validated.value.batchId
      ? String(scope.batches.find((b: any) => String(b._id) === validated.value.batchId)?.name || '')
      : '';

    let createdBy: string | null = null;
    let createdByName = '';
    if (req.user?.id) {
      createdBy = String(req.user.id);
      const creator = await User.findById(req.user.id).select('fullName');
      createdByName = String((creator as any)?.fullName || '');
    }

    const created = await ClassRecord.create({
      department: scope.departmentId,
      academicYear: validated.value.academicYear,
      yearOfStudy: validated.value.yearOfStudy,
      section: validated.value.section,
      classAdvisors: validated.value.classAdvisorIds,
      classAdvisorNames: validated.value.classAdvisorNames,
      classAdvisor: validated.value.classAdvisorId || undefined,
      classAdvisorName: validated.value.classAdvisorName,
      batch: validated.value.batchId || undefined,
      batchName,
      status: 'ACTIVE',
      createdBy,
      createdByName,
    });

    const studentCount = studentsOfSection(
      scope.students,
      validated.value.yearOfStudy,
      validated.value.section,
      validated.value.academicYear
    ).length;

    await logAudit({
      userId: createdBy,
      action: 'CLASS_CREATE',
      entity: 'ClassRecord',
      entityId: String((created as any)._id),
      details: {
        academicYear: validated.value.academicYear,
        yearOfStudy: validated.value.yearOfStudy,
        section: validated.value.section,
        classAdvisorIds: validated.value.classAdvisorIds,
        department: scope.departmentId,
      },
      req,
    });

    return sendSuccess(res, { ...recordRow(created), studentCount }, 'Class created.', 201);
  } catch (err: any) {
    if (err instanceof ValidationError) {
      return sendError(res, 'A class with the same department, academic year, year and section already exists.', 409, err.errors);
    }
    console.error('createClassRecord error:', err);
    return sendError(res, 'Failed to create class.', 500);
  }
}

// ---------------------------------------------------------------------------
// PUT /class-management/classes/:classId
// ---------------------------------------------------------------------------

/** Edit one class owned by the caller's department. */
export async function updateClassRecord(req: AuthRequest, res: Response): Promise<any> {
  try {
    const scope = await loadClassScope(req, res);
    if (!scope) return;

    const classId = String(req.params.classId || '');
    const existing = await ClassRecord.findOne({ _id: classId, department: scope.departmentId });
    if (!existing) {
      return sendError(res, 'Class not found in your department.', 404);
    }

    const body = req.body || {};
    const patch: Record<string, any> = {};
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key) && body[key] !== undefined;

    // Only rebuild a field group when the caller actually sends it, so a
    // "change advisor only" edit cannot trip the duplicate guard, and an edit
    // of a legacy no-advisor class does not invent an advisor.
    const advisorTouched = has('classAdvisorIds') || has('classAdvisorId');
    const advisorPatch: Partial<ClassPayload> = {};
    if (has('classAdvisorIds')) advisorPatch.classAdvisorIds = body.classAdvisorIds;
    else if (has('classAdvisorId')) advisorPatch.classAdvisorId = body.classAdvisorId;

    const identityTouched = has('academicYear') || has('yearOfStudy') || has('section');
    if (identityTouched || advisorTouched || has('batchId')) {
      const validated = await validateClassPayload(
        scope,
        {
          academicYear: has('academicYear') ? body.academicYear : (existing as any).academicYear,
          yearOfStudy: has('yearOfStudy') ? body.yearOfStudy : (existing as any).yearOfStudy,
          section: has('section') ? body.section : (existing as any).section,
          ...advisorPatch,
          batchId: has('batchId') ? body.batchId : (existing as any).batch,
        },
        {
          ignoreRecordId: classId,
          existingAdvisorIds: classAdvisorIdsOf(existing),
          // A legacy zero-advisor row is grandfathered only while the HOD does
          // not touch the selection; any explicit selection follows 1..3.
          requireAdvisors: advisorTouched,
        }
      );
      if (!validated.ok) {
        return sendError(res, validated.message, validated.status, { code: validated.code });
      }
      patch.academicYear = validated.value.academicYear;
      patch.yearOfStudy = validated.value.yearOfStudy;
      patch.section = validated.value.section;
      patch.classAdvisors = validated.value.classAdvisorIds;
      patch.classAdvisorNames = validated.value.classAdvisorNames;
      patch.classAdvisor = validated.value.classAdvisorId || null;
      patch.classAdvisorName = validated.value.classAdvisorName;
      patch.batch = validated.value.batchId || null;
      patch.batchName = validated.value.batchId
        ? String(scope.batches.find((b: any) => String(b._id) === validated.value.batchId)?.name || '')
        : '';
    }

    if (has('status')) {
      const status = String(body.status);
      // COMPLETED is written only by the Admin-confirmed promotion flow, so a
      // HOD edit can never rewrite promotion history.
      if (status === 'COMPLETED') {
        return sendError(res, 'Status COMPLETED is set by the academic-year promotion.', 400, {
          code: 'INVALID_STATUS',
        });
      }
      if (status !== 'ACTIVE' && status !== 'ARCHIVED') {
        return sendError(res, 'Status must be ACTIVE or ARCHIVED.', 400, {
          code: 'INVALID_STATUS',
        });
      }
      patch.status = status;
    }

    if (Object.keys(patch).length === 0) {
      return sendError(res, 'No changes supplied.', 400, { code: 'EMPTY_UPDATE' });
    }

    await (existing as any).updateOne({ $set: patch });
    const updated = await ClassRecord.findById(classId);

    await logAudit({
      userId: req.user?.id || null,
      action: 'CLASS_UPDATE',
      entity: 'ClassRecord',
      entityId: classId,
      details: {
        changed: Object.keys(patch),
        classAdvisorIds: patch.classAdvisors,
        department: scope.departmentId,
      },
      req,
    });

    return sendSuccess(res, recordRow(updated), 'Class updated.');
  } catch (err: any) {
    if (err instanceof ValidationError) {
      return sendError(res, 'A class with the same department, academic year, year and section already exists.', 409, err.errors);
    }
    console.error('updateClassRecord error:', err);
    return sendError(res, 'Failed to update class.', 500);
  }
}

// ---------------------------------------------------------------------------
// GET /class-management/promotion/preview
// ---------------------------------------------------------------------------

/**
 * Read-only readiness view for the NEXT academic session.
 *
 * For every class the department currently runs (derived students + managed
 * records) it reports where the class moves to in `academicYear`, how many
 * students will belong to that next-year class, and whether the next-year
 * class already exists:
 *
 *   - `graduates: true`        -> the cohort finishes, no next-year class;
 *   - `target.exists: false`   -> `requiresSetup: true`, i.e. the class needs
 *                                 HOD setup (or another authorised creation)
 *                                 BEFORE it can be used;
 *   - `promotionConfirmed`     -> false until an Admin confirms the promotion.
 *
 * This endpoint never writes: class assignments are not changed by a preview,
 * and no class is created or copied here.
 */
export async function getPromotionPreview(req: AuthRequest, res: Response): Promise<any> {
  try {
    const scope = await loadClassScope(req, res);
    if (!scope) return;

    const current = currentAcademicYear();
    const requested = normalizeAcademicYear(req.query.academicYear);
    const target = requested || nextSession(current);
    if (!target || !isValidSession(target)) {
      return sendError(res, 'academicYear must be a consecutive session such as 2027-2028.', 400, {
        code: 'INVALID_ACADEMIC_YEAR',
      });
    }
    const source = previousSession(target);
    if (!source || !isValidSession(source)) {
      return sendError(res, 'Could not derive the previous academic year.', 400, {
        code: 'INVALID_ACADEMIC_YEAR',
      });
    }

    const courseDuration = deriveCourseDuration(scope.batches);

    // Source classes: students whose study year under the SOURCE session is
    // 1..courseDuration, grouped by (year, section), plus any managed record
    // the department already keeps for that session.
    const groups = new Map<string, { year: number; section: string; students: any[] }>();
    for (const student of scope.students) {
      const { year } = getStudyYear(
        {
          batch: student.batch
            ? {
                name: student.batch.name,
                startYear: student.batch.startYear,
                endYear: student.batch.endYear,
              }
            : null,
          admissionYear: student.school?.lateralEntry?.admissionYear || null,
          storedYear: student.year,
          isLateralEntry: student.school?.admissionType === 'LATERAL_ENTRY',
          lateralEntryAdmissionYear: student.school?.lateralEntry?.admissionYear || null,
        },
        { academicYear: source, currentAcademicYear: current }
      );
      if (year === null) continue;
      const section = normaliseSection(student.section) || 'A';
      const key = `${year}|${section}`;
      if (!groups.has(key)) groups.set(key, { year, section, students: [] });
      groups.get(key)!.students.push(student);
    }

    const sourceRecords = (await ClassRecord.find({
      department: scope.departmentId,
      academicYear: source,
    }).lean()) as any[];
    for (const record of sourceRecords) {
      const year = Number(record.yearOfStudy);
      const section = normaliseSection(record.section);
      const key = `${year}|${section}`;
      if (!groups.has(key)) groups.set(key, { year, section, students: [] });
    }

    const targetRecords = (await ClassRecord.find({
      department: scope.departmentId,
      academicYear: target,
    }).lean()) as any[];
    const targetByKey = new Map<string, any>();
    for (const record of targetRecords) {
      targetByKey.set(`${Number(record.yearOfStudy)}|${normaliseSection(record.section)}`, record);
    }

    const rows = [...groups.values()]
      .sort((a, b) => a.year - b.year || a.section.localeCompare(b.section))
      .map((group) => {
        const graduates = group.year + 1 > courseDuration;
        const nextRecord = graduates ? undefined : targetByKey.get(`${group.year + 1}|${group.section}`);
        const targetStudents = graduates
          ? 0
          : studentsOfSection(scope.students, group.year + 1, group.section, target).length;
        const sourceRecord = sourceRecords.find(
          (r) => Number(r.yearOfStudy) === group.year && normaliseSection(r.section) === group.section
        );

        return {
          year: group.year,
          yearLabel: studyYearDisplayName(group.year),
          section: group.section,
          studentCount: group.students.length,
          classId: sourceRecord ? String(sourceRecord._id) : null,
          classAdvisorIds: classAdvisorIdsOf(sourceRecord),
          classAdvisorNames: classAdvisorNamesOf(sourceRecord),
          classAdvisorName: String(sourceRecord?.classAdvisorName || ''),
          sourceAcademicYear: source,
          graduates,
          target: {
            academicYear: target,
            year: graduates ? null : group.year + 1,
            yearLabel: graduates ? null : studyYearDisplayName(group.year + 1),
            section: group.section,
            exists: Boolean(nextRecord),
            classId: nextRecord ? String(nextRecord._id) : null,
            classAdvisorIds: classAdvisorIdsOf(nextRecord),
            classAdvisorNames: classAdvisorNamesOf(nextRecord),
            classAdvisorName: String(nextRecord?.classAdvisorName || ''),
            studentCount: targetStudents,
            requiresSetup: !graduates && !nextRecord,
          },
        };
      });

    const promotion = await AcademicYearPromotion.findOne({ academicYear: target }).lean();

    return sendSuccess(res, {
      sourceAcademicYear: source,
      targetAcademicYear: target,
      currentAcademicYear: current,
      courseDuration,
      promotionConfirmed: Boolean(promotion),
      promotionConfirmedAt: promotion ? (promotion as any).confirmedAt : null,
      promotionConfirmedByName: promotion ? String((promotion as any).confirmedByName || '') : '',
      summary: {
        total: rows.length,
        graduates: rows.filter((r) => r.graduates).length,
        ready: rows.filter((r) => !r.graduates && r.target.exists).length,
        requiresSetup: rows.filter((r) => r.target.requiresSetup).length,
      },
      rows,
    });
  } catch (err: any) {
    console.error('getPromotionPreview error:', err);
    return sendError(res, 'Failed to build the promotion preview.', 500);
  }
}
