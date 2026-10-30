import fs from 'fs';
import path from 'path';
import { isProduction } from './security.js';

/**
 * ============================================================================
 * PRODUCTION CONFIGURATION GUARD
 * ============================================================================
 *
 * The application ships with development-friendly defaults (permissive CORS,
 * ephemeral local storage). Those defaults are correct for a laptop and unsafe
 * for a real deployment, so this module makes the unsafe states explicit and
 * either refuses to boot or prints a loud, unmissable warning.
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
  /** Absolute data directory the store will actually write to. */
  dataDir: string;
  /** Absolute uploads directory newly written files land in. */
  uploadsDir: string;
  /** True when the process is treated as a production deployment. */
  production: boolean;
  /** Filesystem probe, injectable for tests. */
  existsSync?: (p: string) => boolean;
}

export interface ProductionConfigResult {
  issues: ConfigIssue[];
  fatal: ConfigIssue[];
  warnings: ConfigIssue[];
  /** True when there is at least one fatal issue. */
  blocked: boolean;
}

/** Directories that are wiped by a redeploy / container restart. */
const EPHEMERAL_PREFIXES = ['/tmp', '/var/tmp', '/dev/shm'];

/** The Render persistent disk mount documented for this project. */
export const RENDER_PERSISTENT_MOUNT = '/mnt/data';

function isUnder(candidate: string, roots: string[]): boolean {
  const abs = path.resolve(candidate);
  return roots.some((root) => {
    // Compare after resolving so POSIX-style roots still match when the tests
    // run on Windows (`path.resolve('/tmp/x')` -> `A:\tmp\x`).
    const resolvedRoot = path.resolve(root);
    return abs === resolvedRoot || abs.startsWith(resolvedRoot + path.sep);
  });
}

/**
 * Is the path on a volume that survives a redeploy?
 *
 * A path is considered persistent when it does NOT sit under a well-known
 * temporary location AND (on Render) it lives under the mounted disk. The second
 * clause is only enforced on Render, because other hosts mount volumes anywhere
 * and an explicit absolute `DATA_DIR` there is a deliberate operator choice.
 */
export function isPersistentPath(
  target: string,
  env: NodeJS.ProcessEnv,
  existsSync: (p: string) => boolean = fs.existsSync
): boolean {
  if (isUnder(target, EPHEMERAL_PREFIXES)) return false;

  const onRender = String(env.RENDER || '').toLowerCase() === 'true' || env.RENDER === '1';
  if (!onRender) return true;

  // On Render, only the mounted disk survives a redeploy.
  if (existsSync(RENDER_PERSISTENT_MOUNT)) {
    return isUnder(target, [RENDER_PERSISTENT_MOUNT]);
  }
  // No disk attached at all (e.g. the free plan): nothing is persistent.
  return false;
}

/**
 * Evaluate the production posture and return every problem found.
 *
 * `fatal` issues must stop the server from accepting traffic; `warning` issues
 * are things an operator should fix but which the app can still run with.
 */
export function evaluateProductionConfig(input: ProductionConfigInput): ProductionConfigResult {
  const { env, dataDir, uploadsDir, production } = input;
  const existsSync = input.existsSync || fs.existsSync;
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
    } else if (jwtSecret.length < 32) {
      issues.push({
        code: 'JWT_SECRET_WEAK',
        severity: 'warning',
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
    } else if (clientUrl.split(',').map((s) => s.trim()).includes('*')) {
      issues.push({
        code: 'CLIENT_URL_WILDCARD',
        severity: 'fatal',
        envVar: 'CLIENT_URL',
        message:
          'CLIENT_URL contains a wildcard "*" in production. Wildcard CORS is not allowed in production. List explicit origins instead.',
      });
    }
  }

  // --- Persistent storage --------------------------------------------------
  if (production) {
    if (!isPersistentPath(dataDir, env, existsSync)) {
      issues.push({
        code: 'DATA_DIR_NOT_PERSISTENT',
        severity: 'fatal',
        envVar: 'DATA_DIR',
        message:
          `The data directory "${dataDir}" is not on a persistent volume. Every record would be lost on the next ` +
          `redeploy or host change. Attach a persistent disk and point DATA_DIR at it (on Render: ${RENDER_PERSISTENT_MOUNT}/data).`,
      });
    }
    if (!isPersistentPath(uploadsDir, env, existsSync)) {
      issues.push({
        code: 'UPLOADS_DIR_NOT_PERSISTENT',
        severity: 'fatal',
        envVar: 'UPLOADS_DIR',
        message:
          `The uploads directory "${uploadsDir}" is not on a persistent volume. Uploaded documents would be lost on the ` +
          `next redeploy or host change. Attach a persistent disk and point UPLOADS_DIR at it (on Render: ${RENDER_PERSISTENT_MOUNT}/uploads).`,
      });
    }
  }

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
 * `allowInsecure` (from `ALLOW_INSECURE_PRODUCTION_START=1`) is an explicit,
 * auditable escape hatch for an operator who deliberately accepts the risk;
 * it never silences the warnings and never applies to a missing JWT secret.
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
    const overridable = result.fatal.every((i) => i.code !== 'JWT_SECRET_MISSING');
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
