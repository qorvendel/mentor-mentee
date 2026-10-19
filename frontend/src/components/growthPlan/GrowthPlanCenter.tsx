import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type GrowthPlanListResponse,
  type GrowthGoalItem,
  type GoalStatus,
  type GoalCategory,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
  Info,
  Plus,
  CalendarClock,
  Save,
  Trash2,
  X,
  PlayCircle,
  CheckCircle2,
  RotateCcw,
  Target,
} from 'lucide-react';

/**
 * ============================================================================
 * GROWTH PLAN CENTRE (Step 10) — one shared, role-aware student growth plan
 * ============================================================================
 * ONE component serves Admin, HOD, mentor and the student's own read view (the
 * Principal keeps API read access with no tab, matching Step 9). It is a pure
 * consumer of `GET /api/growth-plans`: the SERVER decides which students the
 * caller may see, derives EVERY urgency field from the stored target date,
 * and computes plan progress (counts, completion percentage, per-domain
 * breakdown) from stored statuses on every read.
 *
 * The client renders those values; it never computes overdue/progress itself,
 * never sends a status on create, never sends completion identity or creator.
 * Editing controls render only when the server says the caller may manage
 * (`scope.canManage`), so a Student/Principal never sees a control the API
 * would refuse. Goals send NO notifications — the policy note below repeats
 * the server's own honest statement of that.
 *
 * The layout reuses the audited `ew-*` design-system classes and adds only a
 * small `gp-*` block (plan progress bar + 5-domain card grid), so this surface
 * inherits every Step-7 responsive behaviour instead of inventing a parallel
 * one. Counts in the summary/plan panels reflect the SERVER-SCOPED set (all
 * goals for your role, or one drilled-down student); the filter bar below
 * affects only the visible rows — stated plainly in the UI.
 */

const PAGE_SIZE = 25;

/** Presentation-only mapping of the server's derived dueState to a chip style. */
const DUE_CHIP: Record<string, string> = {
  OVERDUE: 'ew-sev-high',
  DUE_TODAY: 'ew-sev-medium',
  DUE_SOON: 'ew-sev-low',
  SCHEDULED: 'ew-chip-neutral',
  CLOSED: 'ew-status-resolved',
};

/** Presentation-only mapping of the stored status to a chip style. */
const STATUS_CHIP: Record<string, string> = {
  OPEN: 'ew-status-open',
  IN_PROGRESS: 'ew-status-progress',
  COMPLETED: 'ew-status-resolved',
  CANCELLED: 'ew-chip-neutral',
};

/**
 * The next statuses offered for a quick transition. All four transitions are
 * valid in the shared Step-9/10 state machine; the server re-validates each.
 */
function nextStatuses(
  current: GoalStatus
): Array<{ value: GoalStatus; label: string; icon: React.ReactNode }> {
  if (current === 'OPEN') {
    return [
      { value: 'IN_PROGRESS', label: 'Start', icon: <PlayCircle size={14} aria-hidden="true" /> },
      { value: 'COMPLETED', label: 'Achieve', icon: <CheckCircle2 size={14} aria-hidden="true" /> },
      { value: 'CANCELLED', label: 'Drop', icon: <X size={14} aria-hidden="true" /> },
    ];
  }
  if (current === 'IN_PROGRESS') {
    return [
      { value: 'COMPLETED', label: 'Achieve', icon: <CheckCircle2 size={14} aria-hidden="true" /> },
      { value: 'CANCELLED', label: 'Drop', icon: <X size={14} aria-hidden="true" /> },
    ];
  }
  return [{ value: 'OPEN', label: 'Re-open', icon: <RotateCcw size={14} aria-hidden="true" /> }];
}

/** Small human hint from the SERVER's own daysUntilDue — no client derivation. */
function daysHint(item: GrowthGoalItem): string | null {
  if (item.dueState === 'CLOSED' || item.daysUntilDue === null) return null;
  if (item.daysUntilDue === 0) return 'target today';
  if (item.daysUntilDue < 0)
    return `${Math.abs(item.daysUntilDue)} day${Math.abs(item.daysUntilDue) === 1 ? '' : 's'} past target`;
  return `${item.daysUntilDue} day${item.daysUntilDue === 1 ? '' : 's'} to target`;
}

export const GrowthPlanCenter: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const isStudentView = user?.role === 'STUDENT';

  const [data, setData] = useState<GrowthPlanListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [dueState, setDueState] = useState('');
  const [studentId, setStudentId] = useState('');
  const [drillName, setDrillName] = useState('');
  const [page, setPage] = useState(1);

  const [showCreate, setShowCreate] = useState(false);

  /** Staff roster for the drill-down picker; already role-scoped by the API. */
  const [roster, setRoster] = useState<Array<{ id: string; label: string }> | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const fetchId = useRef(0);

  // Debounce the free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const scope = data?.scope;
  const canManage = Boolean(scope?.canManage);

  // The roster endpoint is role-scoped on the server (mentor mentees, HOD
  // department, Admin everyone), and is only needed by managing roles.
  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.students.list({});
        if (cancelled) return;
        const rows: any[] = res.data?.students || [];
        setRoster(
          rows.map((s) => ({
            id: String(s.id || s._id),
            label: `${s.register_number || ''} — ${s.full_name || s.fullName || ''}`.replace(
              /^ — /,
              ''
            ),
          }))
        );
      } catch (err: any) {
        if (cancelled) return;
        setRosterError(
          err instanceof ApiError ? err.message : err?.message || 'Could not load the student list.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.growthPlans.list({
        search: search || undefined,
        status: status || undefined,
        category: category || undefined,
        dueState: dueState || undefined,
        studentId: studentId || undefined,
        page,
        limit: PAGE_SIZE,
      });
      if (id !== fetchId.current) return; // a newer request superseded this one
      setData(res.data);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load growth plans.');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [search, status, category, dueState, studentId, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(searchInput || status || category || dueState);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setCategory('');
    setDueState('');
    setPage(1);
  };

  const setFilter = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setPage(1);
  };

  const summary = data?.summary;
  const plan = data?.planProgress;

  return (
    <div className="ew-root">
      <PageHeader
        eyebrow="Student Growth Plan"
        title={isStudentView ? 'My Growth Plan' : 'Growth Plans'}
        subtitle={
          scope
            ? `${scope.description} Goal progress and urgency are derived on the server from stored target dates.`
            : 'Mentor-set goals across the 5 mentoring domains, with server-derived progress and urgency.'
        }
        actions={
          <>
            {canManage && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowCreate((v) => !v)}
                aria-expanded={showCreate}
              >
                {showCreate ? <X size={15} /> : <Plus size={15} />}{' '}
                {showCreate ? 'Close' : 'New goal'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshCw size={15} className={loading ? 'ew-spin' : undefined} /> Refresh
            </button>
          </>
        }
      />

      {/* Scope banner — makes the enforced, server-side scope explicit. */}
      {scope && (
        <div className={`ew-scope ${canManage ? '' : 'ew-scope-readonly'}`}>
          <ShieldAlert size={16} aria-hidden="true" />
          <span>
            <strong>{scope.label}.</strong>{' '}
            {canManage
              ? 'You can set, update and track goals for the students in this scope.'
              : 'This view is read-only — your mentor sets and updates goals for your plan.'}
          </span>
        </div>
      )}

      {/* Summary — all counts computed by the server over the scoped set. */}
      {summary && plan && (
        <div className="ew-stats">
          <div className="ew-stat">
            <span className="ew-stat-label">Plan completion</span>
            <span className="ew-stat-value">{plan.completionPercent}%</span>
            <span className="ew-stat-hint">achieved of {plan.tracked} tracked goal{plan.tracked === 1 ? '' : 's'}</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Goals in scope</span>
            <span className="ew-stat-value">{plan.total}</span>
            <span className="ew-stat-hint">
              {plan.active} active · {plan.cancelled} dropped
            </span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Past target</span>
            <span className="ew-stat-value">{plan.overdue}</span>
            <span className="ew-stat-hint">active goals past their target date</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Achieved</span>
            <span className="ew-stat-value">{plan.completed}</span>
            <span className="ew-stat-hint">completed goals kept for the record</span>
          </div>
        </div>
      )}

      {/* Plan progress bar — server-derived percentage, rendered, never recomputed. */}
      {plan && (
        <div className="gp-progress">
          <div className="gp-progress-head">
            <span className="gp-progress-title">
              {studentId ? 'Selected student plan' : 'Plan progress'} — {scope?.label || 'your scope'}
            </span>
            <span className="gp-progress-pct">{plan.completionPercent}%</span>
          </div>
          <div
            className="gp-bar"
            role="progressbar"
            aria-valuenow={plan.completionPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Plan completion percentage (derived by the server)"
          >
            <div className="gp-bar-fill" style={{ width: `${plan.completionPercent}%` }} />
          </div>
          <div className="gp-progress-meta">
            <span>{plan.completed} achieved</span>
            <span>{plan.active} active</span>
            <span>{plan.cancelled} dropped</span>
            <span>{plan.overdue} past target</span>
            <span>{plan.dueSoon} due within days</span>
          </div>
          <p className="gp-progress-hint">
            Counts above cover the full scoped set (not the row filters below); the percentage is
            computed by the server from stored statuses at read time.
          </p>
        </div>
      )}

      {/* 5-domain cards — server per-domain counts; clicking filters the rows. */}
      {plan && data && (
        <div className="gp-domains" role="group" aria-label="Filter goals by mentoring domain">
          {plan.byCategory.map((c) => {
            const active = category === c.category;
            return (
              <button
                key={c.category}
                type="button"
                className={`gp-domain ${active ? 'gp-domain-active' : ''}`}
                aria-pressed={active}
                onClick={() => {
                  setFilter(setCategory)(active ? '' : c.category);
                }}
                title={
                  active
                    ? 'Clear this domain filter'
                    : `Show only goals in the ${c.category} domain`
                }
              >
                <span className="gp-domain-head">
                  <span className="gp-domain-name">{c.label}</span>
                  <span className="gp-domain-pct">{c.completionPercent}%</span>
                </span>
                <span className="gp-bar" aria-hidden="true">
                  <span className="gp-bar-fill" style={{ width: `${c.completionPercent}%` }} />
                </span>
                <span className="gp-domain-counts">
                  {c.total} goal{c.total === 1 ? '' : 's'} · {c.completed} achieved
                  {c.overdue > 0 ? ` · ${c.overdue} past target` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Drill-down to ONE student's plan (managing roles only). The roster is
          role-scoped by the server; the chosen id is re-checked server-side. */}
      {canManage && roster && (
        <div className="ew-filters" role="search">
          <label className="ew-search">
            <Search size={15} aria-hidden="true" />
            <select
              className="ew-select"
              value={studentId}
              onChange={(e) => {
                const v = e.target.value;
                setStudentId(v);
                setDrillName(
                  v ? roster.find((s) => s.id === v)?.label || '' : ''
                );
                setPage(1);
              }}
              aria-label="Drill down to one student's growth plan"
              disabled={Boolean(rosterError)}
            >
              <option value="">
                {rosterError
                  ? `Roster unavailable: ${rosterError}`
                  : 'All students in your scope'}
              </option>
              {roster.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          {studentId && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setStudentId('');
                setDrillName('');
                setPage(1);
              }}
            >
              <X size={14} /> Back to full scope
            </button>
          )}
        </div>
      )}

      {/* Create form (managing roles only). The student picker inside is already
          scoped by the server — a mentor only receives their own mentees. */}
      {canManage && showCreate && data && (
        <CreateGoalForm
          roster={roster}
          rosterError={rosterError}
          onCreated={() => {
            setShowCreate(false);
            void load();
          }}
          onError={(m) => toast.error(m)}
          onSuccess={(m) => toast.success(m)}
        />
      )}

      {/* Filter bar. */}
      {data && (
        <div className="ew-filters" role="search">
          <label className="ew-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              className="ew-input"
              placeholder="Search goal, student name or register number…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search growth-plan goals"
            />
          </label>

          <select
            className="ew-select"
            value={status}
            onChange={(e) => setFilter(setStatus)(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {data.filters.statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={category}
            onChange={(e) => setFilter(setCategory)(e.target.value)}
            aria-label="Filter by mentoring domain"
          >
            <option value="">All domains</option>
            {data.filters.categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={dueState}
            onChange={(e) => setFilter(setDueState)(e.target.value)}
            aria-label="Filter by urgency"
          >
            <option value="">All urgency</option>
            {data.filters.dueStates.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>

          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
              Clear
            </button>
          )}
        </div>
      )}

      {/* Results. */}
      {loading && !data && <GpSkeleton />}

      {error && (
        <div className="ew-error" role="alert">
          <Info size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {data && !error && data.items.length === 0 && (
        <EmptyState
          icon={<Target size={26} />}
          title={
            hasFilters || studentId
              ? 'No goals match these filters'
              : isStudentView
                ? 'No growth-plan goals yet'
                : 'No growth-plan goals recorded yet'
          }
          description={
            hasFilters || studentId
              ? 'Try widening or clearing the filters above. Only goals inside your server-enforced scope appear here.'
              : isStudentView
                ? 'Your mentor (or HOD/Admin) sets growth-plan goals with you across the 5 mentoring domains. When they do, they will appear here with derived progress.'
                : 'Create a goal to record what this student is working towards, in which domain, and by when. Urgency and plan progress are derived automatically from the target date — no manual scheduling or progress entry is needed.'
          }
          action={
            hasFilters || studentId ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  clearFilters();
                  setStudentId('');
                  setDrillName('');
                }}
              >
                Clear filters
              </button>
            ) : undefined
          }
        />
      )}

      {data && !error && data.items.length > 0 && (
        <>
          <div className="ew-list" aria-live="polite">
            {data.items.map((item) => (
              <GoalRow
                key={item._id}
                item={item}
                canManage={canManage}
                onChanged={() => void load()}
                onError={(m) => toast.error(m)}
                onSuccess={(m) => toast.success(m)}
              />
            ))}
          </div>

          {data.pagination.pages > 1 && (
            <div className="ew-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} /> Previous
              </button>
              <span className="ew-pageinfo">
                Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} goal
                {data.pagination.total === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={!data.pagination.hasMore || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={15} />
              </button>
            </div>
          )}
        </>
      )}

      {/* Honest progress/notification policy, verbatim from the server. */}
      {data && (
        <p className="ew-availability" role="note">
          <Info size={13} aria-hidden="true" /> <span>{data.progressPolicy.note}</span>
        </p>
      )}
      {drillName && studentId && (
        <p className="ew-availability" role="note">
          <Info size={13} aria-hidden="true" />{' '}
          <span>
            Showing the growth plan of <strong>{drillName}</strong> — the server re-checked this
            student against your scope on every request.
          </span>
        </p>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Create form — the five writable fields only. `status`, completion identity
 * and creator are server-derived on create and are never sent from here; the
 * API refuses them.
 * ------------------------------------------------------------------------ */

interface CreateProps {
  roster: Array<{ id: string; label: string }> | null;
  rosterError: string | null;
  onCreated: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const CreateGoalForm: React.FC<CreateProps> = ({
  roster,
  rosterError,
  onCreated,
  onError,
  onSuccess,
}) => {
  const [studentId, setStudentId] = useState('');
  const [category, setCategory] = useState<GoalCategory | ''>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !category || !title.trim() || !targetDate) {
      onError('Choose a student and domain, enter a title and pick a target date.');
      return;
    }
    setSaving(true);
    try {
      await api.growthPlans.create({
        studentId,
        category,
        title: title.trim(),
        description: description.trim(),
        targetDate,
        note: note.trim(),
      });
      onSuccess('Goal added to the growth plan. Urgency and progress are derived from it.');
      onCreated();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not create the goal.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="ew-card fu-create" onSubmit={submit} noValidate>
      <div className="fu-create-grid">
        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Student <span className="required-star">*</span>
          </span>
          {rosterError ? (
            <span className="fu-create-hint" role="alert">
              {rosterError}
            </span>
          ) : (
            <select
              className="form-control"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              disabled={roster === null}
              required
            >
              <option value="">
                {roster === null ? 'Loading students in your scope…' : 'Select a student…'}
              </option>
              {roster?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Domain <span className="required-star">*</span>
          </span>
          <select
            className="form-control"
            value={category}
            onChange={(e) => setCategory(e.target.value as GoalCategory | '')}
            required
          >
            <option value="">Select a mentoring domain…</option>
            <option value="Academic Development">Academic Development</option>
            <option value="Skill Development">Skill Development</option>
            <option value="Career Development">Career Development</option>
            <option value="Personal Development">Personal Development</option>
            <option value="Extra-Curricular Activities">Extra-Curricular Activities</option>
          </select>
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Target date <span className="required-star">*</span>
          </span>
          <input
            type="date"
            className="form-control"
            value={targetDate}
            onChange={(e) => setTargetDate(e.target.value)}
            required
          />
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Goal <span className="required-star">*</span>
          </span>
          <input
            type="text"
            className="form-control"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Clear the DBMS arrear"
            maxLength={200}
            required
          />
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">Note</span>
          <input
            type="text"
            className="form-control"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional context"
            maxLength={1000}
          />
        </label>

        <label className="form-group fu-create-wide" style={{ margin: 0 }}>
          <span className="form-label">Description</span>
          <textarea
            className="form-control"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional detail about the agreed outcome"
            rows={2}
            maxLength={2000}
          />
        </label>
      </div>

      <div className="fu-create-actions">
        <span className="fu-create-hint">
          Status starts as <strong>Open</strong> and urgency is derived from the target date — the
          form cannot set status or progress.
        </span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? 'Saving…' : (<><Save size={14} /> Add goal</>)}
        </button>
      </div>
    </form>
  );
};

/* --------------------------------------------------------------------------
 * One goal row: server-rendered identity + urgency, optional editor.
 * ------------------------------------------------------------------------ */

interface RowProps {
  item: GrowthGoalItem;
  canManage: boolean;
  onChanged: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const GoalRow: React.FC<RowProps> = ({ item, canManage, onChanged, onError, onSuccess }) => {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draftTitle, setDraftTitle] = useState(item.title);
  const [draftDescription, setDraftDescription] = useState(item.description);
  const [draftCategory, setDraftCategory] = useState<GoalCategory>(item.category);
  const [draftTargetDate, setDraftTargetDate] = useState(item.targetDate);
  const [draftNote, setDraftNote] = useState(item.note);

  useEffect(() => {
    setDraftTitle(item.title);
    setDraftDescription(item.description);
    setDraftCategory(item.category);
    setDraftTargetDate(item.targetDate);
    setDraftNote(item.note);
    setEditing(false);
  }, [
    item._id,
    item.title,
    item.description,
    item.category,
    item.targetDate,
    item.note,
    item.updatedAt,
  ]);

  const setStatus = async (next: GoalStatus) => {
    setBusy(true);
    try {
      await api.growthPlans.update(item._id, { status: next });
      onSuccess(
        next === 'COMPLETED'
          ? 'Goal achieved; plan progress was recomputed on the server.'
          : next === 'CANCELLED'
            ? 'Goal dropped; it no longer counts toward plan completion.'
            : 'Goal updated.'
      );
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not update the goal.');
    } finally {
      setBusy(false);
    }
  };

  const saveEdits = async () => {
    if (!draftTitle.trim() || !draftTargetDate) {
      onError('A goal title and a target date are required.');
      return;
    }
    setBusy(true);
    try {
      await api.growthPlans.update(item._id, {
        title: draftTitle.trim(),
        description: draftDescription.trim(),
        category: draftCategory,
        targetDate: draftTargetDate,
        note: draftNote.trim(),
      });
      onSuccess('Goal saved; urgency was re-derived from the target date.');
      setEditing(false);
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not save the goal.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the goal "${item.title}" from this growth plan?`)) return;
    setBusy(true);
    try {
      await api.growthPlans.remove(item._id);
      onSuccess('Goal deleted.');
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not delete the goal.');
    } finally {
      setBusy(false);
    }
  };

  const hint = daysHint(item);

  return (
    <section className="ew-card">
      <div className="ew-warning">
        <div className="ew-warning-main">
          <div className="ew-warning-tags">
            {/* dueState is the SERVER's derived label — rendered, never recomputed. */}
            <span className={`ew-chip ${DUE_CHIP[item.dueState] || 'ew-chip-neutral'}`}>
              {item.dueStateLabel}
            </span>
            <span className={`ew-chip ${STATUS_CHIP[item.status] || 'ew-chip-neutral'}`}>
              {item.statusLabel}
            </span>
            <span className="ew-chip ew-chip-type">{item.categoryLabel}</span>
            {hint && <span className="ew-chip ew-chip-neutral">{hint}</span>}
          </div>

          <h3 className="ew-warning-title">{item.title}</h3>

          <p className="ew-warning-evidence">
            {item.student
              ? `${item.student.fullName} · ${item.student.registerNumber}` +
                (item.student.departmentName ? ` · ${item.student.departmentName}` : '')
              : 'Student record unavailable'}
            {' — target '}
            {item.targetDate}
          </p>

          {item.description && <p className="ew-warning-why">{item.description}</p>}
          {item.note && <p className="ew-warning-why">Note: {item.note}</p>}

          <p className="ew-warning-updated">
            Set by {item.createdByName || 'unknown'}
            {item.completedAt ? ` · achieved ${item.completedAt.slice(0, 10)}` : ''}
            {item.updatedAt ? ` · updated ${item.updatedAt.slice(0, 10)}` : ''}
          </p>
        </div>

        {canManage && (
          <div className="ew-warning-actions">
            <div className="ew-followup-buttons">
              {nextStatuses(item.status).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-sm ${opt.value === 'COMPLETED' ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={busy}
                  onClick={() => void setStatus(opt.value)}
                >
                  {opt.icon} {opt.label}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => setEditing((v) => !v)}
                aria-expanded={editing}
              >
                Edit
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={() => void remove()}
                aria-label={`Delete goal ${item.title}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {canManage && editing && (
        <div className="fu-editor">
          <div className="fu-editor-grid">
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">
                Goal <span className="required-star">*</span>
              </span>
              <input
                type="text"
                className="form-control"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                maxLength={200}
              />
            </label>
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">Domain</span>
              <select
                className="form-control"
                value={draftCategory}
                onChange={(e) => setDraftCategory(e.target.value as GoalCategory)}
              >
                <option value="Academic Development">Academic Development</option>
                <option value="Skill Development">Skill Development</option>
                <option value="Career Development">Career Development</option>
                <option value="Personal Development">Personal Development</option>
                <option value="Extra-Curricular Activities">Extra-Curricular Activities</option>
              </select>
            </label>
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">
                Target date <span className="required-star">*</span>
              </span>
              <input
                type="date"
                className="form-control"
                value={draftTargetDate}
                onChange={(e) => setDraftTargetDate(e.target.value)}
              />
            </label>
            <label className="form-group" style={{ margin: 0 }}>
              <span className="form-label">Note</span>
              <input
                type="text"
                className="form-control"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                maxLength={1000}
              />
            </label>
            <label className="form-group fu-editor-wide" style={{ margin: 0 }}>
              <span className="form-label">Description</span>
              <textarea
                className="form-control"
                value={draftDescription}
                onChange={(e) => setDraftDescription(e.target.value)}
                rows={2}
                maxLength={2000}
              />
            </label>
          </div>
          <div className="fu-editor-actions">
            <span className="fu-create-hint">
              Changing the target date re-derives urgency on the server immediately; progress stays
              server-derived from the status.
            </span>
            <div className="ew-followup-buttons">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => void saveEdits()}
              >
                <Save size={14} /> Save
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

/* --------------------------------------------------------------------------
 * Loading skeleton — same geometry as the loaded list (Step-7 lesson).
 * ------------------------------------------------------------------------ */

const GpSkeleton: React.FC = () => (
  <div className="ew-skeleton" role="status" aria-label="Loading growth plans">
    <div className="ew-skeleton-stats">
      {[0, 1, 2, 3].map((i) => (
        <div className="ew-skeleton-stat" key={i} />
      ))}
    </div>
    {[0, 1, 2].map((i) => (
      <div className="ew-skeleton-card" key={i} />
    ))}
  </div>
);
