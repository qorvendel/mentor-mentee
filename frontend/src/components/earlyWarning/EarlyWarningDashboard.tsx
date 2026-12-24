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
import { ExportDropdown } from '../common/ExportDropdown';
import { EmptyState } from '../common/EmptyState';
import { getInitials } from '../../utils/avatar';
import {
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  Search,
  TrendingDown,
  BookX,
  Layers,
  ChevronLeft,
  ChevronRight,
  Save,
  Info,
  Users,
  AlertTriangle,
  AlertCircle,
  RotateCcw,
  X,
  UserCheck,
} from 'lucide-react';

/**
 * ============================================================================
 * EARLY WARNING / SLOW LEARNERS DASHBOARD — Premium Institutional Analytics
 * ============================================================================
 * Central institutional early warning surface.
 * - Server-driven RBAC: Principal/Admin see college-wide; HOD sees department;
 *   Faculty sees assigned mentees; Student sees self-scoped records.
 * - Two verified conditions reported separately: IA1→IA2 drop & active arrears.
 * - Strictly view-only for Principal and Student.
 * - Fully responsive, accessible, with K.S.R. College of Engineering branding.
 */

const PAGE_SIZE = 25;

const SEVERITY_CONFIG: Record<string, { label: string; bg: string; text: string; border: string }> = {
  HIGH: {
    label: 'High Severity',
    bg: 'var(--tone-danger-bg)',
    text: 'var(--tone-danger-fg)',
    border: 'var(--tone-danger-border)',
  },
  MEDIUM: {
    label: 'Medium Severity',
    bg: 'var(--tone-warning-bg)',
    text: 'var(--tone-warning-fg)',
    border: 'var(--tone-warning-border)',
  },
  LOW: {
    label: 'Low Severity',
    bg: 'var(--tone-info-bg)',
    text: 'var(--tone-info-fg)',
    border: 'var(--tone-info-border)',
  },
};

const STATUS_CONFIG: Record<string, { label: string; bg: string; text: string; border: string }> = {
  OPEN: { label: 'Open', bg: 'var(--tone-info-bg)', text: 'var(--tone-info-fg)', border: 'var(--tone-info-border)' },
  ACKNOWLEDGED: { label: 'Acknowledged', bg: 'var(--tone-violet-bg)', text: 'var(--tone-violet-fg)', border: 'var(--border-color)' },
  IN_PROGRESS: { label: 'In Progress', bg: 'var(--tone-warning-bg)', text: 'var(--tone-warning-fg)', border: 'var(--tone-warning-border)' },
  RESOLVED: { label: 'Resolved', bg: 'var(--tone-success-bg)', text: 'var(--tone-success-fg)', border: 'var(--tone-success-border)' },
  DISMISSED: { label: 'Dismissed', bg: 'var(--tone-neutral-bg)', text: 'var(--tone-neutral-fg)', border: 'var(--tone-neutral-border)' },
};

function formatFollowUpDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    return d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return dateStr;
  }
}

function formatAcademicIssue(warning: EarlyWarningAlert): { primary: string; secondary?: string } {
  if (warning.type === 'MARKS_DECLINE') {
    if (warning.ia1Percentage !== null && warning.ia2Percentage !== null) {
      const dropPp =
        warning.declinePercentagePoints !== null
          ? Math.abs(warning.declinePercentagePoints)
          : Math.round(warning.ia1Percentage - warning.ia2Percentage);
      return {
        primary: `IA1: ${warning.ia1Percentage}% → IA2: ${warning.ia2Percentage}% (-${dropPp}% drop)`,
        secondary:
          warning.evidence &&
          warning.evidence !== `IA1 ${warning.ia1Percentage}% → IA2 ${warning.ia2Percentage}% (-${dropPp}% drop)`
            ? warning.evidence
            : undefined,
      };
    }
    return { primary: warning.evidence || 'Internal assessment marks drop detected' };
  }

  if (warning.type === 'ACTIVE_ARREAR') {
    const count = warning.activeArrearCount ?? 1;
    return {
      primary: `${count} active uncleared ${count === 1 ? 'arrear' : 'arrears'} on record`,
      secondary: warning.evidence,
    };
  }

  return { primary: warning.evidence || 'Academic attention required' };
}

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
  const isPrincipal = user?.role === 'PRINCIPAL';
  const isDirector = user?.role === 'DIRECTOR';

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

  // Debounce free-text search input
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
      if (id !== fetchId.current) return;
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

  const handleExportAlerts = async (format: 'xlsx' | 'csv' | 'pdf') => {
    try {
      await api.earlyWarning.exportAlerts({
        format,
        search: search || undefined,
        departmentId: departmentId || undefined,
        batchId: batchId || undefined,
        section: section || undefined,
        warningType: (warningType as any) || undefined,
        severity: (severity as any) || undefined,
        status: (status as any) || undefined,
      });
      toast.success(`Slow learner alerts exported in ${format.toUpperCase()}.`);
    } catch (err: any) {
      toast.error('Failed to export slow learners: ' + (err?.message || 'Unknown error'));
    }
  };

  const summary = data?.summary;
  const scope = data?.scope;

  return (
    <div className="ew-root">
      {/* 1. Page Heading */}
      <header className="ew-header">
        <div className="ew-header-main">
          <div className="ew-eyebrow">
            <span className="ew-eyebrow-dot" />
            <span className="ew-eyebrow-text">Early Warning System</span>
            <span className="ew-eyebrow-badge">
              {isPrincipal || isDirector
                ? 'Institutional Oversight'
                : isStudent
                  ? 'Personal Records'
                  : 'Department Oversight'}
            </span>
          </div>
          <h1 className="ew-title">
            {isStudent ? 'Your academic warnings' : 'Slow Learners'}
          </h1>
          <p className="ew-subtitle">
            {isStudent
              ? 'Only your own verified warnings are shown — computed solely from your stored IA1 → IA2 marks and your arrear record.'
              : 'Monitor students requiring academic attention across all departments.'}
          </p>
        </div>

        <div className="ew-header-actions">
          <ExportDropdown
            onExport={handleExportAlerts}
            label={isStudent ? 'Export Warnings' : 'Export Slow Learners'}
          />
          <button
            type="button"
            className="ew-btn-refresh"
            onClick={() => void load()}
            disabled={loading}
            title="Refresh academic warnings"
          >
            <RefreshCw size={15} className={loading ? 'ew-spin' : undefined} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* 2. Read-Only Institutional Oversight Notice */}
      {isPrincipal && (
        <section className="ew-readonly-banner" role="status" aria-label="Read-only notice">
          <ShieldCheck size={19} className="ew-readonly-icon" aria-hidden="true" />
          <div className="ew-readonly-content">
            <div className="ew-readonly-head">
              <span className="ew-readonly-title">Institutional Academic Oversight · View-Only Access</span>
            </div>
            <p className="ew-readonly-desc">
              This dashboard provides institutional academic monitoring to track students needing intervention. All figures reflect verified IA1→IA2 performance drops and active uncleared arrears. Follow-up interventions are recorded and managed by Faculty Mentors and Heads of Department.
            </p>
          </div>
        </section>
      )}

      {/* Scope banner for other roles */}
      {!isPrincipal && scope && (
        <div className="ew-readonly-banner" role="status">
          <ShieldAlert size={19} className="ew-readonly-icon" aria-hidden="true" />
          <div className="ew-readonly-content">
            <div className="ew-readonly-head">
              <span className="ew-readonly-title">{scope.label}</span>
            </div>
            <p className="ew-readonly-desc">
              {isStudent
                ? 'Only your own verified warnings are listed. This view cannot change marks, arrears or mentor follow-up records.'
                : scope.canManageFollowUp
                  ? 'You can record mentor follow-ups against any warning below to guide academic improvement.'
                  : 'This view is read-only — follow-up editing is not available for your role.'}
            </p>
          </div>
        </div>
      )}

      {/* 3. Summary Analytics Cards (4 Key Metrics) */}
      {summary && (
        <section className="ew-kpi-grid" aria-label="Summary academic metrics">
          {/* Card 1: Slow Learners */}
          <div className="ew-kpi-card ew-kpi-navy">
            <div className="ew-kpi-top">
              <span className="ew-kpi-label">
                {isStudent ? 'Academic Warnings' : 'Slow Learners'}
              </span>
              <div className="ew-kpi-icon-wrap ew-kpi-icon-navy" aria-hidden="true">
                <Users size={19} />
              </div>
            </div>
            <div className="ew-kpi-val">
              {isStudent ? summary.totalWarnings : summary.totalStudents}
            </div>
            <div className="ew-kpi-sub">
              {isStudent
                ? summary.multiConditionStudents > 0
                  ? 'Multiple conditions verified'
                  : 'Verified on your record'
                : summary.multiConditionStudents > 0
                  ? `${summary.multiConditionStudents} with multiple conditions`
                  : 'Flagged for academic intervention'}
            </div>
          </div>

          {/* Card 2: Marks Declines */}
          <div className="ew-kpi-card ew-kpi-amber">
            <div className="ew-kpi-top">
              <span className="ew-kpi-label">Marks Declines</span>
              <div className="ew-kpi-icon-wrap ew-kpi-icon-amber" aria-hidden="true">
                <TrendingDown size={19} />
              </div>
            </div>
            <div className="ew-kpi-val">{summary.byType.MARKS_DECLINE ?? 0}</div>
            <div className="ew-kpi-sub">Internal IA1 → IA2 score drops</div>
          </div>

          {/* Card 3: Active Arrears */}
          <div className="ew-kpi-card ew-kpi-rose">
            <div className="ew-kpi-top">
              <span className="ew-kpi-label">Active Arrears</span>
              <div className="ew-kpi-icon-wrap ew-kpi-icon-rose" aria-hidden="true">
                <BookX size={19} />
              </div>
            </div>
            <div className="ew-kpi-val">{summary.byType.ACTIVE_ARREAR ?? 0}</div>
            <div className="ew-kpi-sub">Standing uncleared subject arrears</div>
          </div>

          {/* Card 4: High Severity */}
          <div className="ew-kpi-card ew-kpi-red">
            <div className="ew-kpi-top">
              <span className="ew-kpi-label">High Severity</span>
              <div className="ew-kpi-icon-wrap ew-kpi-icon-red" aria-hidden="true">
                <AlertTriangle size={19} />
              </div>
            </div>
            <div className="ew-kpi-val">{summary.bySeverity.HIGH ?? 0}</div>
            <div className="ew-kpi-sub">
              of {summary.totalWarnings} total warning{summary.totalWarnings === 1 ? '' : 's'}
            </div>
          </div>
        </section>
      )}

      {/* 4. Search and Filter Section */}
      {data && (
        <section className="ew-filter-card" role="search" aria-label="Filter slow learners">
          {/* Search Row */}
          <div className="ew-filter-search-row">
            <div className="ew-filter-search-field">
              <Search size={16} className="ew-filter-search-icon" aria-hidden="true" />
              <input
                type="search"
                className="ew-filter-search-input"
                placeholder={
                  isStudent
                    ? 'Search your subjects or subject codes…'
                    : 'Search by student name, register number, or subject…'
                }
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label={isStudent ? 'Search your warnings' : 'Search slow learners'}
              />
              {searchInput && (
                <button
                  type="button"
                  className="ew-filter-search-clear"
                  onClick={() => {
                    setSearchInput('');
                    setSearch('');
                  }}
                  aria-label="Clear search text"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="ew-filter-count-badge">
              <span className="ew-filter-count-num">{data.pagination.total}</span>
              <span className="ew-filter-count-label">
                {data.pagination.total === 1 ? 'student flagged' : 'students flagged'}
              </span>
            </div>
          </div>

          {/* Dropdown Filters Row */}
          <div className="ew-filter-controls-row">
            {!isStudent && data.filters.departments.length > 1 && (
              <div className="ew-select-wrapper">
                <select
                  className="ew-filter-select"
                  value={departmentId}
                  onChange={(e) => setFilter(setDepartmentId)(e.target.value)}
                  aria-label="Filter by department"
                >
                  <option value="">All Departments</option>
                  {data.filters.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code ? `${d.code} — ${d.name}` : d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!isStudent && data.filters.batches.length > 0 && (
              <div className="ew-select-wrapper">
                <select
                  className="ew-filter-select"
                  value={batchId}
                  onChange={(e) => setFilter(setBatchId)(e.target.value)}
                  aria-label="Filter by batch"
                >
                  <option value="">All Batches</option>
                  {data.filters.batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!isStudent && data.filters.sections.length > 0 && (
              <div className="ew-select-wrapper">
                <select
                  className="ew-filter-select"
                  value={section}
                  onChange={(e) => setFilter(setSection)(e.target.value)}
                  aria-label="Filter by section"
                >
                  <option value="">All Sections</option>
                  {data.filters.sections.map((s) => (
                    <option key={s} value={s}>
                      Section {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="ew-select-wrapper">
              <select
                className="ew-filter-select"
                value={warningType}
                onChange={(e) => setFilter(setWarningType)(e.target.value)}
                aria-label="Filter by warning type"
              >
                <option value="">All Warning Types</option>
                {data.filters.warningTypes.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="ew-select-wrapper">
              <select
                className="ew-filter-select"
                value={severity}
                onChange={(e) => setFilter(setSeverity)(e.target.value)}
                aria-label="Filter by severity"
              >
                <option value="">All Severities</option>
                {data.filters.severities.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="ew-select-wrapper">
              <select
                className="ew-filter-select"
                value={status}
                onChange={(e) => setFilter(setStatus)(e.target.value)}
                aria-label="Filter by follow-up status"
              >
                <option value="">All Statuses</option>
                {data.filters.statuses.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {hasFilters && (
              <button
                type="button"
                className="ew-filter-reset-btn"
                onClick={clearFilters}
                title="Reset all filters"
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Loading Skeleton */}
      {loading && !data && <EwSkeleton />}

      {/* Error State */}
      {error && (
        <div className="ew-readonly-banner" style={{ borderLeftColor: '#dc2626' }} role="alert">
          <AlertTriangle size={18} style={{ color: '#dc2626', flexShrink: 0, marginTop: '2px' }} />
          <div className="ew-readonly-content">
            <span className="ew-readonly-title" style={{ color: '#991b1b' }}>Failed to load slow learner data</span>
            <p className="ew-readonly-desc" style={{ color: '#b91c1c' }}>{error}</p>
            <button
              type="button"
              className="ew-btn-refresh"
              style={{ marginTop: '0.65rem' }}
              onClick={() => void load()}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {data && !error && data.students.length === 0 && (
        <EmptyState
          icon={<ShieldCheck size={32} style={{ color: 'var(--primary)' }} />}
          title={
            hasFilters
              ? 'No warnings match these filters'
              : isStudent
                ? 'You currently have no verified academic warnings.'
                : 'No Slow Learners'
          }
          description={
            hasFilters
              ? 'Try widening or clearing the filters above. Only warnings verified by a recorded IA1→IA2 decline or an active arrear appear here.'
              : isStudent
                ? studentEmptyDescription(data.dataAvailability)
                : 'No student currently has a verified IA1→IA2 marks decline or an active arrear across the selected scope.'
          }
          action={
            hasFilters ? (
              <button type="button" className="ew-filter-reset-btn" onClick={clearFilters}>
                <RotateCcw size={14} /> Clear filters
              </button>
            ) : undefined
          }
        />
      )}

      {/* Student Warning Cards List */}
      {data && !error && data.students.length > 0 && (
        <>
          {isStudent &&
            data.dataAvailability &&
            (data.dataAvailability.comparableAssessments === 0 ||
              data.dataAvailability.incompleteAssessments > 0) && (
              <div className="ew-readonly-banner" role="note">
                <Info size={16} className="ew-readonly-icon" aria-hidden="true" />
                <div className="ew-readonly-content">
                  <p className="ew-readonly-desc">
                    {data.dataAvailability.comparableAssessments === 0
                      ? 'A marks decline cannot be assessed yet — both IA1 and IA2 must be recorded. Missing marks are never treated as zero.'
                      : data.dataAvailability.incompleteAssessments === 1
                        ? '1 of your assessments is incomplete and was not compared. Missing marks are never treated as zero.'
                        : `${data.dataAvailability.incompleteAssessments} of your assessments are incomplete and were not compared. Missing marks are never treated as zero.`}
                  </p>
                </div>
              </div>
            )}

          <div className="ew-student-list" aria-live="polite">
            {data.students.map((group) => (
              <StudentWarningCard
                key={group.studentId}
                group={group}
                isStudent={isStudent}
                isPrincipal={isPrincipal}
                canManageFollowUp={Boolean(scope?.canManageFollowUp && !isPrincipal)}
                onSaved={() => void load()}
                onError={(m) => toast.error(m)}
                onSuccess={(m) => toast.success(m)}
              />
            ))}
          </div>

          {/* Bottom Pagination */}
          {data.pagination.pages > 1 && (
            <nav className="ew-pagination" aria-label="Slow learner pagination">
              <button
                type="button"
                className="ew-btn-refresh"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={15} /> Previous
              </button>
              <span className="ew-pageinfo">
                Page <strong>{data.pagination.page}</strong> of <strong>{data.pagination.pages}</strong> ·{' '}
                {data.pagination.total} students
              </span>
              <button
                type="button"
                className="ew-btn-refresh"
                disabled={!data.pagination.hasMore || loading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight size={15} />
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Student Card Component
 * ------------------------------------------------------------------------ */

interface StudentCardProps {
  group: EarlyWarningStudentGroup;
  isStudent: boolean;
  isPrincipal: boolean;
  canManageFollowUp: boolean;
  onSaved: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const StudentWarningCard: React.FC<StudentCardProps> = ({
  group,
  isStudent,
  isPrincipal,
  canManageFollowUp,
  onSaved,
  onError,
  onSuccess,
}) => {
  const highestSev = SEVERITY_CONFIG[group.highestSeverity] || SEVERITY_CONFIG.LOW;

  return (
    <article className="ew-student-card">
      {/* Card Header */}
      <header className="ew-student-card-head">
        <div className="ew-student-profile-info">
          <div className="ew-student-avatar" aria-hidden="true">
            {getInitials(group.fullName)}
          </div>
          <div className="ew-student-name-col">
            <div className="ew-student-name-row">
              <h3 className="ew-student-name">{group.fullName}</h3>
              {group.hasMultipleConditions && (
                <span
                  className="ew-chip-multi"
                  title="Verified by both IA marks decline and active arrears"
                >
                  <Layers size={12} aria-hidden="true" /> Multiple Conditions
                </span>
              )}
            </div>
            <div className="ew-student-meta-row">
              <span className="ew-meta-badge ew-meta-reg">{group.registerNumber}</span>
              {(group.departmentCode || group.departmentName) && (
                <span className="ew-meta-badge ew-meta-dept">
                  {group.departmentCode || group.departmentName}
                </span>
              )}
              {group.year !== null && group.year !== undefined && (
                <span className="ew-meta-item">Year {group.year}</span>
              )}
              {group.section && (
                <span className="ew-meta-item">Sec {group.section}</span>
              )}
              {group.batchName && (
                <span className="ew-meta-item">{group.batchName}</span>
              )}
              {group.mentorName && (
                <span className="ew-meta-item ew-meta-mentor">
                  Mentor: {group.mentorName}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="ew-student-badges-right">
          <span
            className="ew-severity-pill"
            style={{
              backgroundColor: highestSev.bg,
              color: highestSev.text,
              borderColor: highestSev.border,
            }}
          >
            <AlertTriangle size={13} aria-hidden="true" />
            {highestSev.label}
          </span>
          <span className="ew-warning-count-pill">
            {group.warningCount} {group.warningCount === 1 ? 'Warning' : 'Warnings'}
          </span>
        </div>
      </header>

      {/* Prioritization explanation ribbon */}
      {!isStudent && group.priorityReasons.length > 0 && (
        <div className="ew-student-priority-bar">
          <AlertCircle size={14} className="ew-priority-icon" aria-hidden="true" />
          <span>
            <strong>Prioritised:</strong> {group.priorityReasons.join(' · ')}
          </span>
        </div>
      )}

      {/* Warning Details Section */}
      <div className="ew-student-warnings-list">
        {group.warnings.map((warning) => (
          <WarningRow
            key={warning.alertKey}
            warning={warning}
            isStudent={isStudent}
            isPrincipal={isPrincipal}
            canManageFollowUp={canManageFollowUp}
            onSaved={onSaved}
            onError={onError}
            onSuccess={onSuccess}
          />
        ))}
      </div>
    </article>
  );
};

/* --------------------------------------------------------------------------
 * Warning Row Component
 * ------------------------------------------------------------------------ */

interface WarningRowProps {
  warning: EarlyWarningAlert;
  isStudent: boolean;
  isPrincipal: boolean;
  canManageFollowUp: boolean;
  onSaved: () => void;
  onError: (message: string) => void;
  onSuccess: (message: string) => void;
}

const WarningRow: React.FC<WarningRowProps> = ({
  warning,
  isStudent,
  isPrincipal,
  canManageFollowUp,
  onSaved,
  onError,
  onSuccess,
}) => {
  const [open, setOpen] = useState(false);
  const [draftStatus, setDraftStatus] = useState<EarlyWarningFollowUpStatus>(warning.status);
  const [draftNote, setDraftNote] = useState(warning.note || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftStatus(warning.status);
    setDraftNote(warning.note || '');
  }, [warning.status, warning.note]);

  const save = async () => {
    setSaving(true);
    try {
      await api.earlyWarning.saveFollowUp({
        alertKey: warning.alertKey,
        status: draftStatus,
        note: draftNote.trim(),
      });
      onSuccess('Follow-up saved successfully.');
      setOpen(false);
      onSaved();
    } catch (err: any) {
      onError(err instanceof ApiError ? err.message : err?.message || 'Could not save the follow-up.');
    } finally {
      setSaving(false);
    }
  };

  const isMarks = warning.type === 'MARKS_DECLINE';
  const issue = formatAcademicIssue(warning);
  const sevCfg = SEVERITY_CONFIG[warning.severity] || SEVERITY_CONFIG.LOW;
  const statusCfg = STATUS_CONFIG[warning.status] || STATUS_CONFIG.OPEN;

  return (
    <div className="ew-warning-item">
      <div className="ew-warning-main">
        {/* Category, Severity, Status, Semester Tags */}
        <div className="ew-warning-tags-row">
          <span className={`ew-category-pill ${isMarks ? 'ew-cat-marks' : 'ew-cat-arrear'}`}>
            {isMarks ? <TrendingDown size={12} aria-hidden="true" /> : <BookX size={12} aria-hidden="true" />}
            {warning.typeLabel}
          </span>

          <span
            className="ew-mini-badge"
            style={{ backgroundColor: sevCfg.bg, color: sevCfg.text, borderColor: sevCfg.border }}
          >
            {warning.severityLabel}
          </span>

          <span
            className="ew-mini-badge"
            style={{ backgroundColor: statusCfg.bg, color: statusCfg.text, borderColor: statusCfg.border }}
          >
            {isStudent ? `Follow-up: ${warning.statusLabel}` : warning.statusLabel}
          </span>

          {warning.semester !== null && (
            <span className="ew-mini-badge ew-badge-sem">Semester {warning.semester}</span>
          )}
        </div>

        {/* Subject Heading */}
        <div className="ew-warning-subject">
          <span className="ew-subject-code">{warning.subjectCode}</span>
          <span className="ew-subject-sep">—</span>
          <span className="ew-subject-name">{warning.subjectName}</span>
        </div>

        {/* Academic Issue Description Box */}
        <div className="ew-issue-box">
          <span className="ew-issue-primary">{issue.primary}</span>
          {issue.secondary && <span className="ew-issue-secondary">· {issue.secondary}</span>}
        </div>

        {/* Reason / Severity trigger explanation */}
        {warning.severityReason && (
          <div className="ew-warning-reason">
            <Info size={13} aria-hidden="true" />
            <span>{warning.severityReason}</span>
          </div>
        )}

        {/* Historical Follow-Up Note (View-Only display for Principal and staff) */}
        {(warning.updatedAt || warning.note) && (
          <div className="ew-followup-history-card">
            <div className="ew-followup-history-head">
              <UserCheck size={13} aria-hidden="true" />
              <span>
                Follow-up by <strong>{warning.updatedByName || 'Faculty Mentor'}</strong>
                {warning.updatedAt ? ` · ${formatFollowUpDate(warning.updatedAt)}` : ''}
              </span>
            </div>
            {warning.note && <p className="ew-followup-history-note">"{warning.note}"</p>}
          </div>
        )}
      </div>

      {/* Follow-up Action: strictly hidden for Principal and students */}
      {canManageFollowUp && !isPrincipal && (
        <div className="ew-warning-actions">
          {!open ? (
            <button
              type="button"
              className="ew-btn-refresh"
              onClick={() => setOpen(true)}
            >
              {warning.status === 'OPEN' ? 'Record follow-up' : 'Update follow-up'}
            </button>
          ) : (
            <div className="ew-followup-form">
              <label className="ew-followup-label">
                Follow-up Status
                <select
                  className="ew-followup-select"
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
                Follow-up Note
                <textarea
                  className="ew-followup-textarea"
                  rows={2}
                  maxLength={1000}
                  placeholder="Record mentor intervention or remedial actions taken..."
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                />
              </label>

              <div className="ew-followup-btns">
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
                  onClick={() => {
                    setOpen(false);
                    setDraftStatus(warning.status);
                    setDraftNote(warning.note || '');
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
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Skeleton Loader
 * ------------------------------------------------------------------------ */

const EwSkeleton: React.FC = () => (
  <div className="ew-skeleton" role="status" aria-label="Loading early-warning alerts">
    <div className="ew-skeleton-kpis">
      {[0, 1, 2, 3].map((i) => (
        <div className="ew-skeleton-kpi" key={i} />
      ))}
    </div>
    {[0, 1, 2].map((i) => (
      <div className="ew-skeleton-card" key={i} />
    ))}
  </div>
);

export default EarlyWarningDashboard;
