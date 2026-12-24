import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  api,
  type PasswordResetRequestRow,
  type PasswordResetStatus,
} from '../../api/client';
import { normalizePasswordResetList } from '../../utils/passwordResetRequests';
import { Modal } from '../common/Modal';
import { PageHeader } from '../common/PageHeader';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

interface CompleteResult {
  studentName: string;
  registerNumber: string;
  temporaryPassword: string;
  generated: boolean;
  mustChangePassword: boolean;
}

const STATUS_STYLES: Record<PasswordResetStatus, React.CSSProperties> = {
  PENDING: {
    background: '#fef3c7',
    color: '#92400e',
    border: '1px solid #fde68a',
  },
  COMPLETED: {
    background: '#d1fae5',
    color: '#065f46',
    border: '1px solid #a7f3d0',
  },
  REJECTED: {
    background: '#fee2e2',
    color: '#991b1b',
    border: '1px solid #fecaca',
  },
};

function formatDateTime(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function StatusBadge({ status }: { status: PasswordResetStatus }) {
  return (
    <span
      style={{
        ...STATUS_STYLES[status] || STATUS_STYLES.PENDING,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.3rem',
        padding: '0.2rem 0.55rem',
        borderRadius: '999px',
        fontSize: '0.72rem',
        fontWeight: 700,
        whiteSpace: 'nowrap',
      }}
    >
      {status === 'PENDING' && <Clock size={12} />}
      {status === 'COMPLETED' && <CheckCircle2 size={12} />}
      {status === 'REJECTED' && <XCircle size={12} />}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

/**
 * Admin-only password reset queue and permanent history.
 *
 * The component is mounted only for ADMIN in both the sidebar and the dashboard,
 * and re-checks the signed-in role here. Every API call is independently guarded
 * with `authorizeExact(ROLES.ADMIN)` and re-verified inside the controller.
 */
export const PasswordResetRequestsCenter: React.FC = () => {
  const { user } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === 'ADMIN';

  const [pending, setPending] = useState<PasswordResetRequestRow[]>([]);
  const [history, setHistory] = useState<PasswordResetRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [resetTarget, setResetTarget] = useState<PasswordResetRequestRow | null>(null);
  const [resetStage, setResetStage] = useState<'confirm' | 'form'>('confirm');
  const [newPassword, setNewPassword] = useState('');
  const [forcePasswordChange, setForcePasswordChange] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [processing, setProcessing] = useState(false);

  const [rejectTarget, setRejectTarget] = useState<PasswordResetRequestRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const [completeResult, setCompleteResult] = useState<CompleteResult | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const [requestsRes, historyRes] = await Promise.all([
        api.passwordReset.adminRequests({ status: 'PENDING', search: search.trim() }),
        api.passwordReset.adminHistory(),
      ]);
      if (!requestsRes.success || !historyRes.success) {
        throw new Error(requestsRes.message || historyRes.message || 'Could not load password reset requests.');
      }
      setPending(normalizePasswordResetList(requestsRes?.data));
      setHistory(normalizePasswordResetList(historyRes?.data));
    } catch (err: any) {
      setError(err.rawMessage || err.message || 'Could not load password reset requests.');
      setPending([]);
      setHistory([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, search]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isAdmin) {
    return (
      <div className="card" style={{ padding: '2rem', textAlign: 'center' }}>
        <ShieldCheck size={36} color="#94a3b8" />
        <h2 style={{ margin: '0.75rem 0 0.25rem', fontSize: 'var(--text-xl)' }}>Admin access required</h2>
        <p style={{ margin: 0, color: 'var(--color-slate-500)' }}>
          Only an Administrator can review and complete password reset requests.
        </p>
      </div>
    );
  }

  const openReset = (row: PasswordResetRequestRow) => {
    setResetTarget(row);
    setResetStage('confirm');
    setNewPassword('');
    setForcePasswordChange(true);
    setRemarks('');
  };

  const closeReset = () => {
    if (processing) return;
    setResetTarget(null);
    setCompleteResult(null);
    setCopied(false);
  };

  const confirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || processing) return;
    setProcessing(true);
    try {
      const payload: { newPassword?: string; forcePasswordChange: boolean; remarks?: string } = {
        forcePasswordChange,
      };
      if (newPassword.trim()) payload.newPassword = newPassword.trim();
      const trimmedRemarks = remarks.trim();
      if (trimmedRemarks) payload.remarks = trimmedRemarks;

      const res = await api.passwordReset.complete(resetTarget.id, payload);
      if (!res.success) throw new Error(res.message || 'Failed to complete the password reset.');

      setCompleteResult({
        studentName: resetTarget.studentName,
        registerNumber: resetTarget.registerNumber,
        temporaryPassword: res.data.temporaryPassword,
        generated: res.data.generated,
        mustChangePassword: res.data.mustChangePassword,
      });
      toast.success(`Password reset completed for ${resetTarget.studentName}.`);
      await load();
    } catch (err: any) {
      toast.error(err.rawMessage || err.message || 'Failed to complete the password reset.');
    } finally {
      setProcessing(false);
    }
  };

  const confirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || rejecting) return;
    if (!rejectReason.trim()) {
      toast.error('Please provide a rejection reason.');
      return;
    }
    setRejecting(true);
    try {
      const res = await api.passwordReset.reject(rejectTarget.id, rejectReason.trim());
      if (!res.success) throw new Error(res.message || 'Failed to reject the request.');
      toast.success('Password reset request rejected.');
      setRejectTarget(null);
      setRejectReason('');
      await load();
    } catch (err: any) {
      toast.error(err.rawMessage || err.message || 'Failed to reject the request.');
    } finally {
      setRejecting(false);
    }
  };

  const copyPassword = async () => {
    if (!completeResult) return;
    try {
      await navigator.clipboard.writeText(completeResult.temporaryPassword);
      setCopied(true);
    } catch {
      toast.error('Could not copy automatically. Select and copy the password manually.');
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Password Reset Requests"
        subtitle="Review student requests, complete resets, and audit every password change."
        actions={
          <button className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      />

      {error && (
        <div className="alert alert-danger" role="alert" style={{ marginBottom: '1rem' }}>
          <AlertTriangle size={16} /> <span>{error}</span>
          <button type="button" className="btn btn-sm btn-secondary" onClick={load}>Retry</button>
        </div>
      )}

      <section style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
          <h2 style={{ margin: 0, fontSize: 'var(--text-lg)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Clock size={18} /> Pending Requests
            <span className="badge badge-warning">{pending.length}</span>
          </h2>
          <input
            className="form-control"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, register number, department or email"
            style={{ maxWidth: '360px' }}
            aria-label="Search pending password reset requests"
          />
        </div>

        <div className="card table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Register Number</th>
                <th>Department</th>
                <th>Year / Section</th>
                <th>Registered Email</th>
                <th>Request Date &amp; Time</th>
                <th>Request Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2rem' }}>
                    <LoaderCircle size={20} className="spin" /> Loading requests…
                  </td>
                </tr>
              ) : pending.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-slate-500)' }}>
                    No pending password reset requests.
                  </td>
                </tr>
              ) : (
                pending.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.studentName}</strong></td>
                    <td>{row.registerNumber}</td>
                    <td>{row.departmentName || row.departmentCode || '—'}</td>
                    <td>{row.year ? `${row.year}${row.section ? ` / ${row.section}` : ''}` : row.section || '—'}</td>
                    <td>{row.email || '—'}</td>
                    <td>{formatDateTime(row.requestedAt)}</td>
                    <td><StatusBadge status={row.status} /></td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button className="btn btn-primary btn-sm" onClick={() => openReset(row)}>
                          <KeyRound size={13} /> Click to Reset Password
                        </button>
                        <button className="btn btn-secondary btn-sm" onClick={() => { setRejectTarget(row); setRejectReason(''); }}>
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 style={{ margin: '0 0 0.85rem', fontSize: 'var(--text-lg)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <CheckCircle2 size={18} /> Password Reset History
        </h2>
        <div className="card table-responsive">
          <table className="table">
            <thead>
              <tr>
                <th>Student Name</th>
                <th>Register Number</th>
                <th>Requested Date &amp; Time</th>
                <th>Reset Completed Date &amp; Time</th>
                <th>Admin Name</th>
                <th>Status</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '2rem' }}>
                    <LoaderCircle size={20} className="spin" /> Loading history…
                  </td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-slate-500)' }}>
                    No password reset history yet.
                  </td>
                </tr>
              ) : (
                history.map((row) => (
                  <tr key={row.id}>
                    <td><strong>{row.studentName}</strong></td>
                    <td>{row.registerNumber}</td>
                    <td>{formatDateTime(row.requestedAt)}</td>
                    <td>{formatDateTime(row.processedAt)}</td>
                    <td>{row.processedByName || '—'}</td>
                    <td><StatusBadge status={row.status} /></td>
                    <td style={{ maxWidth: '320px' }}>{row.remarks || '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        isOpen={resetTarget !== null && resetStage === 'confirm'}
        onClose={closeReset}
        title="Confirm Password Reset"
        maxWidth="520px"
      >
        {resetTarget && (
          <div>
            <p style={{ marginTop: 0 }}>
              Reset the password for <strong>{resetTarget.studentName}</strong> ({resetTarget.registerNumber})?
            </p>
            <p style={{ color: 'var(--color-slate-500)', fontSize: '0.875rem' }}>
              The student's current sessions will be revoked. A temporary password will be shown to you once;
              share it with the student securely.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button className="btn btn-secondary" onClick={closeReset}>Cancel</button>
              <button className="btn btn-primary" onClick={() => setResetStage('form')}>
                Continue <KeyRound size={14} />
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={resetTarget !== null && resetStage === 'form'}
        onClose={closeReset}
        title="Set Temporary Password"
        maxWidth="540px"
      >
        {resetTarget && (
          <form onSubmit={confirmReset}>
            <p style={{ marginTop: 0, fontSize: '0.875rem', color: 'var(--color-slate-600)' }}>
              Leave the password blank to generate a secure temporary password automatically.
            </p>
            <div className="form-group">
              <label className="form-label" htmlFor="admin-reset-password">New Temporary Password (optional)</label>
              <input
                id="admin-reset-password"
                className="form-control"
                type="text"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Generated automatically if left blank"
                disabled={processing}
                autoComplete="new-password"
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>
                Must be at least 8 characters with upper/lowercase, a number and a special character.
              </span>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="admin-reset-remarks">Remarks (optional)</label>
              <textarea
                id="admin-reset-remarks"
                className="form-control"
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Audit note for this reset"
                disabled={processing}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.875rem', marginBottom: '1rem' }}>
              <input
                type="checkbox"
                checked={forcePasswordChange}
                onChange={(e) => setForcePasswordChange(e.target.checked)}
                disabled={processing}
              />
              Require the student to change this password at next login
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setResetStage('confirm')} disabled={processing}>
                Back
              </button>
              <button type="button" className="btn btn-secondary" onClick={closeReset} disabled={processing}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={processing}>
                {processing ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />}
                {processing ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={completeResult !== null}
        onClose={closeReset}
        title="Password Reset Complete"
        maxWidth="520px"
      >
        {completeResult && (
          <div>
            <div
              role="status"
              style={{
                display: 'flex',
                gap: '0.6rem',
                padding: '0.85rem',
                background: '#ecfdf5',
                color: '#065f46',
                borderRadius: '8px',
                marginBottom: '1rem',
              }}
            >
              <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
              <span>Password reset completed for {completeResult.studentName} ({completeResult.registerNumber}).</span>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="one-time-password">Temporary Password (shown once)</label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  id="one-time-password"
                  className="form-control"
                  type="text"
                  readOnly
                  value={completeResult.temporaryPassword}
                  onFocus={(e) => e.target.select()}
                />
                <button type="button" className="btn btn-secondary" onClick={copyPassword}>
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
              {completeResult.generated
                ? 'A cryptographically secure temporary password was generated.'
                : 'The Admin-provided temporary password was saved.'}{' '}
              {completeResult.mustChangePassword && 'The student will be asked to change it at next login.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary" onClick={closeReset}>Done</button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={rejectTarget !== null}
        onClose={() => { if (!rejecting) setRejectTarget(null); }}
        title="Reject Password Reset Request"
        maxWidth="500px"
      >
        {rejectTarget && (
          <form onSubmit={confirmReject}>
            <p style={{ marginTop: 0, fontSize: '0.875rem' }}>
              Reject the request from <strong>{rejectTarget.studentName}</strong> ({rejectTarget.registerNumber})?
            </p>
            <div className="form-group">
              <label className="form-label" htmlFor="reject-reason">Reason *</label>
              <textarea
                id="reject-reason"
                className="form-control"
                rows={3}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Explain why the request was rejected"
                disabled={rejecting}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setRejectTarget(null)} disabled={rejecting}>
                Cancel
              </button>
              <button type="submit" className="btn btn-danger" disabled={rejecting}>
                {rejecting ? <LoaderCircle size={14} className="spin" /> : <XCircle size={14} />}
                {rejecting ? 'Rejecting…' : 'Reject Request'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
