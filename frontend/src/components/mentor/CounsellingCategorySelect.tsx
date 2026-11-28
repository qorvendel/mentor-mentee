import React, { useState, useRef, useEffect } from 'react';
import { X, ChevronDown, Check } from 'lucide-react';

export const COUNSELLING_5_CATEGORIES = [
  'Academic Development',
  'Skill Development',
  'Career Development',
  'Personal Development',
  'Extra-Curricular Activities',
] as const;

export type CounsellingCategoryType = (typeof COUNSELLING_5_CATEGORIES)[number];

interface CounsellingCategorySelectProps {
  selectedCategories: string[];
  onChange: (categories: string[]) => void;
  required?: boolean;
  error?: string;
}

export const CounsellingCategorySelect: React.FC<CounsellingCategorySelectProps> = ({
  selectedCategories = [],
  onChange,
  required = true,
  error,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleToggleCategory = (category: string) => {
    if (selectedCategories.includes(category)) {
      onChange(selectedCategories.filter((c) => c !== category));
    } else {
      onChange([...selectedCategories, category]);
    }
  };

  const handleRemoveCategory = (category: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(selectedCategories.filter((c) => c !== category));
  };

  return (
    <div className="form-group" ref={containerRef} style={{ marginBottom: '1.15rem', position: 'relative' }}>
      <label
        className="form-label"
        style={{
          display: 'block',
          fontWeight: 700,
          fontSize: '0.85rem',
          color: 'var(--text-primary)',
          marginBottom: '0.45rem',
        }}
      >
        Mentoring Category {required && <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>}
      </label>

      {/* Selected Categories Chips */}
      {selectedCategories.length > 0 ? (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.45rem',
            marginBottom: '0.55rem',
          }}
        >
          {selectedCategories.map((cat) => (
            <span
              key={cat}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                backgroundColor: 'var(--surface-tint)',
                color: 'var(--tone-info-fg)',
                border: '1px solid var(--tone-info-border)',
                borderRadius: '8px',
                padding: '0.3rem 0.65rem',
                fontSize: '0.82rem',
                fontWeight: 600,
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              }}
            >
              <span>{cat}</span>
              <button
                type="button"
                onClick={(e) => handleRemoveCategory(cat, e)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--tone-info-fg)',
                  borderRadius: '50%',
                  width: '18px',
                  height: '18px',
                }}
                aria-label={`Remove ${cat}`}
                title={`Remove ${cat}`}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: '0.78rem', color: 'var(--tone-danger-fg)', marginBottom: '0.4rem', fontWeight: 600 }}>
          At least one mentoring category must be selected.
        </div>
      )}

      {/* Dropdown Toggle Header */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="form-control"
        style={{
          width: '100%',
          minHeight: '44px',
          textAlign: 'left',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          backgroundColor: 'var(--surface-subtle)',
          border: '1px solid var(--border-color-hover)',
          borderRadius: '8px',
          padding: '0.5rem 0.85rem',
          cursor: 'pointer',
          fontSize: '0.86rem',
          color: selectedCategories.length > 0 ? 'var(--text-primary)' : 'var(--text-tertiary)',
        }}
      >
        <span>
          {selectedCategories.length === 0
            ? 'Choose Mentoring Categories...'
            : `${selectedCategories.length} category${selectedCategories.length > 1 ? 'ies' : ''} selected`}
        </span>
        <ChevronDown
          size={16}
          color="var(--text-tertiary)"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s ease',
          }}
        />
      </button>

      {/* Dropdown Panel with ONLY the 5 Categories */}
      {isOpen && (
        <div
          style={{
            position: 'relative',
            marginTop: '0.35rem',
            backgroundColor: 'var(--surface)',
            border: '1px solid var(--border-color-hover)',
            borderRadius: '10px',
            boxShadow: 'var(--shadow-md)',
            padding: '0.5rem',
            zIndex: 50,
          }}
        >
          <div
            style={{
              fontSize: '0.74rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              color: 'var(--text-tertiary)',
              padding: '0.35rem 0.5rem 0.45rem',
              borderBottom: '1px solid var(--border-color)',
              marginBottom: '0.35rem',
            }}
          >
            Dropdown Categories (Select One or Multiple)
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            {COUNSELLING_5_CATEGORIES.map((cat, idx) => {
              const isChecked = selectedCategories.includes(cat);
              const checkboxId = `cat-opt-${idx}`;
              return (
                <label
                  key={cat}
                  htmlFor={checkboxId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.65rem',
                    padding: '0.55rem 0.65rem',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    backgroundColor: isChecked ? 'var(--surface-tint)' : 'transparent',
                    transition: 'background-color 0.12s ease',
                    minHeight: '40px',
                    userSelect: 'none',
                  }}
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => handleToggleCategory(cat)}
                    style={{
                      width: '18px',
                      height: '18px',
                      cursor: 'pointer',
                      accentColor: 'var(--primary)',
                    }}
                  />
                  <span
                    style={{
                      fontSize: '0.88rem',
                      fontWeight: isChecked ? 700 : 500,
                      color: isChecked ? 'var(--tone-info-fg)' : 'var(--text-primary)',
                      flex: 1,
                    }}
                  >
                    {cat}
                  </span>
                  {isChecked && <Check size={15} color="var(--tone-info-fg)" />}
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
