import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type FollowUpListResponse,
  type FollowUpItem,
  type FollowUpStatus,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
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

  const [data, setData] = useState<FollowUpListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [dueState, setDueState] = useState('');
  const [page, setPage] = useState(1);

  const [showCreate, setShowCreate] = useState(false);

  const fetchId = useRef(0);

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
      const res = await api.followUps.list({
        search: search || undefined,
        status: status || undefined,
        dueState: dueState || undefined,
        page,
        limit: PAGE_SIZE,
      });
      if (id !== fetchId.current) return; // a newer request superseded this one
      setData(res.data);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load follow-ups.');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [search, status, dueState, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = Boolean(searchInput || status || dueState);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setStatus('');
    setDueState('');
    setPage(1);
  };

  const setFilter = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setPage(1);
  };

  const summary = data?.summary;
  const scope = data?.scope;
  const canManage = Boolean(scope?.canManage);

  return (
    <div className="ew-root">
      <PageHeader
        eyebrow="Smart Follow-up & Reminder"
        title="Follow-up Centre"
        subtitle={
          scope
            ? `${scope.description} Urgency and reminders are derived on the server from each stored due date.`
            : 'Tracked follow-up actions across your scope, with server-derived urgency and in-app reminders.'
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
                {showCreate ? 'Close' : 'New follow-up'}
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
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
              ? 'You can create, update and complete follow-ups for the students in this scope.'
              : 'This view is read-only — creating or editing follow-ups is not available for your role.'}
          </span>
        </div>
      )}

      {/* Summary — all counts computed by the server over the full scoped set. */}
      {summary && (
        <div className="ew-stats">
          <div className="ew-stat">
            <span className="ew-stat-label">Follow-ups in scope</span>
            <span className="ew-stat-value">{summary.total}</span>
            <span className="ew-stat-hint">open + in progress + completed</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Overdue</span>
            <span className="ew-stat-value">{summary.overdue}</span>
            <span className="ew-stat-hint">past the stored due date</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Due soon</span>
            <span className="ew-stat-value">{summary.dueSoon}</span>
            <span className="ew-stat-hint">today or within the reminder horizon</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Completed</span>
            <span className="ew-stat-value">{summary.byStatus?.COMPLETED ?? 0}</span>
            <span className="ew-stat-hint">closed items kept for the record</span>
          </div>
        </div>
      )}

      {/* Create form (managing roles only). The student picker below is already
          scoped by the server — a mentor only receives their own mentees. */}
      {canManage && showCreate && data && (
        <CreateFollowUpForm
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
              placeholder="Search title, student name or register number…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search follow-ups"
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
      {loading && !data && <FupSkeleton />}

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
          icon={<CalendarClock size={26} />}
          title={hasFilters ? 'No follow-ups match these filters' : 'No follow-ups recorded yet'}
          description={
            hasFilters
              ? 'Try widening or clearing the filters above. Only follow-ups inside your server-enforced scope appear here.'
              : canManage
                ? 'Create a follow-up to track an agreed action for a student. Overdue and due-soon reminders are derived automatically from the due date — no manual scheduling is needed.'
                : 'No follow-ups have been recorded about you in this scope yet.'
          }
          action={
            hasFilters ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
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
                Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} follow-up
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
        <p className="ew-availability" role="note">
          <Info size={13} aria-hidden="true" /> <span>{data.reminderPolicy.note}</span>
        </p>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Create form — the five writable fields only. `status` and `source` are
 * server-derived on create and are never sent from here; the API refuses them.
 * ------------------------------------------------------------------------ */

interface CreateProps {
  onCreated: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const CreateFollowUpForm: React.FC<CreateProps> = ({ onCreated, onError, onSuccess }) => {
  const [students, setStudents] = useState<Array<{ id: string; label: string }> | null>(null);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentId, setStudentId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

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

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId || !title.trim() || !dueDate) {
      onError('Choose a student, enter a title and pick a due date.');
      return;
    }
    setSaving(true);
    try {
      await api.followUps.create({
        studentId,
        title: title.trim(),
        description: description.trim(),
        dueDate,
        note: note.trim(),
      });
      onSuccess('Follow-up created. Its reminder is armed automatically from the due date.');
      onCreated();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not create the follow-up.');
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
          Status starts as <strong>Open</strong> and urgency is derived from the due date — the form cannot set either.
        </span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
          {saving ? 'Saving…' : (<><Save size={14} /> Create follow-up</>)}
        </button>
      </div>
    </form>
  );
};

/* --------------------------------------------------------------------------
 * One follow-up row: server-rendered identity + urgency, optional editor.
 * ------------------------------------------------------------------------ */

interface RowProps {
  item: FollowUpItem;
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
      await api.followUps.update(item._id, { status: next });
      onSuccess(next === 'COMPLETED' ? 'Follow-up completed; its reminder was cleared.' : 'Follow-up updated.');
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not update the follow-up.');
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
      await api.followUps.update(item._id, {
        title: draftTitle.trim(),
        description: draftDescription.trim(),
        dueDate: draftDueDate,
        note: draftNote.trim(),
      });
      onSuccess('Follow-up saved.');
      setEditing(false);
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not save the follow-up.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete the follow-up "${item.title}"? Its reminders are removed with it.`)) return;
    setBusy(true);
    try {
      const res = await api.followUps.remove(item._id);
      const cleared = res.data?.removedReminders || 0;
      onSuccess(cleared > 0 ? `Follow-up deleted; ${cleared} reminder(s) cleared with it.` : 'Follow-up deleted.');
      onChanged();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not delete the follow-up.');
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
            <span className={`ew-chip ${DUE_CHIP[item.dueState] || 'ew-chip-neutral'}`}>{item.dueStateLabel}</span>
            <span className={`ew-chip ${STATUS_CHIP[item.status] || 'ew-chip-neutral'}`}>{item.statusLabel}</span>
            {hint && <span className="ew-chip ew-chip-type">{hint}</span>}
          </div>

          <h3 className="ew-warning-title">{item.title}</h3>

          <p className="ew-warning-evidence">
            {item.student
              ? `${item.student.fullName} · ${item.student.registerNumber}` +
                (item.student.departmentName ? ` · ${item.student.departmentName}` : '')
              : 'Student record unavailable'}
            {' — due '}{item.dueDate}
          </p>

          {item.description && <p className="ew-warning-why">{item.description}</p>}
          {item.note && <p className="ew-warning-why">Note: {item.note}</p>}

          <p className="ew-warning-updated">
            Created by {item.createdByName || 'unknown'}
            {item.completedAt ? ` · completed ${item.completedAt.slice(0, 10)}` : ''}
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
  <div className="ew-skeleton" role="status" aria-label="Loading follow-ups">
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
