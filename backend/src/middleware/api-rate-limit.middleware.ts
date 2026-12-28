import type { NextFunction, Request, Response } from 'express';
import { isProduction } from '../config/security.js';
import { sendError } from '../utils/response.js';

/**
 * Coarse, fail-closed request budget for the whole API.
 *
 * This is deliberately a *per-process* guard: JSON storage itself supports one
 * writer, so horizontal scaling is not supported. It complements the existing
 * login/AI throttles by bounding expensive endpoints (PDF, bulk import,
 * dashboards) that previously had no limit at all. Health checks are excluded
 * so Render and uptime monitors always see the true store state.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;
const buckets = new Map<string, Bucket>();

function positiveInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

function prune(now: number): void {
  for (const [key, bucket] of buckets) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
  // A unique-IP flood must not grow the map without bound. When the safety cap
  // is reached, drop the whole window rather than refusing unrelated users.
  if (buckets.size >= MAX_KEYS) buckets.clear();
}

export function apiRateLimit(req: Request, res: Response, next: NextFunction): void {
  // Development and test runners issue far more requests than a real browser;
  // keeping the limiter production-only preserves existing behaviour there.
  if (!isProduction()) return next();
  const normalizedPath = String(req.path || '/').split('?')[0].toLowerCase().replace(/\/+$/, '') || '/';
  if (
    normalizedPath === '/health' ||
    normalizedPath === '/health/mongodb' ||
    normalizedPath === '/api/health' ||
    normalizedPath === '/api/health/mongodb'
  ) {
    return next();
  }

  const limit = positiveInt('API_RATE_LIMIT_PER_MIN', 600);
  const key = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  prune(now);

  let bucket = buckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + WINDOW_MS };
    buckets.set(key, bucket);
  }

  if (bucket.count >= limit) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
    sendError(res, 'Too many requests. Please slow down and try again shortly.', 429);
    return;
  }
  bucket.count++;
  next();
}

/** Test hook: clear all in-memory buckets without restarting the process. */
export function resetApiRateLimit(): void {
  buckets.clear();
}
