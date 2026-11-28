import React, { useEffect, useState } from 'react';
import { X, ShieldAlert, Check } from 'lucide-react';
import {
  api,
  type SnhMentorRow,
  type SnhRecordRow,
  type SnhStudentRow,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';

interface SnhRecordModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  record: SnhRecordRow | null;
  onClose: () => void;
  onSaved: () => void;
}

export const SnhRecordModal: React.FC<SnhRecordModalProps> = ({
  isOpen,
  mode,
  record,
  onClose,
  onSaved,
}) => {
  const toast = useToast();
  const [mentors, setMentors] = useState<SnhMentorRow[]>([]);
  const [unassignedStudents, setUnassignedStudents] = useState<SnhStudentRow[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedMentorId, setSelectedMentorId] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'COMPLETED' | 'INACTIVE'>('ACTIVE');
  const [changeReason, setChangeReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    setErrorMsg(null);
    if (mode === 'edit' && record) {
      setSelectedStudentId(record.student_id);
      setSelectedMentorId(record.mentor_id);
      setNotes(record.notes || '');
      setStatus(record.status || 'ACTIVE');
      setChangeReason(record.change_reason || '');
    } else {
      setSelectedStudentId('');
      setSelectedMentorId('');
      setNotes('');
      setStatus('ACTIVE');
      setChangeReason('');
    }

    const loadOptions = async () => {
      setLoading(true);
      try {
        const [mentorsRes, studentsRes] = await Promise.all([
          api.snh.getMentors(),
          mode === 'create'
            ? api.snh.getStudents({ assignmentStatus: 'unassigned', limit: '100' })
            : Promise.resolve({ success: true, data: { students: [] } }),
        ]);

        if (mentorsRes.success && mentorsRes.data) {
          setMentors(mentorsRes.data.mentors || []);
        }
        if (studentsRes.success && studentsRes.data) {
          setUnassignedStudents((studentsRes.data as any).students || []);
        }
      } catch (err: any) {
        console.error('Error loading options for SNH record modal:', err);
      } finally {
        setLoading(false);
      }
    };

    loadOptions();
  }, [isOpen, mode, record]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'create') {
      if (!selectedStudentId) {
        setErrorMsg('Please select a student.');
        return;
      }
      if (!selectedMentorId) {
        setErrorMsg('Please select a mentor.');
        return;
      }

      const targetMentor = mentors.find(
        (m) => (m.id || m.mentor_id) === selectedMentorId
      );
      if (targetMentor && targetMentor.current_mentees >= 20) {
        setErrorMsg(
          `Mentor ${targetMentor.full_name} is already at full capacity (20/20). The 21st allocation is rejected.`
        );
        return;
      }

      setSubmitting(true);
      try {
        const res = await api.snh.createRecord({
          studentId: selectedStudentId,
          mentorId: selectedMentorId,
          notes: notes.trim(),
        });

        if (res.success) {
          toast.success('SNH record created successfully.');
          onSaved();
          onClose();
        } else {
          setErrorMsg(res.message || 'Failed to create record.');
        }
      } catch (err: any) {
        setErrorMsg(err.message || 'Error creating record.');
      } finally {
        setSubmitting(false);
      }
    } else if (mode === 'edit' && record) {
      if (!selectedMentorId) {
        setErrorMsg('Please select a mentor.');
        return;
      }

      // Check if mentor changed and target mentor capacity
      if (selectedMentorId !== record.mentor_id) {
        const targetMentor = mentors.find(
          (m) => (m.id || m.mentor_id) === selectedMentorId
        );
        if (targetMentor && targetMentor.current_mentees >= 20) {
          setErrorMsg(
            `Target mentor ${targetMentor.full_name} is already at full capacity (20/20). The 21st allocation is rejected.`
          );
          return;
        }
      }

      setSubmitting(true);
      try {
        const res = await api.snh.updateRecord(record.id, {
          mentorId: selectedMentorId,
          notes: notes.trim(),
          status,
          changeReason: changeReason.trim(),
        });

        if (res.success) {
          toast.success('SNH record updated successfully.');
          onSaved();
          onClose();
        } else {
          setErrorMsg(res.message || 'Failed to update record.');
        }
      } catch (err: any) {
        setErrorMsg(err.message || 'Error updating record.');
      } finally {
        setSubmitting(false);
      }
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
    >
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '560px',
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
            alignItems: 'center',
          }}
        >
          <h3 style={{ fontWeight: 800, fontSize: '1.15rem', margin: 0, color: '#FFFFFF' }}>
            {mode === 'create' ? 'Create New SNH Allocation' : 'Edit SNH Allocation Record'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: '#94A3B8',
              padding: '4px',
            }}
          >
            <X size={20} />
          </button>
        </div>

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
            <ShieldAlert size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ padding: '1.25rem 1.5rem' }}>
          {mode === 'create' ? (
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
                First-Year Student: <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
              </label>
              <select
                className="form-control"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                required
                disabled={loading}
              >
                <option value="">Select unassigned first-year student...</option>
                {unassignedStudents.map((s) => (
                  <option key={s.student_id} value={s.student_id}>
                    {s.full_name} ({s.register_number}) — {s.department_code}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
                Student:
              </label>
              <div
                style={{
                  padding: '0.5rem 0.75rem',
                  background: 'var(--surface-tint)',
                  borderRadius: '6px',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                }}
              >
                {record?.student_name} ({record?.register_number}) • {record?.student_department_code}
              </div>
            </div>
          )}

          <div style={{ marginBottom: '1rem' }}>
            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
              SNH Faculty Mentor (Cross-Department): <span style={{ color: '#DC2626' }}>*</span>
            </label>
            <select
              className="form-control"
              value={selectedMentorId}
              onChange={(e) => setSelectedMentorId(e.target.value)}
              required
              disabled={loading}
            >
              <option value="">Select faculty mentor from any department...</option>
              {mentors.map((m) => {
                const count = m.current_mentees || 0;
                const isFull = count >= 20;
                return (
                  <option
                    key={m.id || m.mentor_id}
                    value={m.id || m.mentor_id}
                    disabled={isFull && (m.id || m.mentor_id) !== record?.mentor_id}
                  >
                    {m.full_name} ({m.employee_id}) — {m.department_code} [{count}/20 mentees
                    {isFull ? ' - FULL' : ''}]
                  </option>
                );
              })}
            </select>
            <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)', marginTop: '4px' }}>
              Maximum 20 mentees per mentor. The 21st allocation is rejected.
            </div>
          </div>

          {mode === 'edit' && (
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
                Status:
              </label>
              <select
                className="form-control"
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
              >
                <option value="ACTIVE">ACTIVE (Occupies Mentor Capacity)</option>
                <option value="COMPLETED">COMPLETED (Archived / Freed)</option>
                <option value="INACTIVE">INACTIVE (Freed Capacity)</option>
              </select>
            </div>
          )}

          {mode === 'edit' && (
            <div style={{ marginBottom: '1rem' }}>
              <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
                Reason for Change:
              </label>
              <input
                type="text"
                className="form-control"
                placeholder="Institutional reason for changing mentor or status..."
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
              />
            </div>
          )}

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '4px' }}>
              Notes:
            </label>
            <textarea
              className="form-control"
              rows={2}
              placeholder="Optional notes or remarks..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold btn-sm"
              disabled={submitting}
              style={{ fontWeight: 700 }}
            >
              {submitting ? 'Saving...' : mode === 'create' ? 'Create Allocation' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
