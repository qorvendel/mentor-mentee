import React from 'react';
import { Eye, Upload, Users, BookOpen, UserCheck, Layers, Settings2, Archive } from 'lucide-react';

/** A subject available to a class (derived server-side from recorded marks). */
export interface SubjectOption {
  subjectCode: string;
  subjectName: string;
  semesterNumber: number;
  /** Present once the department has a subject catalogue (Admin → Subject Management). */
  id?: string | null;
  maxMarks?: number | null;
  passMarks?: number | null;
  subjectTypeLabel?: string | null;
  regulation?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  source?: 'MASTER' | 'MARKS';
  isActive?: boolean;
}

/** One class section for a given study year. */
export interface ClassInfo {
  year: number;
  section: string;
  studentCount: number;
  /** Admission cohort label (`2024-2028`) — the legacy field used by marks. */
  academicYear: string;
  subjects: SubjectOption[];
  /**
   * Set by the server when the study year could not be resolved from admission
   * batch + current academic year (year 0 bucket). Renders under a
   * "Not recorded" heading and never inside a numbered year group.
   */
  yearUnknown?: boolean;
  /** Calendar session the class runs in (`2026-2027`). */
  sessionAcademicYear?: string;
  /** True when the HOD has created this class (it carries advisor/batch/status). */
  isManaged?: boolean;
  classId?: string | null;
  /** All assigned advisors (new multi-select contract). */
  classAdvisorIds?: string[];
  classAdvisorNames?: string[];
  classAdvisorId?: string | null;
  classAdvisorName?: string;
  batchId?: string | null;
  batchName?: string;
  status?: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED' | null;
  /** True when the row came from stored students rather than only a record. */
  derived?: boolean;
}

interface ClassManagementClassCardProps {
  cls: ClassInfo;
  onViewClass: (cls: ClassInfo) => void;
  onManageMarks: (cls: ClassInfo) => void;
  /** Opens the create/edit dialog for this class (Set Up / Edit). */
  onEditClass?: (cls: ClassInfo) => void;
  /** True when this card is in the "Not recorded" year bucket. */
  yearUnknown?: boolean;
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: 'Active', className: 'badge-success' },
  COMPLETED: { label: 'Promoted', className: 'badge-info' },
  ARCHIVED: { label: 'Archived', className: 'badge-secondary' },
};

/**
 * Presentational card for a single class section shown on the HOD
 * Class Management page. "View Class" opens the roster/analytics view while
 * "Manage Marks" opens the same class in the marks-entry workflow.
 *
 * A class the HOD has explicitly set up additionally shows its Class Advisor,
 * associated Batch and status, plus an Edit action; a class that only exists
 * because students match it offers "Set Up Class" instead so the advisor and
 * batch can be recorded.
 *
 * When the study year is unresolved (`yearUnknown`), the "Manage Marks" action
 * is withheld — marks entry maps a year to a semester, so offering it for an
 * unclassified cohort would be misleading.
 */
export const ClassManagementClassCard: React.FC<ClassManagementClassCardProps> = ({
  cls,
  onViewClass,
  onManageMarks,
  onEditClass,
  yearUnknown = false,
}) => {
  const status = cls.isManaged && cls.status ? STATUS_META[cls.status] : null;
  const isArchived = cls.status === 'ARCHIVED';
  // Show every assigned advisor; fall back to the legacy singular fields for
  // classes recorded before the multi-select existed.
  const advisorNames =
    cls.classAdvisorNames?.length
      ? cls.classAdvisorNames
      : cls.classAdvisorName
        ? [cls.classAdvisorName]
        : [];

  return (
    <div
      className={`card class-card${isArchived ? ' class-card--archived' : ''}`}
      style={{ display: 'flex', flexDirection: 'column', minHeight: '260px' }}
    >
      <div className="card-header" style={{ flexShrink: 0 }}>
        <h4 className="card-title" style={{ fontSize: '1rem', margin: 0 }}>
          Section {cls.section}
          {cls.sessionAcademicYear || cls.academicYear ? (
            <span className="badge badge-info" style={{ marginLeft: '0.5rem', fontSize: '0.7rem' }}>
              {cls.sessionAcademicYear || cls.academicYear}
            </span>
          ) : null}
          {status ? (
            <span
              className={`badge ${status.className}`}
              style={{ marginLeft: '0.4rem', fontSize: '0.7rem' }}
            >
              {status.label}
            </span>
          ) : null}
        </h4>
      </div>

      <div
        className="card-body"
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.85rem',
              color: 'var(--color-slate-600)',
            }}
          >
            <Users size={14} />
            <strong>{cls.studentCount}</strong> student{cls.studentCount !== 1 ? 's' : ''}
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.8rem',
              color: 'var(--color-slate-500)',
            }}
          >
            <BookOpen size={14} />
            {cls.subjects.length} subject{cls.subjects.length !== 1 ? 's' : ''}
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'flex-start',
              gap: '0.4rem',
              fontSize: '0.8rem',
              color: advisorNames.length ? 'var(--color-slate-600)' : 'var(--color-slate-400)',
            }}
            title={advisorNames.length ? `Class advisor${advisorNames.length > 1 ? 's' : ''}` : 'Class advisor'}
          >
            <UserCheck size={14} style={{ flexShrink: 0, marginTop: '1px' }} />
            <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.25rem' }}>
              {advisorNames.length ? (
                advisorNames.map((name, index) => (
                  <span
                    key={`${name}-${index}`}
                    className="badge badge-info"
                    data-testid="class-advisor-chip"
                    style={{ fontSize: '0.68rem', padding: '0.15rem 0.35rem' }}
                  >
                    {name}
                  </span>
                ))
              ) : (
                'No class advisor assigned'
              )}
            </span>
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontSize: '0.8rem',
              color: cls.batchName ? 'var(--color-slate-600)' : 'var(--color-slate-400)',
            }}
            title="Associated batch"
          >
            <Layers size={14} />
            {cls.batchName ? cls.batchName : 'No batch linked'}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onViewClass(cls)}
            style={{ flex: 1, minWidth: '110px' }}
          >
            <Eye size={14} /> View Class
          </button>
          {yearUnknown ? null : (
            <button
              type="button"
              className="btn btn-gold btn-sm"
              onClick={() => onManageMarks(cls)}
              style={{ flex: 1, minWidth: '110px' }}
            >
              <Upload size={14} /> Manage Marks
            </button>
          )}
          {onEditClass && !yearUnknown ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onEditClass(cls)}
              style={{ flex: 1, minWidth: '110px' }}
            >
              {cls.isManaged ? <Settings2 size={14} /> : <Archive size={14} />}
              {cls.isManaged ? 'Edit Class' : 'Set Up Class'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default ClassManagementClassCard;
