import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Search, Trash2, UserCheck, AlertTriangle } from 'lucide-react';
import { api, type SnhMenteeItem, type SnhMentorRow } from '../../api/client';
import { useToast } from '../../context/ToastContext';

interface SnhViewMenteesModalProps {
  mentor: SnhMentorRow;
  isAdmin: boolean;
  isOpen: boolean;
  onClose: () => void;
  onCountChanged: (newCount: number) => void;
}

export const SnhViewMenteesModal: React.FC<SnhViewMenteesModalProps> = ({
  mentor,
  isAdmin,
  isOpen,
  onClose,
  onCountChanged,
}) => {
  const toast = useToast();
  const [mentees, setMentees] = useState<SnhMenteeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<SnhMenteeItem | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchMentees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.snh.getMentorMentees(mentor.id || mentor.mentor_id, {
        search: search.trim(),
      });
      if (res.success && res.data) {
        setMentees(res.data.mentees || []);
      } else {
        setMentees([]);
      }
    } catch (err: any) {
      console.error('Failed to fetch SNH mentor mentees:', err);
      setMentees([]);
    } finally {
      setLoading(false);
    }
  }, [mentor.id, mentor.mentor_id, search]);

  useEffect(() => {
    if (!isOpen) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      fetchMentees();
    }, 250);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isOpen, fetchMentees]);

  if (!isOpen) return null;

  const handleDeleteAssignment = async (mentee: SnhMenteeItem) => {
    setDeletingId(mentee.assignment_id);
    try {
      const res = await api.snh.deleteRecord(mentee.assignment_id);
      if (res.success && res.data) {
        toast.success(`Removed ${mentee.full_name} from ${mentor.full_name}'s SNH mentees.`);
        const newCount = res.data.newMenteeCount ?? Math.max(0, mentees.length - 1);
        onCountChanged(newCount);
        setConfirmDeleteTarget(null);
        fetchMentees();
      } else {
        toast.error(res.message || 'Failed to remove assignment.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error deleting assignment.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="modal-overlay"
      style={{
        zIndex: 'var(--z-modal)' as any,
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="snh-view-title"
    >
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
          animation: 'scaleUp 0.18s ease',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            borderBottom: '1px solid var(--border)',
            background: 'var(--color-navy-900, #0B2545)',
            color: '#FFFFFF',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
          }}
        >
          <div>
            <div
              style={{
                fontSize: '0.75rem',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                color: 'var(--color-gold-400, #FBBF24)',
                fontWeight: 700,
                marginBottom: '2px',
              }}
            >
              SNH Mentor Roster
            </div>
            <h3
              id="snh-view-title"
              style={{
                fontWeight: 800,
                fontSize: '1.2rem',
                margin: 0,
                color: '#FFFFFF',
              }}
            >
              {mentor.full_name}'s SNH Mentees
            </h3>
            <div style={{ fontSize: '0.85rem', color: '#CBD5E1', marginTop: '4px' }}>
              {mentor.department_name} ({mentor.department_code}) • Employee ID: {mentor.employee_id} •{' '}
              <strong style={{ color: '#FBBF24' }}>
                {mentees.length} / 20 Active Mentees
              </strong>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#94A3B8',
              padding: '4px',
              borderRadius: '6px',
              display: 'flex',
              alignItems: 'center',
            }}
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>

        {/* Search */}
        <div style={{ padding: '0.85rem 1.5rem', borderBottom: '1px solid var(--border)' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: '10px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-slate-400)',
              }}
            />
            <input
              type="text"
              className="form-control"
              style={{ paddingLeft: '2.1rem', fontSize: '0.88rem' }}
              placeholder="Search mentees by name, register number, or department..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {/* Confirmation Modal overlay for unassigning */}
        {confirmDeleteTarget && (
          <div
            style={{
              padding: '1rem 1.5rem',
              backgroundColor: 'var(--tone-danger-bg)',
              borderBottom: '1px solid var(--tone-danger-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1rem',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, color: 'var(--tone-danger-fg)', fontSize: '0.9rem' }}>
                Confirm Removal
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--tone-danger-fg)' }}>
                Remove student <strong>{confirmDeleteTarget.full_name}</strong> ({confirmDeleteTarget.register_number})
                from {mentor.full_name}? The student will return to the unassigned pool.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmDeleteTarget(null)}
                disabled={deletingId !== null}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => handleDeleteAssignment(confirmDeleteTarget)}
                disabled={deletingId !== null}
              >
                {deletingId === confirmDeleteTarget.assignment_id ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        )}

        {/* Table of Mentees */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 1.5rem 1rem', minHeight: '200px' }}>
          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-slate-500)' }}>
              Loading assigned SNH mentees...
            </div>
          ) : mentees.length === 0 ? (
            <div
              style={{
                padding: '3rem',
                textAlign: 'center',
                color: 'var(--color-slate-500)',
                background: 'var(--surface-tint)',
                borderRadius: '8px',
                marginTop: '1rem',
              }}
            >
              <UserCheck size={32} style={{ color: 'var(--color-slate-300)', marginBottom: '8px' }} />
              <div style={{ fontWeight: 600 }}>No SNH mentees currently assigned to this mentor.</div>
              {isAdmin && (
                <div style={{ fontSize: '0.82rem', marginTop: '4px' }}>
                  Use the "Allocate Mentees" action on the SNH dashboard to assign first-year students.
                </div>
              )}
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table" style={{ fontSize: '0.88rem', margin: 0 }}>
              <thead>
                <tr>
                  <th>Register No.</th>
                  <th>Student Name</th>
                  <th>Student Dept</th>
                  <th>Cross-Dept?</th>
                  <th>Assigned Date</th>
                  {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {mentees.map((m) => (
                  <tr key={m.assignment_id}>
                    <td style={{ fontWeight: 700, color: 'var(--heading)' }}>
                      {m.register_number}
                    </td>
                    <td style={{ fontWeight: 600 }}>{m.full_name}</td>
                    <td>
                      <span className="badge badge-info">
                        {m.student_department_code || 'General'}
                      </span>
                    </td>
                    <td>
                      {m.is_cross_department ? (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--tone-warning-fg)',
                            backgroundColor: 'var(--tone-warning-bg)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            fontWeight: 600,
                          }}
                        >
                          Cross-Dept ({m.student_department_code} → {mentor.department_code})
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--tone-success-fg)',
                            backgroundColor: 'var(--tone-success-bg)',
                            padding: '2px 8px',
                            borderRadius: '4px',
                          }}
                        >
                          Same Dept ({m.student_department_code})
                        </span>
                      )}
                    </td>
                    <td style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
                      {m.assigned_from ? new Date(m.assigned_from).toLocaleDateString() : '—'}
                    </td>
                    {isAdmin && (
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => setConfirmDeleteTarget(m)}
                          disabled={deletingId === m.assignment_id}
                          title="Remove mentee (returns student to unassigned pool)"
                          style={{
                            padding: '3px 8px',
                            fontSize: '0.78rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Trash2 size={13} /> Remove
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-tint, #F8FAFC)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }}>
            Showing {mentees.length} assigned mentee{mentees.length === 1 ? '' : 's'} (Capacity: {mentees.length}/20)
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
