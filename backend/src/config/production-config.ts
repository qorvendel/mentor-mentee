import { isProduction } from './security.js';
import os from 'os';
import path from 'path';

/**
 * ============================================================================
 * PRODUCTION CONFIGURATION GUARD
 * ============================================================================
 *
 * The application uses temporary JSON-file storage. Storage topology is an
 * operator decision, not a boot-time gate: on Render's free plan DATA_DIR and
 * UPLOADS_DIR are necessarily ephemeral and are lost on redeploy. Startup only
 * fails closed on security issues (session signing and browser origins).
 *
 * Everything here is pure with respect to the process: `evaluateProductionConfig`
 * takes the environment and the resolved storage paths and returns a plain
 * result object, so it can be unit-tested without starting the server or
 * touching the filesystem.
 */

export type ConfigSeverity = 'fatal' | 'warning';

export interface ConfigIssue {
  code: string;
  severity: ConfigSeverity;
  message: string;
  /** The environment variable an operator should set to resolve this. */
  envVar?: string;
}

export interface ProductionConfigInput {
  env: NodeJS.ProcessEnv;
  /** Absolute data directory the store will actually write to (informational). */
  dataDir: string;
  /** Absolute uploads directory newly written files land in (informational). */
  uploadsDir: string;
  /** True when the process is treated as a production deployment. */
  production: boolean;
  /** Retained for API compatibility; storage persistence is no longer probed. */
  existsSync?: (p: string) => boolean;
}

export interface ProductionConfigResult {
  issues: ConfigIssue[];
  fatal: ConfigIssue[];
  warnings: ConfigIssue[];
  /** True when there is at least one fatal issue. */
  blocked: boolean;
}

/**
 * Secrets documented as examples in this repository. They are public values, so
 * accepting one in production would let anyone forge a session token. The set is
 * intentionally small and exact: a generated secret must never match a shipped
 * placeholder.
 */
const INSECURE_JWT_SECRET_PLACEHOLDERS = new Set([
  'your_secure_random_jwt_secret_key_change_in_production',
  'your_jwt_secret',
  'your-secret-key',
  'change_me',
  'changeme',
]);

function isLocalOrigin(value: string): boolean {
  const candidate = /^https?:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const url = new URL(candidate);
    return ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Evaluate the production posture and return every problem found.
 *
 * `fatal` issues must stop the server from accepting traffic; `warning` issues
 * are things an operator should fix but which the app can still run with.
 */
export function evaluateProductionConfig(input: ProductionConfigInput): ProductionConfigResult {
  const { env, production } = input;
  const issues: ConfigIssue[] = [];

  // --- Secret handling -----------------------------------------------------
  const jwtSecret = String(env.JWT_SECRET || '').trim();
  if (production) {
    if (!jwtSecret) {
      issues.push({
        code: 'JWT_SECRET_MISSING',
        severity: 'fatal',
        envVar: 'JWT_SECRET',
        message:
          'JWT_SECRET is not set. Production start-up requires an explicit strong secret so sessions cannot be forged.',
      });
    } else if (INSECURE_JWT_SECRET_PLACEHOLDERS.has(jwtSecret.toLowerCase())) {
      issues.push({
        code: 'JWT_SECRET_PLACEHOLDER',
        severity: 'fatal',
        envVar: 'JWT_SECRET',
        message:
          'JWT_SECRET is set to a repository-shipped placeholder. Generate a unique random value before deploying; do not copy the example file verbatim.',
      });
    } else if (jwtSecret.length < 32) {
      issues.push({
        code: 'JWT_SECRET_WEAK',
        severity: 'fatal',
        envVar: 'JWT_SECRET',
        message:
          'JWT_SECRET is shorter than 32 characters. Use a long random value (e.g. openssl rand -base64 48).',
      });
    }
  }

  // --- CORS ----------------------------------------------------------------
  const clientUrl = String(env.CLIENT_URL || '').trim();
  if (production) {
    if (!clientUrl) {
      issues.push({
        code: 'CLIENT_URL_MISSING',
        severity: 'fatal',
        envVar: 'CLIENT_URL',
        message:
          'CLIENT_URL is not set. Production CORS is fail-closed, so no browser origin would be able to call the API. Set it to the exact public frontend origin(s), comma-separated.',
      });
    } else {
      const origins = clientUrl.split(',').map((s) => s.trim()).filter(Boolean);
      if (origins.includes('*')) {
        issues.push({
          code: 'CLIENT_URL_WILDCARD',
          severity: 'fatal',
          envVar: 'CLIENT_URL',
          message:
            'CLIENT_URL contains a wildcard "*" in production. Wildcard CORS is not allowed in production. List explicit origins instead.',
        });
      }
      if (origins.some(isLocalOrigin)) {
        issues.push({
          code: 'CLIENT_URL_LOCALHOST',
          severity: 'fatal',
          envVar: 'CLIENT_URL',
          message:
            'CLIENT_URL contains a localhost origin in production. The deployed browser will never send that Origin; set it to the exact public frontend origin (or full URL) instead.',
        });
      }
      if (origins.some((origin) => !/^https?:\/\//i.test(origin) && origin !== '*')) {
        issues.push({
          code: 'CLIENT_URL_SCHEMELESS',
          severity: 'warning',
          envVar: 'CLIENT_URL',
          message:
            'CLIENT_URL contains a host without a scheme. It is normalised to https:// for CORS; prefer setting the full public origin explicitly.',
        });
      }
    }
  }

  // --- Storage --------------------------------------------------------------
  // DATA_DIR / UPLOADS_DIR and scheduled backups are part of the boot gate:
  // ephemeral storage (e.g. Render Free /tmp) loses all institutional records
  // and revocation state on redeploy. Detect this in production and surface a
  // warning so operators can provision a persistent disk or external store.
  const tmpDir = os.tmpdir();
  const isEphemeral = [input.dataDir, input.uploadsDir].some((dir) => {
    if (!dir) return false;
    const resolved = path.resolve(dir);
    return resolved === tmpDir || resolved.startsWith(tmpDir + path.sep) || resolved.startsWith('/tmp') || resolved.startsWith('/var/tmp');
  });
  if (production && isEphemeral) {
    issues.push({
      code: 'EPHEMERAL_STORAGE_PRODUCTION',
      severity: 'warning',
      message:
        'DATA_DIR or UPLOADS_DIR resolves to an ephemeral temporary directory in production. All institutional records, uploads, and token revocation state will be lost on redeploy or host change. Provision a persistent disk (or external storage) and point DATA_DIR / UPLOADS_DIR at it before production use.',
      envVar: 'DATA_DIR',
    });
  }

  // DATA_DIR / UPLOADS_DIR and scheduled backups are deliberately not part of
  // the fatal boot gate. Temporary JSON storage runs on ephemeral hosting
  // (Render's free plan) with no persistent disk or S3 destination. Operators
  // who need durable data use the offline backup/restore scripts outside the
  // boot path.

  // --- Auth hardening (warnings only) -------------------------------------
  const trustProxy = String(env.TRUST_PROXY || '').trim();
  if (production && !trustProxy) {
    issues.push({
      code: 'TRUST_PROXY_UNSET',
      severity: 'warning',
      envVar: 'TRUST_PROXY',
      message:
        'TRUST_PROXY is not set. Behind a reverse proxy every request looks like it came from the proxy, which collapses ' +
        'the login throttle into one shared bucket. Set TRUST_PROXY=1 on Render.',
    });
  }

  const fatal = issues.filter((i) => i.severity === 'fatal');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return { issues, fatal, warnings, blocked: fatal.length > 0 };
}

/**
 * Run the guard against the live process and act on the result.
 *
 * Fatal issues abort the process (fail closed) with an actionable message.
 * Warnings are printed so they appear in the deploy log.
 *
 * `allowInsecure` (from `ALLOW_INSECURE_PRODUCTION_START=1`) is retained for
 * compatibility with existing deployments. It never silences warnings and
 * never bypasses a missing/placeholder JWT secret; storage topology is no
 * longer part of this gate.
 */
export function enforceProductionConfig(opts: {
  env?: NodeJS.ProcessEnv;
  dataDir: string;
  uploadsDir: string;
  allowInsecure?: boolean;
}): ProductionConfigResult {
  const env = opts.env || process.env;
  const result = evaluateProductionConfig({
    env,
    dataDir: opts.dataDir,
    uploadsDir: opts.uploadsDir,
    production: isProduction(env),
  });

  for (const w of result.warnings) {
    console.warn(`[config] ${w.code}: ${w.message}`);
  }

  if (result.blocked) {
    // A missing or publicly documented secret can never be accepted by the
    // escape hatch; doing so would make token forgery possible in production.
    const nonOverridable = new Set(['JWT_SECRET_MISSING', 'JWT_SECRET_PLACEHOLDER']);
    const overridable = result.fatal.every((i) => !nonOverridable.has(i.code));
    const bypass = opts.allowInsecure === true && overridable;
    for (const f of result.fatal) {
      const line = `[config] ${f.code}: ${f.message}`;
      if (bypass) console.warn(`${line} (continuing: ALLOW_INSECURE_PRODUCTION_START=1)`);
      else console.error(line);
    }
    if (!bypass) {
      throw new Error(
        `Refusing to start in production with ${result.fatal.length} unsafe configuration issue(s): ` +
          result.fatal.map((i) => i.code).join(', ') +
          '. Fix the environment variables above (see backend/.env.example) or, to accept the risk, set ALLOW_INSECURE_PRODUCTION_START=1.'
      );
    }
  }

  return result;
}
