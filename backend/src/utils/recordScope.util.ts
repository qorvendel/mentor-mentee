import { ROLES } from '../config/constants.js';
import { AuthUser } from '../middleware/auth.middleware.js';
import { Department, Student } from '../models/index.js';
import { isValidId } from '../services/localId.js';
import { buildScopedStudentFilter, toIdString } from './access.util.js';
import {
  currentAcademicYear,
  isValidAcademicYear,
  normalizeAcademicYear,
} from './academicYear.util.js';

/**
 * Department + academic-year organisation shared by all persistent records.
 *
 * The new fields are deliberately optional on stored documents: the live JSON
 * store predates them, and this utility never guesses a value for a legacy row.
 * A filtered query therefore matches only rows that explicitly carry the
 * requested scope; unfiltered Admin views continue to see every row.
 */
export interface RecordScope {
  departmentId?: string;
  departmentCode?: string;
  academicYear?: string;
  /**
   * Legacy `department` filter. Kept separate from `departmentId` so an HOD's
   * pre-existing clients keep their historical "silently pinned to my dept"
   * behaviour, while the new explicit `departmentId`/`departmentCode` filters
   * remain strictly validated.
   */
  departmentAlias?: string;
}

export interface ScopeWriteFields {
  departmentId?: string;
  departmentCode?: string;
  academicYear?: string;
}

export class ScopeQueryError extends Error {
  constructor(message: string, readonly statusCode: number = 400) {
    super(message);
    this.name = 'ScopeQueryError';
  }
}

/** User-facing options; other valid consecutive sessions remain accepted by the API. */
export const SUPPORTED_ACADEMIC_YEARS = ['2025-2026', '2026-2027', '2027-2028'] as const;

export function normalizeDepartmentCode(value: unknown): string {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function cleanId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Parse department/year filters from an Express query object.
 * Accepts the legacy `department` alias so existing API clients keep working.
 */
export function parseRecordScopeQuery(query: Record<string, any> = {}): RecordScope {
  const scope: RecordScope = {};

  const explicitDepartmentId = cleanId(query?.departmentId);
  if (explicitDepartmentId) {
    if (!isValidId(explicitDepartmentId)) {
      throw new ScopeQueryError('departmentId must be a valid identifier.');
    }
    scope.departmentId = explicitDepartmentId;
  } else {
    // Historical clients send `department`; do not promote it to the explicit
    // field so `resolveRecordScope` can preserve the legacy HOD override.
    const legacyDepartmentId = cleanId(query?.department);
    if (legacyDepartmentId) {
      if (!isValidId(legacyDepartmentId)) {
        throw new ScopeQueryError('department must be a valid identifier.');
      }
      scope.departmentAlias = legacyDepartmentId;
    }
  }

  const departmentCode = normalizeDepartmentCode(query?.departmentCode);
  if (departmentCode) scope.departmentCode = departmentCode;

  const rawYear = query?.academicYear ?? query?.academic_year;
  if (rawYear !== undefined && rawYear !== null && String(rawYear).trim() !== '') {
    const academicYear = normalizeAcademicYear(rawYear);
    if (!isValidAcademicYear(academicYear)) {
      throw new ScopeQueryError('academicYear must be a consecutive YYYY-YYYY session, e.g. 2026-2027.');
    }
    scope.academicYear = academicYear;
  }

  return scope;
}

/** Human-readable error for an unsupported or inconsistent scope request. */
export function scopeErrorMessage(error: unknown): { message: string; statusCode: number } | null {
  if (error instanceof ScopeQueryError) {
    return { message: error.message, statusCode: error.statusCode };
  }
  return null;
}

/**
 * Apply the caller's role to a requested scope. HOD requests are pinned to the
 * token's department; a mismatched department/year target is rejected before
 * any database query runs. Faculty/Student scope is enforced separately by the
 * active-mentee/self student filter, so their requested values can only narrow
 * that already-authorised set.
 */
export async function resolveRecordScope(
  user: AuthUser | undefined,
  requested: RecordScope = {}
): Promise<RecordScope> {
  if (!user) throw new ScopeQueryError('Authentication required.', 401);

  if (user.role === ROLES.ADMIN || user.role === ROLES.PRINCIPAL || user.role === ROLES.DIRECTOR) return { ...requested };

  if (user.role === ROLES.HOD) {
    const ownDepartmentId = cleanId(user.departmentId);
    if (!ownDepartmentId) {
      throw new ScopeQueryError('Access restricted: HOD account has no department.', 403);
    }
    if (requested.departmentId && requested.departmentId !== ownDepartmentId) {
      throw new ScopeQueryError('Access restricted: Department boundary violation.', 403);
    }

    // Fail closed: a stale HOD token must never be able to supply a code that
    // resolves to somebody else's department. The master row and its code are
    // mandatory before any HOD scope is accepted.
    const department = await Department.findById(ownDepartmentId).select('code').lean();
    if (!department) {
      throw new ScopeQueryError('Access restricted: HOD department no longer exists.', 403);
    }
    const allowedCode = normalizeDepartmentCode(department.code);
    if (!allowedCode) {
      throw new ScopeQueryError('Access restricted: HOD department has no code.', 403);
    }
    if (requested.departmentCode && requested.departmentCode !== allowedCode) {
      throw new ScopeQueryError('Access restricted: Department boundary violation.', 403);
    }

    // Keep the code on the resolved scope only when it was explicitly asked for.
    // Unfiltered HOD views must continue to see legacy rows that carry only the
    // department id; adding the code unconditionally would hide them.
    const resolved: RecordScope = { departmentId: ownDepartmentId };
    if (requested.departmentCode) resolved.departmentCode = requested.departmentCode;
    if (requested.academicYear) resolved.academicYear = requested.academicYear;
    return resolved;
  }

  return { ...requested };
}

/**
 * Build a query fragment for a record collection. Legacy rows store their
 * department in `department` (sometimes populated), so alias paths are included
 * and a department filter accepts an id OR a code. This keeps pre-migration
 * records visible without inventing values for them.
 */
export function buildRecordScopeFilter(
  scope: RecordScope,
  extra: Record<string, any> = {}
): Record<string, any> {
  const filter: Record<string, any> = { ...extra };
  const and: Record<string, any>[] = [];

  if (extra.$or) {
    and.push({ $or: extra.$or });
    delete filter.$or;
  }
  if (extra.$and) {
    and.push({ $and: extra.$and });
    delete filter.$and;
  }

  // Id and code are separate predicates. Supplying both must narrow to the
  // intersection; collapsing them into one `$or` would widen Admin results to a
  // union and could let a foreign code bypass an HOD's pinned department id.
  const idClauses: Record<string, any>[] = [];
  for (const id of [scope.departmentId, scope.departmentAlias].filter(Boolean)) {
    idClauses.push(
      { departmentId: id },
      { department: id },
      { 'department._id': id }
    );
  }
  if (idClauses.length > 0) and.push({ $or: idClauses });

  if (scope.departmentCode) {
    const code = scope.departmentCode;
    and.push({ $or: [{ departmentCode: code }, { 'department.code': code }] });
  }

  if (scope.academicYear) filter.academicYear = scope.academicYear;

  if (and.length === 1) Object.assign(filter, and[0]);
  else if (and.length > 1) filter.$and = and;

  return filter;
}

/**
 * Student ids the caller may see, or `null` when the caller is institution-wide.
 * New list endpoints must combine this with the record's own student reference
 * so a department/year filter can never widen role scope.
 */
export async function accessibleStudentIds(user: AuthUser | undefined): Promise<string[] | null> {
  if (!user) return [];
  if (user.role === ROLES.ADMIN || user.role === ROLES.PRINCIPAL || user.role === ROLES.DIRECTOR) return null;
  const filter = await buildScopedStudentFilter(user);
  const students = await Student.find(filter).select('_id').lean();
  return students.map((student: any) => toIdString(student._id)).filter(Boolean) as string[];
}

/** Add the caller's accessible-student constraint to a record query. */
export function withAccessibleStudentFilter(
  filter: Record<string, any>,
  ids: string[] | null,
  studentPath: 'student' | 'studentId' = 'student'
): Record<string, any> {
  if (ids === null) return filter;
  return { ...filter, [studentPath]: { $in: ids } };
}

/**
 * In-memory equivalent of `buildRecordScopeFilter`, for endpoints that map
 * records into a custom response shape before returning them.
 */
export function matchesRecordScope(record: any, scope: RecordScope): boolean {
  if (!record) return false;

  if (scope.departmentId || scope.departmentAlias || scope.departmentCode) {
    const id = toIdString(record.departmentId) ?? toIdString(record.department);
    const code = normalizeDepartmentCode(record.departmentCode ?? record.department?.code);

    const wantsId = Boolean(scope.departmentId || scope.departmentAlias);
    const idMatched =
      Boolean(scope.departmentId && id === scope.departmentId) ||
      Boolean(scope.departmentAlias && id === scope.departmentAlias);
    const codeMatched = Boolean(scope.departmentCode && code === scope.departmentCode);

    // Match buildRecordScopeFilter: id and code are AND-ed when both supplied.
    if (wantsId && !idMatched) return false;
    if (scope.departmentCode && !codeMatched) return false;
  }

  if (scope.academicYear) {
    const year = normalizeAcademicYear(record.academicYear);
    if (!year || year !== scope.academicYear) return false;
  }

  return true;
}

/** July–June session for an explicit calendar date. Used only for NEW records. */
export function academicYearFromDate(value: unknown): string {
  const date = value instanceof Date ? value : new Date(String(value ?? ''));
  if (Number.isNaN(date.getTime())) return currentAcademicYear();
  const year = date.getUTCFullYear();
  const startYear = date.getUTCMonth() + 1 >= 7 ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/**
 * Session for a NEW record: an explicitly supplied valid session wins, then the
 * linked student's stored session, then the institution's current session. This
 * is never used to infer a value onto an existing legacy row.
 */
export function academicYearForNewRecord(student: any, provided?: unknown): string {
  const explicit = normalizeAcademicYear(provided);
  if (isValidAcademicYear(explicit)) return explicit;
  const linked = normalizeAcademicYear(student?.academicYear);
  if (isValidAcademicYear(linked)) return linked;
  return currentAcademicYear();
}

/** Fields written on new records. Invalid sessions are omitted, never guessed. */
export function scopeFieldsForWrite(
  department: any,
  academicYear: unknown = undefined
): ScopeWriteFields {
  const out: ScopeWriteFields = {};
  const departmentId = toIdString(department?._id ?? department?.id ?? department);
  if (departmentId) out.departmentId = departmentId;

  const code = normalizeDepartmentCode(department?.code ?? department?.departmentCode);
  if (code) out.departmentCode = code;

  const year = normalizeAcademicYear(academicYear);
  if (isValidAcademicYear(year)) out.academicYear = year;
  return out;
}

/** Keep an existing department reference and explicit year in sync on updates. */
export function withRecordScope<T extends Record<string, any>>(
  payload: T,
  department: any,
  academicYear: unknown = undefined
): T & ScopeWriteFields {
  return { ...payload, ...scopeFieldsForWrite(department, academicYear) };
}
