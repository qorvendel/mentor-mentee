import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  UserCheck,
  AlertTriangle,
  Users,
  Building2,
  Check,
  ArrowRight,
  ShieldAlert,
} from 'lucide-react';
import { api, type SnhMentorRow, type SnhStudentRow } from '../../api/client';
import { useToast } from '../../context/ToastContext';

interface SnhAllocateModalProps {
  mentor: SnhMentorRow;
  isOpen: boolean;
  onClose: () => void;
  onAllocated: (newMenteeCount: number) => void;
}

export const SnhAllocateModal: React.FC<SnhAllocateModalProps> = ({
  mentor,
  isOpen,
  onClose,
  onAllocated,
}) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [students, setStudents] = useState<SnhStudentRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const maxCapacity = 20;
  const currentCount = mentor.current_mentees || 0;
  const availableSlots = Math.max(0, maxCapacity - currentCount);

  // Fetch unassigned first-year students across all departments
  const fetchStudents = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const params: Record<string, string> = {
        assignmentStatus: 'unassigned',
        limit: '100',
      };
      if (search.trim()) params.search = search.trim();
      if (deptFilter) params.department = deptFilter;

      const res = await api.snh.getStudents(params);
      if (res.success && res.data) {
        setStudents(res.data.students || []);
      } else {
        setStudents([]);
      }
    } catch (err: any) {
      console.error('Failed to fetch unassigned SNH students:', err);
      setStudents([]);
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter]);

  useEffect(() => {
    if (!isOpen) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      fetchStudents();
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isOpen, fetchStudents]);

  if (!isOpen) return null;

  const handleToggleSelect = (studentId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        // Enforce maximum capacity limit on client
        if (next.size >= availableSlots) {
          toast.warning(
            `Cannot select more students. Mentor ${mentor.full_name} can only accept ${availableSlots} more mentee(s) (maximum limit: 20). The 21st allocation is rejected.`
          );
          return prev;
        }
        next.add(studentId);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    const unassignedList = students.filter((s) => !s.has_snh_mentor);
    const allAlreadySelected = unassignedList.length > 0 && unassignedList.every((s) => selected.has(s.student_id));

    if (allAlreadySelected) {
      setSelected(new Set());
    } else {
      // Select only up to available capacity!
      const toSelect = unassignedList.slice(0, availableSlots).map((s) => s.student_id);
      if (unassignedList.length > availableSlots) {
        toast.info(
          `Selected first ${availableSlots} student(s) to match available mentor capacity (max 20). Remaining students stay unassigned.`
        );
      }
      setSelected(new Set(toSelect));
    }
  };

  const handleSubmit = async () => {
    if (selected.size === 0) {
      toast.warning('Please select at least one student to allocate.');
      return;
    }

    // Backend validation check
    if (selected.size > availableSlots) {
      toast.error(
        `Selection exceeds mentor capacity! You selected ${selected.size} students, but available slots are ${availableSlots}. Max limit is 20.`
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await api.snh.allocate({
        mentorId: mentor.id || mentor.mentor_id,
        studentIds: Array.from(selected),
        notes: notes.trim(),
      });

      if (res.success && res.data) {
        const { assignedCount, newMenteeCount } = res.data;
        toast.success(
          `Successfully allocated ${assignedCount} student(s) to ${mentor.full_name}. Mentor now has ${newMenteeCount}/20 mentees.`
        );
        onAllocated(newMenteeCount);
        onClose();
      } else {
        const msg = res.message || 'Allocation failed.';
        setErrorMsg(msg);
        toast.error(msg);
      }
    } catch (err: any) {
      const msg = err.message || 'Error occurred during allocation.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Distinct departments in current students list for filtering
  const availableDepts = Array.from(
    new Set(students.map((s) => s.department_code).filter(Boolean))
  ).sort();

  return (
    <div
      className="modal-overlay"
      style={{
        zIndex: 'var(--z-modal)' as any,
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="snh-allocate-title"
    >
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '780px',
          maxHeight: '92vh',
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
              Cross-Department Allocation
            </div>
            <h3
              id="snh-allocate-title"
              style={{
                fontWeight: 800,
                fontSize: '1.2rem',
                margin: 0,
                color: '#FFFFFF',
              }}
            >
              Allocate First-Year SNH Mentees
            </h3>
            <div style={{ fontSize: '0.85rem', color: '#CBD5E1', marginTop: '4px' }}>
              Mentor:{' '}
              <strong style={{ color: '#FFFFFF' }}>{mentor.full_name}</strong> ({mentor.employee_id}) •{' '}
              {mentor.department_name} ({mentor.department_code})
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

        {/* Capacity Strip */}
        <div
          style={{
            padding: '0.9rem 1.5rem',
            backgroundColor: availableSlots === 0 ? 'var(--tone-danger-bg, #FEF2F2)' : 'var(--surface-tint, #F8FAFC)',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '8px',
                backgroundColor: availableSlots === 0 ? 'var(--tone-danger-bg)' : 'var(--tone-info-bg)',
                color: availableSlots === 0 ? 'var(--tone-danger-fg)' : 'var(--tone-info-fg)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '0.9rem',
              }}
            >
              {currentCount}
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--heading)' }}>
                Mentor Capacity:{' '}
                <span style={{ color: availableSlots === 0 ? 'var(--tone-danger-fg)' : 'var(--tone-info-fg)' }}>
                  {currentCount} / {maxCapacity} Mentees
                </span>
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>
                {availableSlots > 0
                  ? `Can accept up to ${availableSlots} more student(s). Limit is strictly 20.`
                  : 'Mentor is at MAXIMUM CAPACITY (20/20). The 21st allocation is rejected.'}
              </div>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              background: 'var(--surface)',
              padding: '0.35rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--border)',
            }}
          >
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-slate-600)' }}>
              Selected:
            </span>
            <span
              style={{
                fontWeight: 800,
                fontSize: '0.95rem',
                color: selected.size > availableSlots ? 'var(--tone-danger-fg)' : 'var(--accent-text)',
              }}
            >
              {selected.size} / {availableSlots} available
            </span>
          </div>
        </div>

        {/* Error message banner if any */}
        {errorMsg && (
          <div
            style={{
              padding: '0.75rem 1.5rem',
              backgroundColor: 'var(--tone-danger-bg)',
              borderBottom: '1px solid var(--tone-danger-border)',
              color: 'var(--tone-danger-fg)',
              fontSize: '0.85rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <ShieldAlert size={18} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Search & Department Filter */}
        <div
          style={{
            padding: '1rem 1.5rem 0.5rem',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.75rem',
            alignItems: 'center',
          }}
        >
          <div style={{ flex: 1, minWidth: '220px', position: 'relative' }}>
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
              placeholder="Search unassigned students by name or register number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="form-control"
            style={{ width: '180px', fontSize: '0.88rem' }}
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
          >
            <option value="">All Departments</option>
            {availableDepts.map((d) => (
              <option key={d} value={d}>
                Dept: {d}
              </option>
            ))}
          </select>

          {availableSlots > 0 && students.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleSelectAll}
              style={{ fontSize: '0.8rem' }}
            >
              {selected.size === Math.min(students.length, availableSlots)
                ? 'Deselect All'
                : `Select First ${Math.min(students.length, availableSlots)}`}
            </button>
          )}
        </div>

        {/* Informational Cross-Dept notice */}
        <div style={{ padding: '0 1.5rem 0.5rem' }}>
          <div
            style={{
              fontSize: '0.78rem',
              color: 'var(--color-slate-500)',
              backgroundColor: 'var(--surface-tint, #F8FAFC)',
              padding: '0.4rem 0.75rem',
              borderRadius: '6px',
              border: '1px dashed var(--border)',
            }}
          >
            ℹ <strong>SNH Rule:</strong> First-year students from ANY department can be allocated to this mentor.
            Student and mentor departments do not need to match. Remaining students will stay unassigned until manually allocated.
          </div>
        </div>

        {/* Students Table */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '0 1.5rem 1rem',
            minHeight: '220px',
            maxHeight: '340px',
          }}
        >
          {loading ? (
            <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--color-slate-500)' }}>
              Loading unassigned first-year students...
            </div>
          ) : students.length === 0 ? (
            <div
              style={{
                padding: '3rem',
                textAlign: 'center',
                color: 'var(--color-slate-500)',
                background: 'var(--surface-tint)',
                borderRadius: '8px',
                marginTop: '0.5rem',
              }}
            >
              <UserCheck size={32} style={{ color: 'var(--color-slate-300)', marginBottom: '8px' }} />
              <div style={{ fontWeight: 600 }}>No unassigned first-year students found.</div>
              <div style={{ fontSize: '0.8rem', marginTop: '4px' }}>
                All first-year students matching this query already have an active SNH mentor.
              </div>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table" style={{ fontSize: '0.88rem', margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }}>Select</th>
                  <th>Register No.</th>
                  <th>Student Name</th>
                  <th>Student Dept</th>
                  <th>Cross-Dept?</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const isChecked = selected.has(s.student_id);
                  const isCross = (s.department_code || '') !== (mentor.department_code || '');

                  return (
                    <tr
                      key={s.student_id}
                      onClick={() => handleToggleSelect(s.student_id)}
                      style={{
                        cursor: availableSlots > 0 ? 'pointer' : 'not-allowed',
                        backgroundColor: isChecked ? 'var(--table-row-selected)' : undefined,
                      }}
                    >
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={availableSlots === 0 && !isChecked}
                          onChange={() => handleToggleSelect(s.student_id)}
                          onClick={(e) => e.stopPropagation()}
                          style={{ cursor: 'pointer' }}
                        />
                      </td>
                      <td style={{ fontWeight: 700, color: 'var(--heading)' }}>
                        {s.register_number}
                      </td>
                      <td style={{ fontWeight: 600 }}>{s.full_name}</td>
                      <td>
                        <span className="badge badge-info">{s.department_code || 'General'}</span>
                      </td>
                      <td>
                        {isCross ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              fontSize: '0.75rem',
                              color: 'var(--tone-warning-fg)',
                              backgroundColor: 'var(--tone-warning-bg)',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              fontWeight: 600,
                            }}
                          >
                            Cross-Dept ({s.department_code} → {mentor.department_code})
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
                            Same Dept ({s.department_code})
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Optional Notes & Footer */}
        <div
          style={{
            padding: '1rem 1.5rem',
            borderTop: '1px solid var(--border)',
            background: 'var(--surface-tint, #F8FAFC)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <label
              htmlFor="snh-notes-input"
              style={{
                fontSize: '0.82rem',
                fontWeight: 600,
                color: 'var(--color-slate-600)',
                width: '70px',
                flexShrink: 0,
              }}
            >
              Notes:
            </label>
            <input
              id="snh-notes-input"
              type="text"
              className="form-control"
              placeholder="Optional allocation note (e.g., Section A foundation batch, SNH 2024-25)..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              style={{ fontSize: '0.85rem' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
              {selected.size} of {availableSlots} available slots selected
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={handleSubmit}
                disabled={submitting || selected.size === 0 || selected.size > availableSlots}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontWeight: 700,
                }}
              >
                {submitting ? 'Allocating...' : `Confirm Allocation (${selected.size})`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
