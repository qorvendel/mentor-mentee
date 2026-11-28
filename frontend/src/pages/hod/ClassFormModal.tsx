import React, { useEffect, useState } from 'react';
import { Modal } from '../../components/common/Modal';
import { api } from '../../api/client';
import type { HodClassManagementMeta, HodClassPayload } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { AlertTriangle, Loader2, Save, Archive } from 'lucide-react';
import type { ClassInfo } from './ClassManagementClassCard';
import { FacultyMultiSelect } from './FacultyMultiSelect';

export interface ClassFormInitial {
  /** 'create' builds a new class, 'edit' updates an existing managed class. */
  mode: 'create' | 'edit';
  classId?: string | null;
  academicYear: string;
  yearOfStudy: number;
  section: string;
  /** All assigned advisors (new multi-select contract). */
  classAdvisorIds?: string[];
  /** Legacy single advisor, kept for older callers. */
  classAdvisorId?: string | null;
  batchId?: string | null;
  status?: string;
}

/** Hard limit mirrored from the backend `MAX_CLASS_ADVISORS`. */
const MAX_ADVISORS = 3;

interface ClassFormModalProps {
  isOpen: boolean;
  initial: ClassFormInitial | null;
  meta: HodClassManagementMeta | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Map a class row from the list into the form's initial values. */
export function classToFormInitial(cls: ClassInfo, mode: 'create' | 'edit'): ClassFormInitial {
  return {
    mode,
    classId: cls.classId || null,
    academicYear: cls.sessionAcademicYear || cls.academicYear || '',
    yearOfStudy: cls.year,
    section: cls.section,
    classAdvisorIds: cls.classAdvisorIds?.length
      ? [...cls.classAdvisorIds]
      : cls.classAdvisorId
        ? [cls.classAdvisorId]
        : [],
    classAdvisorId: cls.classAdvisorId || null,
    batchId: cls.batchId || null,
    status: cls.status || 'ACTIVE',
  };
}

/**
 * Create / edit dialog for one class section.
 *
 * Every field is validated again on the server; the modal only prevents the
 * obvious mistakes early (empty section, unknown year) and surfaces the
 * server's duplicate-class (409) and scope (400/403) messages verbatim.
 * Archiving asks for an explicit confirmation and never deletes students,
 * faculty, batch or class history.
 */
export const ClassFormModal: React.FC<ClassFormModalProps> = ({
  isOpen,
  initial,
  meta,
  onClose,
  onSaved,
}) => {
  const toast = useToast();

  const [academicYear, setAcademicYear] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState<number | ''>('');
  const [section, setSection] = useState('');
  const [classAdvisorIds, setClassAdvisorIds] = useState<string[]>([]);
  const [batchId, setBatchId] = useState('');
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);

  useEffect(() => {
    if (!isOpen || !initial) return;
    setAcademicYear(initial.academicYear || meta?.currentAcademicYear || '');
    setYearOfStudy(initial.yearOfStudy || '');
    setSection(initial.section || '');
    setClassAdvisorIds(
      initial.classAdvisorIds?.length
        ? initial.classAdvisorIds
        : initial.classAdvisorId
          ? [initial.classAdvisorId]
          : []
    );
    setBatchId(initial.batchId || '');
    setSaving(false);
    setServerError('');
    setConfirmArchive(false);
  }, [isOpen, initial, meta]);

  if (!isOpen || !initial) return null;

  const isEdit = initial.mode === 'edit';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setServerError('');

    if (!academicYear) {
      setServerError('Select an academic year.');
      return;
    }
    if (yearOfStudy === '') {
      setServerError('Select a year of study.');
      return;
    }
    const trimmedSection = section.trim().toUpperCase();
    if (!trimmedSection) {
      setServerError('Enter a section such as A or B.');
      return;
    }
    // Frontend mirror of the backend 1..3 advisor rule. A legacy class that
    // was recorded with no advisor is grandfathered on edit: it may keep that
    // state unless the HOD actively selects one.
    const hadNoAdvisor = isEdit && (initial?.classAdvisorIds?.length ?? 0) === 0 && !initial?.classAdvisorId;
    if (classAdvisorIds.length === 0 && !hadNoAdvisor) {
      setServerError('At least one class advisor is required.');
      return;
    }
    if (classAdvisorIds.length > MAX_ADVISORS) {
      setServerError('Maximum 3 class advisors allowed.');
      return;
    }

    const payload: HodClassPayload = {
      academicYear,
      yearOfStudy: Number(yearOfStudy),
      section: trimmedSection,
      // Omitting the field on a legacy zero-advisor edit lets the backend keep
      // the class as-is; every other path sends the explicit selection.
      ...(hadNoAdvisor && classAdvisorIds.length === 0 ? {} : { classAdvisorIds }),
      batchId: batchId || null,
    };

    setSaving(true);
    try {
      if (isEdit && initial.classId) {
        await api.hod.classManagement.update(initial.classId, payload);
        toast.success(`Class ${yearOfStudy} ${trimmedSection} updated.`);
      } else {
        await api.hod.classManagement.create(payload);
        toast.success(`Class ${yearOfStudy} ${trimmedSection} created for ${academicYear}.`);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to save the class.';
      setServerError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!initial.classId) return;
    setSaving(true);
    setServerError('');
    try {
      await api.hod.classManagement.update(initial.classId, { status: 'ARCHIVED' });
      toast.success('Class archived. Students and history are preserved.');
      onSaved();
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to archive the class.';
      setServerError(message);
      toast.error(message);
    } finally {
      setSaving(false);
      setConfirmArchive(false);
    }
  };

  const handleRestore = async () => {
    if (!initial.classId) return;
    setSaving(true);
    setServerError('');
    try {
      await api.hod.classManagement.update(initial.classId, { status: 'ACTIVE' });
      toast.success('Class restored.');
      onSaved();
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to restore the class.';
      setServerError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const isArchived = initial.status === 'ARCHIVED';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? 'Edit Class' : 'Create Class'}
      maxWidth="620px"
      onSubmit={handleSubmit}
      formId="class-form"
      footer={
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {isEdit ? (
            isArchived ? (
              <button type="button" className="btn btn-secondary" onClick={handleRestore} disabled={saving}>
                Restore Class
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => setConfirmArchive(true)}
                disabled={saving}
              >
                <Archive size={16} /> Archive
              </button>
            )
          ) : null}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" form="class-form" disabled={saving}>
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            {isEdit ? 'Save Changes' : 'Create Class'}
          </button>
        </div>
      }
    >
      {serverError ? (
        <div className="alert alert-danger" role="alert" style={{ marginBottom: '1rem' }}>
          {serverError}
        </div>
      ) : null}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '1rem' }}>
        <div className="form-group">
          <label className="form-label">
            Academic Year <span className="text-danger">*</span>
          </label>
          <select
            className="form-control"
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            required
          >
            <option value="">-- Select Academic Year --</option>
            {(meta?.academicYears || []).map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>
            The session this class runs in, e.g. 2026-2027.
          </span>
        </div>

        <div className="form-group">
          <label className="form-label">
            Year of Study <span className="text-danger">*</span>
          </label>
          <select
            className="form-control"
            value={yearOfStudy}
            onChange={(e) => setYearOfStudy(e.target.value === '' ? '' : Number(e.target.value))}
            required
          >
            <option value="">-- Select Year --</option>
            {(meta?.years || []).map((year) => (
              <option key={year.year} value={year.year}>
                {year.label}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>
            {meta ? `Offered years are derived from the batch master (${meta.courseDuration}).` : ''}
          </span>
        </div>

        <div className="form-group">
          <label className="form-label">
            Section <span className="text-danger">*</span>
          </label>
          <input
            className="form-control"
            value={section}
            onChange={(e) => setSection(e.target.value.toUpperCase())}
            maxLength={2}
            placeholder="A"
            list="class-section-options"
            required
          />
          <datalist id="class-section-options">
            {(meta?.sections || []).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>

        <div className="form-group" style={{ gridColumn: '1 / -1' }}>
          <FacultyMultiSelect
            faculty={meta?.faculty || []}
            value={classAdvisorIds}
            onChange={setClassAdvisorIds}
            max={MAX_ADVISORS}
            departmentName={meta?.department?.name}
          />
        </div>

        <div className="form-group">
          <label className="form-label">Associated Batch</label>
          <select className="form-control" value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">-- No batch linked --</option>
            {(meta?.batches || []).map((batch) => (
              <option key={batch.id} value={batch.id}>
                {batch.name}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>
            The admission cohort this class is associated with.
          </span>
        </div>
      </div>

      {confirmArchive ? (
        <div
          className="alert alert-warning"
          role="alertdialog"
          aria-label="Confirm archive"
          style={{ marginTop: '1.25rem', display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div style={{ flex: 1 }}>
            <strong>Archive this class?</strong>
            <p style={{ margin: '0.35rem 0 0.75rem', fontSize: '0.85rem' }}>
              Students, faculty, batch and previous academic-year records are preserved. The class stops
              being offered until it is restored.
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-danger btn-sm" onClick={handleArchive} disabled={saving}>
                {saving ? <Loader2 size={14} className="spin" /> : 'Yes, archive class'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setConfirmArchive(false)}
                disabled={saving}
              >
                Keep class
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
};

export default ClassFormModal;
