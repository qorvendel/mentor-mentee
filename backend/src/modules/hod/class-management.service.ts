/**
 * ============================================================================
 * CLASS MANAGEMENT — shared derivation + validation helpers
 * ============================================================================
 *
 * The Class Management module keeps two views of a class in step:
 *
 *   1. the DERIVED view (existing behaviour): study year + section grouped
 *      from the stored students, using the batch-derived study-year rule in
 *      `utils/academicYear.util.ts`;
 *   2. the MANAGED view (this module's records): a `ClassRecord` row created
 *      by the HOD carrying the academic session, class advisor and batch.
 *
 * Everything in this file exists so both views agree on the vocabulary:
 *
 *   - `academicYear` / a "session" is ALWAYS the calendar session `2026-2027`;
 *   - a batch cohort is ALWAYS the admission label `2024-2028`;
 *   - `sessionFromCohortAndYear()` is the single mapping between them, so a
 *     class derived for cohort 2024-2028 in III Year is the same class as the
 *     managed record for session 2026-2027 III Year.
 *
 * Nothing here is hardcoded: the course duration (and therefore how many years
 * of study exist) is read from the Batch master, and the available academic
 * sessions are the sessions those batches span, plus the current session.
 */
import {
  academicYearOptionsFromBatches,
  currentAcademicYear,
  isValidAcademicYear,
  normalizeAcademicYear,
} from '../../utils/academicYear.util.js';
import { ClassRecord } from '../../models/ClassRecord.model.js';

/** A batch cohort label (`2024-2028`) or an empty string when not parseable. */
const COHORT_PATTERN = /^(\d{4})-(\d{4})$/;

/** The calendar session (`2026-2027`) a class sits in, or '' when unknown. */
export function sessionFromCohortAndYear(cohortLabel: string | null | undefined, year: number): string {
  const match = COHORT_PATTERN.exec(normalizeAcademicYear(cohortLabel));
  if (!match || !Number.isInteger(year) || year < 1) return '';
  const admissionStart = Number(match[1]);
  const sessionStart = admissionStart + year - 1;
  return `${sessionStart}-${sessionStart + 1}`;
}

/** The session that follows `session` (`2026-2027` -> `2027-2028`). */
export function nextSession(session: string): string | null {
  const match = COHORT_PATTERN.exec(normalizeAcademicYear(session));
  if (!match) return null;
  const start = Number(match[1]);
  return `${start + 1}-${start + 2}`;
}

/** The session that precedes `session` (`2027-2028` -> `2026-2027`). */
export function previousSession(session: string): string | null {
  const match = COHORT_PATTERN.exec(normalizeAcademicYear(session));
  if (!match) return null;
  const start = Number(match[1]);
  return `${start - 1}-${start}`;
}

/** True when the value is a real consecutive session such as `2026-2027`. */
export function isValidSession(value: unknown): boolean {
  return isValidAcademicYear(value);
}

/**
 * Course duration in years, derived from the Batch master (the admission
 * cohorts the institution actually runs) — never a hardcoded `4`.
 * Falls back to 4 only when no batch carries a usable span.
 */
export function deriveCourseDuration(
  batches: Array<{ startYear?: number | null; endYear?: number | null }>
): number {
  let duration = 0;
  for (const batch of batches || []) {
    const start = Number(batch?.startYear);
    const end = Number(batch?.endYear);
    if (!Number.isInteger(start) || !Number.isInteger(end) || end <= start) continue;
    duration = Math.max(duration, end - start);
  }
  if (duration === 0) return 4;
  return Math.min(Math.max(duration, 1), 6);
}

/**
 * Every academic session the institution can be in: the sessions each batch
 * cohort spans, plus the current session, plus any session already used by a
 * class record. Sorted ascending, deduplicated, never hardcoded.
 */
export function academicYearOptions(
  batches: Array<{ name?: string | null }>,
  existingSessions: string[] = []
): string[] {
  const options = new Set(academicYearOptionsFromBatches(batches as any));
  for (const session of existingSessions) {
    const value = normalizeAcademicYear(session);
    if (isValidSession(value)) options.add(value);
  }
  options.add(currentAcademicYear());
  return [...options].sort();
}

/** Section labels are single letters (A, B, C, …) normalised to upper case. */
export function normaliseSection(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

/** True for a usable section label (`A` … `ZZ`). */
export function isValidSection(value: unknown): boolean {
  return /^[A-Z]{1,2}$/.test(normaliseSection(value));
}

/**
 * Advisor ids/names of a class record in a backward-compatible way.
 *
 * New records store the full `classAdvisors` / `classAdvisorNames` arrays. An
 * old record with only the singular fields still reads correctly, and a legacy
 * no-advisor record simply yields an empty array instead of being rewritten.
 */
export function classAdvisorIdsOf(record: any): string[] {
  const raw: any[] = Array.isArray(record?.classAdvisors)
    ? record.classAdvisors
    : record?.classAdvisor
      ? [record.classAdvisor]
      : [];
  return raw.map((id) => String(id)).filter(Boolean);
}

export function classAdvisorNamesOf(record: any): string[] {
  const raw: any[] = Array.isArray(record?.classAdvisorNames)
    ? record.classAdvisorNames
    : record?.classAdvisorName
      ? [record.classAdvisorName]
      : [];
  return raw.map((name) => String(name)).filter(Boolean);
}

/** Canonical display label for a study year, e.g. `3rd Year`. */
export function studyYearDisplayName(year: number): string {
  if (!Number.isInteger(year) || year < 1) return 'Not recorded';
  const suffix =
    year % 100 >= 11 && year % 100 <= 13
      ? 'th'
      : year % 10 === 1
        ? 'st'
        : year % 10 === 2
          ? 'nd'
          : year % 10 === 3
            ? 'rd'
            : 'th';
  return `${year}${suffix} Year`;
}

/** Unique class identity: department + session + year of study + section. */
export function classKey(input: {
  department: string;
  academicYear: string;
  yearOfStudy: number;
  section: string;
}): string {
  return [
    String(input.department),
    normalizeAcademicYear(input.academicYear),
    String(input.yearOfStudy),
    normaliseSection(input.section),
  ].join('|');
}

// ---------------------------------------------------------------------------
// Derived class list <-> managed class records
// ---------------------------------------------------------------------------

/** Fields every class row carries about its managed (HOD-created) record. */
export interface ManagedClassFields {
  /** Calendar session of the class (`2026-2027`), derived or stored. */
  sessionAcademicYear: string;
  /** True when a `ClassRecord` row exists for this class. */
  isManaged: boolean;
  classId: string | null;
  /** All assigned advisors (new multi-select contract). */
  classAdvisorIds: string[];
  classAdvisorNames: string[];
  /** First advisor (legacy contract kept in sync for old consumers). */
  classAdvisorId: string | null;
  classAdvisorName: string;
  batchId: string | null;
  batchName: string;
  status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' | null;
}

export const UNMANAGED_CLASS_FIELDS: ManagedClassFields = {
  sessionAcademicYear: '',
  isManaged: false,
  classId: null,
  classAdvisorIds: [],
  classAdvisorNames: [],
  classAdvisorId: null,
  classAdvisorName: '',
  batchId: null,
  batchName: '',
  status: null,
};

function managedFields(record: any, fallbackSession = ''): ManagedClassFields {
  if (!record) {
    return { ...UNMANAGED_CLASS_FIELDS, sessionAcademicYear: fallbackSession };
  }
  const advisorIds = classAdvisorIdsOf(record);
  const advisorNames = classAdvisorNamesOf(record);
  return {
    sessionAcademicYear: normalizeAcademicYear(record.academicYear) || fallbackSession,
    isManaged: true,
    classId: String(record._id),
    classAdvisorIds: advisorIds,
    classAdvisorNames: advisorNames,
    classAdvisorId: advisorIds[0] || null,
    classAdvisorName: advisorNames[0] || '',
    batchId: record.batch ? String(record.batch) : null,
    batchName: String(record.batchName || ''),
    status: (record.status as any) || 'ACTIVE',
  };
}

/** What the caller wants to see: an optional session/cohort + year filter. */
export interface ClassListFilter {
  /** Session (`2026-2027`) or cohort (`2024-2028`) label, when provided. */
  academicYear?: string;
  /** Study-year filter, when provided. */
  year?: number;
}

/**
 * Merge the HOD-managed `ClassRecord` rows into the DERIVED class list.
 *
 *   - a derived class picks up its record when department + session + year +
 *     section match, so advisor / batch / status appear on the existing cards
 *     without any change to how students are grouped;
 *   - a record with no matching derived class (an empty class the HOD created,
 *     or one whose students only exist after the next session) is appended as
 *     a zero-student class instead of being silently dropped;
 *   - records outside an active filter are never appended.
 *
 * Nothing is mutated here: this is a pure read-side merge, so student,
 * faculty, batch and historical rows are untouched.
 */
export async function attachClassRecords(
  departmentId: string,
  rows: any[],
  filter: ClassListFilter = {}
): Promise<any[]> {
  const records = (await ClassRecord.find({ department: String(departmentId) }).lean()) as any[];

  const byKey = new Map<string, any>();
  for (const record of records) {
    byKey.set(
      classKey({
        department: departmentId,
        academicYear: record.academicYear,
        yearOfStudy: Number(record.yearOfStudy),
        section: record.section,
      }),
      record
    );
  }

  const wantedSession = normalizeAcademicYear(filter.academicYear);
  const hasYearFilter = typeof filter.year === 'number' && Number.isFinite(filter.year);

  const matchesFilter = (record: any): boolean => {
    if (hasYearFilter && Number(record.yearOfStudy) !== filter.year) return false;
    if (!wantedSession) return true;
    const session = normalizeAcademicYear(record.academicYear);
    const cohort = String(record.batchName || '');
    return session === wantedSession || cohort.includes(wantedSession);
  };

  const used = new Set<string>();

  const merged = rows.map((row) => {
    const session = normalizeAcademicYear(row.sessionAcademicYear) || sessionFromCohortAndYear(row.academicYear, row.year);
    const key = session
      ? classKey({
          department: departmentId,
          academicYear: session,
          yearOfStudy: row.year,
          section: row.section,
        })
      : '';
    const record = key ? byKey.get(key) : undefined;
    if (record) used.add(key);
    return { ...row, ...managedFields(record, session) };
  });

  for (const [key, record] of byKey.entries()) {
    if (used.has(key) || !matchesFilter(record)) continue;
    merged.push({
      year: Number(record.yearOfStudy),
      section: normaliseSection(record.section),
      studentCount: 0,
      academicYear: String(record.batchName || ''),
      subjects: [],
      ...managedFields(record),
      derived: false,
    });
  }

  return merged;
}
