import React from 'react';

export interface DepartmentOption {
  id: string;
  name?: string;
  code?: string;
}

export interface ScopeSelection {
  departmentId: string;
  departmentCode: string;
  academicYear: string;
}

export const ACADEMIC_YEAR_OPTIONS = ['2025-2026', '2026-2027', '2027-2028'] as const;

export interface ScopeFilterBarProps {
  value: ScopeSelection;
  departments?: DepartmentOption[];
  years?: readonly string[];
  showDepartment?: boolean;
  showAcademicYear?: boolean;
  departmentLabel?: string;
  academicYearLabel?: string;
  onChange: (next: ScopeSelection) => void;
  className?: string;
}

/**
 * Responsive department / academic-year filter controls.
 *
 * This component is presentational: the selected values are sent to the API and
 * authorization is always re-checked server-side. It intentionally reuses the
 * existing `form-control` / filter-bar design language.
 */
export const ScopeFilterBar: React.FC<ScopeFilterBarProps> = ({
  value,
  departments = [],
  years = ACADEMIC_YEAR_OPTIONS,
  showDepartment = true,
  showAcademicYear = true,
  departmentLabel = 'Department',
  academicYearLabel = 'Academic year',
  onChange,
  className = '',
}) => {
  const departmentValue = value.departmentId || value.departmentCode;

  const handleDepartment = (selected: string) => {
    const option = departments.find(
      (dept) => dept.id === selected || dept.code === selected.toUpperCase()
    );
    onChange({
      ...value,
      departmentId: option?.id || '',
      departmentCode: option?.code || (selected ? selected.toUpperCase() : ''),
    });
  };

  return (
    <div className={`scope-filter-bar ${className}`.trim()} role="group" aria-label="Department and academic year filters">
      {showDepartment && (
        <label className="scope-filter-field">
          <span className="form-label">{departmentLabel}</span>
          <select
            className="form-control"
            value={departmentValue}
            onChange={(event) => handleDepartment(event.target.value)}
            aria-label={departmentLabel}
          >
            <option value="">All departments</option>
            {departments.map((dept) => (
              <option key={dept.id || dept.code} value={dept.id || dept.code || ''}>
                {dept.code ? `${dept.code} — ${dept.name || dept.code}` : dept.name || dept.id}
              </option>
            ))}
          </select>
        </label>
      )}

      {showAcademicYear && (
        <label className="scope-filter-field">
          <span className="form-label">{academicYearLabel}</span>
          <select
            className="form-control"
            value={value.academicYear}
            onChange={(event) => onChange({ ...value, academicYear: event.target.value })}
            aria-label={academicYearLabel}
          >
            <option value="">All academic years</option>
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
};
