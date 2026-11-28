import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type FollowUpListResponse,
  type FollowUpItem,
  type FollowUpStatus,
  type CounsellingActionRecordRef,
} from '../../api/client';
import { useFeatureFlags } from '../../context/FeatureFlagsContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { getInitials } from '../../utils/avatar';
import {
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
  Info,
  Plus,
  CalendarClock,
  CalendarDays,
  AlertTriangle,
  Clock3,
  ListChecks,
  Save,
  Trash2,
  X,
  PlayCircle,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';

/**
 * ============================================================================
 * FOLLOW-UP CENTRE (Step 9) — one shared, role-aware smart follow-up surface
 * ============================================================================
 * ONE component serves Admin, HOD and mentor (and would serve the student /
 * principal read views unchanged — the API already scopes them). It is a pure
 * consumer of `GET /api/follow-ups`: the SERVER decides which students the
 * caller may see (student self, mentor mentees, HOD department, Admin /
 * Principal institution-wide) and derives EVERY urgency field from the stored
 * due date and the real calendar. The client renders those fields; it never
 * computes overdue/soon/scheduled itself, and it never sends a status on
 * create, a source, or any derived flag.
 *
 * Editing controls render only when the server says the caller may manage
 * (`scope.canManage`), so a Principal/Student never sees a control the API
 * would refuse. Reminders are in-app only — the policy note below repeats the
 * server's own honest statement of that. The layout reuses the audited `ew-*`
 * design-system classes so this surface inherits every Step-7 responsive
 * behaviour instead of inventing a parallel one.
 *
 * STEP 15 — ONE TRACKER FOR BOTH STORED SOURCES
 * ----------------------------------------------------------------------------
 * Counselling actions live in the SAME store as follow-ups
 * (`MentorActionItem`, `source: COUNSELLING_ACTION`) and share the same overdue
 * engine, reminder scheduler and this same list. So this one component shows
 * BOTH sources, adds an honest source filter, labels every row with its
 * non-narrative source, and routes each write to the API that OWNS that source
 * (the follow-up API refuses a counselling action with 409 and vice versa).
 * A counselling action may only be raised FROM a counselling record, so the
 * create form gains an explicit source toggle that requires choosing the record
 * it comes from — the student is then derived from that record on the server.
 * None of the record's confidential narrative ever reaches this component: the
 * API returns only the record's id, session date, categories and kind.
 */

const PAGE_SIZE = 25;

/** A tracker row — the follow-up fields plus the optional counselling link. */
type TrackerItem = FollowUpItem & {
  counsellingRecord?: CounsellingActionRecordRef | null;
  linkedRecordMissing?: boolean;
};

/**
 * The tracker renders ONE list across BOTH read envelopes
 * (`/api/follow-ups` and `/api/counselling/actions`), which share this shape.
 * The counselling envelope additionally carries the record link + privacy note.
 */
interface TrackerData {
  scope: FollowUpListResponse['scope'];
  items: TrackerItem[];
  summary: FollowUpListResponse['summary'] & {
    studentsAffected?: number;
    withLinkedRecord?: number;
    missingLinkedRecord?: number;
  };
  filters: FollowUpListResponse['filters'];
  reminderPolicy: { dueSoonDays: number; note: string };
  privacyPolicy?: { note: string };
  pagination: FollowUpListResponse['pagination'];
}

/** The two stored sources, mirroring the server's ACTION_SOURCES enum. */
type TrackerSource = '' | 'FOLLOW_UP' | 'COUNSELLING_ACTION';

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
};

/** The next statuses offered for a quick transition (labels come from the server). */
function nextStatuses(current: FollowUpStatus): Array<{ value: FollowUpStatus; label: string; icon: React.ReactNode }> {
  if (current === 'OPEN') {
    return [
      { value: 'IN_PROGRESS', label: 'Start', icon: <PlayCircle size={14} aria-hidden="true" /> },
      { value: 'COMPLETED', label: 'Complete', icon: <CheckCircle2 size={14} aria-hidden="true" /> },
    ];
  }
  if (current === 'IN_PROGRESS') {
    return [{ value: 'COMPLETED', label: 'Complete', icon: <CheckCircle2 size={14} aria-hidden="true" /> }];
  }
  return [{ value: 'OPEN', label: 'Re-open', icon: <RotateCcw size={14} aria-hidden="true" /> }];
}

/** Small human hint from the SERVER's own daysUntilDue — no client derivation. */
function daysHint(item: FollowUpItem): string | null {
  if (item.dueState === 'CLOSED' || item.daysUntilDue === null) return null;
  if (item.daysUntilDue === 0) return 'due today';
  if (item.daysUntilDue < 0) return `${Math.abs(item.daysUntilDue)} day${Math.abs(item.daysUntilDue) === 1 ? '' : 's'} overdue`;
  return `${item.daysUntilDue} day${item.daysUntilDue === 1 ? '' : 's'} left`;
}

export const FollowUpCenter: React.FC = () => {
  const toast = useToast();
  const { fiveDomainMentoringEnabled } = useFeatureFlags();

  const [data, setData] = useState<TrackerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [dueState, setDueState] = useState('');
  const [source, setSource] = useState<TrackerSource>('');
  const [page, setPage] = useState(1);

  const [showCreate, setShowCreate] = useState(false);

  const fetchId = useRef(0);

  // Follow-ups stay fully available on their own. Only the counselling-action
  // creation mode and source filter are tied to the Administrator's 5-domain
  // switch; existing actions remain readable in the mixed history.
  useEffect(() => {
    if (!fiveDomainMentoringEnabled && source === 'COUNSELLING_ACTION') setSource('');
  }, [fiveDomainMentoringEnabled, source]);

  // Debounce the free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      const common = {
        search: search || undefined,
        status: status || undefined,
        dueState: dueState || undefined,
        page,
        limit: PAGE_SIZE,
      };
      // The counselling endpoint is the ONE that carries the non-narrative
      // record link, so a counselling-only view reads it; the follow-up endpoint
      // serves the mixed and follow-up-only views. Both are server-scoped.
      const res =
        source === 'COUNSELLING_ACTION'
          ? await api.counsellingActions.list(common)
          : await api.followUps.list({ ...common, source: source || undefined });
      if (id !== fetchId.current) return; // a newer request superseded this one
      setData(res.data as unknown as TrackerData);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load the tracker.');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [search, status, dueState, source, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(searchInput || status || dueState || source);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setDueState('');
    setSource('');
    setPage(1);
  };

  const setFilter = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setPage(1);
  };

  const summary = data?.summary;
  const scope = data?.scope;
  const canManage = Boolean(scope?.canManage);
  const isCounsellingView = source === 'COUNSELLING_ACTION';
  const noun = isCounsellingView ? 'counselling action' : 'follow-up';
  const nounPlural = isCounsellingView ? 'counselling actions' : 'follow-ups';

  return (
    <div className="ew-root fu-root">
      <PageHeader
        eyebrow={
          <span className="fu-eyebrow">
            <span className="fu-eyebrow-dot" aria-hidden="true" />
            Smart Follow-up &amp; Counselling Actions
          </span>
        }
        title="Follow-up Centre"
        subtitle={
          <span className="fu-header-description">
            {scope
              ? `${scope.description} Urgency and reminders are derived on the server from each stored due date; counselling actions stay linked to the record they were raised from.`
              : 'Tracked follow-up and counselling actions across your scope, with server-derived urgency and in-app reminders.'}
          </span>
        }
        actions={
          <>
            {canManage && (
              <button
                type="button"
                className="btn btn-primary btn-sm fu-header-action"
                onClick={() => setShowCreate((v) => !v)}
                aria-expanded={showCreate}
              >
                {showCreate ? <X size={16} /> : <Plus size={16} />}{' '}
                {showCreate ? 'Close' : 'New action'}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm fu-header-action"
              onClick={() => void load()}
              disabled={loading}
            >
              <RefreshCw size={16} className={loading ? 'ew-spin' : undefined} /> Refresh
            </button>
          </>
        }
      />

      {/* Scope banner — makes the enforced, server-side scope explicit. */}
      {scope && (
        <div className={`ew-scope fu-scope ${canManage ? '' : 'ew-scope-readonly fu-scope-readonly'}`}>
          <span className="fu-scope-icon" aria-hidden="true">
            <ShieldCheck size={17} />
          </span>
          <span className="fu-scope-text">
            <strong>{scope.label}.</strong>{' '}
            {canManage
              ? 'You can create, update and complete follow-ups and counselling actions for the students in this scope.'
              : 'This view is read-only — creating or editing follow-ups and counselling actions is not available for your role.'}
          </span>
        </div>
      )}

      {/* Summary — all counts computed by the server over the full scoped set. */}
      {summary && (
        <div className="ew-stats fu-stats" aria-label="Follow-up summary">
          <article className="ew-stat fu-stat fu-stat-total">
            <div className="fu-stat-head">
              <span className="fu-stat-icon" aria-hidden="true"><ListChecks size={17} /></span>
              <span className="ew-stat-label fu-stat-label">
                {isCounsellingView ? 'Counselling actions' : 'Follow-ups'} in scope
              </span>
            </div>
            <strong className="ew-stat-value fu-stat-value">{summary.total}</strong>
            <span className="ew-stat-hint fu-stat-hint">open + in progress + completed</span>
          </article>
          <article className="ew-stat fu-stat fu-stat-overdue">
            <div className="fu-stat-head">
              <span className="fu-stat-icon" aria-hidden="true"><AlertTriangle size={17} /></span>
              <span className="ew-stat-label fu-stat-label">Overdue</span>
            </div>
            <strong className="ew-stat-value fu-stat-value">{summary.overdue}</strong>
            <span className="ew-stat-hint fu-stat-hint">past the stored due date</span>
          </article>
          <article className="ew-stat fu-stat fu-stat-soon">
            <div className="fu-stat-head">
              <span className="fu-stat-icon" aria-hidden="true"><Clock3 size={17} /></span>
              <span className="ew-stat-label fu-stat-label">Due soon</span>
            </div>
            <strong className="ew-stat-value fu-stat-value">{summary.dueSoon}</strong>
            <span className="ew-stat-hint fu-stat-hint">today or within the reminder horizon</span>
          </article>
          <article className="ew-stat fu-stat fu-stat-completed">
            <div className="fu-stat-head">
              <span className="fu-stat-icon" aria-hidden="true"><CheckCircle2 size={17} /></span>
              <span className="ew-stat-label fu-stat-label">Completed</span>
            </div>
            <strong className="ew-stat-value fu-stat-value">{summary.byStatus?.COMPLETED ?? 0}</strong>
            <span className="ew-stat-hint fu-stat-hint">closed items kept for the record</span>
          </article>
        </div>
      )}

      {/* Create form (managing roles only). The student picker below is already
          scoped by the server — a mentor only receives their own mentees. */}
      {canManage && showCreate && data && (
        <CreateActionForm
          initialSource={source === 'COUNSELLING_ACTION' ? 'COUNSELLING_ACTION' : 'FOLLOW_UP'}
          allowCounsellingActions={fiveDomainMentoringEnabled}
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
        <div className="ew-filters fu-filters" role="search" aria-label="Filter follow-ups">
          <label className="ew-search fu-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="ew-input fu-search-input"
              placeholder="Search title, student name or register number…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search follow-ups"
            />
          </label>

          <select
            className="ew-select fu-filter-select"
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
            className="ew-select fu-filter-select"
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

          {/* The values mirror the server's ACTION_SOURCES enum, so the filter is
              valid for both read endpoints (the counselling envelope does not
              re-send the option list). */}
          <select
            className="ew-select fu-filter-select"
            value={source}
            onChange={(e) => setFilter(setSource as (v: string) => void)(e.target.value)}
            aria-label="Filter by action source"
          >
            <option value="">All sources</option>
            <option value="FOLLOW_UP">Follow-ups</option>
            {fiveDomainMentoringEnabled && (
              <option value="COUNSELLING_ACTION">Counselling actions</option>
            )}
          </select>

          {hasFilters && (
            <button type="button" className="btn btn-ghost btn-sm fu-clear-filters" onClick={clearFilters}>
              <X size={14} aria-hidden="true" /> Clear
            </button>
          )}
        </div>
      )}

      {/* Results. */}
      {loading && !data && <FupSkeleton />}

      {error && (
        <div className="ew-error fu-error" role="alert">
          <span className="fu-error-icon" aria-hidden="true"><Info size={17} /></span>
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {data && !error && data.items.length === 0 && (
        <FuEmptyState
          title={
            hasFilters
              ? `No ${nounPlural} match these filters`
              : isCounsellingView
                ? 'No counselling actions recorded yet'
                : 'No follow-ups recorded yet'
          }
          description={
            hasFilters
              ? `Try widening or clearing the filters above. Only ${nounPlural} inside your server-enforced scope appear here.`
              : canManage
                ? 'Create a follow-up for an agreed action, or a counselling action raised from a mentoring record. Overdue and due-soon reminders are derived automatically from the due date — no manual scheduling is needed.'
                : `No ${nounPlural} have been recorded about you in this scope yet.`
          }
          action={
            hasFilters ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                <X size={14} aria-hidden="true" /> Clear filters
              </button>
            ) : canManage ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setShowCreate(true);
                  window.requestAnimationFrame(() => {
                    document.getElementById('fu-create-form')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
                  });
                }}
              >
                <Plus size={15} aria-hidden="true" /> New Action
              </button>
            ) : undefined
          }
        />
      )}

      {data && !error && data.items.length > 0 && (
        <>
          <div className="ew-list fu-list" aria-live="polite">
            {data.items.map((item) => (
              <FollowUpRow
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
            <div className="ew-pagination fu-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} /> Previous
              </button>
              <span className="ew-pageinfo">
                Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} {noun}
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

      {/* Honest reminder policy, verbatim from the server. */}
      {data && (
        <div className="ew-availability fu-note" role="note">
          <span className="fu-note-icon" aria-hidden="true"><Info size={15} /></span>
          <span>{data.reminderPolicy.note}</span>
        </div>
      )}

      {/* Confidentiality statement, verbatim from the counselling API: only the
          record's non-narrative identity is ever exposed to the tracker. */}
      {data?.privacyPolicy && (
        <div className="ew-availability fu-note fu-note-privacy" role="note">
          <span className="fu-note-icon" aria-hidden="true"><ShieldAlert size={15} /></span>
          <span>{data.privacyPolicy.note}</span>
        </div>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Create form — the shared writable fields only. The ACTION's status is
 * server-owned on create. The SOURCE is chosen here: a plain follow-up, or a
 * counselling action that MUST name the counselling record it is raised from
 * (whose student the server then derives) — so neither the source nor the
 * student is ever guessed from a dropdown the server would have to trust.
 * ------------------------------------------------------------------------ */

interface CreateProps {
  initialSource: 'FOLLOW_UP' | 'COUNSELLING_ACTION';
  /** False while the Admin has hidden 5-Domain Mentoring. */
  allowCounsellingActions: boolean;
  onCreated: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const CreateActionForm: React.FC<CreateProps> = ({
  initialSource,
  allowCounsellingActions,
  onCreated,
  onError,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'FOLLOW_UP' | 'COUNSELLING_ACTION'>(
    allowCounsellingActions ? initialSource : 'FOLLOW_UP'
  );
  const [students, setStudents] = useState<Array<{ id: string; label: string }> | null>(null);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentId, setStudentId] = useState('');
  const [records, setRecords] = useState<Array<{ id: string; label: string }> | null>(null);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [recordId, setRecordId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!allowCounsellingActions && mode === 'COUNSELLING_ACTION') setMode('FOLLOW_UP');
  }, [allowCounsellingActions, mode]);

  // The roster endpoint is already role-scoped on the server: a mentor
  // receives their own mentees, a HOD their department, an Admin everyone.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.students.list({});
        if (cancelled) return;
        const rows: any[] = res.data?.students || [];
        setStudents(
          rows.map((s) => ({
            id: String(s.id || s._id),
            label: `${s.register_number || ''} — ${s.full_name || s.fullName || ''}`.replace(/^ — /, ''),
          }))
        );
      } catch (err: any) {
        if (cancelled) return;
        setStudentsError(
          err instanceof ApiError ? err.message : err?.message || 'Could not load the student list.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A counselling action is raised FROM a record, so in that mode load the
  // chosen student's own counselling records. This is a non-narrative list
  // (session date + domain) — the record's confidential text never arrives.
  useEffect(() => {
    setRecords(null);
    setRecordsError(null);
    setRecordId('');
    if (!allowCounsellingActions || mode !== 'COUNSELLING_ACTION' || !studentId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res: any = await api.counselling.getByStudent(studentId);
        if (cancelled) return;
        const rows: any[] = Array.isArray(res?.data) ? res.data : res?.data?.records || [];
        setRecords(
          rows.map((r) => {
            const id = String(r.id || r._id || '');
            const when = r.sessionDate || r.session_date || r.date || r.counsellingDate || '';
            const cats = Array.isArray(r.categories) ? r.categories.join(', ') : r.category || '';
            return { id, label: `${when}${cats ? ` · ${cats}` : ''}`.trim() || id };
          })
        );
      } catch (err: any) {
        if (cancelled) return;
        setRecordsError(
          err instanceof ApiError ? err.message : err?.message || 'Could not load counselling records.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allowCounsellingActions, mode, studentId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !title.trim() || !dueDate) {
      onError('Choose a student, enter a title and pick a due date.');
      return;
    }
    if (!allowCounsellingActions && mode === 'COUNSELLING_ACTION') {
      setMode('FOLLOW_UP');
      onError('5-Domain Mentoring is currently disabled. Create a follow-up instead.');
      return;
    }
    if (mode === 'COUNSELLING_ACTION' && !recordId) {
      onError('Choose the counselling record this action is raised from.');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'COUNSELLING_ACTION') {
        // The student is derived on the server from this record — never sent.
        await api.counsellingActions.create({
          counsellingRecordId: recordId,
          title: title.trim(),
          description: description.trim(),
          dueDate,
          note: note.trim(),
        });
        onSuccess('Counselling action created from the record. Its reminder is armed from the due date.');
      } else {
        await api.followUps.create({
          studentId,
          title: title.trim(),
          description: description.trim(),
          dueDate,
          note: note.trim(),
        });
        onSuccess('Follow-up created. Its reminder is armed automatically from the due date.');
      }
      onCreated();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not create the action.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form id="fu-create-form" className="ew-card fu-create" onSubmit={submit} noValidate>
      <div className="fu-create-grid">
        <label className="form-group fu-create-wide" style={{ margin: 0 }}>
          <span className="form-label">Action type</span>
          <div
            role="radiogroup"
            aria-label="Action type"
            style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '0.85rem' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <input
                type="radio"
                name="fu-action-type"
                checked={mode === 'FOLLOW_UP'}
                onChange={() => setMode('FOLLOW_UP')}
              />
              Follow-up
            </span>
            {allowCounsellingActions && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="radio"
                  name="fu-action-type"
                  checked={mode === 'COUNSELLING_ACTION'}
                  onChange={() => setMode('COUNSELLING_ACTION')}
                />
                Counselling action
              </span>
            )}
          </div>
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Student <span className="required-star">*</span>
          </span>
          {studentsError ? (
            <span className="fu-create-hint" role="alert">
              {studentsError}
            </span>
          ) : (
            <select
              className="form-control"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              disabled={students === null}
              required
            >
              <option value="">
                {students === null ? 'Loading students in your scope…' : 'Select a student…'}
              </option>
              {students?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          )}
        </label>

        {mode === 'COUNSELLING_ACTION' && (
          <label className="form-group fu-create-wide" style={{ margin: 0 }}>
            <span className="form-label">
              Counselling record <span className="required-star">*</span>
            </span>
            {recordsError ? (
              <span className="fu-create-hint" role="alert">
                {recordsError}
              </span>
            ) : (
              <select
                className="form-control"
                value={recordId}
                onChange={(e) => setRecordId(e.target.value)}
                disabled={!studentId || records === null}
                required
              >
                <option value="">
                  {!studentId
                    ? 'Choose a student first…'
                    : records === null
                      ? 'Loading records…'
                      : records.length === 0
                        ? 'This student has no counselling records yet'
                        : 'Select the record this action is raised from…'}
                </option>
                {records?.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            )}
            <span className="fu-create-hint">
              Only the record&rsquo;s session date and domain link the action; its confidential notes stay
              inside the mentoring record.
            </span>
          </label>
        )}

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Due date <span className="required-star">*</span>
          </span>
          <input
            type="date"
            className="form-control"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            required
          />
        </label>

        <label className="form-group" style={{ margin: 0 }}>
          <span className="form-label">
            Title <span className="required-star">*</span>
          </span>
          <input
            type="text"
            className="form-control"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Review arrear clearing plan"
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
            placeholder="Optional context for the mentor"
            maxLength={1000}
          />
        </label>

        <label className="form-group fu-create-wide" style={{ margin: 0 }}>
          <span className="form-label">Description</span>
          <textarea
            className="form-control"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional detail about the agreed action"
            rows={2}
            maxLength={2000}
          />
        </label>
      </div>

      <div className="fu-create-actions">
        <span className="fu-create-hint">
          Status starts as <strong>Open</strong> and urgency is derived from the due date — the form cannot set
          either. {mode === 'COUNSELLING_ACTION'
            ? 'The student is taken from the chosen record on the server.'
            : 'A follow-up tracks any agreed action.'}
        </span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? (
            'Saving…'
          ) : (
            <>
              <Save size={14} /> {mode === 'COUNSELLING_ACTION' ? 'Create counselling action' : 'Create follow-up'}
            </>
          )}
        </button>
      </div>
    </form>
  );
};

/* --------------------------------------------------------------------------
 * One follow-up row: server-rendered identity + urgency, optional editor.
 * ------------------------------------------------------------------------ */

interface RowProps {
  item: TrackerItem;
  canManage: boolean;
  onChanged: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const FollowUpRow: React.FC<RowProps> = ({ item, canManage, onChanged, onError, onSuccess }) => {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draftTitle, setDraftTitle] = useState(item.title);
  const [draftDescription, setDraftDescription] = useState(item.description);
  const [draftDueDate, setDraftDueDate] = useState(item.dueDate);
  const [draftNote, setDraftNote] = useState(item.note);

  // Step 15: each source is written ONLY through the API that owns it. The
  // follow-up API refuses a counselling action (409) and vice versa, so routing
  // by the stored source keeps the boundary intact from the UI too.
  const isCounselling = item.source === 'COUNSELLING_ACTION';
  const noun = isCounselling ? 'Counselling action' : 'Follow-up';
  const update = (payload: any) =>
    isCounselling ? api.counsellingActions.update(item._id, payload) : api.followUps.update(item._id, payload);
  const destroy = () =>
    isCounselling ? api.counsellingActions.remove(item._id) : api.followUps.remove(item._id);

  useEffect(() => {
    setDraftTitle(item.title);
    setDraftDescription(item.description);
    setDraftDueDate(item.dueDate);
    setDraftNote(item.note);
    setEditing(false);
  }, [item._id, item.title, item.description, item.dueDate, item.note, item.updatedAt]);

  const setStatus = async (next: FollowUpStatus) => {
    setBusy(true);
    try {
      await update({ status: next as any });
      onSuccess(next === 'COMPLETED' ? `${noun} completed; its reminder was cleared.` : `${noun} updated.`);
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || `Could not update the ${noun.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const saveEdits = async () => {
    if (!draftTitle.trim() || !draftDueDate) {
      onError('A title and a due date are required.');
      return;
    }
    setBusy(true);
    try {
      await update({
        title: draftTitle.trim(),
        description: draftDescription.trim(),
        dueDate: draftDueDate,
        note: draftNote.trim(),
      });
      onSuccess(`${noun} saved.`);
      setEditing(false);
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || `Could not save the ${noun.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the ${noun.toLowerCase()} "${item.title}"? Its reminders are removed with it.`)) return;
    setBusy(true);
    try {
      const res = await destroy();
      const cleared = res.data?.removedReminders || 0;
      onSuccess(cleared > 0 ? `${noun} deleted; ${cleared} reminder(s) cleared with it.` : `${noun} deleted.`);
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || `Could not delete the ${noun.toLowerCase()}.`);
    } finally {
      setBusy(false);
    }
  };

  const hint = daysHint(item);

  return (
    <section className="ew-card fu-card">
      <div className="ew-warning fu-warning">
        <div className="ew-warning-main fu-row-main">
          <div className="fu-row-identity">
            <span className="fu-row-avatar" aria-hidden="true">{getInitials(item.student?.fullName)}</span>
            <div className="fu-row-identity-text">
              <p className="ew-warning-evidence fu-row-student">
                {item.student
                  ? `${item.student.fullName} · ${item.student.registerNumber}` +
                    (item.student.departmentName ? ` · ${item.student.departmentName}` : '')
                  : 'Student record unavailable'}
              </p>
              <h3 className="ew-warning-title fu-row-title">{item.title}</h3>
            </div>
          </div>

          <p className="fu-row-due">
            <CalendarDays size={14} aria-hidden="true" /> Due {item.dueDate}
          </p>

          <div className="ew-warning-tags fu-row-tags">
            {/* Step 15: the stored SOURCE, labelled, plus the non-narrative
                identity of the counselling record the action came from. */}
            <span
              className={`ew-chip ew-chip-type fu-chip-source${isCounselling ? ' fu-chip-source-counselling' : ''}`}
              title={isCounselling ? 'Raised from a counselling record' : 'Recorded as a follow-up'}
            >
              {item.sourceLabel || (isCounselling ? 'Counselling action' : 'Follow-up')}
            </span>
            {/* dueState is the SERVER's derived label — rendered, never recomputed. */}
            <span className={`ew-chip ${DUE_CHIP[item.dueState] || 'ew-chip-neutral'}`}>{item.dueStateLabel}</span>
            <span className={`ew-chip ${STATUS_CHIP[item.status] || 'ew-chip-neutral'}`}>{item.statusLabel}</span>
            {hint && <span className="ew-chip ew-chip-type">{hint}</span>}
            {item.counsellingRecord && (
              <span className="ew-chip ew-chip-neutral">
                Record {item.counsellingRecord.sessionDate}
                {item.counsellingRecord.categories?.length
                  ? ` · ${item.counsellingRecord.categories.join(', ')}`
                  : ''}
              </span>
            )}
            {item.linkedRecordMissing && (
              <span
                className="ew-chip ew-chip-neutral"
                title="The linked counselling record no longer exists"
              >
                Linked record unavailable
              </span>
            )}
          </div>

          {item.description && <p className="ew-warning-why fu-row-detail">{item.description}</p>}
          {item.note && <p className="ew-warning-why fu-row-detail">Note: {item.note}</p>}

          <p className="ew-warning-updated fu-row-updated">
            {isCounselling ? 'Raised by' : 'Created by'} {item.createdByName || 'unknown'}
            {item.completedAt ? ` · completed ${item.completedAt.slice(0, 10)}` : ''}
            {item.updatedAt ? ` · updated ${item.updatedAt.slice(0, 10)}` : ''}
          </p>
        </div>

        {canManage && (
          <div className="ew-warning-actions fu-row-actions">
            <div className="ew-followup-buttons fu-row-buttons">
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
                aria-label={`Delete follow-up ${item.title}`}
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
                Title <span className="required-star">*</span>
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
              <span className="form-label">
                Due date <span className="required-star">*</span>
              </span>
              <input
                type="date"
                className="form-control"
                value={draftDueDate}
                onChange={(e) => setDraftDueDate(e.target.value)}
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
              Changing the due date re-derives urgency and moves the reminder on the server immediately.
            </span>
            <div className="ew-followup-buttons">
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void saveEdits()}>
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

const FupSkeleton: React.FC = () => (
  <div className="ew-skeleton fu-skeleton" role="status" aria-label="Loading follow-ups">
    <div className="ew-skeleton-stats fu-skeleton-stats">
      {[0, 1, 2, 3].map((i) => (
        <div className="ew-skeleton-stat fu-skeleton-stat" key={i} />
      ))}
    </div>
    {[0, 1, 2].map((i) => (
      <div className="ew-skeleton-card fu-skeleton-card" key={i} />
    ))}
  </div>
);

/* --------------------------------------------------------------------------
 * Empty state — a calm, compact card. The illustration is built from the
 * existing calendar icon and CSS rings; no image asset or new dependency.
 * ------------------------------------------------------------------------ */

interface FuEmptyStateProps {
  title: string;
  description: string;
  action?: React.ReactNode;
}

const FuEmptyState: React.FC<FuEmptyStateProps> = ({ title, description, action }) => (
  <div className="fu-empty" role="status">
    <div className="fu-empty-illustration" aria-hidden="true">
      <span className="fu-empty-ring" />
      <CalendarClock size={28} />
    </div>
    <h3 className="fu-empty-title">{title}</h3>
    <p className="fu-empty-description">{description}</p>
    {action && <div className="fu-empty-action">{action}</div>}
  </div>
);
