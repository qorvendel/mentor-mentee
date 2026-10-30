/**
 * Blood Group Utilities and Shared Constants
 *
 * Supports standard ABO/Rh groups, detailed A/AB subgroups (A1, A2, A1B, A2B),
 * and other/rare/informational phenotypes.
 *
 * Medical / Informational Note:
 * - A1 and A2 are subgroups of blood group A, and A1B/A2B are subgroups of AB.
 * - These are detailed options, not separate major ABO groups.
 * - Rh factors (+/-) are NOT automatically assigned to Bombay (Oh) or Other / Rare.
 * - This field is informational; transfusion decisions must not be based on it.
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

export const BLOOD_GROUP_CATEGORIES = [
  { label: 'Standard blood groups', options: STANDARD_BLOOD_GROUPS },
  { label: 'Detailed A subgroups', options: DETAILED_A_SUBGROUPS },
  { label: 'Detailed AB subgroups', options: DETAILED_AB_SUBGROUPS },
  { label: 'Other / rare blood groups', options: OTHER_RARE_BLOOD_GROUPS },
] as const;

/** Canonical lookup map for fast normalized matching. */
const CANONICAL_MAP = new Map<string, string>();

ALL_BLOOD_GROUPS.forEach((bg) => {
  const compact = bg.toUpperCase().replace(/\s+/g, '');
  CANONICAL_MAP.set(compact, bg);

  if (bg.endsWith('+')) {
    CANONICAL_MAP.set(compact + 'VE', bg);
    CANONICAL_MAP.set(compact.slice(0, -1) + 'POS', bg);
    CANONICAL_MAP.set(compact.slice(0, -1) + 'POSITIVE', bg);
  } else if (bg.endsWith('-')) {
    CANONICAL_MAP.set(compact + 'VE', bg);
    CANONICAL_MAP.set(compact.slice(0, -1) + 'NEG', bg);
    CANONICAL_MAP.set(compact.slice(0, -1) + 'NEGATIVE', bg);
  }
});

// Aliases for rare/other categories
CANONICAL_MAP.set('BOMBAY', 'Bombay (Oh)');
CANONICAL_MAP.set('BOMBAY(OH)', 'Bombay (Oh)');
CANONICAL_MAP.set('BOMBAYOH', 'Bombay (Oh)');
CANONICAL_MAP.set('OH', 'Bombay (Oh)');
CANONICAL_MAP.set('OTHER', 'Other / Rare');
CANONICAL_MAP.set('RARE', 'Other / Rare');
CANONICAL_MAP.set('OTHER/RARE', 'Other / Rare');
CANONICAL_MAP.set('UNKNOWN', 'Unknown');
CANONICAL_MAP.set('UNK', 'Unknown');
CANONICAL_MAP.set('NOTPROVIDED', 'Not Provided');
CANONICAL_MAP.set('NOT_PROVIDED', 'Not Provided');
CANONICAL_MAP.set('NA', 'Not Provided');
CANONICAL_MAP.set('N/A', 'Not Provided');
CANONICAL_MAP.set('NONE', 'Not Provided');

/**
 * Normalizes an arbitrary blood group string into one of the 20 canonical values,
 * or returns null if it cannot be recognized.
 */
export function parseBloodGroup(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  // 1. Direct match with canonical options (case-insensitive)
  const directMatch = ALL_BLOOD_GROUPS.find(
    (b) => b.localeCompare(trimmed, undefined, { sensitivity: 'accent' }) === 0 ||
           b.toLowerCase() === trimmed.toLowerCase()
  );
  if (directMatch) return directMatch;

  // 2. Normalized alphanumeric key lookup
  const key = trimmed
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/POS(ITIVE)?/g, '+')
    .replace(/NEG(ATIVE)?/g, '-')
    .replace(/VE$/, '');

  const mapped = CANONICAL_MAP.get(key) || CANONICAL_MAP.get(trimmed.toUpperCase().replace(/\s+/g, ''));
  if (mapped) return mapped;

  // 3. Check if key matches one of canonical options
  const keyMatch = ALL_BLOOD_GROUPS.find((b) => b.toUpperCase() === key);
  if (keyMatch) return keyMatch;

  return null;
}

/**
 * Validates whether a value is one of the supported 20 canonical blood groups.
 */
export function isValidBloodGroup(val: string): boolean {
  return ALL_BLOOD_GROUPS.includes(val as BloodGroup);
}
