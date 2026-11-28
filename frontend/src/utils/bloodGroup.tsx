import React from 'react';

/**
 * Blood Group Utilities and Shared Constants
 *
 * Detailed blood group classifications supporting:
 * 1. Standard blood groups (A+, A-, B+, B-, AB+, AB-, O+, O-)
 * 2. Detailed A subgroups (A1+, A1-, A2+, A2-)
 * 3. Detailed AB subgroups (A1B+, A1B-, A2B+, A2B-)
 * 4. Other / rare blood groups (Bombay (Oh), Other / Rare, Unknown, Not Provided)
 *
 * Medical context:
 * - A1 and A2 are subgroups of blood group A, and A1B/A2B are subgroups of AB.
 * - Treat these as additional detailed options, not as separate major ABO groups.
 * - Rh factor (+/-) is never automatically assigned to Bombay (Oh) or Other / Rare.
 * - Purely informational; transfusion decisions must never be based on this dropdown.
 */

export const STANDARD_BLOOD_GROUPS = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
] as const;

export const DETAILED_A_SUBGROUPS = [
  'A1+',
  'A1-',
  'A2+',
  'A2-',
] as const;

export const DETAILED_AB_SUBGROUPS = [
  'A1B+',
  'A1B-',
  'A2B+',
  'A2B-',
] as const;

export const OTHER_RARE_BLOOD_GROUPS = [
  'Bombay (Oh)',
  'Other / Rare',
  'Unknown',
  'Not Provided',
] as const;

export const ALL_BLOOD_GROUPS = [
  ...STANDARD_BLOOD_GROUPS,
  ...DETAILED_A_SUBGROUPS,
  ...DETAILED_AB_SUBGROUPS,
  ...OTHER_RARE_BLOOD_GROUPS,
] as const;

export type BloodGroup = (typeof ALL_BLOOD_GROUPS)[number];

export interface BloodGroupCategory {
  category: string;
  options: readonly string[];
}

export const BLOOD_GROUP_CATEGORIES: BloodGroupCategory[] = [
  {
    category: 'Standard blood groups',
    options: STANDARD_BLOOD_GROUPS,
  },
  {
    category: 'Detailed A subgroups',
    options: DETAILED_A_SUBGROUPS,
  },
  {
    category: 'Detailed AB subgroups',
    options: DETAILED_AB_SUBGROUPS,
  },
  {
    category: 'Other / rare blood groups',
    options: OTHER_RARE_BLOOD_GROUPS,
  },
];

/**
 * Normalizes legacy strings (e.g. "B+ve", "A-ve") or raw text into canonical options.
 * Preserves unrecognized legacy strings as-is to avoid data loss.
 */
export function normalizeBloodGroup(val: string | undefined | null): string {
  if (!val) return '';
  const trimmed = String(val).trim();
  if (!trimmed) return '';

  // Direct match
  const exact = ALL_BLOOD_GROUPS.find((b) => b.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  // Legacy +ve / -ve normalization
  const upper = trimmed.toUpperCase().replace(/\s+/g, '');
  if (upper.endsWith('VE')) {
    const stripped = upper.slice(0, -2);
    const m = ALL_BLOOD_GROUPS.find((b) => b.toUpperCase() === stripped);
    if (m) return m;
  }
  if (upper === 'BOMBAY' || upper === 'BOMBAY(OH)' || upper === 'BOMBAYOH' || upper === 'OH') {
    return 'Bombay (Oh)';
  }
  if (upper === 'OTHER' || upper === 'RARE' || upper === 'OTHER/RARE') {
    return 'Other / Rare';
  }
  if (upper === 'UNKNOWN' || upper === 'UNK') {
    return 'Unknown';
  }
  if (
    upper === 'NOTPROVIDED' ||
    upper === 'NOT_PROVIDED' ||
    upper === 'NA' ||
    upper === 'N/A' ||
    upper === 'NONE'
  ) {
    return 'Not Provided';
  }

  return trimmed;
}

/**
 * Renders categorized <optgroup> and <option> tags for native <select> elements.
 * Keyboard accessible, mobile responsive, and fully standard.
 * If the current student record has a custom or unmapped value, it safely renders
 * that value under a dedicated optgroup so existing data is never hidden or lost.
 */
export function renderBloodGroupOptions(
  currentValue?: string | null,
  includeEmptyPlaceholder = false,
  emptyLabel = '-- Select --',
): React.ReactNode {
  const normCurrent = normalizeBloodGroup(currentValue);
  const isCustom =
    normCurrent !== '' && !ALL_BLOOD_GROUPS.includes(normCurrent as any);

  return (
    <>
      {includeEmptyPlaceholder && <option value="">{emptyLabel}</option>}
      {BLOOD_GROUP_CATEGORIES.map((cat) => (
        <optgroup key={cat.category} label={cat.category}>
          {cat.options.map((bg) => (
            <option key={bg} value={bg}>
              {bg}
            </option>
          ))}
        </optgroup>
      ))}
      {isCustom && (
        <optgroup label="Existing Unmapped Value">
          <option value={normCurrent}>{normCurrent}</option>
        </optgroup>
      )}
    </>
  );
}
