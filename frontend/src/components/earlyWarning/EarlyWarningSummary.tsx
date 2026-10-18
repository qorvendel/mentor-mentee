import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type EarlyWarningAlertsResponse } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { EmptyState } from '../common/EmptyState';
import { ShieldAlert, TrendingDown, BookX, ChevronRight } from 'lucide-react';

/**
 * ============================================================================
 * EARLY WARNING SUMMARY — compact at-risk panel for overview surfaces
 * ============================================================================
 * A read-only digest of `GET /api/early-warning/alerts` for the Student overview
 * ("My academic alerts") and the mentor overview ("My mentees at risk"). It
 * calls the same role-scoped endpoint as the full dashboard, so a student only
 * ever sees their own warnings and a mentor only their assigned mentees'. It
 * never computes anything itself.
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED and are not represented here.
 */

interface EarlyWarningSummaryProps {
  title?: string;
  description?: string;
  /** When provided, a "View all" affordance is shown. */
  onOpenAll?: () => void;
  limit?: number;
}

const SEVERITY_CLASS: Record<string, string> = {
  HIGH: 'ew-sev-high',
  MEDIUM: 'ew-sev-medium',
  LOW: 'ew-sev-low',
};

export const EarlyWarningSummary: React.FC<EarlyWarningSummaryProps> = ({
  title = 'Early warning',
  description = 'Verified academic warnings for the students in your scope.',
  onOpenAll,
  limit = 5,
}) => {
  const { user } = useAuth();
  const isStudent = user?.role === 'STUDENT';
  const [data, setData] = useState<EarlyWarningAlertsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.earlyWarning.getAlerts({ limit });
      setData(res.data);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.message : err?.message || 'Could not load early-warning alerts.');
    } finally {
      setLoading(false);
    }
  }, [limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = data?.summary;
  const groups = data?.students || [];

  return (
    <section className="ew-panel">
      <header className="ew-panel-head">
        <div>
          <h3 className="ew-panel-title">
            <ShieldAlert size={16} aria-hidden="true" /> {title}
          </h3>
          <p className="ew-panel-sub">{description}</p>
        </div>
        {onOpenAll && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenAll}>
            View all <ChevronRight size={15} />
          </button>
        )}
      </header>

      {loading && !data && (
        <div className="ew-panel-loading" role="status" aria-label="Loading early-warning alerts">
          {[0, 1, 2].map((i) => (
            <div className="ew-panel-skel" key={i} />
          ))}
        </div>
      )}

      {error && !loading && (
        <div className="ew-error ew-error-sm" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && summary && (
        <>
          <div className="ew-panel-stats">
            {isStudent ? (
              <span className="ew-panel-stat">
                <strong>{summary.totalWarnings}</strong> warning{summary.totalWarnings === 1 ? '' : 's'} on your record
              </span>
            ) : (
              <span className="ew-panel-stat">
                <strong>{summary.totalStudents}</strong> student{summary.totalStudents === 1 ? '' : 's'} at risk
              </span>
            )}
            <span className="ew-panel-stat ew-panel-stat-decline">
              <TrendingDown size={13} aria-hidden="true" /> {summary.byType.MARKS_DECLINE} decline
              {summary.byType.MARKS_DECLINE === 1 ? '' : 's'}
            </span>
            <span className="ew-panel-stat ew-panel-stat-arrear">
              <BookX size={13} aria-hidden="true" /> {summary.byType.ACTIVE_ARREAR} active arrear
              {summary.byType.ACTIVE_ARREAR === 1 ? '' : 's'}
            </span>
          </div>

          {groups.length === 0 ? (
            <EmptyState
              compact
              icon={<ShieldAlert size={22} />}
              title={isStudent ? 'You currently have no verified academic warnings.' : 'No students at risk'}
              description={
                isStudent
                  ? 'No verified IA1 → IA2 decline or active arrear was found on your record. Missing information is never treated as zero or as a cleared warning.'
                  : 'No verified marks decline or active arrear was found in your scope.'
              }
            />
          ) : (
            <ul className="ew-panel-list">
              {groups.map((group) => (
                <li key={group.studentId} className="ew-panel-item">
                  <div className="ew-panel-item-head">
                    <span className="ew-panel-name">{group.fullName}</span>
                    <span className="ew-panel-reg">{group.registerNumber}</span>
                    <span className={`ew-chip ${SEVERITY_CLASS[group.highestSeverity] || ''}`}>
                      {group.highestSeverity}
                    </span>
                  </div>
                  <ul className="ew-panel-warnings">
                    {group.warnings.slice(0, 3).map((w) => (
                      <li key={w.alertKey} className="ew-panel-warning">
                        <span className={`ew-dot ${SEVERITY_CLASS[w.severity] || ''}`} aria-hidden="true" />
                        <span className="ew-panel-warning-text">
                          <strong>{w.subjectCode}</strong> · {w.typeLabel} · {w.periodLabel}
                        </span>
                      </li>
                    ))}
                    {group.warnings.length > 3 && (
                      <li className="ew-panel-warning ew-panel-more">+{group.warnings.length - 3} more</li>
                    )}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
};

export default EarlyWarningSummary;
