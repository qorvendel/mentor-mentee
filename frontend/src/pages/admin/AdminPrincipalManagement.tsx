import React, { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type AdminPrincipalManagementRow,
  type AdminPrincipalManagementData,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../../components/common/Modal';
import { PageHeader } from '../../components/common/PageHeader';
import { EmptyState } from '../../components/common/EmptyState';
import { DashboardSkeleton } from '../../components/common/SkeletonLoader';
import { NetworkErrorState } from '../error/NetworkErrorState';
import { ServiceUnavailableState } from '../error/ServiceUnavailableState';
import { ServerErrorState } from '../error/ServerErrorState';
import {
  Plus,
  Eye,
  Pencil,
  Power,
  UserCog,
  ShieldCheck,
  Clock,
  Mail,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';

/**
 * Admin Principal Management tab.
 *
 * Backend surface: GET/POST `/api/admin/principals`, PUT/PATCH
 * `/api/admin/principals/:id`, POST `/:id/reset-password` — all ADMIN-only
 * server-side. Multiple PRINCIPAL accounts share the exact same dashboard and
 * permissions; this screen manages only their identities, status and
 * credentials. There is no delete action: deactivation preserves the audit
 * history and accountability for each individual account.
 */

interface PrincipalForm {
  fullName: string;
  email: string;
  username: string;
  password: string;
  isActive: boolean;
}

const EMPTY_FORM: PrincipalForm = {
  fullName: '',
  email: '',
  username: '',
  password: '',
  isActive: true,
};

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const USERNAME_RE = /^[a-z0-9._-]{2,40}$/i;

type ModalMode = 'add' | 'edit';

export const AdminPrincipalManagement: React.FC = () => {
  const toast = useToast();

  const [principals, setPrincipals] = useState<AdminPrincipalManagementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [editingPrincipal, setEditingPrincipal] = useState<AdminPrincipalManagementRow | null>(null);
  const [viewingPrincipal, setViewingPrincipal] = useState<AdminPrincipalManagementRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<AdminPrincipalManagementRow | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminPrincipalManagementRow | null>(null);
  const [form, setForm] = useState<PrincipalForm>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.admin.getPrincipals();
      setPrincipals((res.data as AdminPrincipalManagementData).principals || []);
    } catch (err: any) {
      const e = err instanceof ApiError ? err : new ApiError(500, err?.message);
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setForm(EMPTY_FORM);
    setEditingPrincipal(null);
    setFormError('');
    setModalMode('add');
  };

  const openEdit = (principal: AdminPrincipalManagementRow) => {
    setEditingPrincipal(principal);
    setForm({
      fullName: principal.full_name || '',
      email: principal.email || '',
      username: principal.username || '',
      password: '',
      isActive: principal.is_active === 1,
    });
    setFormError('');
    setModalMode('edit');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingPrincipal(null);
    setForm(EMPTY_FORM);
    setFormError('');
  };

  const validate = (): string => {
    const name = form.fullName.trim();
    const email = form.email.trim();
    if (!name) return 'Full name is required.';
    if (!email) return 'Email is required.';
    if (!EMAIL_RE.test(email)) return `"${email}" is not a valid email address.`;
    if (modalMode === 'add' && form.username.trim() && !USERNAME_RE.test(form.username.trim())) {
      return 'Username may only contain letters, digits, dots, dashes and underscores.';
    }
    if (modalMode === 'add' && form.password) {
      if (form.password.length < 8) return 'Password must be at least 8 characters.';
      if (!/[A-Z]/.test(form.password) || !/[a-z]/.test(form.password) ||
          !/[0-9]/.test(form.password) || !/[^A-Za-z0-9]/.test(form.password)) {
        return 'Password must include an uppercase letter, a lowercase letter, a number and a special character.';
      }
    }
    return '';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) {
      setFormError(problem);
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      if (modalMode === 'add') {
        const res = await api.admin.createPrincipal({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          username: form.username.trim() || undefined,
          password: form.password || undefined,
          isActive: form.isActive,
        });
        const temp = res.data?.temporaryPassword;
        toast.success(
          temp
            ? `Principal account created. One-time password: ${temp}`
            : 'Principal account created successfully.'
        );
      } else if (editingPrincipal) {
        await api.admin.updatePrincipal(editingPrincipal.id, {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          isActive: form.isActive,
        });
        toast.success('Principal account updated successfully.');
      }
      closeModal();
      await load();
    } catch (err: any) {
      const msg = err?.message || 'Save failed.';
      setFormError(msg);
      toast.error('Save failed: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const confirmStatusChange = async () => {
    if (!statusTarget) return;
    setSaving(true);
    try {
      const next = statusTarget.is_active !== 1;
      const res = await api.admin.setPrincipalStatus(statusTarget.id, next);
      setStatusTarget(null);
      if (res.data && res.data.id === statusTarget.id) {
        setPrincipals((prev) => prev.map((p) => (p.id === statusTarget.id ? res.data : p)));
      }
      await load();
      toast.success(
        next
          ? `${statusTarget.full_name} activated. Other Principal accounts are unaffected.`
          : `${statusTarget.full_name} deactivated. Other Principal accounts are unaffected.`
      );
    } catch (err: any) {
      toast.error('Status change failed: ' + (err?.message || 'unknown error'));
      setStatusTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const confirmResetPassword = async () => {
    if (!resetTarget) return;
    setSaving(true);
    try {
      const res = await api.admin.resetPrincipalPassword(resetTarget.id);
      const temp = res.data?.temporaryPassword;
      setResetTarget(null);
      await load();
      toast.success(
        temp
          ? `Password reset for ${resetTarget.full_name}. One-time password: ${temp}`
          : `Password reset for ${resetTarget.full_name}.`
      );
    } catch (err: any) {
      toast.error('Password reset failed: ' + (err?.message || 'unknown error'));
      setResetTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const formatDate = (value: string | null | undefined): string => {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  if (loading) return <DashboardSkeleton />;

  if (loadError) {
    if (loadError.type === 'NETWORK_ERROR' || loadError.statusCode === 0) {
      return <NetworkErrorState onRetry={load} fullPage={false} />;
    }
    if (loadError.type === 'SERVICE_UNAVAILABLE' || loadError.statusCode === 503) {
      return <ServiceUnavailableState onRetry={load} fullPage={false} />;
    }
    return <ServerErrorState onRetry={load} fullPage={false} />;
  }

  const activeCount = principals.filter((p) => p.is_active === 1).length;

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title={`Principal Management (${principals.length} Principal${principals.length !== 1 ? 's' : ''})`}
        subtitle={`${activeCount} active · ${principals.length - activeCount} inactive. Every Principal shares the same dashboard and permissions.`}
        actions={
          <button className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={16} /> Add Principal
          </button>
        }
      />

      <div className="card" style={{ padding: 0 }}>
        {principals.length === 0 ? (
          <EmptyState
            compact
            icon={<UserCog size={32} style={{ color: 'var(--color-slate-400)' }} />}
            title="No Principal accounts yet"
            description="Create an account to give its holder the institution-wide Principal dashboard."
            action={
              <button className="btn btn-primary btn-sm" onClick={openAdd}>
                <Plus size={16} /> Add Principal
              </button>
            }
          />
        ) : (
          <>
            <div className="table-responsive desktop-only">
              <table className="table">
                <thead>
                  <tr>
                    <th>Principal</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Password</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {principals.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.full_name}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>@{p.username}</div>
                      </td>
                      <td>{p.email}</td>
                      <td>
                        <span className={`badge ${p.is_active === 1 ? 'badge-success' : 'badge-danger'}`}>
                          {p.is_active === 1 ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${p.must_change_password ? 'badge-warning' : 'badge-secondary'}`}>
                          {p.must_change_password ? 'Change required' : 'Set'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button className="btn btn-sm btn-secondary" onClick={() => setViewingPrincipal(p)}>
                            <Eye size={13} /> View
                          </button>
                          <button className="btn btn-sm btn-secondary" onClick={() => openEdit(p)}>
                            <Pencil size={13} /> Edit
                          </button>
                          <button className="btn btn-sm btn-secondary" onClick={() => setResetTarget(p)}>
                            <KeyRound size={13} /> Reset password
                          </button>
                          <button
                            className={`btn btn-sm ${p.is_active === 1 ? 'btn-danger' : 'btn-success'}`}
                            onClick={() => setStatusTarget(p)}
                          >
                            <Power size={13} /> {p.is_active === 1 ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-only" style={{ flexDirection: 'column', gap: '0.85rem', padding: '0.85rem' }}>
              {principals.map((p) => (
                <div
                  key={p.id}
                  className="card"
                  style={{
                    padding: '1rem',
                    borderRadius: '12px',
                    border: '1px solid var(--color-slate-200)',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                    background: 'var(--surface)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <div>
                      <strong style={{ color: 'var(--heading)' }}>{p.full_name}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>@{p.username}</div>
                    </div>
                    <span className={`badge ${p.is_active === 1 ? 'badge-success' : 'badge-danger'}`}>
                      {p.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-600)', marginTop: '0.6rem' }}>{p.email}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', marginTop: '0.35rem' }}>
                    {p.must_change_password ? 'Password change required at next login' : 'Password set'}
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.85rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-sm btn-secondary" onClick={() => setViewingPrincipal(p)}>
                      <Eye size={13} /> View
                    </button>
                    <button className="btn btn-sm btn-secondary" onClick={() => openEdit(p)}>
                      <Pencil size={13} /> Edit
                    </button>
                    <button className="btn btn-sm btn-secondary" onClick={() => setResetTarget(p)}>
                      <KeyRound size={13} /> Reset password
                    </button>
                    <button
                      className={`btn btn-sm ${p.is_active === 1 ? 'btn-danger' : 'btn-success'}`}
                      onClick={() => setStatusTarget(p)}
                    >
                      <Power size={13} /> {p.is_active === 1 ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* View */}
      <Modal isOpen={viewingPrincipal !== null} onClose={() => setViewingPrincipal(null)} title="Principal Details">
        {viewingPrincipal && (
          <div style={{ display: 'grid', gap: '0.9rem' }}>
            <Field label="Full Name" icon={<UserCog size={15} />} value={viewingPrincipal.full_name || '—'} />
            <Field label="Email" icon={<Mail size={15} />} value={viewingPrincipal.email || '—'} />
            <Field label="Username" icon={<KeyRound size={15} />} value={'@' + (viewingPrincipal.username || '—')} />
            <Field label="Status" icon={<ShieldCheck size={15} />} value={viewingPrincipal.is_active === 1 ? 'Active' : 'Inactive'} />
            <Field
              label="Password"
              icon={<KeyRound size={15} />}
              value={viewingPrincipal.must_change_password ? 'Change required at next login' : 'Set'}
            />
            <Field label="Last Login" icon={<Clock size={15} />} value={formatDate(viewingPrincipal.last_login_at)} />
            <Field label="Created" icon={<Clock size={15} />} value={formatDate(viewingPrincipal.created_at)} />
            <div className="modal-footer" style={{ padding: 0, marginTop: '0.5rem' }}>
              <button className="btn btn-secondary" onClick={() => setViewingPrincipal(null)}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit */}
      <Modal
        isOpen={modalMode !== null}
        onClose={closeModal}
        title={modalMode === 'add' ? 'Add Principal' : 'Edit Principal'}
        onSubmit={submit}
        formId="principal-form"
      >
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Full Name <span className="required-star">*</span></label>
              <input
                type="text"
                className="form-control"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                placeholder="Full name"
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Email <span className="required-star">*</span></label>
              <input
                type="email"
                className="form-control"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="principal.name@ksrce.ac.in"
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Username</label>
              <input
                type="text"
                className="form-control"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="Auto-generated from email"
                disabled={modalMode === 'edit'}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select
                className="form-control"
                value={form.isActive ? 'active' : 'inactive'}
                onChange={(e) => setForm({ ...form, isActive: e.target.value === 'active' })}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {modalMode === 'add' && (
            <div className="form-group" style={{ marginTop: '1rem' }}>
              <label className="form-label">Temporary Password</label>
              <input
                type="password"
                className="form-control"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Leave blank to auto-generate"
                autoComplete="new-password"
              />
              <div style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)', marginTop: '0.3rem' }}>
                Leave blank for a unique generated password. Either way the Principal must choose a new password at first login.
              </div>
            </div>
          )}

          {formError && (
            <div className="alert alert-warning" role="alert" style={{ marginTop: '1rem' }}>{formError}</div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: '0.75rem',
              marginTop: '1.5rem',
              borderTop: '1px solid var(--color-slate-200)',
              paddingTop: '1rem',
            }}
          >
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : modalMode === 'add' ? 'Create Principal' : 'Save Changes'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Status confirmation */}
      <Modal
        isOpen={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        title={statusTarget && statusTarget.is_active === 1 ? 'Deactivate Principal' : 'Activate Principal'}
      >
        {statusTarget && (
          <div>
            <p style={{ margin: 0, color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
              {statusTarget.is_active === 1 ? (
                <>
                  Deactivate <strong>{statusTarget.full_name}</strong>? This account will not be able to sign in.
                  Other Principal accounts, their passwords and sessions remain unchanged.
                </>
              ) : (
                <>Activate <strong>{statusTarget.full_name}</strong>? Only this account is reactivated.</>
              )}
            </p>
            <div className="modal-footer" style={{ padding: 0, marginTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={() => setStatusTarget(null)} disabled={saving}>Cancel</button>
              <button
                className={`btn ${statusTarget.is_active === 1 ? 'btn-danger' : 'btn-success'}`}
                onClick={confirmStatusChange}
                disabled={saving}
              >
                {saving ? 'Saving…' : statusTarget.is_active === 1 ? 'Deactivate' : 'Activate'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Password reset confirmation */}
      <Modal isOpen={resetTarget !== null} onClose={() => setResetTarget(null)} title="Reset Principal Password">
        {resetTarget && (
          <div>
            <p style={{ margin: 0, color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
              Reset the password for <strong>{resetTarget.full_name}</strong> only? A unique temporary
              password will be generated and shown once. The other Principal accounts are not affected,
              and this account's current sessions will be revoked immediately.
            </p>
            <div
              style={{
                display: 'flex',
                gap: '0.6rem',
                alignItems: 'flex-start',
                background: 'var(--color-gold-50)',
                border: '1px solid var(--tone-warning-border)',
                borderRadius: '8px',
                padding: '0.85rem 1rem',
                marginTop: '1rem',
                fontSize: '0.9rem',
                color: 'var(--tone-warning-fg)',
                lineHeight: 1.5,
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>Deliver the one-time password securely. It is never shown again or written to the audit trail.</div>
            </div>
            <div className="modal-footer" style={{ padding: 0, marginTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={() => setResetTarget(null)} disabled={saving}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmResetPassword} disabled={saving}>
                {saving ? 'Resetting…' : 'Reset password'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

function Field({ label, icon, value }: { label: string; icon: React.ReactNode; value: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          color: 'var(--color-slate-500)',
          fontSize: '0.8rem',
          width: '130px',
          flexShrink: 0,
        }}
      >
        {icon} {label}
      </span>
      <strong style={{ color: 'var(--heading)', fontSize: '0.9rem' }}>{value}</strong>
    </div>
  );
}
