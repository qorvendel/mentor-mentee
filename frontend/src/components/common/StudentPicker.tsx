import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { api, ApiError } from '../../api/client';

export interface StudentPickerOption {
  id: string;
  label: string;
}

export interface StudentPickerProps {
  /** Currently selected student ID ('' for none). */
  value: string;
  /** Called with the chosen ID and formatted label ('' / '' when cleared). */
  onChange: (studentId: string, label: string) => void;
  /** Optional placeholder option label for the select dropdown. */
  emptyOptionLabel?: string;
  /** Accessible label applied to the select element. */
  ariaLabel?: string;
  /** Visual variant matching existing filter bars vs modal/inline forms. */
  variant?: 'filter' | 'form';
  /** Number of rows fetched per server page (default 25). */
  pageSize?: number;
  disabled?: boolean;
  required?: boolean;
}

const DEFAULT_PAGE_SIZE = 25;

function formatStudentLabel(s: any): string {
  const reg = s?.register_number || s?.registerNumber || '';
  const name = s?.full_name || s?.fullName || '';
  return `${reg} — ${name}`.replace(/^ — /, '').trim() || String(s?.id || s?._id || '');
}

/**
 * Reusable role-scoped student picker backed by server-side search & pagination
 * (`GET /api/students?search=&page=&limit=`). Avoids downloading all 2,700+
 * student records for simple dropdown selectors while preserving RBAC scoping
 * enforced by the backend.
 */
export const StudentPicker: React.FC<StudentPickerProps> = ({
  value,
  onChange,
  emptyOptionLabel = 'Choose a student…',
  ariaLabel = 'Choose a student',
  variant = 'filter',
  pageSize = DEFAULT_PAGE_SIZE,
  disabled = false,
  required = false,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [options, setOptions] = useState<StudentPickerOption[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedOption, setSelectedOption] = useState<StudentPickerOption | null>(null);

  const fetchIdRef = useRef(0);

  // Debounce server-side search; avoid a redundant timer/state reset on mount.
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === query) return;
    const timer = setTimeout(() => {
      setQuery(trimmed);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput, query]);

  const load = useCallback(async () => {
    const id = ++fetchIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string> = {
        page: String(page),
        limit: String(pageSize),
      };
      if (query) params.search = query;
      const res = await api.students.list(params);
      if (id !== fetchIdRef.current) return;
      const rows: any[] = res.data?.students || [];
      setOptions(
        rows.map((s) => ({
          id: String(s.id || s._id),
          label: formatStudentLabel(s),
        }))
      );
      setTotal(Number(res.data?.total ?? rows.length));
      setPages(Math.max(1, Number(res.data?.pages ?? 1)));
    } catch (err: any) {
      if (id !== fetchIdRef.current) return;
      setOptions([]);
      setTotal(0);
      setPages(1);
      setError(
        err instanceof ApiError ? err.message : err?.message || 'Could not load the student list.'
      );
    } finally {
      if (id === fetchIdRef.current) setLoading(false);
    }
  }, [page, pageSize, query]);

  useEffect(() => {
    void load();
  }, [load]);

  // Keep selectedOption synced when value is cleared externally.
  useEffect(() => {
    if (!value) {
      setSelectedOption(null);
      return;
    }
    const found = options.find((o) => o.id === value);
    if (found) setSelectedOption(found);
  }, [value, options]);

  // Preserve currently selected student even if it is not on the current page.
  const mergedOptions =
    value && selectedOption && !options.some((o) => o.id === value)
      ? [selectedOption, ...options]
      : options;

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const selectClass = variant === 'form' ? 'form-control' : 'ew-select';
  const inputClass = variant === 'form' ? 'form-control' : 'ew-input';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', width: '100%' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            flex: '1 1 180px',
            minWidth: 0,
          }}
        >
          <Search
            size={14}
            aria-hidden="true"
            style={{ position: 'absolute', left: '0.6rem', opacity: 0.65, pointerEvents: 'none' }}
          />
          <input
            type="search"
            className={inputClass}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search name, reg. no. or email…"
            aria-label={`Search students (${ariaLabel})`}
            disabled={disabled}
            style={{ paddingLeft: '1.9rem', paddingRight: searchInput ? '1.8rem' : undefined, width: '100%' }}
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear student search"
              style={{
                position: 'absolute',
                right: '0.4rem',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'inline-flex',
                padding: 2,
                opacity: 0.7,
              }}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>

        <select
          className={selectClass}
          value={value}
          onChange={(e) => {
            const nextId = e.target.value;
            const match = mergedOptions.find((o) => o.id === nextId) || null;
            setSelectedOption(match);
            onChange(nextId, match?.label || '');
          }}
          aria-label={ariaLabel}
          disabled={disabled || Boolean(error)}
          required={required}
          style={{ flex: '2 1 220px', minWidth: 0 }}
        >
          <option value="">
            {error
              ? `Roster unavailable: ${error}`
              : loading
                ? 'Loading students…'
                : options.length === 0
                  ? 'No matching students in your scope'
                  : emptyOptionLabel}
          </option>
          {mergedOptions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem' }} role="alert">
          <span className="cc-roster-error">{error}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : (
        (pages > 1 || total > 0) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              fontSize: '0.76rem',
              opacity: 0.8,
            }}
          >
            <span>
              {loading
                ? 'Searching…'
                : `Showing ${from}–${to} of ${total} student${total === 1 ? '' : 's'}`}
            </span>
            {pages > 1 && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={loading || page <= 1}
                  aria-label="Previous student page"
                >
                  <ChevronLeft size={13} aria-hidden="true" />
                </button>
                <span>
                  {page} / {pages}
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setPage((p) => Math.min(pages, p + 1))}
                  disabled={loading || page >= pages}
                  aria-label="Next student page"
                >
                  <ChevronRight size={13} aria-hidden="true" />
                </button>
              </span>
            )}
          </div>
        )
      )}
    </div>
  );
};
