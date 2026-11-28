import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type CertificateArchiveResponse,
  type CertificateRecordView,
  type CertificateHistoryResponse,
} from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';import { EmptyState } from '../common/EmptyState';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  Info,
  History,
  ExternalLink,
  Download,
  X,
  Award,
  FileWarning,
  CheckCircle2,
  Clock,
  XCircle,
} from 'lucide-react';

/**
 * ============================================================================
 * CERTIFICATE CENTRE (Step 13) — the unified, read-only certificate surface
 * ============================================================================
 * ONE shared, role-aware component serves both perspectives:
 *
 *   - STUDENT   → their own de-duplicated archive across BOTH stores
 *                 (Student Documents + My Progress & Achievements).
 *   - FACULTY / HOD / ADMIN → a server-scoped student picker (the roster
 *                 endpoint already limits a mentor to their mentees and a HOD
 *                 to their department) into that student's archive.
 *
 * What this surface ADDS over the existing My Documents / My Progress screens:
 *   - ONE list where a physical certificate referenced by both stores appears
 *     exactly ONCE (the same merge the mentor review screen uses).
 *   - Full verification DETAIL per record (state explanation, reviewer,
 *     rejection reason, honest file availability) with authenticated file
 *     links only.
 *   - The per-record STATUS HISTORY, fetched on demand from the audit-derived
 *     timeline endpoint — history is never stored on a record, and this screen
 *     shows exactly what the audit trail recorded, never an invented action.
 *
 * What it deliberately does NOT do: no upload, no verify, no point awards and
 * no mutation of any kind — those keep living in the existing state-machine
 * screens (verification) and the leaderboard engine (points). Pending and
 * rejected records are displayed as themselves; only a server-verified record
 * can be worth points, and this screen never claims otherwise.
 * ========================================================================== */

/** Presentation-only status mapping onto the audited chip styles. */
function statusChip(status: string): string {
  if (status === 'Verified' || status === 'Approved') return 'ew-status-resolved';
  if (status === 'Rejected') return 'ew-sev-high';
  if (status === 'Pending' || status === 'Submitted' || status === 'Editing') return 'ew-status-progress';
  return 'ew-chip-neutral';
}

function statusIcon(status: string): React.ReactNode {
  if (status === 'Verified' || status === 'Approved') return <CheckCircle2 size={13} aria-hidden="true" />;
  if (status === 'Rejected') return <XCircle size={13} aria-hidden="true" />;
  if (status === 'Pending' || status === 'Submitted' || status === 'Editing') return <Clock size={13} aria-hidden="true" />;
  return <Info size={13} aria-hidden="true" />;
}

/* ==========================================================================
 * History modal — record header + the audit-derived timeline.
 * ========================================================================== */
const HistoryModal: React.FC<{ recordId: string; onClose: () => void }> = ({ recordId, onClose }) => {
  const [data, setData] = useState<CertificateHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetchId = useRef(0);

  useEffect(() => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const res = await api.certificates.history(recordId);
        if (id !== fetchId.current) return;
        setData(res.data);
      } catch (err) {
        if (id !== fetchId.current) return;
        setError(
          err instanceof ApiError ? err.message : 'Could not load this record’s history.'
        );
      } finally {
        if (id === fetchId.current) setLoading(false);
      }
    })();
    return () => {
      fetchId.current++;
    };
  }, [recordId]);

  const rec = data?.record;

  return (
    <div className="cc-overlay" role="dialog" aria-modal="true" aria-label="Certificate history">
      <div className="cc-modal">
        <header className="cc-modal-head">
          <h3>
            <History size={16} aria-hidden="true" /> Certificate history
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close history">
            <X size={15} />
          </button>
        </header>

        {loading && (
          <div className="cc-loading" aria-busy="true">
            <RefreshCw size={16} className="spin" aria-hidden="true" /> Loading history…
          </div>
        )}

        {error && (
          <div className="ew-error" role="alert">
            <ShieldAlert size={16} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {data && rec && (
          <div className="cc-modal-body">
            <div className="cc-rec-head">
              <div>
                <span className="cc-rec-title">{rec.title}</span>
                <span className="cc-rec-meta">
                  {rec.sourceLabel}
                  {rec.category ? ` · ${rec.category}` : ''}
                  {rec.fileName ? ` · ${rec.fileName}` : ''}
                </span>
              </div>
              <span className={`ew-chip ${statusChip(rec.status)}`}>
                {statusIcon(rec.status)} {rec.statusLabel}
              </span>
            </div>

            {rec.rejectionReason && (
              <p className="cc-rec-reject">Rejection reason: {rec.rejectionReason}</p>
            )}

            {data.history.length === 0 && (
              <p className="cc-empty-note">
                The audit trail holds no recorded transitions for this record yet — nothing is
                being inferred or invented in their place.
              </p>
            )}

            <ol className="cc-timeline">
              {data.history.map((e, i) => (
                <li key={`${e.action}-${i}`} className="cc-tl-item">
                  <span className="cc-tl-when">{e.at ? new Date(e.at).toLocaleString() : 'Unknown time'}</span>
                  <span className="cc-tl-action">{e.actionLabel}</span>
                  <span className="cc-tl-actor">
                    {e.byName}
                    {e.byRole ? ` · ${e.byRole}` : ''}
                    {e.from || e.to ? ` · ${e.from || '—'} → ${e.to || '—'}` : ''}
                  </span>
                  {e.rejectionReason && <span className="cc-tl-reject">Reason: {e.rejectionReason}</span>}
                </li>
              ))}
            </ol>

            <p className="cc-policy">
              <Info size={14} aria-hidden="true" /> {data.policy}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

/* ==========================================================================
 * One certificate card — full detail, honest file state, history launcher.
 * ========================================================================== */
const CertificateCard: React.FC<{
  cert: CertificateRecordView;
  onOpenHistory: (id: string) => void;
}> = ({ cert, onOpenHistory }) => (
  <article className="cc-card">
    <header className="cc-card-head">
      <div className="cc-card-id">
        <span className="cc-card-title">{cert.title || cert.fileName || 'Untitled record'}</span>
        <span className="cc-card-meta">
          {cert.sourceLabel}
          {cert.category ? ` · ${cert.category}` : ''}
          {cert.organization ? ` · ${cert.organization}` : ''}
          {cert.eventName ? ` · ${cert.eventName}` : ''}
          {cert.eventDate ? ` · ${cert.eventDate}` : ''}
        </span>
      </div>
      <span className={`ew-chip ${statusChip(cert.status)}`} title={cert.stateExplanation}>
        {statusIcon(cert.status)} {cert.statusLabel}
      </span>
    </header>

    <p className="cc-card-expl">{cert.stateExplanation}</p>

    {cert.rejectionReason && (
      <p className="cc-card-reject">Rejection reason: {cert.rejectionReason}</p>
    )}

    <div className="cc-card-facts">
      <span>
        Uploaded: {cert.uploadedAt ? new Date(cert.uploadedAt).toLocaleDateString() : 'not recorded'}
      </span>
      <span>
        Reviewed: {cert.reviewedAt ? new Date(cert.reviewedAt).toLocaleDateString() : 'not yet reviewed'}
        {cert.reviewerName ? ` by ${cert.reviewerName}` : ''}
      </span>
      <span>File: {cert.fileName || 'not recorded'}</span>
    </div>

    {!cert.fileAvailable && (
      <p className="cc-file-missing">
        <FileWarning size={14} aria-hidden="true" /> The stored file is not available on this
        server right now — the record exists, but the document cannot be opened.
      </p>
    )}

    <div className="cc-card-actions">
      {cert.fileAvailable && cert.fileUrlView && (
        <a className="btn btn-secondary btn-sm" href={cert.fileUrlView} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> View file
        </a>
      )}
      {cert.fileAvailable && cert.fileUrlDownload && (
        <a className="btn btn-ghost btn-sm" href={cert.fileUrlDownload} download>
          <Download size={14} /> Download
        </a>
      )}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenHistory(cert.id)}>
        <History size={14} /> History
      </button>
    </div>
  </article>
);

/* ==========================================================================
 * The shared centre: self view for the student, scoped picker for the others.
 * ========================================================================== */
export const CertificateCenter: React.FC = () => {
  const { user } = useAuth();
  const isStudentView = user?.role === 'STUDENT';
  const canPick = user?.role === 'FACULTY' || user?.role === 'HOD' || user?.role === 'ADMIN';

  const [roster, setRoster] = useState<Array<{ id: string; label: string }>>([]);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [studentId, setStudentId] = useState('');

  const [data, setData] = useState<CertificateArchiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [historyId, setHistoryId] = useState('');

  const fetchId = useRef(0);

  // Debounce free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const selfId = user?.studentId || user?.username || '';

  // The roster endpoint is already role-scoped server-side: a mentor receives
  // their own mentees, a HOD their department, an Admin everyone.
  useEffect(() => {
    if (!canPick) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.students.list({});
        if (cancelled) return;
        const rows: any[] = res.data?.students || [];
        setRoster(
          rows.map((s) => ({
            id: String(s.id || s._id),
            label: `${s.register_number || ''} — ${s.full_name || s.fullName || ''}`.replace(/^ — /, ''),
          }))
        );
      } catch (err) {
        if (cancelled) return;
        setRosterError(
          err instanceof ApiError ? err.message : 'Could not load your student list.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canPick]);

  const load = useCallback(
    async (targetId: string) => {
      const id = ++fetchId.current;
      if (!targetId) {
        setData(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const res = await api.certificates.forStudent(targetId, {
          status: statusFilter,
          category: categoryFilter,
          search,
        });
        if (id !== fetchId.current) return;
        setData(res.data);
      } catch (err) {
        if (id !== fetchId.current) return;
        setError(
          err instanceof ApiError
            ? err.message
            : 'Could not load the certificate archive. Check your connection and try again.'
        );
      } finally {
        if (id === fetchId.current) setLoading(false);
      }
    },
    [statusFilter, categoryFilter, search]
  );

  useEffect(() => {
    const target = isStudentView ? selfId : studentId;
    void load(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, isStudentView, selfId, studentId]);

  const s = data?.summary;
  const hasFilters = Boolean(statusFilter || categoryFilter || search);

  return (
    <div className="dashboard cc-page">
      <PageHeader
        title="Certificates"
        subtitle={
          isStudentView
            ? 'Your certificates from both stores in ONE de-duplicated list, with full verification detail and the audit-derived status history of every record.'
            : 'The server-scoped certificate archive for the selected student: deduplicated across stores, with verification detail and per-record history.'
        }
      />

      {/* Student picker (managing roles only) — the roster is scoped server-side. */}
      {canPick && (
        <div className="cc-picker" role="group" aria-label="Choose a student">
          <label className="ew-search">
            <Search size={15} aria-hidden="true" />
            <select
              className="ew-select"
              value={studentId}
              onChange={(e) => {
                setStudentId(e.target.value);
                setStatusFilter('');
                setCategoryFilter('');
              }}
              aria-label="Choose a student"
            >
              <option value="">Choose a student…</option>
              {roster.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          {rosterError && (
            <span className="cc-roster-error" role="alert">
              {rosterError}
            </span>
          )}
        </div>
      )}

      {loading && !data && !error && (
        <div className="ew-card pr-loading" aria-busy="true">
          <RefreshCw size={18} className="spin" aria-hidden="true" /> Loading certificates…
        </div>
      )}

      {error && (
        <div className="ew-error" role="alert">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{error}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void load(isStudentView ? selfId : studentId)}
          >
            Retry
          </button>
        </div>
      )}

      {!error && !data && !loading && !isStudentView && !studentId && (
        <EmptyState
          icon={<Award size={26} />}
          title="Choose a student"
          description="Pick a student from your server-scoped list to review their certificate archive."
        />
      )}

      {data && !error && (
        <>
          <div className="pr-scope">
            <Award size={15} aria-hidden="true" />
            <span>
              <strong>{data.student.fullName}</strong>
              {data.student.registerNumber ? ` · ${data.student.registerNumber}` : ''}
              {data.student.departmentName ? ` · ${data.student.departmentName}` : ''}
              {` — ${data.scope.label}`}
            </span>
          </div>

          {/* Summary tiles — plain counts, no score of any kind. An absent
              summary block renders dashes, never a fabricated row of zeros. */}
          <div className="pr-summary" role="group" aria-label="Certificate summary">
            <div className="pr-tile">
              <span className="pr-tile-value">{s ? s.total : <span className="value-missing">—</span>}</span>
              <span className="pr-tile-label">Records (deduplicated)</span>
            </div>
            <div className="pr-tile">
              <span className="pr-tile-value">{s ? s.verified : <span className="value-missing">—</span>}</span>
              <span className="pr-tile-label">Verified</span>
            </div>
            <div className="pr-tile">
              <span className="pr-tile-value">{s ? s.pending : <span className="value-missing">—</span>}</span>
              <span className="pr-tile-label">Pending</span>
            </div>
            <div className="pr-tile">
              <span className="pr-tile-value">{s ? s.rejected : <span className="value-missing">—</span>}</span>
              <span className="pr-tile-label">Rejected</span>
            </div>
          </div>

          {(s?.fileMissing ?? 0) > 0 && (
            <p className="cc-file-note">
              <FileWarning size={14} aria-hidden="true" /> {s?.fileMissing} record(s) have no
              readable file on this server right now — they are counted as records but reported
              honestly as unavailable documents.
            </p>
          )}

          {/* Filters — only values the archive actually contains. */}
          <div className="ew-filters" role="search">
            <label className="ew-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="ew-input"
                placeholder="Search title, event, organisation or file name…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search certificates"
              />
            </label>
            <select
              className="ew-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by verification status"
            >
              <option value="">All statuses</option>
              {data.filters.statuses.map((st) => (
                <option key={st.value} value={st.value}>
                  {st.label}
                </option>
              ))}
            </select>
            <select
              className="ew-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
            >
              <option value="">All categories</option>
              {data.filters.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          {data.certificates.length === 0 && (
            <EmptyState
              icon={<Award size={26} />}
              title={hasFilters ? 'No certificates match these filters' : 'No certificates on record'}
              description={
                hasFilters
                  ? 'Clear the filters to see the full archive.'
                  : 'Certificates appear here once this student uploads them through Student Documents or My Progress & Achievements.'
              }
            />
          )}

          <div className="cc-list">
            {data.certificates.map((c) => (
              <CertificateCard key={c.id} cert={c} onOpenHistory={setHistoryId} />
            ))}
          </div>

          <div className="pr-policy" role="note" aria-label="How this archive is built">
            <Info size={15} aria-hidden="true" />
            <div>
              <p>{data.policy.dedupe}</p>
              <p>{data.policy.verification}</p>
              <p>{data.policy.files}</p>
            </div>
          </div>
        </>
      )}

      {historyId && <HistoryModal recordId={historyId} onClose={() => setHistoryId('')} />}
    </div>
  );
};

export default CertificateCenter;
