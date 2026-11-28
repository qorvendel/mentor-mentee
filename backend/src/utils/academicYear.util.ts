import { IBatch } from '../models/Batch.model.js';

export interface StudyYearContext {
  /** The selected academic year in the form used by the app (e.g. '2026-2027') */
  academicYear?: string | null;
  /** Fallback if academicYear not provided - the institution's current academic year */
  currentAcademicYear?: string | null;
  /** Course duration in years (default 4 for UG as per project) */
  courseDuration?: number;
}

export interface StudentStudyYearInput {
  batch?: Partial<IBatch> | { name?: string | null; startYear?: number | null; endYear?: number | null } | null;
  admissionYear?: number | null;
  /** Student's stored year as fallback only when calculation not possible */
  storedYear?: number | null;
  /** For lateral entry or special cases */
  isLateralEntry?: boolean;
  lateralEntryAdmissionYear?: number | null;
  /** If student has explicit promotion/exception records - caller must handle */
  skipAutoCalculation?: boolean;
}

/**
 * Academic-year start month under the institution's July–June convention.
 * Mirrors `ACADEMIC_YEAR_START_MONTH` in `modules/analytics/analytics.service.ts`,
 * which documents this as the app's own convention (MonthlyProgress seeds
 * `academicYear: '2026-2027'` for records created in October 2026).
 */
export const ACADEMIC_YEAR_START_MONTH = 7;

/**
 * The application's established academic-year format, with capturing groups
 * so callers can additionally check that the pair is consecutive. The shape
 * matches the Subject Management rule so every surface agrees.
 */
export const ACADEMIC_YEAR_PATTERN = /^(\d{4})-(\d{4})$/;

/** Normalise an uploaded academic year without inventing a value. */
export function normalizeAcademicYear(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, '') : '';
}

/**
 * True only for the application's academic *session* format: a consecutive
 * July–June pair such as `2026-2027`. This mirrors the analytics filter rule;
 * a four-year admission cohort like `2024-2028` is a Batch, not an academic year.
 */
export function isValidAcademicYear(value: unknown): boolean {
  const normalized = normalizeAcademicYear(value);
  const match = ACADEMIC_YEAR_PATTERN.exec(normalized);
  if (!match) return false;
  return Number(match[2]) === Number(match[1]) + 1;
}

/**
 * Live academic-year options derived from the existing Batch master, plus the
 * current calendar year so the list never becomes stale. Each cohort label
 * (`2024-2028`) contributes the consecutive sessions it spans; no static list
 * of years is maintained.
 */
export function academicYearOptionsFromBatches(
  batches: Array<{ name?: string | null }>
): string[] {
  const options = new Set<string>();
  for (const batch of batches) {
    const name = normalizeAcademicYear(batch?.name);
    const match = /^(\d{4})-(\d{4})$/.exec(name);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (end <= start || end - start > 10) continue;
    for (let year = start; year < end; year++) {
      options.add(`${year}-${year + 1}`);
    }
  }
  options.add(currentAcademicYear());
  return [...options].sort();
}

/**
 * The institution's current academic year, derived from the system clock under
 * the July–June convention (e.g. October 2026 -> '2026-2027').
 *
 * There is no stored "current academic year" setting in this application, so the
 * current year is derived deterministically rather than hardcoded per record.
 * Every consumer that needs "the current academic year" must call this so the
 * value stays consistent and advances on its own each July.
 */
export function currentAcademicYear(now: Date = new Date()): string {
  const year = now.getFullYear();
  const startYear = now.getMonth() + 1 >= ACADEMIC_YEAR_START_MONTH ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/**
 * Extract start year from academic year string like '2026-2027' or '2026'
 */
export function getAcademicYearStart(academicYear?: string | null): number | null {
  if (!academicYear || typeof academicYear !== 'string') return null;
  const trimmed = academicYear.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d{4})/);
  if (match) {
    const year = parseInt(match[1], 10);
    if (!isNaN(year)) return year;
  }
  return null;
}

/**
 * Get admission start year from batch or direct admission year
 */
export function getAdmissionStartYear(input: StudentStudyYearInput): number | null {
  // Prefer batch.startYear if available
  if (input.batch && typeof input.batch === 'object') {
    if (typeof (input.batch as any).startYear === 'number' && !isNaN((input.batch as any).startYear)) {
      return (input.batch as any).startYear;
    }
    // Try to extract from batch name
    const name = (input.batch as any).name;
    if (name && typeof name === 'string') {
      const match = name.match(/(\d{4})/);
      if (match) {
        const year = parseInt(match[1], 10);
        if (!isNaN(year)) return year;
      }
    }
  }
  // Direct admission year
  if (typeof input.admissionYear === 'number' && !isNaN(input.admissionYear)) {
    return input.admissionYear;
  }
  // Lateral entry admission year
  if (input.isLateralEntry && typeof input.lateralEntryAdmissionYear === 'number' && !isNaN(input.lateralEntryAdmissionYear)) {
    return input.lateralEntryAdmissionYear;
  }
  return null;
}

/**
 * True when a student belongs to the given study year (+ optional cohort /
 * section), using the SAME batch-derived rule everywhere.
 *
 * This is the shared predicate that keeps class grouping, rosters, subjects,
 * marks entry, bulk templates and reports from disagreeing: the study year is
 * always derived from the admission batch and the selected academic calendar,
 * never from the stored `Student.year` field (which goes stale as cohorts
 * advance). A student whose year cannot be resolved never matches a numbered
 * year — callers surface them as "Not recorded" instead.
 *
 * @param student          a student row; `batch` may be populated or raw
 * @param opts.year        numbered study year (1–4)
 * @param opts.section     section to match (case-insensitive); omit for any
 * @param opts.academicYear  cohort session (e.g. "2024-2028"); omit for any
 * @param opts.academicYearForCalendar  optional study-calendar override
 * @param opts.courseDuration  course duration in years (default 4)
 */
export function studentMatchesBatchYear(
  student: { batch?: any; admissionYear?: number | null; school?: any; section?: string | null } | null | undefined,
  opts: {
    year: number;
    section?: string | null;
    academicYear?: string | null;
    academicYearForCalendar?: string | null;
    courseDuration?: number;
  }
): boolean {
  if (!student) return false;

  // Study year: batch-derived only.
  const { year } = getStudyYear(
    {
      batch: student.batch
        ? { name: student.batch.name, startYear: student.batch.startYear, endYear: student.batch.endYear }
        : null,
      admissionYear: student.admissionYear ?? student.school?.lateralEntry?.admissionYear ?? null,
      isLateralEntry: student.school?.admissionType === 'LATERAL_ENTRY',
      lateralEntryAdmissionYear: student.school?.lateralEntry?.admissionYear ?? null,
    },
    {
      academicYear: opts.academicYearForCalendar || undefined,
      currentAcademicYear: currentAcademicYear(),
      courseDuration: opts.courseDuration,
    }
  );
  if (year === null || year !== opts.year) return false;

  // Section: case-insensitive when requested.
  if (opts.section) {
    const wanted = String(opts.section).trim().toUpperCase();
    if (wanted && String(student.section || '').trim().toUpperCase() !== wanted) return false;
  }

  // Cohort: the batch label must contain the requested session.
  if (opts.academicYear) {
    if (!String(student.batch?.name || '').includes(opts.academicYear)) return false;
  }

  return true;
}

/**
 * Calculate student's study year dynamically based on admission year and selected academic year
 * Formula: study year = (selected academic year start) - (admission year start) + 1
 * Valid for standard course duration. Returns null if cannot be calculated or out of range.
 */
export function calculateStudyYear(
  studentInput: StudentStudyYearInput,
  context: StudyYearContext = {}
): number | null {
  const courseDuration = typeof context.courseDuration === 'number' && context.courseDuration > 0 ? context.courseDuration : 4;

  const selectedAcademicYear = context.academicYear || context.currentAcademicYear;
  const academicStart = getAcademicYearStart(selectedAcademicYear);
  if (academicStart === null) {
    // If no academic year context, cannot calculate dynamically
    return null;
  }

  const admissionStart = getAdmissionStartYear(studentInput);
  if (admissionStart === null) {
    return null;
  }

  // If admission is in the future relative to academic year, or invalid
  if (admissionStart > academicStart) {
    return null;
  }

  const calculatedYear = academicStart - admissionStart + 1;

  // Must be within valid range [1, courseDuration]
  if (calculatedYear < 1 || calculatedYear > courseDuration) {
    // Beyond course duration - follow existing rules, don't return active year
    if (calculatedYear > courseDuration) {
      return null; // Student has completed/passed course duration
    }
    return null;
  }

  return calculatedYear;
}

/**
 * Calculate study year with fallback to stored year if dynamic calculation not possible
 */
export function getStudyYear(
  studentInput: StudentStudyYearInput,
  context: StudyYearContext = {}
): { year: number | null; source: 'calculated' | 'stored' | 'unknown' } {
  if (studentInput.skipAutoCalculation) {
    if (typeof studentInput.storedYear === 'number' && studentInput.storedYear >= 1 && studentInput.storedYear <= 4) {
      return { year: studentInput.storedYear, source: 'stored' };
    }
    return { year: null, source: 'unknown' };
  }

  const calculated = calculateStudyYear(studentInput, context);
  if (calculated !== null) {
    return { year: calculated, source: 'calculated' };
  }

  // Fallback to stored year only if it makes sense? Or return unknown per requirements
  // "If required admission or academic-year information is missing or invalid, show an appropriate 'Not recorded' or 'Unknown' state instead of guessing"
  return { year: null, source: 'unknown' };
}
