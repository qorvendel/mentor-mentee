import React from 'react';
import { ClassManagementClassCard, type ClassInfo } from './ClassManagementClassCard';
import { studyYearLabel } from '../../utils/academicYear';

interface ClassManagementYearSectionProps {
  year: number;
  classes: ClassInfo[];
  onViewClass: (cls: ClassInfo) => void;
  onManageMarks: (cls: ClassInfo) => void;
}

/**
 * One academic year block: a heading with the section count and a responsive
 * grid of the sections that belong to that year.
 *
 * `year === 0` is the reserved "Not recorded" bucket the server returns when a
 * student's study year cannot be resolved from their admission batch. It is
 * labelled honestly and its cards do not offer marks entry (no year = no
 * semester mapping).
 */
export const ClassManagementYearSection: React.FC<ClassManagementYearSectionProps> = ({
  year,
  classes,
  onViewClass,
  onManageMarks,
}) => {
  const isUnknown = year === 0;
  const label = isUnknown ? 'Not recorded' : studyYearLabel(year);
  const sectionCount = classes.length;

  return (
    <section className="card class-year-section" style={{ marginBottom: '1.5rem' }}>
      <div className="card-header">
        <h3 className="card-title" style={{ margin: 0 }}>
          {label}
          <span className="badge badge-secondary" style={{ marginLeft: '0.5rem', fontSize: '0.7rem' }}>
            {sectionCount} section{sectionCount !== 1 ? 's' : ''}
          </span>
        </h3>
      </div>

      {isUnknown ? (
        <div className="alert alert-info" style={{ margin: '1rem' }}>
          These students could not be mapped to a study year because their admission batch is
          missing or unrecognised. Year is shown as <strong>Not recorded</strong> rather than guessed.
        </div>
      ) : null}

      {sectionCount === 0 ? (
        <div className="alert alert-info" style={{ margin: '1rem' }}>
          No sections found for this year.
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))',
            gap: '1rem',
          }}
        >
          {classes.map((cls) => (
            <ClassManagementClassCard
              key={`${cls.year}-${cls.section}`}
              cls={cls}
              onViewClass={onViewClass}
              onManageMarks={onManageMarks}
              yearUnknown={isUnknown}
            />
          ))}
        </div>
      )}
    </section>
  );
};

export default ClassManagementYearSection;
