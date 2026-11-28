import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type GrowthTimelineResponse,
  type GrowthTimelineEvent,
  type GrowthEventType,
  type GrowthFilterGroup,
} from '../../api/client';
import { EmptyState } from '../common/EmptyState';
import { PageHeader } from '../common/PageHeader';
import {
  BarChart3,
  GraduationCap,
  TrendingUp,
  BookOpen,
  Trophy,
  Award,
  Sparkles,
  ShieldAlert,
  Flag,
  RefreshCw,
  AlertTriangle,
  Search,
  CalendarRange,
  Lock,
  CheckCircle2,
  Clock,
  Layers,
} from 'lucide-react';

/**
 * ============================================================================
 * STUDENT GROWTH TIMELINE — shared read-only panel (Step 4)
 * ============================================================================
 * ONE component renders a single student's record-backed growth timeline for
 * both the mentor's student profile and the student's own dashboard. It is a
 * pure consumer of the server-computed
 * `GET /api/growth-timeline/student/:id` payload.
 *
 * The server owns scope + counselling privacy; this panel only *presents* what
 * it is given. A `restricted` event is shown with an explicit lock badge and the
 * server-withheld narrative never reaches the browser in the first place.
 *
 * MISSING DATA HONESTY: an event with no recorded date is shown as
 * "Date not recorded" and placed after all dated events — the UI never invents a
 * date. An empty timeline is a first-class state, never an error.
 */

interface Props {
  studentId: string;
  studentName?: string;
  /**
   * Optional translation from the server's canonical record tab key to the host
   * profile's tab key (the mentor profile and the student dashboard name their
   * tabs differently). When omitted, or when a key is absent, the "open record"
   * affordance is hidden for that event.
   */
  tabMap?: Record<string, string>;
  /** Called when the user asks to open the original record behind an event. */
  onOpenRecord?: (tab: string) => void;
}

const GROUP_ORDER: GrowthFilterGroup[] = [
  'academic',
  'counselling',
  'achievements',
  'skills',
  'followups',
];

const GROUP_LABEL: Record<GrowthFilterGroup, string> = {
  academic: 'Academic progress',
  counselling: 'Counselling',
  achievements: 'Achievements & certificates',
  skills: 'Skills & milestones',
  followups: 'Mentor follow-ups',
};

const GROUP_ICON: Record<GrowthFilterGroup, React.ReactNode> = {
  academic: <GraduationCap size={14} aria-hidden="true" />,
  counselling: <BookOpen size={14} aria-hidden="true" />,
  achievements: <Trophy size={14} aria-hidden="true" />,
  skills: <Sparkles size={14} aria-hidden="true" />,
  followups: <ShieldAlert size={14} aria-hidden="true" />,
};

const TYPE_ICON: Record<GrowthEventType, React.ReactNode> = {
  ACADEMIC_MARK: <BarChart3 size={16} aria-hidden="true" />,
  ACADEMIC_RESULT: <GraduationCap size={16} aria-hidden="true" />,
  ACADEMIC_IMPROVEMENT: <TrendingUp size={16} aria-hidden="true" />,
  COUNSELLING: <BookOpen size={16} aria-hidden="true" />,
  ACHIEVEMENT: <Trophy size={16} aria-hidden="true" />,
  CERTIFICATE: <Award size={16} aria-hidden="true" />,
  SKILL: <Sparkles size={16} aria-hidden="true" />,
  FOLLOW_UP: <ShieldAlert size={16} aria-hidden="true" />,
  MILESTONE: <Flag size={16} aria-hidden="true" />,
};

const TYPE_TONE: Record<GrowthEventType, string> = {
  ACADEMIC_MARK: 'gtl-tone-academic',
  ACADEMIC_RESULT: 'gtl-tone-academic',
  ACADEMIC_IMPROVEMENT: 'gtl-tone-improve',
  COUNSELLING: 'gtl-tone-counsel',
  ACHIEVEMENT: 'gtl-tone-award',
  CERTIFICATE: 'gtl-tone-award',
  SKILL: 'gtl-tone-skill',
  FOLLOW_UP: 'gtl-tone-follow',
  MILESTONE: 'gtl-tone-mile',
};

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Failed to load the growth timeline.';
}

/* ------------------------------------------------------------- the panel */

export const GrowthTimelinePanel: React.FC<Props> = ({
  studentId,
  studentName,
  tabMap,
  onOpenRecord,
}) => {
  const [data, setData] = useState<GrowthTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Filters. `groups` empty = all groups.
  const [groups, setGroups] = useState<GrowthFilterGroup[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  // Debounce the free-text search so a keystroke storm does not hammer the API.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Guards against an out-of-order response overwriting a newer one.
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError('');
    try {
      const res = await api.growthTimeline.getStudent(studentId, {
        groups: groups.length ? groups : undefined,
        from: from || undefined,
        to: to || undefined,
        q: debouncedQuery || undefined,
      });
      if (seq !== requestSeq.current) return; // a newer request has started
      setData(res.data);
    } catch (err: any) {
      if (seq !== requestSeq.current) return;
      setLoadError(errorText(err));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [studentId, groups, from, to, debouncedQuery]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleGroup = (g: GrowthFilterGroup) => {
    setGroups((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const clearFilters = () => {
    setGroups([]);
    setFrom('');
    setTo('');
    setQuery('');
    setDebouncedQuery('');
  };

  const hasFilters =
    groups.length > 0 || Boolean(from) || Boolean(to) || Boolean(debouncedQuery);

  const events = data?.events || [];
  const summary = data?.summary;

  const toggleEvent = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));

  /* ---- loading ---- */
  if (loading && !data) {
    return (
      <div className="gtl-panel">
        <PageHeader
          eyebrow="Student Growth Timeline"
          title="Loading timeline…"
          subtitle="Gathering verified records from marks, results, mentoring, achievements, certificates, skills and follow-ups."
        />
        <div className="gtl-skeleton" aria-hidden="true">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="gtl-skeleton-row" />
          ))}
        </div>
      </div>
    );
  }

  /* ---- hard error (no data at all) ---- */
  if (loadError && !data) {
    return (
      <div className="gtl-panel">
        <PageHeader
          eyebrow="Student Growth Timeline"
          title="Timeline unavailable"
          subtitle="The growth timeline could not be loaded."
        />
        <div className="gtl-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Could not load the growth timeline.</strong>
            <div className="gtl-error-detail">{loadError}</div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            <RefreshCw size={13} aria-hidden="true" /> Try again
          </button>
        </div>
      </div>
    );
  }

  /* ---- empty (no records at all for this student) ---- */
  if (data && summary && summary.total === 0) {
    return (
      <div className="gtl-panel">
        <PageHeader
          eyebrow="Student Growth Timeline"
          title="Growth Timeline"
          subtitle={
            studentName
              ? `Chronological, record-backed history for ${studentName}.`
              : 'Chronological, record-backed history.'
          }
        />
        <EmptyState
          icon={<Layers size={26} aria-hidden="true" />}
          title="No timeline events yet"
          description="No academic marks, results, mentoring sessions, achievements, certificates, skill records, follow-ups or verified milestones are recorded for this student yet. Events appear here automatically as records are added."
        />
      </div>
    );
  }

  return (
    <div className="gtl-panel">
      <PageHeader
        eyebrow="Student Growth Timeline"
        title="Growth Timeline"
        subtitle={
          <>
            {studentName ? `${studentName} • ` : ''}
            {data?.scope?.registerNumber}
            {data?.scope?.departmentName ? ` • ${data.scope.departmentName}` : ''}
            {data?.scope?.year ? ` • Year ${data.scope.year}` : ''}
            {data?.scope?.section ? ` • Section ${data.scope.section}` : ''}
            <span className="gtl-scope-note"> — {data?.scope?.description}</span>
          </>
        }
        actions={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={load}
            disabled={loading}
          >
            <RefreshCw size={13} aria-hidden="true" /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />

      {/* ---- summary strip ---- */}
      {summary && (
        <div className="gtl-summary" role="group" aria-label="Timeline summary">
          <span className="gtl-summary-item">
            <strong>{summary.total}</strong> events
          </span>
          <span className="gtl-summary-item">
            <CalendarRange size={13} aria-hidden="true" /> {summary.dated} dated
          </span>
          {summary.undated > 0 && (
            <span className="gtl-summary-item gtl-summary-muted">
              <Clock size={13} aria-hidden="true" /> {summary.undated} without a recorded date
            </span>
          )}
          <span className="gtl-summary-item gtl-summary-ok">
            <CheckCircle2 size={13} aria-hidden="true" /> {summary.verified} verified
          </span>
          {summary.pending > 0 && (
            <span className="gtl-summary-item gtl-summary-pending">
              <Clock size={13} aria-hidden="true" /> {summary.pending} pending
            </span>
          )}
        </div>
      )}

      {/* ---- filters ---- */}
      <div className="gtl-filters">
        <div className="gtl-chips" role="group" aria-label="Filter by category">
          {GROUP_ORDER.map((g) => {
            const active = groups.includes(g);
            const count = summary?.byGroup?.[g] ?? 0;
            return (
              <button
                key={g}
                type="button"
                className={`gtl-chip${active ? ' gtl-chip-active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleGroup(g)}
                disabled={count === 0 && !active}
                title={count === 0 ? 'No events in this category' : `${count} event(s)`}
              >
                {GROUP_ICON[g]}
                <span>{GROUP_LABEL[g]}</span>
                <span className="gtl-chip-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="gtl-filter-controls">
          <label className="gtl-field">
            <span className="gtl-field-label">From</span>
            <input
              type="date"
              className="gtl-input"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="gtl-field">
            <span className="gtl-field-label">To</span>
            <input
              type="date"
              className="gtl-input"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <label className="gtl-field gtl-field-search">
            <span className="gtl-field-label">Search</span>
            <span className="gtl-search-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                className="gtl-input gtl-input-search"
                placeholder="Subject, event, category…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </span>
          </label>
          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* A soft error keeps the last good timeline visible. */}
      {loadError && data && (
        <div className="gtl-error gtl-error-soft" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            <RefreshCw size={13} aria-hidden="true" /> Retry
          </button>
        </div>
      )}

      {/* ---- filtered-empty ---- */}
      {events.length === 0 && summary && summary.total > 0 && (
        <EmptyState
          icon={<Search size={24} aria-hidden="true" />}
          title="No events match these filters"
          description="The student has recorded events, but none fall inside the selected categories, date range or search term."
          action={
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          }
        />
      )}

      {/* ---- the timeline ---- */}
      {events.length > 0 && (
        <ol className="gtl-list" aria-label="Growth timeline events, newest first">
          {events.map((event) => {
            const isOpen = expanded[event.id] ?? false;
            const hostTab = tabMap && event.link ? tabMap[event.link.tab] : undefined;
            const canOpen = Boolean(onOpenRecord && hostTab);
            return (
              <li key={event.id} className="gtl-item">
                <span
                  className={`gtl-item-icon ${TYPE_TONE[event.type]}`}
                  aria-hidden="true"
                >
                  {TYPE_ICON[event.type]}
                </span>

                <div className="gtl-item-card">
                  <div className="gtl-item-head">
                    <div className="gtl-item-heading">
                      <span className="gtl-item-type">{event.typeLabel}</span>
                      <h3 className="gtl-item-title">{event.title}</h3>
                    </div>
                    <div className="gtl-item-badges">
                      {event.restricted && (
                        <span className="gtl-badge gtl-badge-lock" title="Sensitive details are restricted for your role">
                          <Lock size={11} aria-hidden="true" /> Restricted
                        </span>
                      )}
                      {event.verified ? (
                        <span className="gtl-badge gtl-badge-verified">
                          <CheckCircle2 size={11} aria-hidden="true" /> {event.verificationLabel}
                        </span>
                      ) : (
                        <span className="gtl-badge gtl-badge-pending">
                          <Clock size={11} aria-hidden="true" /> {event.verificationLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className={`gtl-item-date${event.hasDate ? '' : ' gtl-item-date-missing'}`}
                  >
                    <CalendarRange size={12} aria-hidden="true" /> {event.dateLabel}
                  </div>

                  <p className="gtl-item-summary">{event.summary}</p>

                  {isOpen && event.details.length > 0 && (
                    <dl className="gtl-details">
                      {event.details.map((d, i) => (
                        <div key={`${event.id}-${i}`} className="gtl-detail-row">
                          <dt className="gtl-detail-label">{d.label}</dt>
                          <dd className="gtl-detail-value">{d.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <div className="gtl-item-actions">
                    {event.details.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        aria-expanded={isOpen}
                        onClick={() => toggleEvent(event.id)}
                      >
                        {isOpen ? 'Hide details' : 'View details'}
                      </button>
                    )}
                    {canOpen && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onOpenRecord?.(hostTab as string)}
                      >
                        {event.link?.label || 'Open source record'}
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <p className="gtl-footnote">
        Every event is derived from a stored institutional record. Dates shown are the
        dates recorded on those records; events whose source carries no date are marked
        “Date not recorded” rather than assigned one.
      </p>
    </div>
  );
};

export default GrowthTimelinePanel;
