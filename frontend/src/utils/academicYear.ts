export interface StudyYearContext {
  /** The selected academic year in the form used by the app (e.g. '2026-2027') */
  academicYear?: string | null;
  /** Fallback if academicYear not provided */
  currentAcademicYear?: string | null;
  /** Course duration in years (default 4 for UG) */
  courseDuration?: number;
}

export interface StudentStudyYearInput {
  batch?: { name?: string | null; startYear?: number | null; endYear?: number | null } | null;
  admissionYear?: number | null;
  storedYear?: number | null;
  isLateralEntry?: boolean;
  lateralEntryAdmissionYear?: number | null;
  skipAutoCalculation?: boolean;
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
  if (input.batch && typeof input.batch === 'object') {
    if (typeof (input.batch as any).startYear === 'number' && !isNaN((input.batch as any).startYear)) {
      return (input.batch as any).startYear;
    }
    const name = (input.batch as any).name;
    if (name && typeof name === 'string') {
      const match = name.match(/(\d{4})/);
      if (match) {
        const year = parseInt(match[1], 10);
        if (!isNaN(year)) return year;
      }
    }
  }
  if (typeof input.admissionYear === 'number' && !isNaN(input.admissionYear)) {
    return input.admissionYear;
  }
  if (input.isLateralEntry && typeof input.lateralEntryAdmissionYear === 'number' && !isNaN(input.lateralEntryAdmissionYear)) {
    return input.lateralEntryAdmissionYear;
  }
  return null;
}

/**
 * Calculate student's study year dynamically
 * Formula: study year = (selected academic year start) - (admission year start) + 1
 */
export function calculateStudyYear(
  studentInput: StudentStudyYearInput,
  context: StudyYearContext = {}
): number | null {
  const courseDuration = typeof context.courseDuration === 'number' && context.courseDuration > 0 ? context.courseDuration : 4;

  const selectedAcademicYear = context.academicYear || context.currentAcademicYear;
  const academicStart = getAcademicYearStart(selectedAcademicYear);
  if (academicStart === null) {
    return null;
  }

  const admissionStart = getAdmissionStartYear(studentInput);
  if (admissionStart === null) {
    return null;
  }

  if (admissionStart > academicStart) {
    return null;
  }

  const calculatedYear = academicStart - admissionStart + 1;

  if (calculatedYear < 1 || calculatedYear > courseDuration) {
    if (calculatedYear > courseDuration) {
      return null;
    }
    return null;
  }

  return calculatedYear;
}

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

  return { year: null, source: 'unknown' };
}

/**
 * Academic-year start month under the institution's July–June convention.
 * Mirrors `ACADEMIC_YEAR_START_MONTH` in the backend analytics service.
 */
export const ACADEMIC_YEAR_START_MONTH = 7;

/**
 * The institution's current academic year, derived from the clock under the
 * July–June convention (e.g. October 2026 -> '2026-2027'). There is no stored
 * "current academic year" setting, so this is derived deterministically.
 */
export function currentAcademicYear(now: Date = new Date()): string {
  const year = now.getFullYear();
  const startYear = now.getMonth() + 1 >= ACADEMIC_YEAR_START_MONTH ? year : year - 1;
  return `${startYear}-${startYear + 1}`;
}

/** Canonical study-year labels, shared by every surface that shows a year. */
export const STUDY_YEAR_LABELS: Record<number, string> = {
  1: 'I Year',
  2: 'II Year',
  3: 'III Year',
  4: 'IV Year',
};

/**
 * The display label for a study year. `null`/`0`/out-of-range all render the
 * honest "Not recorded" state instead of a guessed year.
 */
export function studyYearLabel(year: number | null | undefined): string {
  if (typeof year !== 'number' || !Number.isFinite(year)) return 'Not recorded';
  return STUDY_YEAR_LABELS[year] || 'Not recorded';
}
