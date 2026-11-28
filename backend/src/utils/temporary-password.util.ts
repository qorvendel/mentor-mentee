import crypto from 'crypto';

/**
 * Server-generated temporary credentials.
 *
 * Provisioning endpoints used to fall back to shared literals such as
 * `Password@123`. Because usernames are predictable (register number / employee
 * id), anyone who knew the literal could log in as a newly created student,
 * faculty member or HOD. Temporary passwords are now unique, random and
 * complexity-compliant; the caller (an authenticated administrator) receives
 * the value once in the provisioning response and must deliver it out of band.
 */

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const DIGITS = '23456789';
const SPECIAL = '!@#$%^&*';
const ALL = UPPER + LOWER + DIGITS + SPECIAL;

function pick(alphabet: string): string {
  return alphabet[crypto.randomInt(alphabet.length)];
}

/** Generate one cryptographically random password satisfying the app policy. */
export function generateTemporaryPassword(length = 16): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SPECIAL)];
  while (chars.length < length) chars.push(pick(ALL));
  // Shuffle so the required character classes are not in a predictable order.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/**
 * Use an explicitly supplied password when present; otherwise generate a fresh
 * one. `generated` tells callers whether the account must be flagged for a
 * mandatory password change on first login.
 */
export function resolveTemporaryPassword(provided: unknown): {
  password: string;
  generated: boolean;
} {
  if (typeof provided === 'string' && provided.trim()) {
    return { password: provided.trim(), generated: false };
  }
  return { password: generateTemporaryPassword(), generated: true };
}
