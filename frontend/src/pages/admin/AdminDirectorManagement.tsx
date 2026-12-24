import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type AdminDirectorActivityEntry,
  type AdminDirectorManagementData,
  type AdminDirectorManagementRow,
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
  Activity,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Power,
  Search,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserX,
  Users,
} from 'lucide-react';

/**
 * Admin Director Management tab.
 *
 * Backend surface: GET/POST `/api/admin/directors`,
 * PUT/PATCH `/api/admin/directors/:id`, POST `/:id/reset-password`,
 * GET `/:id/activity` — all strictly ADMIN server-side. Directors share the
 * institution-wide operational surface with Admin and Principal; this screen
 * manages only their identities, status, credentials and activity history.
 */

interface DirectorForm {
  fullName: string;
  email: string;
  designation: string;
  username: string;
  isActive: boolean;
}

const EMPTY_FORM: DirectorForm = {
  fullName: '',
  email: '',
  designation: 'Director',
  username: '',
  isActive: true,
};

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const USERNAME_RE = /^[a-z0-9._-]{2,40}$/i;
const PAGE_SIZE = 25;

type ModalMode = 'add' | 'edit';
type StatusFilter = 'all' | 'active' | 'inactive';

interface CredentialHandoff {
  name: string;
  username: string;
  password: string;
}

export const AdminDirectorManagement: React.FC = () => {
  const toast = useToast();

  const [directors, setDirectors] = useState<AdminDirectorManagementRow[]>([]);
  const [summary, setSummary] = useState<{ total: number; active: number; inactive: number }>({
    total: 0,
    active: 0,
    inactive: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [editingDirector, setEditingDirector] = useState<AdminDirectorManagementRow | null>(null);
  const [viewingDirector, setViewingDirector] = useState<AdminDirectorManagementRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<AdminDirectorManagementRow | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminDirectorManagementRow | null>(null);
  const [form, setForm] = useState<DirectorForm>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [activity, setActivity] = useState<AdminDirectorActivityEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [credentialHandoff, setCredentialHandoff] = useState<CredentialHandoff | null>(null);
  const [copied, setCopied] = useState(false);

  // Debounce the search box, but keep the server as the source of truth for
  // matching, filtering and pagination over every Director account.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const requestSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.admin.getDirectors({
        page,
        limit: PAGE_SIZE,
        search,
        status: statusFilter,
      });
      if (seq !== requestSeq.current) return;
      const data = res.data as AdminDirectorManagementData;
      setDirectors(data.directors || []);
      setTotal(data.total ?? 0);
      setPages(data.pages ?? 1);
      setSummary(
        data.summary ?? {
          total: data.total ?? 0,
          active: (data.directors || []).filter((d) => d.is_active === 1).length,
          inactive: (data.directors || []).filter((d) => d.is_active !== 1).length,
        }
      );
      // A filtered result cannot live on a page the server clamped away.
      if (data.page && data.page !== page) setPage(data.page);
    } catch (err: any) {
      if (seq !== requestSeq.current) return;
      setLoadError(err instanceof ApiError ? err : new ApiError(500, err?.message));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const openAdd = () => {
    setForm(EMPTY_FORM);
    setEditingDirector(null);
    setFormError('');
    setModalMode('add');
  };

  const openEdit = (director: AdminDirectorManagementRow) => {
    setEditingDirector(director);
    setForm({
      fullName: director.full_name || '',
      email: director.email || '',
      designation: director.designation || 'Director',
      username: director.username || '',
      isActive: director.is_active === 1,
    });
    setFormError('');
    setModalMode('edit');
  };

  const closeModal = () => {
    setModalMode(null);
    setEditingDirector(null);
    setForm(EMPTY_FORM);
    setFormError('');
  };

  const validate = (): string => {
    const name = form.fullName.trim();
    const email = form.email.trim();
    const designation = form.designation.trim();
    if (!name) return 'Full name is required.';
    if (!email) return 'Email is required.';
    if (!EMAIL_RE.test(email)) return `"${email}" is not a valid email address.`;
    if (!designation) return 'Designation is required.';
    if (modalMode === 'add' && form.username.trim() && !USERNAME_RE.test(form.username.trim())) {
      return 'Username may only contain letters, digits, dots, dashes and underscores.';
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
        const res = await api.admin.createDirector({
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          designation: form.designation.trim(),
          username: form.username.trim() || undefined,
          isActive: form.isActive,
        });
        const row = res.data;
        if (row?.temporaryPassword) {
          setCredentialHandoff({
            name: row.full_name,
            username: row.username,
            password: row.temporaryPassword,
          });
        }
        toast.success('Director account created successfully.');
      } else if (editingDirector) {
        await api.admin.updateDirector(editingDirector.id, {
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          designation: form.designation.trim(),
          isActive: form.isActive,
        });
        toast.success('Director account updated successfully.');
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
      await api.admin.setDirectorStatus(statusTarget.id, next);
      setStatusTarget(null);
      await load();
      toast.success(
        next
          ? `${statusTarget.full_name} activated. Other Director accounts are unaffected.`
          : `${statusTarget.full_name} deactivated. Other Director accounts are unaffected.`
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
      const res = await api.admin.resetDirectorPassword(resetTarget.id);
      const temp = res.data?.temporaryPassword;
      setResetTarget(null);
      await load();
      if (temp) {
        setCredentialHandoff({
          name: resetTarget.full_name,
          username: resetTarget.username,
          password: temp,
        });
      }
      toast.success(`Password reset for ${resetTarget.full_name}.`);
    } catch (err: any) {
      toast.error('Password reset failed: ' + (err?.message || 'unknown error'));
      setResetTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const loadActivity = useCallback(async (director: AdminDirectorManagementRow) => {
    setActivityLoading(true);
    setActivityError('');
    try {
      const res = await api.admin.getDirectorActivity(director.id, 100);
      setActivity(res.data?.activity || []);
    } catch (err: any) {
      setActivity([]);
      setActivityError(err?.message || 'Failed to load the activity log.');
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const openView = (director: AdminDirectorManagementRow) => {
    setViewingDirector(director);
    setActivity([]);
    void loadActivity(director);
  };

  const copyCredentials = async () => {
    if (!credentialHandoff) return;
    try {
      await navigator.clipboard.writeText(
        `Username: ${credentialHandoff.username}\nDefault password: ${credentialHandoff.password}`
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy to the clipboard. Please copy the values manually.');
    }
  };

  const formatDate = (value: string | null | undefined): string => {
    if (!value) return '—';
    const d = new Date(value);
    return isNaN(d.getTime()) ? '—' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  const actionLabel = (row: AdminDirectorManagementRow): string =>
    row.designation || 'Director';

  if (loading && directors.length === 0 && !loadError) return <DashboardSkeleton />;

  if (loadError) {
    if (loadError.type === 'NETWORK_ERROR' || loadError.statusCode === 0) {
      return <NetworkErrorState onRetry={load} fullPage={false} />;
    }
    if (loadError.type === 'SERVICE_UNAVAILABLE' || loadError.statusCode === 503) {
      return <ServiceUnavailableState onRetry={load} fullPage={false} />;
    }
    return <ServerErrorState onRetry={load} fullPage={false} />;
  }

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Director Management"
        subtitle="Manage independent Director accounts. Every Director signs in separately and shares the institution-wide Admin and Principal operational surface."
        actions={
          <button className="btn btn-primary btn-sm" onClick={openAdd}>
            <Plus size={16} /> Add Director
          </button>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
        <StatCard icon={<Users size={18} />} label="Total Directors" value={summary.total} tone="navy" />
        <StatCard icon={<UserCheck size={18} />} label="Active Directors" value={summary.active} tone="green" />
        <StatCard icon={<UserX size={18} />} label="Inactive Directors" value={summary.inactive} tone="amber" />
      </div>

      <div className="card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 1fr) minmax(180px, 220px)', gap: '0.75rem', alignItems: 'end' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="director-search">Search Directors</label>
            <div style={{ position: 'relative' }}>
              <Search size={16} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--color-slate-400)' }} />
              <input
                id="director-search"
                className="form-control"
                style={{ paddingLeft: '2rem' }}
                placeholder="Search by name, email, username, or designation"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label" htmlFor="director-status-filter">Status</label>
            <select
              id="director-status-filter"
              className="form-control"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        {total === 0 && !search && statusFilter === 'all' ? (
          <EmptyState
            compact
            icon={<UserCog size={32} style={{ color: 'var(--color-slate-400)' }} />}
            title="No Director accounts yet"
            description="Create a Director account to give its holder the institution-wide leadership dashboard and operations."
            action={
              <button className="btn btn-primary btn-sm" onClick={openAdd}>
                <Plus size={16} /> Add Director
              </button>
            }
          />
        ) : directors.length === 0 ? (
          <EmptyState
            compact
            icon={<Search size={32} style={{ color: 'var(--color-slate-400)' }} />}
            title="No matching Directors"
            description="Try adjusting your search or status filter."
          />
        ) : (
          <>
            <div className="table-responsive desktop-only">
              <table className="table">
                <thead>
                  <tr>
                    <th>Director</th>
                    <th>Designation</th>
                    <th>Email</th>
                    <th>Status</th>
                    <th>Password</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directors.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <strong>{d.full_name}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>@{d.username}</div>
                      </td>
                      <td>{actionLabel(d)}</td>
                      <td>{d.email}</td>
                      <td>
                        <span className={`badge ${d.is_active === 1 ? 'badge-success' : 'badge-danger'}`}>
                          {d.is_active === 1 ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${d.must_change_password ? 'badge-warning' : 'badge-secondary'}`}>
                          {d.must_change_password ? 'Change required' : 'Set'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <button className="btn btn-sm btn-secondary" onClick={() => openView(d)}>
                            <Eye size={13} /> View
                          </button>
                          <button className="btn btn-sm btn-secondary" onClick={() => openEdit(d)}>
                            <Pencil size={13} /> Edit
                          </button>
                          <button className="btn btn-sm btn-secondary" onClick={() => setResetTarget(d)}>
                            <KeyRound size={13} /> Reset password
                          </button>
                          <button
                            className={`btn btn-sm ${d.is_active === 1 ? 'btn-danger' : 'btn-success'}`}
                            onClick={() => setStatusTarget(d)}
                          >
                            <Power size={13} /> {d.is_active === 1 ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mobile-only" style={{ flexDirection: 'column', gap: '0.85rem', padding: '0.85rem' }}>
              {directors.map((d) => (
                <div
                  key={d.id}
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
                      <strong style={{ color: 'var(--heading)' }}>{d.full_name}</strong>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>@{d.username}</div>
                    </div>
                    <span className={`badge ${d.is_active === 1 ? 'badge-success' : 'badge-danger'}`}>
                      {d.is_active === 1 ? 'Active' : 'Inactive'}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-600)', marginTop: '0.6rem' }}>{d.email}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', marginTop: '0.35rem' }}>
                    {actionLabel(d)} · {d.must_change_password ? 'Password change required at next login' : 'Password set'}
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.85rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-sm btn-secondary" onClick={() => openView(d)}>
                      <Eye size={13} /> View
                    </button>
                    <button className="btn btn-sm btn-secondary" onClick={() => openEdit(d)}>
                      <Pencil size={13} /> Edit
                    </button>
                    <button className="btn btn-sm btn-secondary" onClick={() => setResetTarget(d)}>
                      <KeyRound size={13} /> Reset password
                    </button>
                    <button
                      className={`btn btn-sm ${d.is_active === 1 ? 'btn-danger' : 'btn-success'}`}
                      onClick={() => setStatusTarget(d)}
                    >
                      <Power size={13} /> {d.is_active === 1 ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                flexWrap: 'wrap',
                padding: '0.85rem 1rem',
                borderTop: '1px solid var(--color-slate-200)',
              }}
            >
              <span style={{ fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} of {total} Director
                {total === 1 ? '' : 's'}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button
                  className="btn btn-sm btn-secondary"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || loading}
                >
                  <ChevronLeft size={14} /> Previous
                </button>
                <span style={{ fontSize: '0.82rem', color: 'var(--color-slate-600)' }}>
                  Page {page} of {pages}
                </span>
                <button
                  className="btn btn-sm btn-secondary"
                  onClick={() => setPage((p) => Math.min(pages, p + 1))}
                  disabled={page >= pages || loading}
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* View + activity */}
      <Modal
        isOpen={viewingDirector !== null}
        onClose={() => setViewingDirector(null)}
        title="Director Details"
      >
        {viewingDirector && (
          <div style={{ display: 'grid', gap: '0.9rem' }}>
            <Field label="Full Name" icon={<UserCog size={15} />} value={viewingDirector.full_name || '—'} />
            <Field label="Designation" icon={<ShieldCheck size={15} />} value={actionLabel(viewingDirector)} />
            <Field label="Email" icon={<Mail size={15} />} value={viewingDirector.email || '—'} />
            <Field label="Username" icon={<KeyRound size={15} />} value={'@' + (viewingDirector.username || '—')} />
            <Field label="Status" icon={<ShieldCheck size={15} />} value={viewingDirector.is_active === 1 ? 'Active' : 'Inactive'} />
            <Field
              label="Password"
              icon={<KeyRound size={15} />}
              value={viewingDirector.must_change_password ? 'Change required at next login' : 'Set'}
            />
            <Field label="Last Login" icon={<Clock size={15} />} value={formatDate(viewingDirector.last_login_at)} />
            <Field label="Created" icon={<Clock size={15} />} value={formatDate(viewingDirector.created_at)} />

            <div style={{ borderTop: '1px solid var(--color-slate-200)', paddingTop: '0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.7rem' }}>
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: 'var(--heading)' }}>
                  <Activity size={16} /> Activity Log
                </strong>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={() => loadActivity(viewingDirector)}
                  disabled={activityLoading}
                >
                  {activityLoading ? 'Loading…' : 'Refresh'}
                </button>
              </div>

              {activityError && (
                <div className="alert alert-warning" role="alert" style={{ marginBottom: '0.75rem' }}>
                  {activityError}
                </div>
              )}

              {activityLoading && activity.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--color-slate-500)', fontSize: '0.88rem' }}>Loading activity…</p>
              ) : activity.length === 0 ? (
                <p style={{ margin: 0, color: 'var(--color-slate-500)', fontSize: '0.88rem' }}>
                  No recorded activity for this Director yet.
                </p>
              ) : (
                <div style={{ display: 'grid', gap: '0.55rem', maxHeight: '300px', overflowY: 'auto', paddingRight: '0.2rem' }}>
                  {activity.map((entry) => (
                    <div
                      key={entry.id}
                      style={{
                        border: '1px solid var(--color-slate-200)',
                        borderRadius: '8px',
                        padding: '0.65rem 0.75rem',
                        background: 'var(--surface)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.84rem', color: 'var(--heading)' }}>
                          {entry.action.replace(/_/g, ' ')}
                        </strong>
                        <span style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>
                          {formatDate(entry.created_at)}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)', marginTop: '0.25rem' }}>
                        {entry.user_name} · {entry.user_role}
                        {entry.ip_address ? ` · ${entry.ip_address}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ padding: 0, marginTop: '0.5rem' }}>
              <button className="btn btn-secondary" onClick={() => setViewingDirector(null)}>Close</button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add / Edit */}
      <Modal
        isOpen={modalMode !== null}
        onClose={closeModal}
        title={modalMode === 'add' ? 'Add Director' : 'Edit Director'}
        onSubmit={submit}
        formId="director-form"
      >
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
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
                placeholder="director.name@ksrce.ac.in"
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Designation <span className="required-star">*</span></label>
              <input
                type="text"
                className="form-control"
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                placeholder="Director"
                maxLength={100}
                required
              />
            </div>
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
          </div>

          <div className="form-group" style={{ marginTop: '1rem' }}>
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

          {modalMode === 'add' && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.85rem 1rem',
                borderRadius: '8px',
                border: '1px solid var(--color-slate-200)',
                background: 'var(--surface)',
                fontSize: '0.85rem',
                color: 'var(--color-slate-600)',
                lineHeight: 1.5,
              }}
            >
              <strong>Initial password:</strong>{' '}
              issued server-side once after creation
              <div style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)', marginTop: '0.3rem' }}>
                The temporary password is shown only once in the credential handoff modal after
                creation. It is stored only as a bcrypt hash and the Director must change it at first login.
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
              {saving ? 'Saving…' : modalMode === 'add' ? 'Create Director' : 'Save Changes'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Status confirmation */}
      <Modal
        isOpen={statusTarget !== null}
        onClose={() => setStatusTarget(null)}
        title={statusTarget && statusTarget.is_active === 1 ? 'Deactivate Director' : 'Activate Director'}
      >
        {statusTarget && (
          <div>
            <p style={{ margin: 0, color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
              {statusTarget.is_active === 1 ? (
                <>
                  Deactivate <strong>{statusTarget.full_name}</strong>? This account will not be able to sign in.
                  Other Director accounts, their passwords and sessions remain unchanged.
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
      <Modal isOpen={resetTarget !== null} onClose={() => setResetTarget(null)} title="Reset Director Password">
        {resetTarget && (
          <div>
            <p style={{ margin: 0, color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
              Reset the password for <strong>{resetTarget.full_name}</strong> only? A temporary
              password will be issued by the server and shown once after reset. The other Director
              accounts are not affected, and this account's current sessions will be revoked immediately.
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
              <div>Direct the Director to change the default password immediately after signing in.</div>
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

      {/* One-time credential hand-off */}
      <Modal
        isOpen={credentialHandoff !== null}
        onClose={() => setCredentialHandoff(null)}
        title="Director Credentials"
      >
        {credentialHandoff && (
          <div>
            <p style={{ marginTop: 0, color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
              Share these credentials with <strong>{credentialHandoff.name}</strong> securely. The
              default password must be changed at first login.
            </p>
            <div
              style={{
                display: 'grid',
                gap: '0.55rem',
                border: '1px solid var(--color-slate-200)',
                borderRadius: '8px',
                padding: '0.85rem 1rem',
                background: 'var(--surface)',
              }}
            >
              <div><span style={{ color: 'var(--color-slate-500)', fontSize: '0.8rem' }}>Username:</span> <strong>{credentialHandoff.username}</strong></div>
              <div><span style={{ color: 'var(--color-slate-500)', fontSize: '0.8rem' }}>Default password:</span> <strong>{credentialHandoff.password}</strong></div>
            </div>
            <div className="modal-footer" style={{ padding: 0, marginTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={() => setCredentialHandoff(null)}>Close</button>
              <button className="btn btn-primary" onClick={copyCredentials}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy credentials'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

function StatCard({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: 'navy' | 'green' | 'amber' }) {
  const tones = {
    navy: { bg: 'var(--color-navy-50, #eef2ff)', fg: 'var(--color-navy-700, #1e3a8a)' },
    green: { bg: 'var(--tone-success-bg, #ecfdf5)', fg: 'var(--tone-success-fg, #065f46)' },
    amber: { bg: 'var(--color-gold-50, #fffbeb)', fg: 'var(--tone-warning-fg, #92400e)' },
  } as const;
  const t = tones[tone];
  return (
    <div className="card" style={{ padding: '1rem 1.1rem', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
      <div style={{ width: 40, height: 40, borderRadius: 10, background: t.bg, color: t.fg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {icon}
      </div>
      <div>
        <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)', fontWeight: 600 }}>{label}</div>
        <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--heading)', lineHeight: 1.2 }}>{value}</div>
      </div>
    </div>
  );
}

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
