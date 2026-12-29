import type { NextFunction, Request, Response } from 'express';
import { sendError } from '../utils/response.js';
import { isProduction } from '../config/security.js';
import { getRateLimitStore, resetRateLimitStore } from './rate-limit-store.js';

/**
 * ============================================================================
 * ENDPOINT-SPECIFIC RATE LIMITS
 * ============================================================================
 * The existing `loginRateLimit` (failed credential attempts) and the coarse
 * `apiRateLimit` (production-only, per IP) are left untouched. This layer adds
 * per-surface budgets to the expensive or sensitive routes that those two
 * broad guards do not distinguish:
 *
 *   login / auth / password reset / student search / uploads / downloads /
 *   counselling writes / PDF & Excel exports / general API traffic
 *
 * Limits are per authenticated user when a signed token has been seen by the
 * global password-change gate, and per IP for public requests. Buckets are
 * therefore never shared between colleagues behind one NAT, and one user's
 * traffic cannot lock out another. Authenticated keys include the role, so a
 * role-specific budget (student directory reads) is independent by design.
 *
 * Active in production, or when RATE_LIMIT_ENABLED=true. Development stays
 * unlimited by default so the existing high-volume regression suites keep
 * running exactly as before.
 */

export type PolicyName =
  | 'login'
  | 'auth'
  | 'passwordChange'
  | 'passwordReset'
  | 'studentSearch'
  | 'upload'
  | 'bulkUpload'
  | 'download'
  | 'counsellingWrite'
  | 'export'
  | 'general';

interface PolicyConfig {
  max: number;
  windowMs: number;
  message: string;
  envKey: string;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const POLICIES: Record<PolicyName, PolicyConfig> = {
  login: {
    // Request budget on top of the unchanged 10-failure/15-minute login throttle.
    max: 60,
    windowMs: 15 * MINUTE,
    message: 'Too many login requests. Please wait a moment before trying again.',
    envKey: 'RATE_LIMIT_LOGIN',
  },
  auth: {
    max: 120,
    windowMs: 15 * MINUTE,
    message: 'Too many authentication requests. Please slow down and try again shortly.',
    envKey: 'RATE_LIMIT_AUTH',
  },
  passwordChange: {
    max: 30,
    windowMs: HOUR,
    message: 'Too many password change attempts. Please try again later.',
    envKey: 'RATE_LIMIT_PASSWORD_CHANGE',
  },
  passwordReset: {
    max: 10,
    windowMs: HOUR,
    message: 'Too many password reset attempts. Please try again later.',
    envKey: 'RATE_LIMIT_PASSWORD_RESET',
  },
  studentSearch: {
    max: 180,
    windowMs: MINUTE,
    message: 'Too many student search requests. Please slow down and try again shortly.',
    envKey: 'RATE_LIMIT_STUDENT_SEARCH',
  },
  upload: {
    max: 100,
    windowMs: HOUR,
    message: 'Too many file upload requests. Please try again later.',
    envKey: 'RATE_LIMIT_UPLOAD',
  },
  bulkUpload: {
    max: 100,
    windowMs: HOUR,
    message: 'Too many bulk upload requests. Please try again later.',
    envKey: 'RATE_LIMIT_BULK_UPLOAD',
  },
  download: {
    max: 180,
    windowMs: MINUTE,
    message: 'Too many file download requests. Please slow down and try again shortly.',
    envKey: 'RATE_LIMIT_DOWNLOAD',
  },
  counsellingWrite: {
    max: 40,
    windowMs: HOUR,
    message: 'Too many counselling record updates. Please slow down and try again shortly.',
    envKey: 'RATE_LIMIT_COUNSELLING_WRITE',
  },
  export: {
    max: 30,
    windowMs: 10 * MINUTE,
    message: 'Too many PDF or Excel export requests. Please try again later.',
    envKey: 'RATE_LIMIT_EXPORT',
  },
  general: {
    max: 400,
    windowMs: MINUTE,
    message: 'Too many requests. Please slow down and try again shortly.',
    envKey: 'RATE_LIMIT_GENERAL',
  },
};

const STUDENT_SEARCH_PATH =
  /^\/(?:students(?:\/selection\/ids|\/academic-records)?|admin\/students|hod\/students|snh\/students|placement-readiness\/students|analytics\/students)$/;
const UPLOAD_PATH = /(?:\/|^)(?:bulk-upload|bulk-documents|bulk|uploads?)(?:\/|$)/;
const DOWNLOAD_PATH = /\/(?:file|download|downloads|uploads)(?:\/|$)/;
const EXPORT_PATH = /\/(?:exports?|pdf|template)(?:\/|$)/;

/** Map an API request (path relative to the `/api` mount) to a policy. */
export function classifyRequest(req: { method: string; path?: string }): PolicyName | null {
  const rawPath = String(req.path || '/')
    .split('?')[0]
    .toLowerCase()
    // Collapse repeated slashes so /api/auth//login maps to /api/auth/login
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  const path = rawPath || '/';
  const method = String(req.method || 'GET').toUpperCase();

  // Health must always answer so uptime monitors see the true store state.
  if (
    path === '/health' ||
    path === '/health/mongodb' ||
    path === '/api/health' ||
    path === '/api/health/mongodb'
  ) {
    return null;
  }

  // Authentication surfaces. The original failed-login limiter stays in front
  // of the login handler; this only bounds raw request volume.
  if (path === '/auth/login' && method === 'POST') return 'login';
  if (path === '/auth/change-password') return 'passwordChange';
  if (/\/reset-password\/?$/.test(path)) return 'passwordReset';
  if (path.startsWith('/auth/')) return 'auth';

  // Directory/search endpoints return bulk student data. Express dispatches
  // HTTP HEAD to .get() handlers, so HEAD must share the stricter budget.
  if (
    (method === 'GET' || method === 'HEAD') &&
    STUDENT_SEARCH_PATH.test(path)
  )
    return 'studentSearch';

  // Expensive generated documents come before the generic file-download rule.
  // HEAD must share the export/download budget so a HEAD flood cannot
  // downgrade to the 400/min general policy.
  if ((method === 'GET' || method === 'HEAD') && EXPORT_PATH.test(path)) return 'export';

  if (method !== 'GET' && method !== 'HEAD' && UPLOAD_PATH.test(path)) {
    return /bulk/.test(path) ? 'bulkUpload' : 'upload';
  }

  if ((method === 'GET' || method === 'HEAD') && DOWNLOAD_PATH.test(path)) return 'download';

  // Formal counselling record writes and their evidence/action state machines.
  if (
    method !== 'GET' &&
    (/^\/counselling(?:\/[^/]+)?$/.test(path) ||
      /^\/counselling\/(?:actions|evidence)(?:\/|$)/.test(path) ||
      /\/evidence(?:\/|$)/.test(path))
  ) {
    return 'counsellingWrite';
  }

  // Expensive multipart upload surfaces that must keep the tight upload budget.
  // /student/progress (mounted at /api/student/progress and /api/students/progress)
  // accepts certificate/image uploads, as does attendance import.
  if (method !== 'GET' && /\/progress(?:\/|$)/.test(path)) return 'upload';

  if (
    method !== 'GET' &&
    /^\/hod\/class-management\/attendance\/import(?:\/|$)/.test(path)
  )
    return 'upload';

  // Bulk error reports carry Excel/CSV generation cost.
  if (method !== 'GET' && /\/error-report(?:\/|$)/.test(path)) return 'bulkUpload';

  // Developer password change must stay under the password-change budget.
  if (/^\/platform-developer\/change-password(?:\/|$)/.test(path)) return 'passwordChange';

  return 'general';
}

function positiveInt(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

interface ResolvedPolicy extends PolicyConfig {
  name: PolicyName;
}

function resolvePolicy(name: PolicyName, role?: string): ResolvedPolicy {
  const base = POLICIES[name];
  let max = positiveInt(base.envKey, base.max);
  // Students rarely need a global directory; give them a smaller, separate
  // budget while staff keep the normal allowance.
  if (name === 'studentSearch' && role === 'STUDENT') {
    max = positiveInt('RATE_LIMIT_STUDENT_SEARCH_STUDENT', 60);
  }
  return {
    ...base,
    name,
    max,
    windowMs: positiveInt(`${base.envKey}_WINDOW_MS`, base.windowMs),
  };
}

export function isEndpointRateLimitEnabled(): boolean {
  const raw = String(process.env.RATE_LIMIT_ENABLED || '').toLowerCase();
  if (raw === 'true' || raw === '1') return true;
  if (raw === 'false' || raw === '0') return false;
  return isProduction();
}

function bucketKey(req: Request, name: PolicyName, role?: string, userId?: string): string {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  if (name === 'login') return `login|ip:${ip}`;
  if (userId) return `${name}|role:${role || 'UNKNOWN'}|user:${userId}|ip:${ip}`;
  return `${name}|ip:${ip}`;
}

function applyPolicy(
  name: PolicyName,
  req: Request,
  res: Response,
  next: NextFunction,
  roleOverride?: string
): void {
  const claims = (req as any).authClaims || (req as any).user;
  const role = roleOverride ?? claims?.role;
  const userId = claims?.id;
  const policy = resolvePolicy(name, role);
  const now = Date.now();
  const decision = getRateLimitStore().consume(
    bucketKey(req, name, role, userId),
    policy.max,
    policy.windowMs,
    now
  );

  res.setHeader('X-RateLimit-Limit', String(decision.limit));
  res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(decision.resetAt / 1000)));

  if (!decision.allowed) {
    res.setHeader('Retry-After', String(Math.max(1, Math.ceil(decision.retryAfterMs / 1000))));
    sendError(res, policy.message, 429);
    return;
  }
  next();
}

/** Global `/api` limiter. Mounted after the password-change gate so signed
 *  claims (role + user id) are available for per-user, role-aware keys. */
export function endpointRateLimit(req: Request, res: Response, next: NextFunction): void {
  if (!isEndpointRateLimitEnabled()) {
    next();
    return;
  }
  const name = classifyRequest(req);
  if (!name) {
    next();
    return;
  }
  applyPolicy(name, req, res, next);
}

/** Explicit-policy variant for non-`/api` mounts such as `/uploads/*`. */
export function createPolicyLimiter(name: PolicyName) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!isEndpointRateLimitEnabled()) {
      next();
      return;
    }
    applyPolicy(name, req, res, next);
  };
}

/** Test hook: clear every bucket and re-read the store configuration. */
export function resetEndpointRateLimits(): void {
  resetRateLimitStore();
}
