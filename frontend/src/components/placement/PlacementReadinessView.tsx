import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type StudentReadinessResponse,
  type ReadinessListResponse,
  type ReadinessCategoryView,
  type PreparationStatus,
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
  Save,
  ListChecks,
  ArrowLeft,
  CheckCircle2,
  CircleDot,
  Circle,
  X,
  Users,
  Target,
} from 'lucide-react';

/**
 * ============================================================================
 * PLACEMENT READINESS VIEW (Step 12) — the placement-preparation checklist
 * ============================================================================
 * ONE shared, role-aware component serves both surfaces:
 *
 *   - STUDENT   → their own checklist (self-editable categories only).
 *   - FACULTY / HOD / ADMIN / PRINCIPAL → the server-scoped mentee-wise
 *     overview, with a drill-in to one student's checklist (Principal is
 *     read-only — the server refuses its writes and the edit controls are not
 *     rendered).
 *
 * The component is a pure consumer of `/api/placement-readiness`: the SERVER
 * derives the two read-only categories (Verified Certifications, Academic
 * Eligibility) from existing records, stamps every editor identity from the
 * token, and ships the honesty policy in the payload. There is NO readiness
 * percentage anywhere — with no approved scoring model, readiness is a
 * checklist/category status (Not recorded / In progress / Completed), and a
 * category nobody has touched is shown as "Not recorded", never as a failure
 * or as done.
 *
 * The layout reuses the audited `ew-*` design-system classes and adds a small
 * `pr-*` block (summary tiles, category grid, overview rows), inheriting the
 * Step-7 responsive behaviour instead of inventing a parallel one.
 */

/** Presentation-only mapping of the stored status to a chip style. */
const STATUS_CHIP: Record<PreparationStatus, string> = {
  NOT_RECORDED: 'ew-chip-neutral',
  IN_PROGRESS: 'ew-status-progress',
  COMPLETED: 'ew-status-resolved',
};

/** The rebuilt view a PUT returns, so the UI never refetches just to render. */
type ReadinessViewPatch = {
  categories: ReadinessCategoryView[];
  summary: StudentReadinessResponse['summary'];
  nextActions: StudentReadinessResponse['nextActions'];
  careerGoals: StudentReadinessResponse['careerGoals'];
};

/** Presentation-only mapping of the stored status to a compact icon. */
function statusIcon(status: PreparationStatus): React.ReactNode {
  if (status === 'COMPLETED') return <CheckCircle2 size={14} aria-hidden="true" />;
  if (status === 'IN_PROGRESS') return <CircleDot size={14} aria-hidden="true" />;
  return <Circle size={14} aria-hidden="true" />;
}

/* ========================================================================== *
 * One category card: status chip + hint (+ derived detail / explanation), and
 * — for editable categories when the server says the caller may manage — an
 * inline status + note form. Derived categories never render edit controls.
 * ========================================================================== */
const CategoryCard: React.FC<{
  cat: ReadinessCategoryView;
  canManage: boolean;
  studentId: string;
  editing: string | null;
  setEditing: (v: string | null) => void;
  onSaved: (view: ReadinessViewPatch) => void;
  onError: (m: string) => void;
  onSuccess: (m: string) => void;
}> = ({ cat, canManage, studentId, editing, setEditing, onSaved, onError, onSuccess }) => {
  const isEditing = editing === cat.category;
  const [draftStatus, setDraftStatus] = useState<PreparationStatus>(cat.status);
  const [draftNote, setDraftNote] = useState(cat.note);
  const [saving, setSaving] = useState(false);

  // Sync the draft whenever this card enters edit mode (or the server view changes).
  useEffect(() => {
    if (isEditing) {
      setDraftStatus(cat.status);
      setDraftNote(cat.note);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEditing, cat.status, cat.note]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.placementReadiness.updateItem(studentId, cat.category, {
        status: draftStatus,
        note: draftNote,
      });
      onSaved(res.data);
      setEditing(null);
      onSuccess(res.message || `${cat.label} updated.`);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : 'Could not update this checklist item.';
      onError(msg);
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className={`pr-category ${cat.derived ? 'pr-category-derived' : ''}`}>
      <header className="pr-category-head">
        <span className="pr-category-name">{cat.label}</span>
        <span className={`pr-chip ${STATUS_CHIP[cat.status]}`}>
          {statusIcon(cat.status)} {cat.statusLabel}
        </span>
      </header>

      <p className="pr-category-hint">{cat.hint}</p>

      {cat.derived && cat.detail && (
        <ul className="pr-derived-detail" aria-label={`Derived details for ${cat.label}`}>
          {typeof cat.detail.verifiedCertificates === 'number' && (
            <li>{cat.detail.verifiedCertificates} verified certificate(s) on record</li>
          )}
          {typeof cat.detail.verifiedAchievements === 'number' && (
            <li>{cat.detail.verifiedAchievements} verified achievement(s) on record</li>
          )}
          {typeof cat.detail.eligible === 'boolean' && (
            <li>
              {cat.detail.eligible
                ? `Eligible under the documented final-year rule (year ${cat.detail.year}).`
                : cat.detail.year === null
                  ? 'Year of study not recorded — eligibility cannot be established.'
                  : `Not eligible yet — the documented rule covers final-year students; currently year ${cat.detail.year}.`}
            </li>
          )}
        </ul>
      )}

      {cat.explanation && <p className="pr-category-expl">{cat.explanation}</p>}

      {!cat.derived && cat.note && !isEditing && (
        <p className="pr-category-note">Note: {cat.note}</p>
      )}
      {!cat.derived && !cat.note && !isEditing && (
        <p className="pr-category-note pr-note-empty">No note recorded.</p>
      )}

      {!cat.derived && (cat.updatedByName || cat.updatedAt) && (
        <p className="pr-category-meta">
          {cat.updatedByName ? `Updated by ${cat.updatedByName}` : 'Updated'}
          {cat.updatedAt ? ` · ${new Date(cat.updatedAt).toLocaleString()}` : ''}
        </p>
      )}

      {cat.derived && (
        <p className="pr-category-derived-note">
          Derived by the server from existing records — not editable through this checklist.
        </p>
      )}

      {canManage && !cat.derived && !isEditing && (
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setEditing(cat.category)}
        >
          Update
        </button>
      )}

      {canManage && !cat.derived && isEditing && (
        <div className="pr-edit" role="group" aria-label={`Update ${cat.label}`}>
          <label className="pr-edit-field">
            <span>Status</span>
            <select
              className="ew-select"
              value={draftStatus}
              onChange={(e) => setDraftStatus(e.target.value as PreparationStatus)}
              aria-label={`${cat.label} status`}
            >
              <option value="NOT_RECORDED">Not recorded</option>
              <option value="IN_PROGRESS">In progress</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </label>
          <label className="pr-edit-field">
            <span>Note (optional, max 500 characters)</span>
            <textarea
              className="ew-input"
              rows={2}
              maxLength={500}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              placeholder="e.g. Draft reviewed by the career cell on 12 Oct"
              aria-label={`${cat.label} note`}
            />
          </label>
          <div className="pr-edit-actions">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void save()}
              disabled={saving}
            >
              <Save size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setEditing(null)}
              disabled={saving}
            >
              <X size={14} /> Cancel
            </button>
          </div>
          <p className="pr-edit-hint">
            Only this status and note are sent. Your identity is stamped by the server; no
            readiness percentage is produced or accepted.
          </p>
        </div>
      )}
    </article>
  );
};

/* ========================================================================== *
 * One student's full checklist view (summary, honesty policy, 9 categories,
 * transparent next actions, growth-plan link counts).
 * ========================================================================== */
const ReadinessDetail: React.FC<{
  detail: StudentReadinessResponse;
  onChanged: (view: ReadinessViewPatch) => void;
  onBack?: () => void;
  onError: (m: string) => void;
  onSuccess: (m: string) => void;
}> = ({ detail, onChanged, onBack, onError, onSuccess }) => {
  const [editing, setEditing] = useState<string | null>(null);
  const s = detail.summary;

  return (
    <>
      <div className="pr-detail-head">
        <div>
          <h3 className="pr-detail-title">{detail.student.fullName || 'Student readiness'}</h3>
          <p className="pr-detail-sub">
            {detail.student.registerNumber}
            {detail.student.departmentName ? ` · ${detail.student.departmentName}` : ''}
            {typeof detail.student.year === 'number' ? ` · Year ${detail.student.year}` : ''}
            {detail.student.section ? ` · Section ${detail.student.section}` : ''}
          </p>
        </div>
        {onBack && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={14} /> Back to overview
          </button>
        )}
      </div>

      {/* Summary tiles — counts across the 9 canonical categories. No percentage. */}
      <div className="pr-summary" role="group" aria-label="Readiness summary">
        <div className="pr-tile">
          <span className="pr-tile-value">{s.completed}</span>
          <span className="pr-tile-label">Completed</span>
        </div>
        <div className="pr-tile">
          <span className="pr-tile-value">{s.inProgress}</span>
          <span className="pr-tile-label">In progress</span>
        </div>
        <div className="pr-tile">
          <span className="pr-tile-value">{s.notRecorded}</span>
          <span className="pr-tile-label">Not recorded</span>
        </div>
        <div className="pr-tile">
          <span className="pr-tile-value">{s.totalCategories}</span>
          <span className="pr-tile-label">Categories tracked</span>
        </div>
      </div>

      <div className="pr-policy" role="note" aria-label="How readiness status is derived">
        <Info size={15} aria-hidden="true" />
        <div>
          <p>{detail.policy.scoring}</p>
          <p>{detail.policy.derived}</p>
          <p>{detail.policy.eligibility}</p>
        </div>
      </div>

      <div className="pr-grid">
        {detail.categories.map((cat) => (
          <CategoryCard
            key={cat.category}
            cat={cat}
            canManage={detail.scope.canManage}
            studentId={detail.student.id}
            editing={editing}
            setEditing={setEditing}
            onSaved={onChanged}
            onError={onError}
            onSuccess={onSuccess}
          />
        ))}
      </div>

      {detail.nextActions.length > 0 && (
        <section className="ew-card pr-next" aria-label="Suggested next actions">
          <h4 className="pr-next-title">
            <Target size={16} aria-hidden="true" /> Next actions (derived from this checklist)
          </h4>
          <ul className="pr-next-list">
            {detail.nextActions.map((a) => (
              <li key={a.category}>
                <strong>{a.label}:</strong> {a.action}
              </li>
            ))}
          </ul>
          <p className="pr-next-note">
            These are simply the categories not yet marked completed, in a fixed order. They are
            not AI recommendations.
          </p>
        </section>
      )}

      <p className="pr-careerlink">
        Growth-plan goals on record: {detail.careerGoals.count} total,{' '}
        {detail.careerGoals.active} active. Open the Growth Plan tab to review them.
      </p>
    </>
  );
};

/* ========================================================================== *
 * The shared view: student self mode, or the server-scoped overview + drill-in.
 * ========================================================================== */
export const PlacementReadinessView: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const isStudentView = user?.role === 'STUDENT';

  const [detail, setDetail] = useState<StudentReadinessResponse | null>(null);
  const [list, setList] = useState<ReadinessListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [drillId, setDrillId] = useState('');
  const [drillName, setDrillName] = useState('');

  const fetchId = useRef(0);

  // Debounce the free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const selfId = user?.studentId || user?.username || '';

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      if (isStudentView) {
        if (!selfId) {
          setError('Your student record could not be resolved. Please sign in again.');
          setLoading(false);
          return;
        }
        const res = await api.placementReadiness.forStudent(selfId);
        if (id !== fetchId.current) return;
        setDetail(res.data);
        setList(null);
      } else if (drillId) {
        const res = await api.placementReadiness.forStudent(drillId);
        if (id !== fetchId.current) return;
        setDetail(res.data);
        setList(null);
      } else {
        const res = await api.placementReadiness.list({ search, page, limit: 25 });
        if (id !== fetchId.current) return;
        setList(res.data);
        setDetail(null);
      }
    } catch (err) {
      if (id !== fetchId.current) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Could not load placement readiness. Check your connection and try again.';
      setError(msg);
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [isStudentView, selfId, drillId, search, page]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const onDetailChanged = useCallback((view: ReadinessViewPatch) => {
    setDetail((prev) => (prev ? { ...prev, ...view } : prev));
  }, []);

  const scope = list?.scope;

  return (
    <div className="dashboard">
      <PageHeader
        title="Placement Readiness"
        subtitle={
          isStudentView
            ? 'Your placement-preparation checklist — resume, skills, aptitude, communication, projects, mock interviews and career goals. Status is a checklist state, not a percentage.'
            : 'Mentee-wise placement-preparation overview for your server-enforced scope. Open a student to review or update their checklist.'
        }
      />

      {loading && !detail && !list && (
        <div className="ew-card pr-loading" aria-busy="true">
          <RefreshCw size={18} className="spin" aria-hidden="true" />{' '}
          {drillName ? `Loading ${drillName}'s checklist…` : 'Loading placement readiness…'}
        </div>
      )}

      {error && (
        <div className="ew-error" role="alert">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {/* ── Overview list (mentoring & admin roles) ───────────────────────── */}
      {!isStudentView && list && !detail && !error && (
        <>
          <div className="pr-scope">
            <Users size={15} aria-hidden="true" />
            <span>
              <strong>{scope?.label}</strong>
              {scope?.description ? ` — ${scope.description}` : ''}
            </span>
          </div>

          <div className="ew-filters" role="search">
            <label className="ew-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="ew-input"
                placeholder="Search student name or register number…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search students in your readiness scope"
              />
            </label>
          </div>

          {list.items.length === 0 && (
            <EmptyState
              icon={<ListChecks size={26} />}
              title={search ? 'No students match this search' : 'No students in your scope'}
              description={
                search
                  ? 'Try a different name or register number. Only students inside your server-enforced scope appear here.'
                  : 'Students appear here once they are in your scope (assigned mentees for a mentor, your department for a HOD).'
              }
            />
          )}

          {list.items.length > 0 && (
            <>
              <div className="pr-overview" aria-live="polite">
                {list.items.map((row) => (
                  <div key={row.student.id} className="pr-overview-row">
                    <div className="pr-overview-id">
                      <span className="pr-overview-name">{row.student.fullName}</span>
                      <span className="pr-overview-meta">
                        {row.student.registerNumber}
                        {row.student.departmentName ? ` · ${row.student.departmentName}` : ''}
                        {typeof row.student.year === 'number' ? ` · Year ${row.student.year}` : ''}
                        {row.student.currentMentorName
                          ? ` · Mentor: ${row.student.currentMentorName}`
                          : ''}
                      </span>
                    </div>
                    <div className="pr-overview-counts" aria-label="Checklist counts">
                      <span className="pr-chip ew-status-resolved">
                        <CheckCircle2 size={13} aria-hidden="true" /> {row.summary.completed}{' '}
                        completed
                      </span>
                      <span className="pr-chip ew-status-progress">
                        <CircleDot size={13} aria-hidden="true" /> {row.summary.inProgress} in
                        progress
                      </span>
                      <span className="pr-chip ew-chip-neutral">
                        <Circle size={13} aria-hidden="true" /> {row.summary.notRecorded} not
                        recorded
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setDrillId(row.student.id);
                        setDrillName(row.student.fullName);
                      }}
                    >
                      View checklist
                    </button>
                  </div>
                ))}
              </div>

              {list.pagination.pages > 1 && (
                <div className="ew-pagination">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={list.pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <span>
                    Page {list.pagination.page} of {list.pagination.pages} ·{' '}
                    {list.pagination.total} student(s)
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!list.pagination.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Next page"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}

          {list.items.length > 0 && (
            <p className="pr-policy-note">{list.policy.scoring}</p>
          )}
        </>
      )}

      {/* ── One student's checklist ───────────────────────────────────────── */}
      {detail && !error && (
        <ReadinessDetail
          detail={detail}
          onChanged={onDetailChanged}
          onBack={
            isStudentView
              ? undefined
              : () => {
                  setDrillId('');
                  setDrillName('');
                  setDetail(null);
                }
          }
          onError={(m) => toast.error(m)}
          onSuccess={(m) => toast.success(m)}
        />
      )}

      {!loading && !error && !detail && !list && !isStudentView && (
        <EmptyState
          icon={<ListChecks size={26} />}
          title="No placement-readiness data"
          description="Nothing was returned for your scope."
        />
      )}
    </div>
  );
};

export default PlacementReadinessView;
