import React from 'react';
import { type MentorDashboardResponse, type MentorMenteeRow } from '../../api/client';
import {
  BookOpen,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  ClipboardCheck,
  Clock,
  GraduationCap,
  Info,
  RefreshCw,
  ChevronRight,
  BookX,
  Users,
} from 'lucide-react';

/**
 * ============================================================================
 * SMART MENTOR DASHBOARD (Step 3) — shared presentational sections
 * ============================================================================
 * Every number rendered by these components comes straight from the
 * mentor-scoped aggregate `GET /api/mentorship/dashboard`, which the SERVER
 * computes from records that were already authorised for this mentor. Nothing
 * is hardcoded and nothing is re-derived on the client, so the dashboard can
 * never drift from Step 1 (academic performance) or Step 2 (early warning).
 *
 * The warning status (Step 2 follow-up) is shown SEPARATELY from the counselling
 * session count, and a mentee with no stored marks says so — it is never shown
 * as a zero.
 *
 * ATTENDANCE ALERTS ARE INTENTIONALLY DEFERRED and are not represented here.
 */

const SEVERITY_CLASS: Record<string, string> = {
  HIGH: 'ew-sev-high',
  MEDIUM: 'ew-sev-medium',
  LOW: 'ew-sev-low',
};

const pct = (value: number | null): string => (value === null ? '—' : `${value}%`);

/* --------------------------------------------------------------------------
 * Compact indicator block embedded in a mentee card / table row
 * ------------------------------------------------------------------------ */

export const MenteeInsightIndicators: React.FC<{ row?: MentorMenteeRow }> = ({ row }) => {
  if (!row) {
    return (
      <div className="msd-insight msd-insight-muted">
        <Info size={12} aria-hidden="true" /> Academic &amp; warning detail is unavailable for this
        mentee right now.
      </div>
    );
  }

  const { academic, warnings, counselling, followUp } = row;

  return (
    <div className="msd-insight">
      <div className="msd-insight-row">
        <span className="msd-insight-label">
          <GraduationCap size={13} aria-hidden="true" /> Internals
        </span>
        {academic.hasMarks ? (
          <span className="msd-insight-value">
            {pct(academic.internalAveragePercentage)}{' '}
            <span className="msd-insight-sub">
              ({academic.subjectsRecorded} subject{academic.subjectsRecorded === 1 ? '' : 's'})
            </span>
          </span>
        ) : (
          <span className="msd-insight-value msd-insight-muted">No marks recorded</span>
        )}
      </div>

      {(academic.improvedSubjects > 0 || academic.declinedSubjects > 0) && (
        <div className="msd-insight-row">
          <span className="msd-insight-label">
            <TrendingDown size={13} aria-hidden="true" /> IA1 → IA2
          </span>
          <span className="msd-insight-chips">
            {academic.improvedSubjects > 0 && (
              <span className="msd-trend msd-trend-up">
                <TrendingUp size={11} aria-hidden="true" /> {academic.improvedSubjects} improved
              </span>
            )}
            {academic.declinedSubjects > 0 && (
              <span className="msd-trend msd-trend-down">
                <TrendingDown size={11} aria-hidden="true" /> {academic.declinedSubjects} declined
              </span>
            )}
          </span>
        </div>
      )}

      <div className="msd-insight-row">
        <span className="msd-insight-label">
          <ShieldAlert size={13} aria-hidden="true" /> Warnings
        </span>
        {warnings.total > 0 ? (
          <span className="msd-insight-chips">
            {warnings.highestSeverity && (
              <span className={`ew-chip ${SEVERITY_CLASS[warnings.highestSeverity] || ''}`}>
                {warnings.highestSeverity}
              </span>
            )}
            {warnings.marksDecline > 0 && (
              <span className="msd-trend msd-trend-down">
                <TrendingDown size={11} aria-hidden="true" /> {warnings.marksDecline} decline
                {warnings.marksDecline === 1 ? '' : 's'}
              </span>
            )}
            {warnings.activeArrear > 0 && (
              <span className="msd-trend msd-trend-arrear">
                <BookX size={11} aria-hidden="true" /> {warnings.activeArrear} arrear
                {warnings.activeArrear === 1 ? '' : 's'}
              </span>
            )}
          </span>
        ) : (
          <span className="msd-insight-value msd-insight-ok">No verified warnings</span>
        )}
      </div>

      <div className="msd-insight-row">
        <span className="msd-insight-label">
          <Clock size={13} aria-hidden="true" /> Mentoring
        </span>
        <span className="msd-insight-value">
          {counselling.count > 0 && counselling.lastDate
            ? `${counselling.count} session${counselling.count === 1 ? '' : 's'} · last ${counselling.lastDate}`
            : 'No sessions recorded'}
        </span>
      </div>

      {followUp && (
        <div className="msd-insight-row">
          <span className="msd-insight-label">
            <ClipboardCheck size={13} aria-hidden="true" /> Follow-up
          </span>
          <span className="msd-insight-value">
            <span className="msd-followup-chip">{followUp.statusLabel}</span>{' '}
            <span className="msd-insight-sub">
              {followUp.subjectCode} · {followUp.periodLabel}
            </span>
          </span>
        </div>
      )}
    </div>
  );
};

/* --------------------------------------------------------------------------
 * Warn-signal badge for a table row (kept tiny)
 * ------------------------------------------------------------------------ */

export const MenteeWarningBadge: React.FC<{ row?: MentorMenteeRow }> = ({ row }) => {
  if (!row) return <span className="msd-insight-muted">—</span>;
  if (row.warnings.total === 0) {
    return <span className="msd-pill msd-pill-ok">Clear</span>;
  }
  return (
    <span className="msd-pill-chips">
      {row.warnings.highestSeverity && (
        <span className={`ew-chip ${SEVERITY_CLASS[row.warnings.highestSeverity] || ''}`}>
          {row.warnings.highestSeverity}
        </span>
      )}
      {row.warnings.marksDecline > 0 && (
        <span className="msd-pill msd-pill-warn">{row.warnings.marksDecline} decline</span>
      )}
      {row.warnings.activeArrear > 0 && (
        <span className="msd-pill msd-pill-danger">{row.warnings.activeArrear} arrear</span>
      )}
    </span>
  );
};

/* --------------------------------------------------------------------------
 * Full overview section for the mentor Overview tab
 * ------------------------------------------------------------------------ */

interface MentorSmartOverviewProps {
  dashboard: MentorDashboardResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  /** Open a mentee's existing Record Book profile. */
  onOpenMentee: (studentId: string) => void;
  /** Jump to the mentor's Early Warning tab. */
  onOpenEarlyWarning: () => void;
  /** Open a mentee's counselling history tab. */
  /** Omitted while 5-Domain Mentoring is hidden; the activity list stays read-only. */
  onOpenCounselling?: (studentId: string) => void;
}

export const MentorSmartOverview: React.FC<MentorSmartOverviewProps> = ({
  dashboard,
  loading,
  error,
  onRetry,
  onOpenMentee,
  onOpenEarlyWarning,
  onOpenCounselling,
}) => {
  const totals = dashboard?.totals;
  const academic = dashboard?.academic;
  const warnings = dashboard?.warnings;
  const counselling = dashboard?.counselling;

  // Mentees who carry a verified warning and still need a follow-up action.
  const needsFollowUp = (dashboard?.mentees || []).filter(
    (m) => m.warnings.total > 0 && (m.warnings.pendingFollowUps > 0 || m.followUp !== null)
  );

  return (
    <section className="msd-panel" aria-labelledby="msd-panel-title">
      <header className="msd-panel-head">
        <div>
          <h3 className="msd-panel-title" id="msd-panel-title">
            <GraduationCap size={17} aria-hidden="true" /> Academic overview &amp; follow-ups
          </h3>
          <p className="msd-panel-sub">
            {dashboard?.scope.description ||
              'Calculated from the recorded academic and mentoring data of your assigned mentees.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenEarlyWarning}>
          <ShieldAlert size={14} /> Early Warning
          <ChevronRight size={14} />
        </button>
      </header>

      {loading && !dashboard && (
        <div className="msd-skeleton" role="status" aria-label="Loading mentor academic overview">
          {[0, 1, 2, 3].map((i) => (
            <div className="msd-skeleton-card" key={i} />
          ))}
        </div>
      )}

      {error && !loading && (
        <div className="msd-error" role="alert">
          <Info size={15} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      )}

      {dashboard && !error && (
        <>
          <div className="msd-cards">
            <div className="msd-card">
              <span className="msd-card-icon msd-icon-navy" aria-hidden="true">
                <Users size={18} />
              </span>
              <div>
                <div className="msd-card-label">Assigned mentees</div>
                <div className="msd-card-value">{totals?.mentees ?? 0}</div>
                <div className="msd-card-hint">
                  {totals?.activeMentees ?? 0} active
                  {totals && totals.mentees > totals.activeMentees
                    ? ` · ${totals.mentees - totals.activeMentees} inactive`
                    : ''}
                </div>
              </div>
            </div>

            <div className="msd-card">
              <span className="msd-card-icon msd-icon-blue" aria-hidden="true">
                <BookOpen size={18} />
              </span>
              <div>
                <div className="msd-card-label">With recorded marks</div>
                <div className="msd-card-value">{academic?.studentsWithMarks ?? 0}</div>
                <div className="msd-card-hint">
                  of {totals?.mentees ?? 0} mentee{(totals?.mentees ?? 0) === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            <div className="msd-card">
              <span className="msd-card-icon msd-icon-gold" aria-hidden="true">
                <GraduationCap size={18} />
              </span>
              <div>
                <div className="msd-card-label">Average internals</div>
                <div className="msd-card-value">
                  {academic?.averageInternalPercentage === null ||
                  academic?.averageInternalPercentage === undefined
                    ? '—'
                    : `${academic.averageInternalPercentage}%`}
                </div>
                <div className="msd-card-hint">IA1 + IA2, recorded only</div>
              </div>
            </div>

            <div className="msd-card">
              <span className="msd-card-icon msd-icon-red" aria-hidden="true">
                <TrendingDown size={18} />
              </span>
              <div>
                <div className="msd-card-label">Declining / improving</div>
                <div className="msd-card-value">
                  {academic?.studentsWithDecline ?? 0}
                  <span className="msd-card-sep">/</span>
                  {academic?.studentsWithImprovement ?? 0}
                </div>
                <div className="msd-card-hint">students with a verified IA1→IA2 move</div>
              </div>
            </div>

            <div className="msd-card">
              <span className="msd-card-icon msd-icon-amber" aria-hidden="true">
                <ShieldAlert size={18} />
              </span>
              <div>
                <div className="msd-card-label">Slow Learners</div>
                <div className="msd-card-value">{warnings?.studentsAtRisk ?? 0}</div>
                <div className="msd-card-hint">
                  {warnings?.byType.MARKS_DECLINE ?? 0} decline ·{' '}
                  {warnings?.byType.ACTIVE_ARREAR ?? 0} active arrear
                </div>
              </div>
            </div>

            <div className="msd-card">
              <span className="msd-card-icon msd-icon-violet" aria-hidden="true">
                <ClipboardCheck size={18} />
              </span>
              <div>
                <div className="msd-card-label">Pending follow-ups</div>
                <div className="msd-card-value">{warnings?.pendingFollowUps ?? 0}</div>
                <div className="msd-card-hint">warnings not yet resolved or dismissed</div>
              </div>
            </div>
          </div>

          {(academic?.missingInternalComponents ?? 0) > 0 && (
            <p className="msd-note" role="note">
              <Info size={13} aria-hidden="true" />{' '}
              {academic?.missingInternalComponents} internal assessment
              {academic?.missingInternalComponents === 1 ? ' is' : 's are'} missing across your
              mentees and {academic?.missingInternalComponents === 1 ? 'was' : 'were'} excluded from
              every average — a missing mark is never treated as a zero.
            </p>
          )}

          <div className="msd-columns">
            <div className="msd-col">
              <h4 className="msd-col-title">
                <ClipboardCheck size={15} aria-hidden="true" /> Mentees needing follow-up
              </h4>
              {needsFollowUp.length === 0 ? (
                <p className="msd-empty">
                  No mentee currently carries a verified warning that needs follow-up.
                </p>
              ) : (
                <ul className="msd-list">
                  {needsFollowUp.slice(0, 6).map((m) => (
                    <li className="msd-list-item" key={m.studentId}>
                      <button
                        type="button"
                        className="msd-list-name"
                        onClick={() => onOpenMentee(m.studentId)}
                        title="Open this mentee's Record Book"
                      >
                        {m.fullName}
                      </button>
                      <span className="msd-list-reg">{m.registerNumber}</span>
                      <MenteeWarningBadge row={m} />
                      {m.followUp && (
                        <span className="msd-followup-chip">{m.followUp.statusLabel}</span>
                      )}
                    </li>
                  ))}
                  {needsFollowUp.length > 6 && (
                    <li className="msd-list-more">+{needsFollowUp.length - 6} more</li>
                  )}
                </ul>
              )}
            </div>

            <div className="msd-col">
              <h4 className="msd-col-title">
                <Clock size={15} aria-hidden="true" /> Recent counselling activity
              </h4>
              {(counselling?.recent.length ?? 0) === 0 ? (
                <p className="msd-empty">No counselling sessions have been recorded yet.</p>
              ) : (
                <ul className="msd-list">
                  {counselling?.recent.map((r) => (
                    <li className="msd-list-item" key={r.id}>
                      {onOpenCounselling ? (
                        <button
                          type="button"
                          className="msd-list-name"
                          onClick={() => onOpenCounselling(r.studentId)}
                          title="Open this mentee's counselling history"
                        >
                          {r.fullName}
                        </button>
                      ) : (
                        <span className="msd-list-name" title="Mentoring history is currently hidden by the administrator">
                          {r.fullName}
                        </span>
                      )}
                      <span className="msd-list-date">{r.date || 'date not recorded'}</span>
                      <span className={`msd-kind msd-kind-${r.recordKind.toLowerCase()}`}>
                        {r.recordKind === 'SATURDAY_COMMON' ? 'Saturday' : 'Individual'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="msd-col-foot">
                {counselling?.sessionsLast30Days ?? 0} session
                {(counselling?.sessionsLast30Days ?? 0) === 1 ? '' : 's'} in the last 30 days ·{' '}
                {counselling?.studentsWithoutSessions ?? 0} mentee
                {(counselling?.studentsWithoutSessions ?? 0) === 1 ? '' : 's'} with none yet
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
