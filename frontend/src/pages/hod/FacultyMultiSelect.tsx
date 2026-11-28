import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Users, X } from 'lucide-react';

/** A faculty option from `GET /api/hod/class-management/meta`. */
export interface FacultyOption {
  id: string;
  fullName: string;
  designation: string;
  isActive: boolean;
}

interface FacultyMultiSelectProps {
  faculty: FacultyOption[];
  /** Selected Faculty ids, in selection order. */
  value: string[];
  onChange: (ids: string[]) => void;
  /** Hard backend limit: 3. */
  max?: number;
  departmentName?: string;
  disabled?: boolean;
}

/**
 * Searchable multi-select for class advisors.
 *
 * The HOD can only pick active faculty returned by the department-scoped meta
 * endpoint. Duplicates are never added, the last chip cannot be removed (a
 * class needs at least one advisor), and the 3-advisor limit is enforced here
 * with the exact message the backend also returns.
 *
 * Assigning a faculty member here only records them as an advisor. It does not
 * change their role, department or any existing permission.
 */
export const FacultyMultiSelect: React.FC<FacultyMultiSelectProps> = ({
  faculty,
  value,
  onChange,
  max = 3,
  departmentName,
  disabled = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => {
    const byId = new Map(faculty.map((f) => [f.id, f]));
    return value.map((id) => byId.get(id) || { id, fullName: id, designation: '', isActive: true });
  }, [faculty, value]);

  const options = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return faculty.filter((f) => {
      if (f.isActive === false) return false;
      if (!needle) return true;
      return `${f.fullName} ${f.designation}`.toLowerCase().includes(needle);
    });
  }, [faculty, query]);

  const atMax = value.length >= max;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const toggle = (id: string) => {
    if (disabled) return;
    if (value.includes(id)) {
      if (value.length === 1) return; // a class must keep at least one advisor
      onChange(value.filter((existing) => existing !== id));
      return;
    }
    if (atMax) return; // message is rendered below the control
    onChange([...value, id]);
  };

  const remove = (id: string) => {
    if (disabled || value.length <= 1) return;
    onChange(value.filter((existing) => existing !== id));
  };

  return (
    <div ref={containerRef} style={{ position: 'relative' }} data-testid="class-advisor-multiselect">
      <label className="form-label" htmlFor="class-advisor-search-trigger">
        Class Advisors <span className="text-danger">*</span>
      </label>
      <div
        id="class-advisor-search-trigger"
        className="form-control"
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setOpen((current) => !current);
          }
        }}
        style={{
          minHeight: '44px',
          height: 'auto',
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: '0.35rem 2rem 0.35rem 0.5rem',
          cursor: disabled ? 'not-allowed' : 'pointer',
          position: 'relative',
          opacity: disabled ? 0.65 : 1,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', flex: 1, minWidth: 0 }}>
          {selected.length === 0 ? (
            <span style={{ fontSize: '0.85rem', color: 'var(--color-slate-400)' }}>
              Search and select 1–3 advisors…
            </span>
          ) : (
            selected.map((advisor) => (
              <span
                key={advisor.id}
                className="badge badge-info"
                data-testid="advisor-chip"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.25rem',
                  padding: '0.3rem 0.45rem',
                  fontSize: '0.75rem',
                  maxWidth: '100%',
                }}
                title={`${advisor.fullName}${advisor.designation ? ` — ${advisor.designation}` : ''}`}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {advisor.fullName}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${advisor.fullName}`}
                  title={value.length === 1 ? 'At least one class advisor is required.' : `Remove ${advisor.fullName}`}
                  disabled={disabled || value.length === 1}
                  onClick={(event) => {
                    event.stopPropagation();
                    remove(advisor.id);
                  }}
                  style={{
                    border: 0,
                    background: 'transparent',
                    color: 'inherit',
                    cursor: value.length === 1 ? 'not-allowed' : 'pointer',
                    padding: 0,
                    display: 'inline-flex',
                    opacity: value.length === 1 ? 0.5 : 1,
                  }}
                >
                  <X size={12} />
                </button>
              </span>
            ))
          )}
        </div>
        <ChevronDown
          size={16}
          style={{ position: 'absolute', right: '0.6rem', top: '50%', transform: 'translateY(-50%)' }}
        />
      </div>

      {open ? (
        <div
          role="listbox"
          aria-label="Class advisors"
          style={{
            position: 'absolute',
            zIndex: 5,
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            maxHeight: '260px',
            overflowY: 'auto',
            background: 'var(--surface-raised, var(--surface-subtle))',
            border: '1px solid var(--border-color)',
            borderRadius: '6px',
            boxShadow: '0 8px 24px rgba(0,0,0,0.14)',
            padding: '0.5rem',
          }}
        >
          <div style={{ position: 'relative', marginBottom: '0.45rem' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: '0.55rem',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--color-slate-400)',
              }}
            />
            <input
              ref={searchRef}
              id="class-advisor-search"
              className="form-control"
              style={{ paddingLeft: '1.9rem', fontSize: '0.82rem' }}
              placeholder="Search faculty by name or designation…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {atMax ? (
            <div
              role="status"
              data-testid="advisor-max-message"
              className="alert alert-warning"
              style={{ marginBottom: '0.45rem', padding: '0.4rem 0.55rem', fontSize: '0.78rem' }}
            >
              Maximum 3 class advisors allowed.
            </div>
          ) : null}

          {options.length === 0 ? (
            <div style={{ padding: '0.75rem', fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
              No faculty match “{query.trim()}”.
            </div>
          ) : (
            options.map((faculty) => {
              const isSelected = value.includes(faculty.id);
              const optionDisabled = !isSelected && atMax;
              return (
                <button
                  key={faculty.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid="advisor-option"
                  disabled={optionDisabled}
                  onClick={() => toggle(faculty.id)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.45rem 0.5rem',
                    border: 0,
                    borderRadius: '4px',
                    background: isSelected ? 'var(--surface-tint)' : 'transparent',
                    color: optionDisabled ? 'var(--color-slate-400)' : 'inherit',
                    cursor: optionDisabled ? 'not-allowed' : 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span
                    style={{
                      width: '18px',
                      height: '18px',
                      flexShrink: 0,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      border: '1px solid var(--border-color)',
                      borderRadius: '4px',
                    }}
                  >
                    {isSelected ? <Check size={12} /> : null}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: '0.82rem' }}>{faculty.fullName}</strong>
                    {faculty.designation ? (
                      <span style={{ fontSize: '0.74rem', color: 'var(--color-slate-500)' }}>
                        {' '}
                        — {faculty.designation}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : null}

      <div
        style={{
          marginTop: '0.35rem',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.4rem',
          fontSize: '0.72rem',
          color: 'var(--color-slate-500)',
        }}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
          <Users size={12} /> {selected.length}/{max} selected · 1 required
        </span>
        <span>
          Only faculty from {departmentName || 'your department'} are listed. Permissions are unchanged.
        </span>
      </div>
      {atMax ? (
        <span
          data-testid="advisor-max-message-inline"
          role="status"
          style={{ display: 'inline-block', marginTop: '0.25rem', fontSize: '0.72rem', color: 'var(--color-warning-600, var(--color-slate-500))' }}
        >
          Maximum 3 class advisors allowed. Remove one to choose a different faculty member.
        </span>
      ) : null}
    </div>
  );
};

export default FacultyMultiSelect;
