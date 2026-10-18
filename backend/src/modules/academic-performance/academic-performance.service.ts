import {
  MARK_TYPE_MAX,
  MARK_TYPE_LABEL,
  type InternalMarkType,
} from '../../models/InternalMark.model.js';

/**
 * ACADEMIC PERFORMANCE INTELLIGENCE — pure calculation engine
 * ===========================================================================
 * Everything in this file is a PURE function over already-authorised, stored
 * `InternalMark` rows. It performs no I/O, so it is directly unit-testable and
 * can never fabricate a record.
 *
 * CALCULATION RULES (reused from the institution's existing artefacts)
 * -------------------------------------------------------------------
 *  1. MARK SCALE. The three categories have HARD institutional maxima enforced
 *     by the data model itself (`InternalMark.model.ts`): IA1 <= 50,
 *     IA2 <= 50, End Semester <= 100. Those constants are imported from the
 *     model — never re-typed here — so the analysis can never drift from the
 *     value the store will accept.
 *
 *  2. MISSING != ZERO. `InternalMark` documents a blank mark as `null` and the
 *     model states explicitly that absent means "not entered yet", never 0,
 *     because 0 is a legitimate recorded mark. Every function below therefore
 *     yields `null` for a missing component and EXCLUDES it from an average.
 *     A missing mark never drags an average down.
 *
 *  3. PERCENTAGES ARE NORMALISED PER ASSESSMENT. IA1/IA2 are out of 50 and the
 *     End Semester is out of 100, so raw scores are NEVER compared across
 *     categories. Every comparison first converts to a percentage of that
 *     component's own maximum.
 *
 *  4. NO ARBITRARY BLENDED GRADE. The institution's record-book PDF
 *     (`record-book-html.service.ts`) already defines the only sanctioned
 *     combination: "Total (of recorded marks)" = the SUM of the components
 *     that were actually recorded, explicitly NOT a percentage. That rule is
 *     reproduced verbatim in `totalOfRecorded` so this view can never
 *     contradict the official PDF. No internal-plus-end-semester weighting is
 *     invented anywhere.
 *
 *  5. THRESHOLDS. The application has no Admin-configurable academic
 *     performance threshold, so the direction bands below are a TRANSPARENT
 *     display convention, exported as constants and returned to the client in
 *     the API payload (`thresholds`) so the UI renders the server's numbers
 *     and never re-derives them.
 */

/* ==========================================================================
 * Thresholds — transparent, server-authoritative, returned to the client
 * ========================================================================== */

/**
 * Two assessments are called meaningfully different only when they move by at
 * least this many percentage points. Anything smaller is reported as
 * "no significant change" rather than a noisy up/down arrow.
 */
export const SIGNIFICANT_CHANGE_PCT_POINTS = 2;

export type PerformanceBandStatus =
  | 'DISTINCTION'
  | 'FIRST_CLASS'
  | 'SECOND_CLASS'
  | 'PASS'
  | 'NEEDS_IMPROVEMENT';

export interface PerformanceBand {
  status: PerformanceBandStatus;
  label: string;
  /** Inclusive lower bound, in percentage points. */
  minPercentage: number;
}

/**
 * Display bands for a percentage. Ordered descending; the first band whose
 * `minPercentage` is <= the value wins. This is a presentation convention only
 * (see rule 5 above) — the store has no configured pass mark for a mark type,
 * so no institutional pass/fail verdict is ever fabricated here.
 */
export const PERFORMANCE_BANDS: readonly PerformanceBand[] = Object.freeze([
  { status: 'DISTINCTION', label: 'Distinction', minPercentage: 85 },
  { status: 'FIRST_CLASS', label: 'First Class', minPercentage: 75 },
  { status: 'SECOND_CLASS', label: 'Second Class', minPercentage: 60 },
  { status: 'PASS', label: 'Pass', minPercentage: 50 },
  { status: 'NEEDS_IMPROVEMENT', label: 'Needs Improvement', minPercentage: 0 },
] as const);

export const THRESHOLDS = Object.freeze({
  significantChangePctPoints: SIGNIFICANT_CHANGE_PCT_POINTS,
  bands: PERFORMANCE_BANDS,
  bandBasis: 'percentage',
  note:
    'The application has no Admin-configurable academic pass mark for IA1/IA2/End Semester, ' +
    'so band labels are a display convention over the assessment percentage. Missing marks are ' +
    'never counted as zero. Percentages are normalised per component (IA1/50, IA2/50, ' +
    'End Semester/100) and raw scores from different scales are never compared directly.',
});

/* ==========================================================================
 * Shared primitive types
 * ========================================================================== */

export type TrendDirection = 'IMPROVED' | 'DECLINED' | 'UNCHANGED' | 'INSUFFICIENT_DATA';

/** One assessment component of a subject: the stored mark plus its scale. */
export interface MarkValue {
  mark: number | null;
  max: number;
  /** `mark / max * 100`, rounded to 1 dp, or `null` when the mark is absent. */
  percentage: number | null;
  recorded: boolean;
}

/** A normalised comparison between two assessments of the same subject. */
export interface AssessmentComparison {
  from: InternalMarkType;
  to: InternalMarkType;
  fromPercentage: number | null;
  toPercentage: number | null;
  /** `toPercentage - fromPercentage`, rounded to 1 dp; null if either is absent. */
  deltaPercentage: number | null;
  direction: TrendDirection;
}

export interface SubjectPerformance {
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1: MarkValue;
  ia2: MarkValue;
  endSem: MarkValue;
  /**
   * Institution's sanctioned combination (rule 4): the sum of the components
   * that WERE recorded, out of the sum of THEIR maxima. Null when no component
   * was recorded. Deliberately distinct from a blended grade.
   */
  internalTotal: number | null;
  /** `internalTotal` as a percentage of the recorded internal maxima (50+50). */
  internalPercentage: number | null;
  /** Exactly the record-book PDF's "Total (of recorded marks)". */
  totalOfRecorded: number | null;
  /** How many of IA1 / IA2 / End Semester actually carry a stored mark. */
  recordedComponents: number;
  comparisons: AssessmentComparison[];
  /** Percentage band of the End Semester mark when one exists, else of the best internal. */
  status: PerformanceBandStatus | null;
  statusLabel: string | null;
  /** The percentage the band was derived from. */
  statusPercentage: number | null;
  lastUpdatedAt: string | null;
  updatedByName: string;
}

export interface AssessmentAggregate {
  markType: InternalMarkType;
  label: string;
  max: number;
  /** Subjects that carry this component. */
  recorded: number;
  /** Subjects that do NOT carry this component (excluded from the average). */
  missing: number;
  /** Mean of the recorded percentages only; null when nothing recorded. */
  averagePercentage: number | null;
}

export interface DirectionTally {
  improved: number;
  declined: number;
  unchanged: number;
  insufficientData: number;
}

export interface SemesterTrendPoint {
  semesterNumber: number;
  subjectCount: number;
  /** Mean IA1% over recorded IA1s. */
  ia1Percentage: number | null;
  /** Mean IA2% over recorded IA2s. */
  ia2Percentage: number | null;
  /** Mean of IA1% and IA2% over every recorded internal component. */
  internalPercentage: number | null;
  /** Mean End Semester% over recorded end-sems. */
  endSemPercentage: number | null;
}

export interface AcademicPerformanceSummary {
  /** Distinct subject rows analysed. */
  totalSubjects: number;
  semesters: number[];
  subjectsRecorded: number;
  assessments: AssessmentAggregate[];
  /** Mean IA1% + IA2% across every recorded internal component. */
  internal: { recorded: number; missing: number; averagePercentage: number | null };
  /** Mean End Semester% across recorded end-sems. */
  endSemester: { recorded: number; missing: number; averagePercentage: number | null };
  ia1ToIa2: DirectionTally;
  ia2ToEndSem: DirectionTally;
}

export interface AcademicPerformance {
  summary: AcademicPerformanceSummary;
  subjects: SubjectPerformance[];
  trend: SemesterTrendPoint[];
  thresholds: typeof THRESHOLDS;
}

/* ==========================================================================
 * Small helpers
 * ========================================================================== */

/** Round to 1 decimal place without ever producing -0 or more digits. */
function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** `mark / max * 100` to 1 dp. Returns null when the mark is absent. */
export function percentageOf(mark: number | null | undefined, max: number): number | null {
  if (mark === null || mark === undefined || !Number.isFinite(mark)) return null;
  if (!Number.isFinite(max) || max <= 0) return null;
  return round1((mark / max) * 100);
}

/** A number only when the raw field is a finite number; null for blanks. */
function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function makeMarkValue(mark: unknown, max: number): MarkValue {
  const value = numeric(mark);
  return { mark: value, max, percentage: percentageOf(value, max), recorded: value !== null };
}

/** Mean of a numeric list, ignoring null/undefined entries. Null when empty. */
function meanOf(values: (number | null | undefined)[]): number | null {
  const usable = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (usable.length === 0) return null;
  return round1(usable.reduce((sum, v) => sum + v, 0) / usable.length);
}

/** The display band for a percentage. Null when there is no percentage. */
export function bandFor(percentage: number | null): {
  status: PerformanceBandStatus | null;
  label: string | null;
} {
  if (percentage === null) return { status: null, label: null };
  for (const band of PERFORMANCE_BANDS) {
    if (percentage >= band.minPercentage) return { status: band.status, label: band.label };
  }
  return { status: null, label: null };
}

/**
 * Classify the move between two normalised percentages.
 * A missing side is INSUFFICIENT_DATA, never an implied zero.
 */
export function classifyDirection(
  fromPercentage: number | null,
  toPercentage: number | null
): { deltaPercentage: number | null; direction: TrendDirection } {
  if (fromPercentage === null || toPercentage === null) {
    return { deltaPercentage: null, direction: 'INSUFFICIENT_DATA' };
  }
  const delta = round1(toPercentage - fromPercentage);
  if (delta >= SIGNIFICANT_CHANGE_PCT_POINTS) return { deltaPercentage: delta, direction: 'IMPROVED' };
  if (delta <= -SIGNIFICANT_CHANGE_PCT_POINTS) return { deltaPercentage: delta, direction: 'DECLINED' };
  return { deltaPercentage: delta, direction: 'UNCHANGED' };
}

/** Canonical order the three categories are always presented in. */
export const ASSESSMENT_ORDER: readonly InternalMarkType[] = Object.freeze([
  'IA1',
  'IA2',
  'END_SEM',
] as const);

/* ==========================================================================
 * Row -> SubjectPerformance
 * ========================================================================== */

/**
 * Build the performance record for one stored `InternalMark` row.
 *
 * @param row a stored mark row (already authorised); nulls are preserved as-is
 */
export function buildSubjectPerformance(row: {
  semesterNumber: number;
  subjectCode: string;
  subjectName: string;
  ia1?: number | null;
  ia2?: number | null;
  endSem?: number | null;
  updatedByName?: string;
  updatedAt?: unknown;
}): SubjectPerformance {
  const ia1 = makeMarkValue(row.ia1, MARK_TYPE_MAX.IA1);
  const ia2 = makeMarkValue(row.ia2, MARK_TYPE_MAX.IA2);
  const endSem = makeMarkValue(row.endSem, MARK_TYPE_MAX.END_SEM);

  // Rule 4 — the record-book PDF's "Total (of recorded marks)": the sum of the
  // components that were actually recorded, and the sum of THEIR maxima.
  const recorded = [ia1, ia2, endSem].filter((m) => m.recorded);
  const totalOfRecorded = recorded.length > 0 ? recorded.reduce((sum, m) => sum + (m.mark as number), 0) : null;

  const recordedInternals = [ia1, ia2].filter((m) => m.recorded);
  const internalTotal =
    recordedInternals.length > 0 ? recordedInternals.reduce((sum, m) => sum + (m.mark as number), 0) : null;
  const internalMax = recordedInternals.length > 0 ? recordedInternals.reduce((sum, m) => sum + m.max, 0) : 0;

  // Adjacent normalised comparisons in canonical order: IA1 -> IA2, IA2 -> END_SEM.
  const pairs: Array<[InternalMarkType, MarkValue, InternalMarkType, MarkValue]> = [
    ['IA1', ia1, 'IA2', ia2],
    ['IA2', ia2, 'END_SEM', endSem],
  ];
  const comparisons: AssessmentComparison[] = pairs.map(([from, fromVal, to, toVal]) => {
    const { deltaPercentage, direction } = classifyDirection(fromVal.percentage, toVal.percentage);
    return {
      from,
      to,
      fromPercentage: fromVal.percentage,
      toPercentage: toVal.percentage,
      deltaPercentage,
      direction,
    };
  });

  // Band preference: the End Semester is the summative assessment, so it leads
  // when present; otherwise fall back to the strongest recorded internal.
  const statusBasis = endSem.percentage ?? ia2.percentage ?? ia1.percentage;
  const band = bandFor(statusBasis);

  const updated = row.updatedAt ? new Date(row.updatedAt as string | number | Date) : null;

  return {
    semesterNumber: row.semesterNumber,
    subjectCode: row.subjectCode,
    subjectName: row.subjectName,
    ia1,
    ia2,
    endSem,
    internalTotal,
    internalPercentage:
      internalTotal !== null && internalMax > 0 ? percentageOf(internalTotal, internalMax) : null,
    totalOfRecorded,
    // `recordedMax` is retained in the object shape only through totalOfRecorded;
    // the component count is what the UI needs to label completeness.
    recordedComponents: recorded.length,
    comparisons,
    status: band.status,
    statusLabel: band.label,
    statusPercentage: statusBasis,
    lastUpdatedAt: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : null,
    updatedByName: row.updatedByName || '',
  };
}

/* ==========================================================================
 * Whole-collection aggregation
 * ========================================================================== */

/**
 * Compute the complete performance analysis for one student.
 *
 * @param rows every stored `InternalMark` row for the student, already scoped
 *             by the caller's authorisation (see academic-performance.controller)
 */
export function computeAcademicPerformance(rows: any[]): AcademicPerformance {
  const subjects: SubjectPerformance[] = rows.map((row) => buildSubjectPerformance(row));

  // Ascending, de-duplicated semester list.
  const semesterSet = new Set<number>();
  for (const s of subjects) semesterSet.add(s.semesterNumber);
  const semesters = Array.from(semesterSet).sort((a, b) => a - b);

  const assessments: AssessmentAggregate[] = ASSESSMENT_ORDER.map((markType) => {
    const key = markType === 'END_SEM' ? 'endSem' : markType.toLowerCase();
    const percentages = subjects.map((s) => (s as any)[key].percentage as number | null);
    const recorded = percentages.filter((p) => p !== null).length;
    return {
      markType,
      label: MARK_TYPE_LABEL[markType],
      max: MARK_TYPE_MAX[markType],
      recorded,
      missing: subjects.length - recorded,
      averagePercentage: meanOf(percentages),
    };
  });

  const internalPercentages = subjects.flatMap((s) => [
    s.ia1.percentage,
    s.ia2.percentage,
  ]);
  const endSemPercentages = subjects.map((s) => s.endSem.percentage);

  const tally = (comparisons: AssessmentComparison[]): DirectionTally => {
    const t: DirectionTally = { improved: 0, declined: 0, unchanged: 0, insufficientData: 0 };
    for (const c of comparisons) {
      if (c.direction === 'IMPROVED') t.improved++;
      else if (c.direction === 'DECLINED') t.declined++;
      else if (c.direction === 'UNCHANGED') t.unchanged++;
      else t.insufficientData++;
    }
    return t;
  };

  const trend: SemesterTrendPoint[] = semesters.map((semesterNumber) => {
    const inSemester = subjects.filter((s) => s.semesterNumber === semesterNumber);
    return {
      semesterNumber,
      subjectCount: inSemester.length,
      ia1Percentage: meanOf(inSemester.map((s) => s.ia1.percentage)),
      ia2Percentage: meanOf(inSemester.map((s) => s.ia2.percentage)),
      internalPercentage: meanOf(inSemester.flatMap((s) => [s.ia1.percentage, s.ia2.percentage])),
      endSemPercentage: meanOf(inSemester.map((s) => s.endSem.percentage)),
    };
  });

  const recordedInternalCount = internalPercentages.filter((p) => p !== null).length;
  const recordedEndSemCount = endSemPercentages.filter((p) => p !== null).length;

  return {
    summary: {
      totalSubjects: subjects.length,
      semesters,
      subjectsRecorded: subjects.length,
      assessments,
      internal: {
        recorded: recordedInternalCount,
        missing: subjects.length * 2 - recordedInternalCount,
        averagePercentage: meanOf(internalPercentages),
      },
      endSemester: {
        recorded: recordedEndSemCount,
        missing: subjects.length - recordedEndSemCount,
        averagePercentage: meanOf(endSemPercentages),
      },
      ia1ToIa2: tally(subjects.map((s) => s.comparisons[0])),
      ia2ToEndSem: tally(subjects.map((s) => s.comparisons[1])),
    },
    subjects,
    trend,
    thresholds: THRESHOLDS,
  };
}
