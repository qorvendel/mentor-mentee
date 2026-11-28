import React, { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type AcademicPerformance,
  type AcademicSubjectPerformance,
  type AcademicSemesterTrendPoint,
  type AcademicAssessmentAggregate,
  type AcademicDirectionTally,
  type TrendDirection,
} from '../../api/client';
import { EmptyState } from '../common/EmptyState';
import { PageHeader } from '../common/PageHeader';
import {
  BarChart3,
  RefreshCw,
  TrendingUp,
  TrendingDown,
  Minus,
  CircleDashed,
  BookOpenCheck,
  AlertTriangle,
} from 'lucide-react';

/**
 * ============================================================================
 * ACADEMIC PERFORMANCE INTELLIGENCE — shared read-only panel
 * ============================================================================
 * ONE component serves both the student's own Academics tab and the mentor's
 * Academic Details tab. It is a pure consumer of the server-computed
 * `GET /api/marks/student/:id/performance` payload.
 *
 * CALCULATION OWNERSHIP
 *   The server performs every percentage, average, direction and band
 *   (`academic-performance.service.ts`). This component renders the values as
 *   received and NEVER recomputes them, so the UI cannot disagree with the
 *   official record-book PDF or with the API.
 *
 * MISSING DATA
 *   A component that has not been entered arrives as `null` and is displayed as
 *   "—" with the word "Awaiting", never as 0. Averages already exclude missing
 *   components server-side, so a blank never drags a score down.
 *
 * CHARTS
 *   The project ships no charting dependency (see `PrincipalCharts.tsx`), so
 *   every chart here is a small, dependency-free CSS/SVG bar or column built
 *   from the server's numbers. A series with no records renders an EmptyState.
 *
 * ACCESSIBILITY
 *   Charts carry `role="img"` + `aria-label`, tables use scoped headers, and
 *   every direction is conveyed by an ICON AND A WORD — never colour alone.
 */

interface Props {
  studentId: string;
  registerNumber?: string;
  /** 'student' (own record) or 'mentor' (assigned mentee) tunes the subtitle. */
  variant?: 'student' | 'mentor';
}

/* --------------------------------------------------------------- helpers */

const fmtPct = (value: number | null | undefined): string =>
  value === null || value === undefined ? '—' : `${value}%`;

const fmtMark = (mark: number | null, max: number): string =>
  mark === null ? '—' : `${mark}/${max}`;

/** Icon + word + tone for a direction. Colour is never the only signal. */
function directionMeta(direction: TrendDirection): {
  symbol: string;
  label: string;
  color: string;
  background: string;
  border: string;
  icon: React.ReactNode;
} {
  switch (direction) {
    case 'IMPROVED':
      return {
        symbol: '▲',
        label: 'Improved',
        color: 'var(--tone-success-fg)',
        background: 'var(--tone-success-bg)',
        border: 'var(--tone-success-border)',
        icon: <TrendingUp size={12} aria-hidden="true" />,
      };
    case 'DECLINED':
      return {
        symbol: '▼',
        label: 'Declined',
        color: 'var(--tone-danger-fg)',
        background: 'var(--tone-danger-bg)',
        border: 'var(--tone-danger-border)',
        icon: <TrendingDown size={12} aria-hidden="true" />,
      };
    case 'UNCHANGED':
      return {
        symbol: '●',
        label: 'No change',
        color: 'var(--text-secondary)',
        background: 'var(--color-slate-100, var(--surface-sunken))',
        border: 'var(--color-slate-200, var(--border-color))',
        icon: <Minus size={12} aria-hidden="true" />,
      };
    default:
      return {
        symbol: '—',
        label: 'Awaiting data',
        color: 'var(--text-tertiary)',
        background: 'var(--color-slate-50, var(--surface-subtle))',
        border: 'var(--color-slate-200, var(--border-color))',
        icon: <CircleDashed size={12} aria-hidden="true" />,
      };
  }
}

const DirectionBadge: React.FC<{ direction: TrendDirection; delta?: number | null }> = ({
  direction,
  delta,
}) => {
  const m = directionMeta(direction);
  return (
    <span
      className="ap-direction"
      style={{ color: m.color, background: m.background, borderColor: m.border }}
      title={
        direction === 'INSUFFICIENT_DATA'
          ? 'Not enough recorded marks to compare these assessments.'
          : `${m.label}${typeof delta === 'number' ? ` (${delta > 0 ? '+' : ''}${delta}%)` : ''}`
      }
    >
      {m.icon}
      <span aria-hidden="true">{m.symbol}</span>
      <span>
        {m.label}
        {typeof delta === 'number' && direction !== 'UNCHANGED' && direction !== 'INSUFFICIENT_DATA'
          ? ` ${delta > 0 ? '+' : ''}${delta}%`
          : ''}
      </span>
    </span>
  );
};

/** Percentage band chip. The label comes from the server's band table. */
const BandChip: React.FC<{ status: string | null; label: string | null; pct: number | null }> = ({
  status,
  label,
  pct,
}) => {
  if (!status || !label) {
    return (
      <span className="ap-band ap-band-none" title="No assessment percentage is recorded yet.">
        — Not assessed
      </span>
    );
  }
  const tone: Record<string, { bg: string; fg: string; border: string }> = {
    DISTINCTION: { bg: 'var(--tone-success-bg)', fg: 'var(--tone-success-fg)', border: 'var(--tone-success-border)' },
    FIRST_CLASS: { bg: 'var(--tone-info-bg)', fg: 'var(--tone-info-fg)', border: 'var(--tone-info-border)' },
    SECOND_CLASS: { bg: 'var(--tone-info-bg)', fg: 'var(--tone-info-fg)', border: 'var(--tone-info-border)' },
    PASS: { bg: 'var(--tone-warning-bg)', fg: 'var(--tone-warning-fg)', border: 'var(--tone-warning-border)' },
    NEEDS_IMPROVEMENT: { bg: 'var(--tone-danger-bg)', fg: 'var(--tone-danger-fg)', border: 'var(--tone-danger-border)' },
  };
  const t = tone[status] ?? { bg: 'var(--tone-neutral-bg)', fg: 'var(--tone-neutral-fg)', border: 'var(--tone-neutral-border)' };
  return (
    <span className="ap-band" style={{ background: t.bg, color: t.fg, borderColor: t.border }}>
      {label}
      {pct !== null && <span className="ap-band-pct"> · {pct}%</span>}
    </span>
  );
};

/* ----------------------------------------------------------- summary card */

const SummaryStat: React.FC<{
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}> = ({ label, value, sub, accent = 'var(--color-navy-600, #1D4ED8)' }) => (
  <div className="ap-stat" style={{ borderTop: `3px solid ${accent}` }}>
    <span className="ap-stat-label">{label}</span>
    <span className="ap-stat-value">{value}</span>
    {sub && <span className="ap-stat-sub">{sub}</span>}
  </div>
);

/* ------------------------------------------------------ comparison chart */

/**
 * IA1 vs IA2 vs End Semester average percentages, as CSS bars. Every bar is
 * scaled against 100% (the normalised ceiling), never against raw marks, so
 * the 50-mark and 100-mark scales are shown side by side correctly.
 */
const AssessmentComparisonChart: React.FC<{ assessments: AcademicAssessmentAggregate[] }> = ({
  assessments,
}) => {
  const hasData = assessments.some((a) => a.averagePercentage !== null);
  if (!hasData) {
    return (
      <EmptyState
        compact
        icon={<BarChart3 size={30} />}
        title="No assessment averages yet"
        description="IA1, IA2 and End Semester averages appear once at least one mark is recorded for a subject."
      />
    );
  }

  const barColor: Record<string, string> = {
    IA1: 'linear-gradient(90deg, var(--color-navy-500, #1E3A8A), var(--color-navy-700, #1E40AF))',
    IA2: 'linear-gradient(90deg, var(--color-gold-400, #D4AF37), var(--color-gold-600, #B8860B))',
    END_SEM: 'linear-gradient(90deg, var(--color-info-500, #0EA5E9), var(--color-info-600, #0284C7))',
  };

  return (
    <div className="ap-bars" role="list">
      {assessments.map((a) => {
        const pct = a.averagePercentage;
        const label = `${a.label} (out of ${a.max})`;
        return (
          <div className="ap-bar-row" role="listitem" key={a.markType}>
            <span className="ap-bar-name">{label}</span>
            <div
              className="ap-bar-track"
              role="img"
              aria-label={
                pct === null
                  ? `${label}: no marks recorded`
                  : `${label}: average ${pct} percent across ${a.recorded} recorded subject${a.recorded === 1 ? '' : 's'}`
              }
            >
              {pct === null ? (
                <div className="ap-bar-missing">not recorded</div>
              ) : (
                <div className="ap-bar-fill" style={{ width: `${Math.min(100, pct)}%`, background: barColor[a.markType] }} />
              )}
            </div>
            <span className="ap-bar-value">{fmtPct(pct)}</span>
            <span className="ap-bar-meta">
              {a.recorded} recorded{a.missing > 0 ? ` · ${a.missing} awaiting` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
};

/* ------------------------------------------------------------- trend chart */

/**
 * Per-semester trend: internal average vs End Semester average as grouped
 * columns. A semester with no value for a series is left as an explicit gap
 * (and labelled in the accessible description), never drawn as zero.
 */
const TrendChart: React.FC<{ trend: AcademicSemesterTrendPoint[] }> = ({ trend }) => {
  const hasData = trend.some((t) => t.internalPercentage !== null || t.endSemPercentage !== null);
  if (!hasData) {
    return (
      <EmptyState
        compact
        icon={<TrendingUp size={30} />}
        title="No semester trend yet"
        description="A performance trend across semesters appears once internal or end-semester marks are recorded."
      />
    );
  }

  const described = trend
    .map(
      (t) =>
        `Semester ${t.semesterNumber}: internal ${t.internalPercentage === null ? 'not recorded' : `${t.internalPercentage}%`}, end semester ${t.endSemPercentage === null ? 'not recorded' : `${t.endSemPercentage}%`}`
    )
    .join('. ');

  return (
    <div className="ap-trend">
      <div className="ap-legend">
        <span>
          <span className="ap-legend-dot" style={{ background: 'var(--color-gold-500, #D4AF37)' }} aria-hidden="true" />
          Internal average (IA1 + IA2)
        </span>
        <span>
          <span className="ap-legend-dot" style={{ background: 'var(--color-info-500, #0EA5E9)' }} aria-hidden="true" />
          End Semester average
        </span>
      </div>
      <div className="ap-trend-cols" role="img" aria-label={`Semester performance trend. ${described}`}>
        {trend.map((t) => (
          <div className="ap-trend-group" key={t.semesterNumber}>
            <div className="ap-trend-bars">
              <div className="ap-trend-slot" title={`Internal average: ${fmtPct(t.internalPercentage)}`}>
                {t.internalPercentage === null ? (
                  <span className="ap-trend-gap" aria-hidden="true">—</span>
                ) : (
                  <div
                    className="ap-trend-col"
                    style={{ height: `${Math.max(3, Math.min(100, t.internalPercentage))}%`, background: 'linear-gradient(180deg, var(--color-gold-400, #D4AF37), var(--color-gold-600, #B8860B))' }}
                  />
                )}
                <span className="ap-trend-num">{fmtPct(t.internalPercentage)}</span>
              </div>
              <div className="ap-trend-slot" title={`End Semester average: ${fmtPct(t.endSemPercentage)}`}>
                {t.endSemPercentage === null ? (
                  <span className="ap-trend-gap" aria-hidden="true">—</span>
                ) : (
                  <div
                    className="ap-trend-col"
                    style={{ height: `${Math.max(3, Math.min(100, t.endSemPercentage))}%`, background: 'linear-gradient(180deg, var(--color-info-500, #0EA5E9), var(--color-info-600, #0284C7))' }}
                  />
                )}
                <span className="ap-trend-num">{fmtPct(t.endSemPercentage)}</span>
              </div>
            </div>
            <span className="ap-trend-label">
              Sem {t.semesterNumber}
              <span className="ap-trend-sub">{t.subjectCount} subj</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------- tally row */

const TallyRow: React.FC<{ title: string; tally: AcademicDirectionTally }> = ({ title, tally }) => (
  <div className="ap-tally">
    <span className="ap-tally-title">{title}</span>
    <div className="ap-tally-items">
      <span className="ap-tally-item" style={{ color: 'var(--tone-success-fg)' }}>
        <TrendingUp size={12} aria-hidden="true" /> ▲ {tally.improved} improved
      </span>
      <span className="ap-tally-item" style={{ color: 'var(--tone-danger-fg)' }}>
        <TrendingDown size={12} aria-hidden="true" /> ▼ {tally.declined} declined
      </span>
      <span className="ap-tally-item" style={{ color: 'var(--text-secondary)' }}>
        <Minus size={12} aria-hidden="true" /> ● {tally.unchanged} unchanged
      </span>
      <span className="ap-tally-item" style={{ color: 'var(--text-tertiary)' }}>
        <CircleDashed size={12} aria-hidden="true" /> — {tally.insufficientData} awaiting
      </span>
    </div>
  </div>
);

/* -------------------------------------------------------------- the panel */

export const AcademicPerformancePanel: React.FC<Props> = ({
  studentId,
  registerNumber,
  variant = 'student',
}) => {
  const [data, setData] = useState<AcademicPerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await api.marks.getStudentPerformance(studentId);
      setData(res.data.performance);
    } catch (err: any) {
      setLoadError(
        err instanceof ApiError ? err.message : err?.message || 'Could not load academic performance.'
      );
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    load();
  }, [load]);

  /* ------------------------------------------------------------ states */

  if (loading) {
    return (
      <div className="card ap-panel" aria-busy="true">
        <PageHeader
          eyebrow="Academic Performance"
          title="Intelligence Overview"
          subtitle="Loading recorded assessment marks…"
        />
        <div className="ap-skeleton" role="status" aria-label="Loading academic performance">
          <div className="ap-skeleton-stats">
            {[0, 1, 2, 3].map((i) => (
              <div className="ap-skeleton-stat" key={i} />
            ))}
          </div>
          <div className="ap-skeleton-chart" />
          <div className="ap-skeleton-table">
            {[0, 1, 2].map((i) => (
              <div className="ap-skeleton-row" key={i} />
            ))}
          </div>
          <span className="ap-sr-only">Loading academic performance…</span>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="card ap-panel">
        <PageHeader eyebrow="Academic Performance" title="Intelligence Overview" />
        <div className="ap-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <strong>Could not load academic performance.</strong>
            <div className="ap-error-detail">{loadError}</div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            <RefreshCw size={13} aria-hidden="true" /> Try again
          </button>
        </div>
      </div>
    );
  }

  const perf = data;
  const isEmpty = !perf || perf.summary.totalSubjects === 0;

  if (isEmpty) {
    return (
      <div className="card ap-panel">
        <PageHeader
          eyebrow="Academic Performance"
          title="Intelligence Overview"
          subtitle={
            registerNumber
              ? `IA1, IA2 and End Semester performance for ${registerNumber}.`
              : 'IA1, IA2 and End Semester performance.'
          }
          actions={
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={load}
              style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
              disabled={loading}
            >
              <RefreshCw size={14} /> Refresh
            </button>
          }
        />
        <EmptyState
          icon={<BookOpenCheck size={30} />}
          title="No assessment marks recorded yet"
          description="Subject-wise IA1, IA2 and End Semester marks appear here as soon as your mentor records them during an active mark-entry period. Nothing is shown until real marks exist."
          action={
            variant === 'mentor' ? (
              <span className="ap-hint">
                Record marks from the Internal Assessment Marks panel below during an open mark-entry
                window.
              </span>
            ) : undefined
          }
        />
      </div>
    );
  }

  const { summary, subjects, trend, thresholds } = perf;
  const a = Object.fromEntries(summary.assessments.map((x) => [x.markType, x]));
  const ia1 = a.IA1;
  const ia2 = a.IA2;
  const endSem = a.END_SEM;

  return (
    <div className="card ap-panel">
      <PageHeader
        eyebrow="Academic Performance"
        title="Intelligence Overview"
        subtitle={
          registerNumber
            ? `Subject-wise IA1 / 50, IA2 / 50 and End Semester / 100 performance for ${registerNumber}. Percentages are normalised per assessment; missing marks are never counted as zero.`
            : 'Subject-wise IA1 / 50, IA2 / 50 and End Semester / 100 performance. Percentages are normalised per assessment; missing marks are never counted as zero.'
        }
        actions={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={load}
            style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
            disabled={loading}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      {/* ------------------------------------------------ summary stats */}
      <div className="ap-stats" role="group" aria-label="Overall academic performance summary">
        <SummaryStat label="Subjects analysed" value={String(summary.totalSubjects)} sub={`across ${summary.semesters.length} semester${summary.semesters.length === 1 ? '' : 's'}`} accent="var(--color-navy-600, #1D4ED8)" />
        <SummaryStat label="IA1 average" value={fmtPct(ia1?.averagePercentage)} sub={`of ${ia1?.max} · ${ia1?.recorded} recorded`} accent="var(--color-navy-500, #1E3A8A)" />
        <SummaryStat label="IA2 average" value={fmtPct(ia2?.averagePercentage)} sub={`of ${ia2?.max} · ${ia2?.recorded} recorded`} accent="var(--color-gold-500, #D4AF37)" />
        <SummaryStat label="End Semester average" value={fmtPct(endSem?.averagePercentage)} sub={`of ${endSem?.max} · ${endSem?.recorded} recorded`} accent="var(--color-info-500, #0EA5E9)" />
        <SummaryStat
          label="Internal standing (IA1+IA2)"
          value={fmtPct(summary.internal.averagePercentage)}
          sub={`${summary.internal.recorded} recorded · ${summary.internal.missing} awaiting`}
          accent="var(--color-navy-700, #1E40AF)"
        />
      </div>

      {/* --------------------------------------------------- two charts */}
      <div className="ap-charts">
        <section className="ap-chart-card" aria-labelledby="ap-compare-title">
          <h4 id="ap-compare-title" className="ap-chart-title">
            <BarChart3 size={15} aria-hidden="true" /> Assessment comparison
          </h4>
          <AssessmentComparisonChart assessments={summary.assessments} />
        </section>
        <section className="ap-chart-card" aria-labelledby="ap-trend-title">
          <h4 id="ap-trend-title" className="ap-chart-title">
            <TrendingUp size={15} aria-hidden="true" /> Performance trend by semester
          </h4>
          <TrendChart trend={trend} />
        </section>
      </div>

      {/* ----------------------------------------- improvement analysis */}
      <section className="ap-analysis" aria-labelledby="ap-analysis-title">
        <h4 id="ap-analysis-title" className="ap-chart-title">
          <TrendingUp size={15} aria-hidden="true" /> Subject improvement analysis
        </h4>
        <TallyRow title="IA1 → IA2" tally={summary.ia1ToIa2} />
        <TallyRow title="IA2 → End Semester" tally={summary.ia2ToEndSem} />
        <p className="ap-note">
          A change counts as improvement or decline only when it moves by at least{' '}
          <strong>{thresholds.significantChangePctPoints} percentage points</strong>; smaller moves are
          reported as unchanged. Comparisons use normalised percentages, so IA1/IA2 (out of{' '}
          {ia1?.max}) are never compared against End Semester (out of {endSem?.max}) as raw scores.
        </p>
      </section>

      {/* -------------------------------------------- subject-wise table */}
      <section aria-labelledby="ap-table-title">
        <h4 id="ap-table-title" className="ap-chart-title">
          <BookOpenCheck size={15} aria-hidden="true" /> Subject-wise marks
        </h4>
        <div className="table-responsive">
          <table className="table ap-table">
            <caption className="ap-sr-only">
              Subject-wise IA1, IA2 and End Semester marks with normalised percentages, direction of
              change and performance band.
            </caption>
            <thead>
              <tr>
                <th scope="col">Sem</th>
                <th scope="col">Subject</th>
                <th scope="col">IA1 / 50</th>
                <th scope="col">IA2 / 50</th>
                <th scope="col">End Sem / 100</th>
                <th scope="col">Total (recorded)</th>
                <th scope="col">IA1 → IA2</th>
                <th scope="col">IA2 → End Sem</th>
                <th scope="col">Performance</th>
              </tr>
            </thead>
            <tbody>
              {subjects.map((s: AcademicSubjectPerformance) => (
                <tr key={`${s.semesterNumber}-${s.subjectCode}`}>
                  <td style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>Sem {s.semesterNumber}</td>
                  <td>
                    <div className="ap-subject">
                      <code>{s.subjectCode}</code>
                      <span className="ap-subject-name">{s.subjectName || '—'}</span>
                      {s.recordedComponents < 3 && (
                        <span className="ap-awaiting">
                          {s.recordedComponents} of 3 recorded
                        </span>
                      )}
                    </div>
                  </td>
                  <ApMarkCell value={s.ia1} />
                  <ApMarkCell value={s.ia2} />
                  <ApMarkCell value={s.endSem} />
                  <td style={{ textAlign: 'center', fontWeight: 700 }}>
                    {s.totalOfRecorded === null ? (
                      <span title="No component has been recorded for this subject yet.">—</span>
                    ) : (
                      s.totalOfRecorded
                    )}
                  </td>
                  <td>
                    <DirectionBadge direction={s.comparisons[0].direction} delta={s.comparisons[0].deltaPercentage} />
                  </td>
                  <td>
                    <DirectionBadge direction={s.comparisons[1].direction} delta={s.comparisons[1].deltaPercentage} />
                  </td>
                  <td>
                    <BandChip status={s.status} label={s.statusLabel} pct={s.statusPercentage} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ap-note">
          “Total (recorded)” sums only the components that carry a mark, matching the official
          record-book PDF. A “—” means the mark has not been entered yet — it is not a zero. Band
          labels are a display convention over the assessment percentage:
          {thresholds.bands.map((b) => ` ${b.label} ≥ ${b.minPercentage}%`).join(', ')}.
        </p>
      </section>
    </div>
  );
};

/* ------------------------------------------------------- mark table cell */

const ApMarkCell: React.FC<{ value: AcademicSubjectPerformance['ia1'] }> = ({ value }) => (
  <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
    <div className="ap-mark">
      <span className="ap-mark-value">{fmtMark(value.mark, value.max)}</span>
      <span className={`ap-mark-pct${value.percentage === null ? ' is-missing' : ''}`}>
        {value.percentage === null ? 'awaiting' : `${value.percentage}%`}
      </span>
    </div>
  </td>
);
