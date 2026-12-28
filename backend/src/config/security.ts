import type { CorsOptions } from 'cors';
import type { SignOptions } from 'jsonwebtoken';

/**
 * Security-related environment configuration.
 *
 * Everything here is pure so it can be unit-tested without booting Express.
 * The environment is the single source of truth; defaults preserve the
 * behaviour of the application before these settings were wired up.
 */

/**
 * Is this process running as a production deployment?
 *
 * Explicit `NODE_ENV=production` wins. Hosting platforms that do not set
 * `NODE_ENV` (Render sets `RENDER=true`) are also treated as production so the
 * fail-closed guards below actually engage there.
 */
export function isProduction(env: NodeJS.ProcessEnv = process.env): boolean {
  if (String(env.NODE_ENV || '').toLowerCase() === 'production') return true;
  if (String(env.NODE_ENV || '').toLowerCase() === 'test') return false;
  return String(env.RENDER || '').toLowerCase() === 'true' || env.RENDER === '1';
}

/** Parse a comma-separated list of allowed browser origins. */
export function parseAllowedOrigins(raw: string | undefined | null): string[] {
  return String(raw || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Render's `fromService.property: host` resolves to a bare hostname (for example
 * `app.onrender.com`), while a browser sends `Origin: https://app.onrender.com`.
 * Comparing those literally silently blocked every request from the blueprint's
 * own frontend. Host-only entries are therefore completed to HTTPS origins;
 * explicit http/https origins and the wildcard are left untouched.
 */
export function normalizeAllowedOrigins(origins: string[]): string[] {
  return origins.map((origin) => {
    if (origin === '*' || /^https?:\/\//i.test(origin)) return origin;
    return `https://${origin}`;
  });
}

/**
 * CORS policy.
 *
 * `CLIENT_URL` is documented in `backend/.env.example` as the production CORS
 * whitelist. When the variable is configured we enforce an exact-origin allowlist.
 *
 * Production is FAIL-CLOSED: if `NODE_ENV=production` and no `CLIENT_URL`
 * allowlist is configured, `buildCorsOptions` returns an origin policy that
 * refuses every browser cross-origin request rather than falling back to `*`.
 * Wildcard `CLIENT_URL=*` is REJECTED in production (fail-closed). Development
 * keeps the permissive wildcard so local tooling keeps working.
 *
 * Requests without an `Origin` header (server-to-server, curl, health checks)
 * are always allowed: CORS is a browser policy, not authentication.
 */
export function buildCorsOptions(
  clientUrl?: string | null,
  isProduction: boolean = false
): CorsOptions {
  const allowed = normalizeAllowedOrigins(parseAllowedOrigins(clientUrl));
  const explicitWildcard = allowed.includes('*');

  // Explicit operator opt-in to a wildcard (e.g. CLIENT_URL=*). This is only
  // honoured when it was actually requested.
  if (explicitWildcard) {
    if (isProduction) {
      // Reject wildcard in production - fail closed
      return {
        origin(origin, callback) {
          if (!origin) return callback(null, true);
          return callback(null, false);
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      };
    }
    return {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    };
  }

  if (allowed.length === 0) {
    if (isProduction) {
      // FAIL CLOSED: no allowlist in production means no browser origin is
      // trusted. Requests without an Origin header (server-to-server, curl,
      // health checks) still pass, because CORS only governs browsers.
      return {
        origin(origin, callback) {
          if (!origin) return callback(null, true);
          return callback(null, false);
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
      };
    }

    return {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    };
  }

  return {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      const normalized = String(origin).trim().replace(/\/+$/, '');
      return callback(null, allowed.includes(normalized));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

/**
 * Token lifetime from `JWT_EXPIRES_IN` (documented as `7d`). The previous code
 * hardcoded `30d`, so the documented setting silently did nothing. The default
 * is now `7d`; operators should configure `JWT_EXPIRES_IN` explicitly for their
 * deployment. Values longer than 7d are discouraged.
 */
export function resolveJwtExpiresIn(raw: string | undefined | null): SignOptions['expiresIn'] {
  const value = String(raw || '').trim();
  return (value || '7d') as SignOptions['expiresIn'];
}

/**
 * Resolve Express's `trust proxy` setting.
 *
 * Behind Render/NGINX, `req.ip` is the proxy address unless Express is told how
 * many hops to trust, which collapses every user into one login-throttle
 * bucket. A numeric value is parsed as a hop count; any other value is passed
 * through so operators can use Express's address/subnet syntax.
 */
export function resolveTrustProxy(raw: string | undefined | null): number | string | null {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}
