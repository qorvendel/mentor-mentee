import React, { useCallback, useEffect, useState } from 'react';
import {
  api,
  type PasswordResetRequestRow,
  type PasswordResetStatus as ResetStatusValue,
} from '../../api/client';
import { PageHeader } from '../common/PageHeader';
import { CheckCircle2, Clock, LoaderCircle, RefreshCw, XCircle, AlertTriangle } from 'lucide-react';

const STATUS_STYLES: Record<ResetStatusValue, React.CSSProperties> = {
  PENDING: { background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' },
  COMPLETED: { background: '#d1fae5', color: '#065f46', border: '1px solid #a7f3d0' },
  REJECTED: { background: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca' },
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function StatusBadge({ status }: { status: ResetStatusValue }) {
  return (
    <span
      style={{
        ...STATUS_STYLES[status] || STATUS_STYLES.PENDING,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.3rem',
        padding: '0.25rem 0.6rem',
        borderRadius: '999px',
        fontSize: '0.75rem',
        fontWeight: 700,
      }}
    >
      {status === 'PENDING' && <Clock size={12} />}
      {status === 'COMPLETED' && <CheckCircle2 size={12} />}
      {status === 'REJECTED' && <XCircle size={12} />}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

/** Student-owned view: the server scopes every row to the signed-in student. */
export const PasswordResetStatus: React.FC = () => {
  const [requests, setRequests] = useState<PasswordResetRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.passwordReset.myRequests();
      if (!res.success) throw new Error(res.message || 'Could not load password reset requests.');
      setRequests(res.data.requests || []);
    } catch (err: any) {
      setError(err.rawMessage || err.message || 'Could not load password reset requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        eyebrow="My Account"
        title="Password Reset Status"
        subtitle="Track requests you submitted from the sign-in page. Only your own requests are shown."
        actions={
          <button className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />

      {error && (
        <div className="alert alert-danger" role="alert">
          <AlertTriangle size={16} /> <span>{error}</span>
          <button type="button" className="btn btn-sm btn-secondary" onClick={load}>Retry</button>
        </div>
      )}

      {loading ? (
        <div className="card" style={{ padding: '2rem', textAlign: 'center' }}>
          <LoaderCircle size={22} className="spin" /> <span> Loading your requests…</span>
        </div>
      ) : requests.length === 0 ? (
        <div className="card" style={{ padding: '2.5rem', textAlign: 'center' }}>
          <CheckCircle2 size={32} color="#94a3b8" />
          <h3 style={{ margin: '0.75rem 0 0.25rem' }}>No password reset requests</h3>
          <p style={{ margin: 0, color: 'var(--color-slate-500)' }}>
            If you are locked out, use “Forgot Password?” on the sign-in page to submit a request.
          </p>
        </div>
      ) : (
        <div className="card table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Register Number</th>
                <th>Requested Date &amp; Time</th>
                <th>Status</th>
                <th>Processed Date &amp; Time</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((row) => (
                <tr key={row.id}>
                  <td>{row.registerNumber}</td>
                  <td>{formatDateTime(row.requestedAt)}</td>
                  <td><StatusBadge status={row.status} /></td>
                  <td>{formatDateTime(row.processedAt)}</td>
                  <td>{row.remarks || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
