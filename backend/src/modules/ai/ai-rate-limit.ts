/**
 * SHARED IN-MEMORY SLIDING-WINDOW RATE LIMITER — AI surfaces
 * ============================================================================
 * Extracted from the chat controller (unchanged behaviour) so that both AI
 * surfaces — the chat assistant and the Step 11 Mentor Copilot — share ONE
 * implementation instead of two copies drifting apart. The bucket key is
 * namespaced per surface, so each surface keeps its own independent per-user
 * window exactly as the chat limiter always did.
 *
 *   chat   -> AI_CHAT_RATE_LIMIT   (default 30 requests / user / minute)
 *   copilot-> AI_COPILOT_RATE_LIMIT(default 30 requests / user / minute)
 *
 * The limit is read from the environment on EVERY call (not cached at import
 * time) — the test suites rely on that to exercise the limit deterministically.
 */

const buckets = new Map<string, number[]>();

export const AI_RATE_LIMIT_MESSAGE =
  'Too many AI requests. Please wait a minute and try again.';

const DEFAULT_LIMIT = 30;
const WINDOW_MS = 60_000;

export type AiRateScope = 'chat' | 'copilot';

/**
 * Record one AI request for this user. Returns false when the user has already
 * made `limit` requests on this surface within the last minute.
 */
export function enforceAiRateLimit(userId: string, scope: AiRateScope): boolean {
  const envKey = scope === 'chat' ? 'AI_CHAT_RATE_LIMIT' : 'AI_COPILOT_RATE_LIMIT';
  const limit = Number(process.env[envKey]) || DEFAULT_LIMIT;
  const key = `${scope}:${String(userId)}`;
  const now = Date.now();
  const bucket = (buckets.get(key) || []).filter((ts) => now - ts < WINDOW_MS);
  if (bucket.length >= limit) {
    buckets.set(key, bucket);
    return false;
  }
  bucket.push(now);
  buckets.set(key, bucket);
  return true;
}
