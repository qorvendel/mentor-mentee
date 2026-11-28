import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  calculateStudyYear,
  getStudyYear,
  getAcademicYearStart,
  getAdmissionStartYear,
  currentAcademicYear,
  studentMatchesBatchYear,
} from '../utils/academicYear.util.js';

describe('Academic Year Calculation', () => {
  // Standard 4-year course, UG
  it('Batch 2024-2028 for AY 2026-2027 should be III Year', () => {
    const result = calculateStudyYear(
      { batch: { name: '2024-2028', startYear: 2024, endYear: 2028 } },
      { academicYear: '2026-2027' }
    );
    assert.strictEqual(result, 3);
  });

  it('Batch 2025-2029 for AY 2026-2027 should be II Year', () => {
    const result = calculateStudyYear(
      { batch: { name: '2025-2029', startYear: 2025, endYear: 2029 } },
      { academicYear: '2026-2027' }
    );
    assert.strictEqual(result, 2);
  });

  it('Batch 2026-2030 for AY 2026-2027 should be I Year', () => {
    const result = calculateStudyYear(
      { batch: { name: '2026-2030', startYear: 2026, endYear: 2030 } },
      { academicYear: '2026-2027' }
    );
    assert.strictEqual(result, 1);
  });

  it('Batch 2023-2027 for AY 2026-2027 should be IV Year', () => {
    const result = calculateStudyYear(
      { batch: { name: '2023-2027', startYear: 2023, endYear: 2027 } },
      { academicYear: '2026-2027' }
    );
    assert.strictEqual(result, 4);
  });

  // Progression across academic years for batch 2024-2028
  it('Batch 2024-2028 progresses correctly across years', () => {
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2024 } }, { academicYear: '2024-2025' }), 1);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2024 } }, { academicYear: '2025-2026' }), 2);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2024 } }, { academicYear: '2026-2027' }), 3);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2024 } }, { academicYear: '2027-2028' }), 4);
    // Beyond course duration
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2024 } }, { academicYear: '2028-2029' }), null);
  });

  it('Batch 2025-2029 follows progression', () => {
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2025 } }, { academicYear: '2025-2026' }), 1);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2025 } }, { academicYear: '2026-2027' }), 2);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2025 } }, { academicYear: '2027-2028' }), 3);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2025 } }, { academicYear: '2028-2029' }), 4);
    assert.strictEqual(calculateStudyYear({ batch: { startYear: 2025 } }, { academicYear: '2029-2030' }), null);
  });

  // Invalid/missing data cases
  it('Returns null for missing admission year', () => {
    const result = calculateStudyYear({}, { academicYear: '2026-2027' });
    assert.strictEqual(result, null);
  });

  it('Returns null for missing academic year', () => {
    const result = calculateStudyYear({ batch: { startYear: 2024 } }, {});
    assert.strictEqual(result, null);
  });

  it('Returns null if admission year after academic year', () => {
    const result = calculateStudyYear({ batch: { startYear: 2027 } }, { academicYear: '2026-2027' });
    assert.strictEqual(result, null);
  });

  it('getStudyYear returns unknown for invalid data', () => {
    const result = getStudyYear({}, { academicYear: '2026-2027' });
    assert.strictEqual(result.year, null);
    assert.strictEqual(result.source, 'unknown');
  });

  // ── currentAcademicYear helper ─────────────────────────────────────────────
  it('currentAcademicYear uses the July–June convention', () => {
    assert.strictEqual(currentAcademicYear(new Date('2026-10-21T00:00:00Z')), '2026-2027');
    assert.strictEqual(currentAcademicYear(new Date('2026-07-01T00:00:00Z')), '2026-2027');
    assert.strictEqual(currentAcademicYear(new Date('2026-06-30T00:00:00Z')), '2025-2026');
    assert.strictEqual(currentAcademicYear(new Date('2027-01-15T00:00:00Z')), '2026-2027');
  });

  it('Study year advances automatically when the academic year advances', () => {
    // Same batch, different academic years -> different (correct) study years.
    assert.strictEqual(
      calculateStudyYear({ batch: { startYear: 2024 } }, { currentAcademicYear: currentAcademicYear(new Date('2026-10-01T00:00:00Z')) }),
      3
    );
    assert.strictEqual(
      calculateStudyYear({ batch: { startYear: 2024 } }, { currentAcademicYear: currentAcademicYear(new Date('2027-10-01T00:00:00Z')) }),
      4
    );
  });

  it('Lateral-entry admission year is used when no batch is present', () => {
    assert.strictEqual(
      calculateStudyYear(
        { isLateralEntry: true, lateralEntryAdmissionYear: 2024 },
        { academicYear: '2026-2027' }
      ),
      3
    );
  });

  it('getAdmissionStartYear prefers batch.startYear, then parses the batch name', () => {
    assert.strictEqual(getAdmissionStartYear({ batch: { startYear: 2024, name: '2023-2027' } }), 2024);
    assert.strictEqual(getAdmissionStartYear({ batch: { name: '2023-2027' } }), 2023);
    assert.strictEqual(getAdmissionStartYear({ admissionYear: 2025 }), 2025);
    assert.strictEqual(getAdmissionStartYear({}), null);
  });

  it('getAcademicYearStart parses a single or range year string', () => {
    assert.strictEqual(getAcademicYearStart('2026-2027'), 2026);
    assert.strictEqual(getAcademicYearStart('2026'), 2026);
    assert.strictEqual(getAcademicYearStart('not a year'), null);
    assert.strictEqual(getAcademicYearStart(''), null);
    assert.strictEqual(getAcademicYearStart(null), null);
  });

  it('Beyond course duration resolves to unknown rather than a guessed year', () => {
    const result = getStudyYear({ batch: { startYear: 2022 } }, { academicYear: '2026-2027' });
    assert.strictEqual(result.year, null);
    assert.strictEqual(result.source, 'unknown');
  });

  // ── studentMatchesBatchYear — the ONE shared class-membership rule ─────────
  //
  // This is the predicate every class-context surface uses (class list, roster,
  // subjects, marks entry, bulk template/report/export), so a student can never
  // appear in a class in one place and be missing from the same class elsewhere.
  it('class membership is batch-derived for AY 2026-2027 (the four documented batches)', () => {
    const ctx = { academicYearForCalendar: '2026-2027' };
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2024-2028', startYear: 2024 } }, { year: 3, ...ctx }), true);
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2025-2029', startYear: 2025 } }, { year: 2, ...ctx }), true);
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2026-2030', startYear: 2026 } }, { year: 1, ...ctx }), true);
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2023-2027', startYear: 2023 } }, { year: 4, ...ctx }), true);
  });

  it('a stale stored year never changes class membership', () => {
    // Batch 2024-2028 is III Year in AY 2026-2027 regardless of the stored year.
    const stale = { batch: { name: '2024-2028', startYear: 2024 }, year: 1, section: 'A' };
    assert.strictEqual(studentMatchesBatchYear(stale, { year: 3, academicYearForCalendar: '2026-2027' }), true);
    assert.strictEqual(studentMatchesBatchYear(stale, { year: 1, academicYearForCalendar: '2026-2027' }), false);
  });

  it('membership narrows by section (case-insensitive) and cohort', () => {
    const ctx = { academicYearForCalendar: '2026-2027' };
    const s = { batch: { name: '2024-2028', startYear: 2024 }, section: 'a' };
    assert.strictEqual(studentMatchesBatchYear(s, { year: 3, section: 'A', ...ctx }), true);
    assert.strictEqual(studentMatchesBatchYear(s, { year: 3, section: 'B', ...ctx }), false);
    assert.strictEqual(studentMatchesBatchYear(s, { year: 3, academicYear: '2024-2028', ...ctx }), true);
    assert.strictEqual(studentMatchesBatchYear(s, { year: 3, academicYear: '2025-2029', ...ctx }), false);
  });

  it('membership is false for missing/malformed batch or a beyond-duration cohort', () => {
    const ctx = { academicYearForCalendar: '2026-2027' };
    assert.strictEqual(studentMatchesBatchYear({}, { year: 3, ...ctx }), false);
    assert.strictEqual(studentMatchesBatchYear(null, { year: 3, ...ctx }), false);
    assert.strictEqual(studentMatchesBatchYear({ batch: null }, { year: 3, ...ctx }), false);
    // 2022-2026 is past the 4-year duration in AY 2026-2027 -> never a numbered year.
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2022-2026', startYear: 2022 } }, { year: 4, ...ctx }), false);
    // Admission after the selected academic year -> not a valid enrolled year.
    assert.strictEqual(studentMatchesBatchYear({ batch: { name: '2027-2031', startYear: 2027 } }, { year: 1, ...ctx }), false);
  });

  it('membership advances automatically when the academic calendar advances', () => {
    const b = { batch: { name: '2024-2028', startYear: 2024 }, section: 'A' };
    assert.strictEqual(studentMatchesBatchYear(b, { year: 3, academicYearForCalendar: '2026-2027' }), true);
    assert.strictEqual(studentMatchesBatchYear(b, { year: 3, academicYearForCalendar: '2027-2028' }), false);
    assert.strictEqual(studentMatchesBatchYear(b, { year: 4, academicYearForCalendar: '2027-2028' }), true);
  });
});
