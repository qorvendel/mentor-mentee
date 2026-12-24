import type { PasswordResetRequestRow } from '../api/client';

/**
 * Normalizes the admin password-reset payload into a safe row array.
 *
 * Backend responses:
 * - pending requests: { requests: [...] }
 * - history:          { history: [...] }
 *
 * Defensive fallback handles undefined/null/malformed shapes so the UI renders
 * an empty state instead of crashing.
 */
export function normalizePasswordResetList(data: unknown): PasswordResetRequestRow[] {
  if (Array.isArray(data)) return data as PasswordResetRequestRow[];
  if (!data || typeof data !== 'object') return [];
  const obj = data as Record<string, unknown>;
  if (Array.isArray(obj.requests)) return obj.requests as PasswordResetRequestRow[];
  if (Array.isArray(obj.history)) return obj.history as PasswordResetRequestRow[];
  return [];
}
