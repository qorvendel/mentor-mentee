import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type EarlyWarningAlertsResponse,
  type EarlyWarningStudentGroup,
  type EarlyWarningAlert,
  type EarlyWarningDataAvailability,
  type EarlyWarningFollowUpStatus,
} from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  TrendingDown,
  BookX,
  Layers,
  ChevronLeft,
  ChevronRight,
  Save,
  Info,
  UserRound,
} from 'lucide-react';

/**
 * ============================================================================
 * EARLY WARNING DASHBOARD — one shared, role-aware at-risk surface
 * ============================================================================
 * ONE component serves Admin, Principal, HOD and mentor. It is a pure consumer
 * of `GET /api/early-warning/alerts`: the SERVER decides which students the
 * caller may see (student self, mentor mentees, HOD department, Admin/Principal
 * institution-wide) and the client only supplies filters. Nothing is computed
 * on the client, so the UI can never disagree with the API.
 *
 * Two independently-verified conditions are shown SEPARATELY (never one hidden
 * behind the other): an IA1→IA2 marks decline and an uncleared (active) arrear.
 * Students verified by BOTH are surfaced first, with the server's own
 * human-readable `priorityReasons` — there is no hidden "risk score".
 *
 * Follow-up controls are rendered only when the server says the caller may
 * manage them (`scope.canManageFollowUp`), so a Principal/Student never sees a
 * control the API would refuse. ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED
 * and are not represented anywhere here.
 */

const SEVERITY_CLASS: Record<string, string> = {
  HIGH: 'ew-sev-high',
  MEDIUM: 'ew-sev-medium',
  LOW: 'ew-sev-low',
};

const STATUS_CLASS: Record<string, string> = {
  OPEN: 'ew-status-open',
  ACKNOWLEDGED: 'ew-status-ack',
  IN_PROGRESS: 'ew-status-progress',
  RESOLVED: 'ew-status-resolved',
  DISMISSED: 'ew-status-dismissed',
};

const PAGE_SIZE = 25;

/**
 * The empty-state explanation shown to a STUDENT when they have no warnings.
 * It is driven purely by the server's presence counts, so a missing IA1/IA2 or
 * an absent arrear declaration is described as unavailable data — never as a
 * zero, and never as a cleared arrear.
 */
function studentEmptyDescription(availability: EarlyWarningDataAvailability | undefined): string {
  if (!availability) {
    return 'Your recorded IA1/IA2 marks and arrear declarations are used to verify warnings. Missing information is never treated as zero or as a cleared warning.';
  }

  const hasMarks = availability.studentsWithMarks > 0;
  const comparable = availability.comparableAssessments > 0;
  const hasArrearDeclarations = availability.arrearDeclarations > 0;
  const incomplete = availability.incompleteAssessments > 0;

  const parts: string[] = [];

  if (!comparable && !hasArrearDeclarations) {
    parts.push(
      !hasMarks
        ? 'Your IA1 and IA2 marks have not been recorded yet, so a marks decline cannot be assessed.'
        : 'Your recorded marks are not yet comparable — both IA1 and IA2 must be present before a decline can be assessed.'
    );
  } else {
    parts.push('Your recorded assessments show no significant IA1 → IA2 decline.');
    parts.push(
      hasArrearDeclarations
        ? 'Any arrears on your record are cleared, so none are active.'
        : 'You have no arrear declarations on file.'
    );
  }

  if (incomplete) parts.push('Some assessments are incomplete and were not compared.');
  parts.push('Missing information is never treated as zero or as a cleared warning.');

  return parts.join(' ');
}

export const EarlyWarningDashboard: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user?.role === 'STUDENT';

  const [data, setData] = useState<EarlyWarningAlertsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [section, setSection] = useState('');
  const [warningType, setWarningType] = useState('');
  const [severity, setSeverity] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);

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
      const res = await api.earlyWarning.getAlerts({
        search: search || undefined,
        departmentId: departmentId || undefined,
        batchId: batchId || undefined,
        section: section || undefined,
        warningType: warningType || undefined,
        severity: severity || undefined,
        status: status || undefined,
        page,
        limit: PAGE_SIZE,
      });
      if (id !== fetchId.current) return; // a newer request superseded this one
      setData(res.data);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load early-warning alerts.');
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [search, departmentId, batchId, section, warningType, severity, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasFilters = isStudent
    ? Boolean(searchInput || warningType || severity || status)
    : Boolean(searchInput || departmentId || batchId || section || warningType || severity || status);

  const clearFilters = () => {
    setSearchInput('');
    setSearch('');
    setDepartmentId('');
    setBatchId('');
    setSection('');
    setWarningType('');
    setSeverity('');
    setStatus('');
    setPage(1);
  };

  const setFilter = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setPage(1);
  };

  const summary = data?.summary;
  const scope = data?.scope;

  return (
    <div className="ew-root">
      <PageHeader
        eyebrow="Early Warning System"
        title={isStudent ? 'Your academic warnings' : 'Students at risk'}
        subtitle={
          scope
            ? isStudent
              ? 'Only your own verified warnings are shown — computed solely from your stored IA1 → IA2 marks and your arrear record. This view is read-only.'
              : `${scope.description} Two independently verified conditions — an IA1→IA2 marks decline and an uncleared arrear — are reported separately.`
            : 'Verified academic warnings across the institution.'
        }
        actions={
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'ew-spin' : undefined} /> Refresh
          </button>
        }
      />

      {/* Scope banner — makes the enforced, server-side scope explicit. */}
      {scope && (
        <div className={`ew-scope ${scope.canManageFollowUp ? '' : 'ew-scope-readonly'}`}>
          <ShieldAlert size={16} aria-hidden="true" />
          <span>
            <strong>{scope.label}.</strong>{' '}
            {isStudent
              ? 'Only your own verified warnings are listed. This view cannot change marks, arrears or mentor follow-up records.'
              : scope.canManageFollowUp
                ? 'You can record a follow-up against any warning below.'
                : 'This view is read-only — follow-up editing is not available for your role.'}
          </span>
        </div>
      )}

      {/* Tale of two conditions — separate cards so neither hides the other. */}
      {summary && (
        <div className="ew-stats">
          {isStudent ? (
            <>
              <div className="ew-stat">
                <span className="ew-stat-label">Your Academic Warnings</span>
                <span className="ew-stat-value">{summary.totalWarnings}</span>
                <span className="ew-stat-hint">
                  {summary.multiConditionStudents > 0 ? 'Both conditions verified' : 'Verified on your record'}
                </span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">Your Marks Declines</span>
                <span className="ew-stat-value">{summary.byType.MARKS_DECLINE}</span>
                <span className="ew-stat-hint">IA1 → IA2 falls</span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">Your Active Arrears</span>
                <span className="ew-stat-value">{summary.byType.ACTIVE_ARREAR}</span>
                <span className="ew-stat-hint">Uncleared subjects</span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">Your High-Severity Warnings</span>
                <span className="ew-stat-value">{summary.bySeverity.HIGH}</span>
                <span className="ew-stat-hint">
                  of {summary.totalWarnings} warning{summary.totalWarnings === 1 ? '' : 's'}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="ew-stat">
                <span className="ew-stat-label">Students at risk</span>
                <span className="ew-stat-value">{summary.totalStudents}</span>
                <span className="ew-stat-hint">
                  {summary.multiConditionStudents} with multiple conditions
                </span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">Marks declines</span>
                <span className="ew-stat-value">{summary.byType.MARKS_DECLINE}</span>
                <span className="ew-stat-hint">IA1 → IA2 falls</span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">Active arrears</span>
                <span className="ew-stat-value">{summary.byType.ACTIVE_ARREAR}</span>
                <span className="ew-stat-hint">Uncleared subjects</span>
              </div>
              <div className="ew-stat">
                <span className="ew-stat-label">High severity</span>
                <span className="ew-stat-value">{summary.bySeverity.HIGH}</span>
                <span className="ew-stat-hint">of {summary.totalWarnings} warnings</span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Filter bar. */}
      {data && (
        <div className="ew-filters" role="search">
          <label className="ew-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              className="ew-input"
              placeholder={
                isStudent
                  ? 'Search your subjects or subject codes…'
                  : 'Search student name, register number or subject…'
              }
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label={isStudent ? 'Search your warnings' : 'Search warnings'}
            />
          </label>

          {!isStudent && data.filters.departments.length > 1 && (
            <select
              className="ew-select"
              value={departmentId}
              onChange={(e) => setFilter(setDepartmentId)(e.target.value)}
              aria-label="Filter by department"
            >
              <option value="">All departments</option>
              {data.filters.departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code ? `${d.code} — ${d.name}` : d.name}
                </option>
              ))}
            </select>
          )}

          {!isStudent && data.filters.batches.length > 0 && (
            <select
              className="ew-select"
              value={batchId}
              onChange={(e) => setFilter(setBatchId)(e.target.value)}
              aria-label="Filter by batch"
            >
              <option value="">All batches</option>
              {data.filters.batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {!isStudent && data.filters.sections.length > 0 && (
            <select
              className="ew-select"
              value={section}
              onChange={(e) => setFilter(setSection)(e.target.value)}
              aria-label="Filter by section"
            >
              <option value="">All sections</option>
              {data.filters.sections.map((s) => (
                <option key={s} value={s}>
                  Section {s}
                </option>
              ))}
            </select>
          )}

          <select
            className="ew-select"
            value={warningType}
            onChange={(e) => setFilter(setWarningType)(e.target.value)}
            aria-label="Filter by warning type"
          >
            <option value="">All warning types</option>
            {data.filters.warningTypes.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={severity}
            onChange={(e) => setFilter(setSeverity)(e.target.value)}
            aria-label="Filter by severity"
          >
            <option value="">All severities</option>
            {data.filters.severities.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={status}
            onChange={(e) => setFilter(setStatus)(e.target.value)}
            aria-label="Filter by follow-up status"
          >
            <option value="">All statuses</option>
            {data.filters.statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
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
      {loading && !data && <EwSkeleton />}

      {error && (
        <div className="ew-error" role="alert">
          <Info size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {data && !error && data.students.length === 0 && (
        <EmptyState
          icon={<ShieldAlert size={26} />}
          title={
            hasFilters
              ? 'No warnings match these filters'
              : isStudent
                ? 'You currently have no verified academic warnings.'
                : 'No students at risk'
          }
          description={
            hasFilters
              ? 'Try widening or clearing the filters above. Only warnings verified by a recorded IA1→IA2 decline or an active arrear appear here.'
              : isStudent
                ? studentEmptyDescription(data.dataAvailability)
                : 'No student currently has a verified IA1→IA2 marks decline or an active arrear. Nothing is inferred from missing data.'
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

      {data && !error && data.students.length > 0 && (
        <>
          {isStudent &&
            data.dataAvailability &&
            (data.dataAvailability.comparableAssessments === 0 ||
              data.dataAvailability.incompleteAssessments > 0) && (
              <p className="ew-availability" role="note">
                <Info size={13} aria-hidden="true" />{' '}
                {data.dataAvailability.comparableAssessments === 0
                  ? 'A marks decline cannot be assessed yet — both IA1 and IA2 must be recorded. Missing marks are never treated as zero.'
                  : data.dataAvailability.incompleteAssessments === 1
                    ? '1 of your assessments is incomplete and was not compared. Missing marks are never treated as zero.'
                    : `${data.dataAvailability.incompleteAssessments} of your assessments are incomplete and were not compared. Missing marks are never treated as zero.`}
              </p>
            )}
          <div className="ew-list" aria-live="polite">
            {data.students.map((group) => (
              <StudentWarningCard
                key={group.studentId}
                group={group}
                isStudent={isStudent}
                canManageFollowUp={Boolean(scope?.canManageFollowUp)}
                onSaved={() => void load()}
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
                Page {data.pagination.page} of {data.pagination.pages} · {data.pagination.total} students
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
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Student card — one row per student, every warning shown separately.
 * ------------------------------------------------------------------------ */

interface StudentCardProps {
  group: EarlyWarningStudentGroup;
  isStudent: boolean;
  canManageFollowUp: boolean;
  onSaved: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const StudentWarningCard: React.FC<StudentCardProps> = ({
  group,
  isStudent,
  canManageFollowUp,
  onSaved,
  onError,
  onSuccess,
}) => {
  return (
    <section className="ew-card">
      <header className="ew-card-head">
        <div className="ew-card-id">
          <div className="ew-avatar" aria-hidden="true">
            <UserRound size={18} />
          </div>
          <div>
            <h3 className="ew-student-name">
              {group.fullName}
              {group.hasMultipleConditions && (
                <span className="ew-chip ew-chip-multi" title="Verified by both warning conditions">
                  <Layers size={12} aria-hidden="true" /> Multiple conditions
                </span>
              )}
            </h3>
            <p className="ew-student-meta">
              {group.registerNumber}
              {group.departmentCode ? ` · ${group.departmentCode}` : group.departmentName ? ` · ${group.departmentName}` : ''}
              {group.section ? ` · Section ${group.section}` : ''}
              {group.batchName ? ` · ${group.batchName}` : ''}
              {group.mentorName ? ` · Mentor: ${group.mentorName}` : ''}
            </p>
          </div>
        </div>
        <div className="ew-card-chips">
          <span className={`ew-chip ${SEVERITY_CLASS[group.highestSeverity] || ''}`}>
            Highest: {group.highestSeverity}
          </span>
          <span className="ew-chip ew-chip-neutral">
            {group.warningCount} warning{group.warningCount === 1 ? '' : 's'}
          </span>
        </div>
      </header>

      {!isStudent && group.priorityReasons.length > 0 && (
        <p className="ew-priority">
          <Info size={13} aria-hidden="true" /> Prioritised because: {group.priorityReasons.join(' · ')}
        </p>
      )}

      <div className="ew-warnings">
        {group.warnings.map((warning) => (
          <WarningRow
            key={warning.alertKey}
            warning={warning}
            isStudent={isStudent}
            canManageFollowUp={canManageFollowUp}
            onSaved={onSaved}
            onError={onError}
            onSuccess={onSuccess}
          />
        ))}
      </div>
    </section>
  );
};

/* --------------------------------------------------------------------------
 * One warning + its follow-up editor.
 * ------------------------------------------------------------------------ */

interface WarningRowProps {
  warning: EarlyWarningAlert;
  isStudent: boolean;
  canManageFollowUp: boolean;
  onSaved: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const WarningRow: React.FC<WarningRowProps> = ({
  warning,
  isStudent,
  canManageFollowUp,
  onSaved,
  onError,
  onSuccess,
}) => {
  const [open, setOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<EarlyWarningFollowUpStatus>(warning.status);
  const [draftNote, setDraftNote] = useState(warning.note);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftStatus(warning.status);
    setDraftNote(warning.note);
  }, [warning.status, warning.note]);

  const save = async () => {
    setSaving(true);
    try {
      await api.earlyWarning.saveFollowUp({
        alertKey: warning.alertKey,
        status: draftStatus,
        note: draftNote.trim(),
      });
      onSuccess('Follow-up saved.');
      setOpen(false);
      onSaved();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not save the follow-up.');
    } finally {
      setSaving(false);
    }
  };

  const isMarks = warning.type === 'MARKS_DECLINE';

  return (
    <article className="ew-warning">
      <div className="ew-warning-main">
        <div className="ew-warning-tags">
          <span className={`ew-chip ${SEVERITY_CLASS[warning.severity] || ''}`}>{warning.severityLabel}</span>
          <span className="ew-chip ew-chip-type">
            {isMarks ? <TrendingDown size={12} aria-hidden="true" /> : <BookX size={12} aria-hidden="true" />}
            {warning.typeLabel}
          </span>
          <span className={`ew-chip ${STATUS_CLASS[warning.status] || ''}`}>
            {isStudent ? `Follow-up: ${warning.statusLabel}` : warning.statusLabel}
          </span>
        </div>

        <p className="ew-warning-title">
          <strong>{warning.subjectCode}</strong> — {warning.subjectName}
          {warning.semester !== null && <span className="ew-warning-sem"> · Semester {warning.semester}</span>}
        </p>

        <p className="ew-warning-evidence">{warning.evidence}</p>

        <p className="ew-warning-why">{warning.severityReason}</p>

        {(warning.updatedAt || warning.note) && (
          <p className="ew-warning-updated">
            {warning.updatedAt && (
              <>
                Follow-up by {warning.updatedByName || 'a staff member'} ·{' '}
                {new Date(warning.updatedAt).toLocaleString()}
                {warning.note ? ' — ' : ''}
              </>
            )}
            {warning.note}
          </p>
        )}
      </div>

      {canManageFollowUp && (
        <div className="ew-warning-actions">
          {!open ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(true)}>
              {warning.status === 'OPEN' ? 'Record follow-up' : 'Update follow-up'}
            </button>
          ) : (
            <div className="ew-followup">
              <label className="ew-followup-label">
                Status
                <select
                  className="ew-select ew-select-sm"
                  value={draftStatus}
                  onChange={(e) => setDraftStatus(e.target.value as EarlyWarningFollowUpStatus)}
                >
                  <option value="OPEN">Open</option>
                  <option value="ACKNOWLEDGED">Acknowledged</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="RESOLVED">Resolved</option>
                  <option value="DISMISSED">Dismissed</option>
                </select>
              </label>
              <label className="ew-followup-label">
                Note
                <textarea
                  className="ew-textarea"
                  rows={2}
                  maxLength={1000}
                  placeholder="What action was taken? (visible to your department/mentees)"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                />
              </label>
              <div className="ew-followup-buttons">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()} disabled={saving}>
                  <Save size={14} /> {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setOpen(false);
                    setDraftStatus(warning.status);
                    setDraftNote(warning.note);
                  }}
                  disabled={saving}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </article>
  );
};

/* --------------------------------------------------------------------------
 * Loading skeleton.
 * ------------------------------------------------------------------------ */

const EwSkeleton: React.FC = () => (
  <div className="ew-skeleton" role="status" aria-label="Loading early-warning alerts">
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

export default EarlyWarningDashboard;
