import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { AcademicYearPromotionStatus } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { AlertTriangle, CheckCircle2, GraduationCap, Loader2, RefreshCw } from 'lucide-react';

/**
 * Admin → Academic Year Promotion (System Settings tab).
 *
 * This is the ONLY place in the product where class assignments are allowed to
 * move to the next academic session, and even here nothing is rolled forward
 * automatically: confirming only
 *
 *   - closes the source session's class records (`ACTIVE` → `COMPLETED`) so the
 *     previous academic year's classes stay exactly as they were, and
 *   - records one append-only confirmation row (a repeat confirm is rejected
 *     with 409 by the backend, so nothing can be duplicated),
 *
 * while next-year classes that do not exist yet are listed as *pending HOD
 * setup* rather than being invented. Students, faculty and batches are never
 * written by this action.
 */
export const AcademicYearPromotionCard: React.FC = () => {
  const toast = useToast();

  const [status, setStatus] = useState<AcademicYearPromotionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.academicYear.promotions();
      setStatus(res.data || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load the academic year promotion status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const target = status?.targetAcademicYear || '';
  const source = status?.sourceAcademicYear || '';
  const confirmed = Boolean(status?.promotionConfirmed);

  const handleConfirm = async () => {
    if (!target) return;
    setConfirming(true);
    try {
      const res = await api.academicYear.confirmPromotion(target);
      toast.success(`Academic year ${target} confirmed.`);
      if (res.data?.pendingSetupCount) {
        toast.info(
          `${res.data.pendingSetupCount} next-year class${res.data.pendingSetupCount === 1 ? '' : 'es'} still need HOD setup.`
        );
      }
      setConfirmOpen(false);
      await load();
    } catch (err: any) {
      const message = err?.message || 'Failed to confirm the promotion.';
      toast.error(message);
      setConfirmOpen(false);
      // A 409 means someone else already confirmed it — refresh instead of
      // leaving a stale "not confirmed" card on screen.
      await load();
    } finally {
      setConfirming(false);
    }
  };

  if (loading && !status) {
    return (
      <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--color-slate-500)' }}>
        <Loader2 size={24} className="spin" />
        <p style={{ marginTop: '0.5rem', fontSize: '0.85rem' }}>Loading promotion status…</p>
      </div>
    );
  }

  if (error && !status) {
    return (
      <div className="alert alert-danger" role="alert">
        {error}
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginLeft: '0.75rem' }} onClick={load}>
          <RefreshCw size={14} /> Retry
        </button>
      </div>
    );
  }

  if (!status) return null;

  return (
    <div>
      <PageHeader
        eyebrow="Academic Session"
        title="Academic Year Promotion"
        subtitle={
          <>
            Advance the institution from {source} to {target}. Class assignments do not change on their
            own — this confirmation is the only trigger, and it never deletes a class.
          </>
        }
      />

      <div className="card" style={{ padding: '1.5rem' }}>
        <div
          style={{
            display: 'flex',
            gap: '1rem',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            padding: '0.9rem 1rem',
            borderRadius: '6px',
            marginBottom: '1.25rem',
            backgroundColor: confirmed ? 'var(--tone-success-bg, #ecfdf5)' : 'var(--tone-warning-bg, #fffbeb)',
            border: `1px solid ${confirmed ? 'var(--tone-success-border, #a7f3d0)' : 'var(--tone-warning-border, #fde68a)'}`,
          }}
        >
          {confirmed ? (
            <CheckCircle2 size={20} style={{ color: 'var(--tone-success-fg, #047857)', flexShrink: 0, marginTop: '2px' }} />
          ) : (
            <AlertTriangle size={20} style={{ color: '#b45309', flexShrink: 0, marginTop: '2px' }} />
          )}
          <div style={{ flex: '1 1 300px' }}>
            <strong>
              {confirmed
                ? `Academic year ${target} is confirmed active.`
                : `Academic year ${target} has not been confirmed yet.`}
            </strong>
            <p style={{ margin: '0.3rem 0 0', fontSize: '0.85rem', lineHeight: 1.5 }}>
              {confirmed ? (
                <>
                  Confirmed by {status.promotion?.confirmedByName || 'an administrator'} on{' '}
                  {status.promotion?.confirmedAt
                    ? new Date(status.promotion.confirmedAt).toLocaleString()
                    : '—'}
                  . Source-session classes were marked COMPLETED and kept as history;{' '}
                  {status.promotion?.pendingSetupCount ?? 0} next-year class
                  {(status.promotion?.pendingSetupCount ?? 0) === 1 ? '' : 'es'} still need HOD setup.
                </>
              ) : (
                <>
                  Confirming closes {source} classes as history, records the promotion once, and lists
                  the next-year classes HODs still have to set up. No class, student, faculty or batch
                  record is created or deleted by this action.
                </>
              )}
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))',
            gap: '0.75rem',
            marginBottom: '1.25rem',
          }}
        >
          {[
            { label: 'Classes in this session', value: status.summary.total },
            { label: 'Ready for ' + target, value: status.summary.ready },
            { label: 'Need HOD setup', value: status.summary.requiresSetup },
            { label: 'Graduating cohorts', value: status.summary.graduates },
          ].map((stat) => (
            <div
              key={stat.label}
              style={{
                padding: '0.75rem',
                borderRadius: '6px',
                backgroundColor: 'var(--color-slate-50)',
                border: '1px solid var(--color-slate-200)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>{stat.value}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>{stat.label}</div>
            </div>
          ))}
        </div>

        {status.summary.requiresSetup > 0 ? (
          <div style={{ marginBottom: '1.25rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.9rem' }}>
              Classes requiring HOD setup for {target}
            </h4>
            <div className="table-responsive">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Year</th>
                    <th>Section</th>
                    <th>Students</th>
                  </tr>
                </thead>
                <tbody>
                  {status.requiresSetup.map((row) => (
                    <tr key={`${row.department}-${row.nextYear}-${row.section}`}>
                      <td>{row.departmentName || '—'}</td>
                      <td>{row.year + 1}</td>
                      <td>{row.section}</td>
                      <td>{row.studentCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {status.summary.requiresSetup > status.requiresSetup.length ? (
              <p style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', margin: 0 }}>
                Showing the first {status.requiresSetup.length} of {status.summary.requiresSetup}.
              </p>
            ) : null}
          </div>
        ) : null}

        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
          {confirmed ? (
            <span className="badge badge-success" style={{ fontSize: '0.8rem', padding: '0.4rem 0.8rem' }}>
              Promotion confirmed
            </span>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setConfirmOpen(true)}
              disabled={!target}
              style={{ padding: '0.65rem 1.5rem', fontWeight: 600 }}
            >
              <GraduationCap size={16} /> Confirm Promotion to {target}
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
            {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />} Refresh
          </button>
        </div>

        {status.history.length > 0 ? (
          <div style={{ marginTop: '1.5rem' }}>
            <h4 style={{ margin: '0 0 0.5rem', fontSize: '0.9rem' }}>Promotion history</h4>
            <div className="table-responsive">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th>Confirmed by</th>
                    <th>When</th>
                    <th>Classes closed</th>
                    <th>Pending setup</th>
                  </tr>
                </thead>
                <tbody>
                  {status.history.map((row) => (
                    <tr key={row.id}>
                      <td>{row.fromAcademicYear}</td>
                      <td>{row.academicYear}</td>
                      <td>{row.confirmedByName || '—'}</td>
                      <td>{new Date(row.confirmedAt).toLocaleString()}</td>
                      <td>{row.completedClassCount}</td>
                      <td>{row.pendingSetupCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <EmptyState
            compact
            icon={<GraduationCap size={22} />}
            title="No promotions confirmed yet"
            description={`The first confirmation will advance the institution from ${source} to ${target}.`}
          />
        )}
      </div>

      {confirmOpen ? (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm academic year promotion"
          onClick={() => !confirming && setConfirmOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '1rem',
          }}
        >
          <div
            className="modal-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'white',
              borderRadius: '10px',
              maxWidth: '520px',
              width: '100%',
              padding: '1.5rem',
            }}
          >
            <h3 style={{ margin: '0 0 0.5rem', fontSize: '1.05rem' }}>
              Confirm promotion to {target}?
            </h3>
            <p style={{ fontSize: '0.87rem', color: 'var(--color-slate-600)', lineHeight: 1.6, margin: '0 0 1rem' }}>
              This records the promotion once and marks {source} classes as COMPLETED (kept as
              history). Classes are never deleted and students, faculty and batches are untouched.
              Classes missing in {target} stay flagged as requiring HOD setup.
            </p>
            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmOpen(false)}
                disabled={confirming}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirm}
                disabled={confirming}
              >
                {confirming ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
                Yes, confirm promotion
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default AcademicYearPromotionCard;
