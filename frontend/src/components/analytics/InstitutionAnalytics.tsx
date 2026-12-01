import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type AnalyticsOverviewResponse,
  type AnalyticsDrillResponse,
  type AnalyticsDrillKey,
  type AnalyticsAvailability,
  type AnalyticsSeverity,
  type AnalyticsStudentRow,
  type DepartmentAnalytics,
} from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Info,
  ListChecks,
  LoaderCircle,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Target,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import './InstitutionAnalytics.css';

/**
 * ============================================================================
 * INSTITUTION ANALYTICS — one shared, role-aware, READ-ONLY surface (Step 5)
 * ============================================================================
 * ONE component serves the Principal (institution-wide), the Admin
 * (institution-wide) and the HOD (own department only). It is a pure consumer
 * of `GET /api/analytics/overview` and `GET /api/analytics/students`: the
 * SERVER scopes every number to the caller's permission and enforces the role
 * boundary (a HOD's foreign-department filter is a 403, never an empty
 * success). Nothing is aggregated on the client, so the UI can never disagree
 * with the API or leak a record the caller may not see.
 *
 * HONESTY CONTRACT (single-sourced from the engine, never restated here):
 *   available = true  + value 0    -> "the source records exist; none matched"
 *   available = false + value null -> "nothing could be measured (no source rows)"
 * A block with `available: false` renders its `unavailableReason`, NEVER a
 * fabricated zero. This is what keeps "no marks are stored" from masquerading
 * as "everybody scored zero".
 *
 * PRIVACY: only counts and recorded mentoring CATEGORIES are shown. Counselling
 * notes, narratives and private student contact details are never included
 * (the payload ships its own privacy note, rendered verbatim below). A student
 * profile link renders only when the server says the caller may open one
 * (`scope.canOpenStudentProfile`) — the Principal gets no such link.
 */

/** Drill keys mapped to their card + the block figure they reconcile with. */
const DRILL_LABEL: Record<AnalyticsDrillKey, string> = {
  students: 'All students in scope',
  unassigned: 'Students without a mentor',
  'active-arrears': 'Students with active arrears',
  'marks-decline': 'Students with a marks decline',
  'no-marks': 'Students with no recorded marks',
  counselling: 'Students with mentoring sessions',
  'no-counselling': 'Students with no sessions yet',
  achievements: 'Students with verified records',
};

const SEVERITY_ORDER: AnalyticsSeverity[] = ['HIGH', 'MEDIUM', 'LOW'];

/** Filter state shared by the overview and the drill-down. */
interface AnalyticsFilterState {
  departmentId: string;
  semester: string;
  from: string;
  to: string;
  academicYear: string;
}

const EMPTY_FILTERS: AnalyticsFilterState = {
  departmentId: '',
  semester: '',
  from: '',
  to: '',
  academicYear: '',
};

/** UI-only feedback state for the manual Refresh action. */
type RefreshState = 'idle' | 'loading' | 'success';

/** Render one metric value, or an honest "unavailable" chip with the reason. */
const MetricValue: React.FC<{
  block: AnalyticsAvailability;
  value: number | string | null;
  suffix?: string;
  drillKey?: AnalyticsDrillKey;
  onDrill?: (key: AnalyticsDrillKey) => void;
}> = ({ block, value, suffix = '', drillKey, onDrill }) => {
  if (!block.available) {
    return (
      <span className="aa-unavailable" title={block.unavailableReason || undefined}>
        <Info size={13} aria-hidden="true" /> Not recorded
      </span>
    );
  }
  if (drillKey && onDrill) {
    return (
      <button
        type="button"
        className="aa-metric-link"
        onClick={() => onDrill(drillKey)}
        title={DRILL_LABEL[drillKey]}
      >
        {value}
        {suffix}
      </button>
    );
  }
  return (
    <span className="aa-metric-value">
      {value}
      {suffix}
    </span>
  );
};

/** Presentation-only variants for the KPI cards. No metric semantics here. */
type KpiTone = 'navy' | 'gold' | 'slate' | 'amber' | 'green';

/** Consistent KPI card shell; all values and hints are supplied by the server payload. */
const KpiCard: React.FC<{
  icon: React.ReactNode;
  label: string;
  block: AnalyticsAvailability;
  value: number | string | null;
  suffix?: string;
  hint: React.ReactNode;
  drillKey?: AnalyticsDrillKey;
  onDrill?: (key: AnalyticsDrillKey) => void;
  tone?: KpiTone;
}> = ({ icon, label, block, value, suffix, hint, drillKey, onDrill, tone = 'navy' }) => (
  <article className={`aa-kpi aa-kpi-${tone}`}>
    <div className="aa-kpi-top">
      <span className="aa-kpi-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="aa-kpi-label">{label}</span>
      <span
        className={`aa-kpi-status ${block.available ? 'is-available' : 'is-unavailable'}`}
        title={
          block.available
            ? 'Source records are available for this block'
            : block.unavailableReason || undefined
        }
      >
        <span className="aa-kpi-status-dot" aria-hidden="true" />
        {block.available ? 'Recorded' : 'Not recorded'}
      </span>
    </div>
    <div className="aa-kpi-value">
      <MetricValue
        block={block}
        value={value}
        suffix={suffix}
        drillKey={drillKey}
        onDrill={onDrill}
      />
    </div>
    <div className="aa-kpi-hint">{hint}</div>
  </article>
);

/** One server-provided availability flag, shown as a compact status dot. */
const AvailabilityDot: React.FC<{ label: string; block: AnalyticsAvailability }> = ({ label, block }) => {
  const text = block.available
    ? `${label}: recorded`
    : `${label}: ${block.unavailableReason || 'not recorded'}`;
  return (
    <span
      className={`aa-availability-dot ${block.available ? 'is-available' : 'is-unavailable'}`}
      role="img"
      aria-label={text}
      title={text}
    />
  );
};

/**
 * Small bar chart for values already computed by the server. It never derives
 * a rank or a score: each bar width is the server's own percentage.
 */
const MiniBarChart: React.FC<{
  title: string;
  note: string;
  rows: { id: string; label: string; value: number; display: string }[];
}> = ({ title, note, rows }) => (
  <div className="aa-mini-chart">
    <div className="aa-mini-chart-head">
      <span className="aa-mini-chart-title">{title}</span>
      <span className="aa-mini-chart-note">{note}</span>
    </div>
    <div className="aa-mini-chart-rows">
      {rows.map((row) => {
        const width = Math.max(0, Math.min(100, row.value));
        return (
          <div className="aa-bar-row" key={row.id}>
            <span className="aa-bar-label" title={row.label}>
              {row.label}
            </span>
            <span
              className="aa-bar-track"
              role="img"
              aria-label={`${row.label}: ${row.display}`}
            >
              <span className="aa-bar-fill" style={{ width: `${width}%` }} />
            </span>
            <span className="aa-bar-value">{row.display}</span>
          </div>
        );
      })}
    </div>
  </div>
);

/** The drill-down modal — a server-paginated, searchable list for one metric. */
const DrillModal: React.FC<{
  metric: AnalyticsDrillKey;
  filterQuery: AnalyticsFilterState;
  canOpenStudentProfile: boolean;
  onOpenStudent?: (studentId: string) => void;
  onClose: () => void;
}> = ({ metric, filterQuery, canOpenStudentProfile, onOpenStudent, onClose }) => {
  const toast = useToast();
  const [data, setData] = useState<AnalyticsDrillResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  // Debounce the network query; typing stays instant while the server is asked
  // only after the user pauses (same 300 ms pattern as the other search bars).
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const fetchId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.analytics.getStudents({
        metric,
        departmentId: filterQuery.departmentId || undefined,
        semester: filterQuery.semester ? Number(filterQuery.semester) : undefined,
        from: filterQuery.from || undefined,
        to: filterQuery.to || undefined,
        academicYear: filterQuery.academicYear || undefined,
        q: search || undefined,
        page,
        limit: 20,
      });
      if (id !== fetchId.current) return;
      setData(res.data);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load the detail list.');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [metric, filterQuery, search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  // Escape closes the modal (keyboard accessibility).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="aa-modal" role="dialog" aria-modal="true" aria-label={DRILL_LABEL[metric]}>
      <div className="aa-modal-panel">
        <div className="aa-modal-head">
          <div>
            <h3 className="aa-modal-title">
              <Users size={16} aria-hidden="true" /> {data?.drill.title || DRILL_LABEL[metric]}
            </h3>
            <p className="aa-modal-sub">{data?.drill.definition}</p>
          </div>
          <button type="button" className="aa-modal-close" onClick={onClose} aria-label="Close detail view">
            <X size={18} />
          </button>
        </div>

        <div className="aa-modal-toolbar">
          <label className="aa-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Search register number or name"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              aria-label="Search the detail list"
            />
          </label>
          {data && (
            <span className="aa-modal-count">
              {data.total} student{data.total === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {loading && <div className="aa-loading">Loading the detail list…</div>}
        {error && !loading && (
          <div className="aa-error">
            {error}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && data && data.students.length === 0 && (
          <EmptyState
            icon={<Users size={28} />}
            title="No students match this view"
            description={
              search
                ? 'No student in this scope matches that register number or name.'
                : 'No student in the current scope falls into this category. This is a genuine empty result, not a loading error.'
            }
          />
        )}

        {!loading && !error && data && data.students.length > 0 && (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Register</th>
                  <th>Student</th>
                  <th>Department</th>
                  <th>Mentor</th>
                  <th className="aa-num">Internal %</th>
                  <th className="aa-num">Active arrears</th>
                  <th className="aa-num">Declines</th>
                  <th className="aa-num">Warnings</th>
                  <th className="aa-num">Sessions</th>
                  <th className="aa-num">Verified</th>
                </tr>
              </thead>
              <tbody>
                {data.students.map((row: AnalyticsStudentRow) => (
                  <tr key={row.id}>
                    <td className="aa-mono">{row.registerNumber}</td>
                    <td>
                      {canOpenStudentProfile && onOpenStudent ? (
                        <button
                          type="button"
                          className="aa-student-link"
                          onClick={() => {
                            onClose();
                            onOpenStudent(row.id);
                          }}
                          title={`Open ${row.fullName}'s profile`}
                        >
                          {row.fullName}
                        </button>
                      ) : (
                        <span className="aa-student-name">{row.fullName}</span>
                      )}
                      {row.highestSeverity && (
                        <span className={`aa-sev aa-sev-${row.highestSeverity.toLowerCase()}`}>
                          {row.highestSeverity}
                        </span>
                      )}
                    </td>
                    <td>{row.departmentName || '—'}</td>
                    <td>{row.mentorName || <span className="aa-muted">Unassigned</span>}</td>
                    <td className="aa-num">
                      {row.internalPercentage === null ? (
                        <span className="aa-muted" title="No recorded marks">
                          —
                        </span>
                      ) : (
                        `${row.internalPercentage}%`
                      )}
                    </td>
                    <td className="aa-num">{row.activeArrears}</td>
                    <td className="aa-num">{row.marksDecline}</td>
                    <td className="aa-num">{row.warnings}</td>
                    <td className="aa-num">{row.counsellingSessions}</td>
                    <td className="aa-num">
                      {row.verifiedAchievements + row.verifiedCertificates}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && !error && data && data.pages > 1 && (
          <div className="aa-pager">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              <ChevronLeft size={14} /> Previous
            </button>
            <span className="aa-pager-label">
              Page {data.page} of {data.pages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
              disabled={!data.hasMore}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        )}

        {data && (
          <p className="aa-privacy">
            <Info size={13} aria-hidden="true" /> {data.privacyNote}
          </p>
        )}
      </div>
    </div>
  );
};

export const InstitutionAnalytics: React.FC<{
  /**
   * Optional profile hand-off: supplied only by hosts that already own a
   * student-profile view (Admin, HOD). The Principal never passes it, and the
   * server's `canOpenStudentProfile: false` keeps every link out of the DOM
   * regardless.
   */
  onOpenStudent?: (studentId: string) => void;
}> = ({ onOpenStudent }) => {
  const { user } = useAuth();
  const toast = useToast();
  const filterHeadingId = useId();

  const [data, setData] = useState<AnalyticsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<AnalyticsFilterState>(EMPTY_FILTERS);
  const [drill, setDrill] = useState<AnalyticsDrillKey | null>(null);
  const [refreshState, setRefreshState] = useState<RefreshState>('idle');
  const fetchId = useRef(0);
  const refreshTimer = useRef<number | null>(null);

  const isHod = user?.role === 'HOD';

  const filterQuery = useMemo(() => filters, [filters]);

  const load = useCallback(async (options?: { refresh?: boolean }) => {
    const id = ++fetchId.current;
    const manual = options?.refresh === true;
    if (manual) setRefreshState('loading');
    setLoading(true);
    setError(null);
    try {
      const res = await api.analytics.getOverview({
        departmentId: filters.departmentId || undefined,
        semester: filters.semester ? Number(filters.semester) : undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
        academicYear: filters.academicYear || undefined,
      });
      if (id !== fetchId.current) return;
      setData(res.data);
      if (manual) {
        setRefreshState('success');
        if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
        refreshTimer.current = window.setTimeout(() => setRefreshState('idle'), 1800);
      }
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load analytics.');
      if (manual) setRefreshState('idle');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () => () => {
      if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current);
    },
    []
  );

  const handleRefresh = useCallback(() => {
    void load({ refresh: true });
  }, [load]);

  const updateFilter = (key: keyof AnalyticsFilterState, value: string) => {
    if (refreshTimer.current !== null) {
      window.clearTimeout(refreshTimer.current);
      refreshTimer.current = null;
    }
    setRefreshState('idle');
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      // The academic-year preset derives from/to server-side and is mutually
      // exclusive with a manual range, so picking one clears the other.
      if (key === 'academicYear' && value) {
        next.from = '';
        next.to = '';
      }
      if ((key === 'from' || key === 'to') && value) {
        next.academicYear = '';
      }
      return next;
    });
  };

  const hasFilters = Object.values(filters).some(Boolean);
  const scope = data?.scope;
  const overview = data?.overview;
  const available = data?.filters.available;

  if (loading && !data) {
    return (
      <div className="aa-root">
        <PageHeader
          eyebrow="Institution Analytics"
          title="Institution analytics"
          subtitle="Loading the server-computed institutional surface…"
        />
        <div className="aa-loading">Loading analytics…</div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="aa-root">
        <PageHeader
          eyebrow="Institution Analytics"
          title="Institution analytics"
          subtitle="The analytics surface could not be loaded."
        />
        <div className="aa-error">
          {error}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data || !overview) return null;

  /* ------------------------------------------------------------------ blocks */
  const departments: DepartmentAnalytics[] = data.departments || [];
  const visibleDepartments = isHod
    ? departments
    : departments.filter((d) => d.studentCount > 0 || d.facultyCount > 0);

  // The charts below draw ONLY values the server already supplied. Department
  // order is preserved — no client-side ranking or derived department score.
  const shareRows = visibleDepartments
    .filter((d) => d.studentCount > 0)
    .map((d) => ({
      id: d.departmentId,
      label: d.code || d.name,
      value: d.sharePercent,
      display: `${d.sharePercent}%`,
    }));
  const coverageRows = visibleDepartments
    .filter((d) => d.mentorCoverage.available)
    .map((d) => ({
      id: d.departmentId,
      label: d.code || d.name,
      value: d.mentorCoverage.coveragePercent,
      display: `${d.mentorCoverage.coveragePercent}%`,
    }));

  return (
    <div className="aa-root">
      <PageHeader
        eyebrow="Institution Analytics"
        title="Institution analytics"
        subtitle="A role-scoped view of student outcomes, mentoring activity and recorded progress."
        actions={
          <button
            type="button"
            className={`btn btn-secondary btn-sm aa-refresh ${
              refreshState === 'success' ? 'is-success' : ''
            }`}
            onClick={handleRefresh}
            disabled={loading}
            title="Reload the server-computed analytics"
          >
            {refreshState === 'loading' ? (
              <LoaderCircle size={15} className="aa-spin" aria-hidden="true" />
            ) : refreshState === 'success' ? (
              <Check size={15} aria-hidden="true" />
            ) : (
              <RefreshCw size={15} aria-hidden="true" />
            )}
            <span>
              {refreshState === 'loading'
                ? 'Refreshing…'
                : refreshState === 'success'
                  ? 'Updated'
                  : 'Refresh'}
            </span>
          </button>
        }
      />

      {/* Scope banner — makes the enforced, server-side scope explicit. The
          scope's own description lives here (the server's wording, verbatim)
          so the header stays a single, calm line and the banner carries the
          full permission statement. */}
      {scope && (
        <div className={`aa-scope ${scope.canOpenStudentProfile ? '' : 'aa-scope-readonly'}`}>
          <Building2 size={16} aria-hidden="true" />
          <span>
            <strong>{scope.label}.</strong> {scope.description}{' '}
            {scope.canOpenStudentProfile
              ? 'You can open a student profile from the detail lists.'
              : 'This view is read-only — student profile access is not granted for your role.'}
          </span>
        </div>
      )}

      {/* ---- Filters ------------------------------------------------------ */}
      {/* The filter bar is a GRID of five equally sized fields (Department,
          Semester, Academic year, From, To). Its column count follows the
          CONTENT width of the bar, not the viewport, because the 264px admin
          rail changes the available width long before the viewport shrinks —
          so a viewport query would put five fields in a row inside a 696px
          column. The wrapper is the query container; the bar itself cannot
          query itself. */}
      <div className="aa-filters-wrap">
        <section className="aa-filter-panel" aria-labelledby={filterHeadingId}>
          <div className="aa-filter-panel-head">
            <div className="aa-filter-heading">
              <span className="aa-filter-heading-icon" aria-hidden="true">
                <SlidersHorizontal size={16} />
              </span>
              <div>
                <span className="aa-filter-eyebrow">Refine the view</span>
                <h3 id={filterHeadingId}>Filters</h3>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm aa-filter-clear"
              onClick={() => setFilters(EMPTY_FILTERS)}
              disabled={!hasFilters}
            >
              <X size={14} /> Clear filters
            </button>
          </div>
          <div className="aa-filter-scroll">
            <div className="aa-filters" role="group" aria-label="Analytics filters">
              {isHod ? (
                <div className="aa-field">
                  <span className="aa-field-label">Department</span>
                  <span className="aa-filter-fixed" title={scope?.departmentName || 'Your department'}>
                    <Building2 size={14} aria-hidden="true" />{' '}
                    {scope?.departmentName || 'Your department'}
                  </span>
                </div>
              ) : (
                <label className="aa-field">
                  <span className="aa-field-label">Department</span>
                  <select
                    className="aa-select"
                    value={filters.departmentId}
                    onChange={(e) => updateFilter('departmentId', e.target.value)}
                  >
                    <option value="">All departments</option>
                    {(available?.departments || []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} — {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="aa-field">
                <span className="aa-field-label">Semester</span>
                <select
                  className="aa-select"
                  value={filters.semester}
                  onChange={(e) => updateFilter('semester', e.target.value)}
                >
                  <option value="">All semesters</option>
                  {(available?.semesters || []).map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </label>

              <label className="aa-field">
                <span className="aa-field-label">Academic year</span>
                <select
                  className="aa-select"
                  value={filters.academicYear}
                  onChange={(e) => updateFilter('academicYear', e.target.value)}
                  title={available?.academicYear?.note}
                >
                  <option value="">All time</option>
                  {(available?.academicYears || []).map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>

              <label className="aa-field">
                <span className="aa-field-label">From</span>
                <input
                  type="date"
                  className="aa-input"
                  value={filters.from}
                  min={available?.minDate || undefined}
                  max={filters.to || available?.maxDate || undefined}
                  onChange={(e) => updateFilter('from', e.target.value)}
                />
              </label>

              <label className="aa-field">
                <span className="aa-field-label">To</span>
                <input
                  type="date"
                  className="aa-input"
                  value={filters.to}
                  min={filters.from || available?.minDate || undefined}
                  max={available?.maxDate || undefined}
                  onChange={(e) => updateFilter('to', e.target.value)}
                />
              </label>
            </div>
          </div>
        </section>
      </div>

      {/* Active-filter chips + the clear action. The clear button lives with
          the chips (not inside the five-field grid) so the filter grid never
          grows a ragged sixth cell, and "what is active" and "clear it" stay
          in one place. */}
      {hasFilters && (
        <div className="aa-chips">
          <div className="aa-chip-list" aria-live="polite">
            {filters.departmentId && (
              <span className="aa-chip">
                <Building2 size={12} aria-hidden="true" />
                {available?.departments.find((d) => d.id === filters.departmentId)?.name || 'Department'}
              </span>
            )}
            {filters.semester && (
              <span className="aa-chip">
                <GraduationCap size={12} aria-hidden="true" /> Semester {filters.semester}
              </span>
            )}
            {filters.academicYear && (
              <span className="aa-chip">
                <Info size={12} aria-hidden="true" /> A.Y. {filters.academicYear}
              </span>
            )}
            {(filters.from || filters.to) && (
              <span className="aa-chip">
                <Info size={12} aria-hidden="true" /> {filters.from || '…'} → {filters.to || '…'}
              </span>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm aa-clear"
            onClick={() => setFilters(EMPTY_FILTERS)}
          >
            <X size={14} /> Clear filters
          </button>
        </div>
      )}

      {/* ---- KPI grid ------------------------------------------------------ */}
      {/* The grid's column count follows the CONTENT width of the block, not
          the viewport: the 264px admin rail means a 1440px screen only leaves
          ~1110px of column, while a 1024px screen (rail still open) leaves
          ~700px. A fixed `repeat(4, …)` therefore produced a 4/4/2 wrap with
          two dead tracks and pushed the last two cards against the right
          edge. `.aa-kpis-wrap` is the query container so the track count can
          react to the width the cards actually get. */}
      <div className="aa-kpis-wrap">
        <div className="aa-kpis">
          <KpiCard
            icon={<Users size={16} aria-hidden="true" />}
            label="Students"
            block={overview.students}
            value={overview.students.totalStudents}
            drillKey="students"
            onDrill={setDrill}
            tone="navy"
            hint={
              overview.students.available
                ? `${overview.students.inactiveStudents} inactive · ${overview.students.departmentsCovered} departments`
                : overview.students.unavailableReason
            }
          />

          <KpiCard
            icon={<UserCheck size={16} aria-hidden="true" />}
            label="Mentor coverage"
            block={overview.mentorCoverage}
            value={overview.mentorCoverage.coveragePercent}
            suffix="%"
            drillKey={overview.mentorCoverage.unassignedStudents > 0 ? 'unassigned' : undefined}
            onDrill={setDrill}
            tone="gold"
            hint={
              overview.mentorCoverage.available
                ? `${overview.mentorCoverage.assignedMentees} assigned · ${overview.mentorCoverage.unassignedStudents} unassigned`
                : overview.mentorCoverage.unavailableReason
            }
          />

          <KpiCard
            icon={<TrendingDown size={16} aria-hidden="true" />}
            label="Marks decline"
            block={overview.warnings.marksDecline}
            value={overview.warnings.marksDecline.alerts}
            drillKey={overview.warnings.marksDecline.alerts > 0 ? 'marks-decline' : undefined}
            onDrill={setDrill}
            tone="amber"
            hint={
              overview.warnings.marksDecline.available
                ? `${overview.warnings.marksDecline.studentsAffected} students · IA1 → IA2`
                : overview.warnings.marksDecline.unavailableReason
            }
          />

          <KpiCard
            icon={<AlertTriangle size={16} aria-hidden="true" />}
            label="Active arrears"
            block={overview.arrears}
            value={overview.arrears.activeArrears}
            drillKey={overview.arrears.studentsWithActiveArrears > 0 ? 'active-arrears' : undefined}
            onDrill={setDrill}
            tone="amber"
            hint={
              overview.arrears.available
                ? `${overview.arrears.studentsWithActiveArrears} students${overview.arrears.semesterScoped ? ' · semester-scoped' : ''}`
                : overview.arrears.unavailableReason
            }
          />

          <KpiCard
            icon={<Activity size={16} aria-hidden="true" />}
            label="Warnings"
            block={overview.warnings}
            value={overview.warnings.totalWarnings}
            tone="amber"
            hint={
              overview.warnings.available
                ? `${overview.warnings.studentsAtRisk} slow learner${overview.warnings.studentsAtRisk === 1 ? '' : 's'} · ${overview.warnings.pendingFollowUps} pending follow-ups`
                : overview.warnings.unavailableReason
            }
          />

          <KpiCard
            icon={<BookOpen size={16} aria-hidden="true" />}
            label="Mentoring sessions"
            block={overview.counselling}
            value={overview.counselling.sessions}
            drillKey={overview.counselling.studentsWithSessions > 0 ? 'counselling' : undefined}
            onDrill={setDrill}
            tone="navy"
            hint={
              overview.counselling.available
                ? `${overview.counselling.counsellingSessions} counselling · ${overview.counselling.meetings} meetings`
                : overview.counselling.unavailableReason
            }
          />

          <KpiCard
            icon={<Award size={16} aria-hidden="true" />}
            label="Verified achievements"
            block={overview.achievements}
            value={overview.achievements.verified}
            drillKey={overview.achievements.verified > 0 ? 'achievements' : undefined}
            onDrill={setDrill}
            tone="gold"
            hint={
              overview.achievements.available
                ? `${overview.achievements.pending} pending · ${overview.achievements.studentsWith} students`
                : overview.achievements.unavailableReason
            }
          />

          <KpiCard
            icon={<GraduationCap size={16} aria-hidden="true" />}
            label="Certificates"
            block={overview.certificates}
            value={overview.certificates.total}
            tone="gold"
            hint={
              overview.certificates.available
                ? `${overview.certificates.verified} verified · ${overview.certificates.studentsWith} students`
                : overview.certificates.unavailableReason
            }
          />

          {/* Step 14 — growth goals and early-warning follow-ups. Both are CURRENT
              STATE and COUNT-ONLY; a department with no records reads as
              "unavailable" with the reason shown, never as a silent 0. */}
          <KpiCard
            icon={<Target size={16} aria-hidden="true" />}
            label="Growth goals"
            block={overview.growthPlans}
            value={overview.growthPlans.total}
            tone="slate"
            hint={
              overview.growthPlans.available
                ? `${overview.growthPlans.active} active · ${overview.growthPlans.completed} completed · ` +
                  `${overview.growthPlans.studentsWithGoals} students`
                : overview.growthPlans.unavailableReason
            }
          />

          <KpiCard
            icon={<ListChecks size={16} aria-hidden="true" />}
            label="Follow-up records"
            block={overview.followUps}
            value={overview.followUps.total}
            tone="slate"
            hint={
              overview.followUps.available
                ? `${overview.followUps.active} active · ${overview.followUps.studentsAffected} students · ` +
                  `${overview.warnings.pendingFollowUps} pending on current alerts`
                : overview.followUps.unavailableReason
            }
          />
        </div>
      </div>

      {/* ---- Department comparison ---------------------------------------- */}
      <div className="aa-card aa-department-card">
        <div className="aa-card-head">
          <h3 className="aa-card-title">
            <Building2 size={16} aria-hidden="true" /> Department breakdown
          </h3>
          <p className="aa-card-sub">{data.rankingNote}</p>
        </div>
        <div className="aa-card-body">
          {visibleDepartments.length === 0 ? (
            <EmptyState
              icon={
                <span className="aa-dept-empty-icon">
                  <Building2 size={30} aria-hidden="true" />
                </span>
              }
              title="No departments in scope"
              description="Department analytics appear once students are registered in a department."
            />
          ) : (
            <>
              {(shareRows.length > 0 || coverageRows.length > 0) && (
                <div className="aa-dept-insights">
                  {shareRows.length > 0 && (
                    <MiniBarChart
                      title="Student distribution"
                      note="Share of in-scope students, computed by the server."
                      rows={shareRows}
                    />
                  )}
                  {coverageRows.length > 0 && (
                    <MiniBarChart
                      title="Mentor coverage"
                      note="Only departments with recorded assignment data are shown."
                      rows={coverageRows}
                    />
                  )}
                </div>
              )}

              {shareRows.length === 0 && coverageRows.length === 0 && (
                <p className="aa-dept-chart-note">
                  Charts appear once recorded department values are available. The table below still shows
                  every in-scope department.
                </p>
              )}

              <div className="table-responsive">
                <table className="table aa-dept-table">
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th className="aa-num">Students</th>
                      <th className="aa-num">Coverage</th>
                      <th className="aa-num">Avg internal %</th>
                      <th className="aa-num">Arrears</th>
                      <th className="aa-num">Warnings</th>
                      <th className="aa-num">Sessions</th>
                      <th className="aa-num">Achievements</th>
                      <th className="aa-num">Certificates</th>
                      <th className="aa-num">Goals</th>
                      <th className="aa-num">Follow-ups</th>
                      <th className="aa-num">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleDepartments.map((d) => (
                      <tr key={d.departmentId}>
                        <td>
                          <strong>{d.name}</strong>
                          <div className="aa-muted" style={{ fontSize: 'var(--text-xs)' }}>
                            {d.code}
                            {d.hodName ? ` · ${d.hodName}` : ''}
                          </div>
                          <div className="aa-dept-availability" aria-label="Data availability">
                            <AvailabilityDot label="Mentor coverage" block={d.mentorCoverage} />
                            <AvailabilityDot label="Academic marks" block={d.academic} />
                            <AvailabilityDot label="Arrears" block={d.arrears} />
                            <AvailabilityDot label="Warnings" block={d.warnings} />
                            <AvailabilityDot label="Mentoring sessions" block={d.counselling} />
                            <AvailabilityDot label="Achievements" block={d.achievements} />
                            <AvailabilityDot label="Certificates" block={d.certificates} />
                            <AvailabilityDot label="Growth goals" block={d.growthPlans} />
                            <AvailabilityDot label="Follow-ups" block={d.followUps} />
                            <span className="aa-dept-availability-label">Data availability</span>
                          </div>
                        </td>
                        <td className="aa-num">{d.studentCount}</td>
                        <td className="aa-num">
                          {d.mentorCoverage.available ? (
                            `${d.mentorCoverage.coveragePercent}%`
                          ) : (
                            <span className="aa-unavailable" title={d.mentorCoverage.unavailableReason || undefined}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="aa-num">
                          {d.academic.available ? (
                            `${d.academic.averageInternalPercentage}%`
                          ) : (
                            <span className="aa-unavailable" title={d.academic.unavailableReason || undefined}>
                              no marks
                            </span>
                          )}
                        </td>
                        <td className="aa-num">
                          {d.arrears.available ? d.arrears.activeArrears : <span className="aa-muted">—</span>}
                        </td>
                        <td className="aa-num">
                          {d.warnings.available ? d.warnings.totalWarnings : <span className="aa-muted">—</span>}
                        </td>
                        <td className="aa-num">
                          {d.counselling.available ? d.counselling.sessions : <span className="aa-muted">—</span>}
                        </td>
                        <td className="aa-num">
                          {d.achievements.available ? (
                            d.achievements.verified
                          ) : (
                            <span className="aa-muted" title={d.achievements.unavailableReason || undefined}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="aa-num">
                          {d.certificates.available ? (
                            d.certificates.verified
                          ) : (
                            <span className="aa-muted" title={d.certificates.unavailableReason || undefined}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="aa-num">
                          {d.growthPlans.available ? (
                            d.growthPlans.total
                          ) : (
                            <span className="aa-muted" title={d.growthPlans.unavailableReason || undefined}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="aa-num">
                          {d.followUps.available ? (
                            d.followUps.active
                          ) : (
                            <span className="aa-muted" title={d.followUps.unavailableReason || undefined}>
                              —
                            </span>
                          )}
                        </td>
                        <td className="aa-num">{d.sharePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ---- Academic trend ------------------------------------------------ */}
      {overview.academic.available && overview.academic.trend.length > 0 && (
        <div className="aa-card">
          <div className="aa-card-head">
            <h3 className="aa-card-title">
              <TrendingUp size={16} aria-hidden="true" /> Internal marks trend by semester
            </h3>
            <p className="aa-card-sub">
              Averages are computed per semester from recorded internal assessment components. A semester
              with no recorded marks is skipped, never shown as zero.
            </p>
          </div>
          <div className="aa-card-body">
            {/* `--aa-trend-cols` lets the CSS give every semester an equal
                column without guessing how many semesters the server
                returned (it varies with the recorded data). */}
            <div
              className="aa-trend"
              style={{ '--aa-trend-cols': overview.academic.trend.length } as React.CSSProperties}
            >
              {overview.academic.trend.map((point) => {
                // `internalPercentage` is Step 1's mean of every RECORDED
                // internal component for the semester; null means nothing was
                // recorded there — render NO bar at all (the value line below
                // shows the honest dash). A 2%-tall stub still read as "a very
                // low result", which is exactly the missing-vs-zero confusion
                // this screen promises not to make.
                const value = point.internalPercentage;
                return (
                  <div key={point.semesterNumber} className="aa-trend-col">
                    <div className="aa-trend-bar-wrap">
                      {value !== null && value !== undefined && (
                        <div className="aa-trend-bar" style={{ height: `${Math.max(2, value)}%` }} />
                      )}
                    </div>
                    <span className="aa-trend-label">Sem {point.semesterNumber}</span>
                    <span className="aa-trend-value">
                      {point.internalPercentage === null ? '—' : `${point.internalPercentage}%`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ---- Counselling categories ---------------------------------------- */}
      {overview.counselling.available && overview.counselling.byCategory.length > 0 && (
        <div className="aa-card">
          <div className="aa-card-head">
            <h3 className="aa-card-title">
              <BookOpen size={16} aria-hidden="true" /> Mentoring categories recorded
            </h3>
            <p className="aa-card-sub">
              Counts of the five recorded counselling domains only. Narratives and private notes are never
              included in these summaries.
            </p>
          </div>
          <div className="aa-card-body">
            <div className="aa-cats">
              {overview.counselling.byCategory.map((row) => (
                <div key={row.category} className="aa-cat">
                  <span className="aa-cat-label">{row.category}</span>
                  <span className="aa-cat-count">{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ---- Metric definitions ------------------------------------------- */}
      <div className="aa-card aa-definitions-card">
        <div className="aa-card-head">
          <h3 className="aa-card-title">
            <Info size={16} aria-hidden="true" /> What each number means
          </h3>
          <p className="aa-card-sub">Expand a definition to read how that figure is derived.</p>
        </div>
        <div className="aa-card-body">
          <div className="aa-defs">
            {(data.definitions || []).map((def) => (
              <details className="aa-def" key={def.id}>
                <summary className="aa-def-summary">
                  <span className="aa-def-title">{def.label}</span>
                  <span className="aa-def-unit">{def.unit}</span>
                  <ChevronDown size={15} aria-hidden="true" />
                </summary>
                <p className="aa-definition">{def.definition}</p>
              </details>
            ))}
          </div>
        </div>
      </div>

      {/* ---- Honesty + privacy notes -------------------------------------- */}
      <div className="aa-notes">
        <p className="aa-note">
          <Info size={14} aria-hidden="true" /> {data.dateNote}
        </p>
        <p className="aa-note aa-note-privacy">
          <Info size={14} aria-hidden="true" /> {data.privacyNote}
        </p>
      </div>

      {drill && (
        <DrillModal
          metric={drill}
          filterQuery={filterQuery}
          canOpenStudentProfile={scope?.canOpenStudentProfile ?? false}
          onOpenStudent={onOpenStudent}
          onClose={() => setDrill(null)}
        />
      )}
    </div>
  );
};

export default InstitutionAnalytics;
