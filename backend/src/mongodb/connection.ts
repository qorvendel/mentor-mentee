/**
 * ============================================================================
 * MONGODB CONNECTION CONFIGURATION (OPTIONAL CONNECTIVITY — LOCAL STORE STAYS
 * AUTHORITATIVE)
 * ============================================================================
 *
 * The application still persists records through `src/config/database.ts` and
 * the local JSON/file store. This module is the single MongoDB connection
 * configuration. Startup imports only this file (not `src/mongodb/index.ts`, so
 * no Mongoose models are registered) and calls `connectMongoIfConfigured()`.
 *
 * If no MongoDB URI is configured, no socket is opened and the local store is
 * the only persistence layer. If a URI is configured, a connection is attempted
 * in the background: success or failure is logged but never changes which store
 * serves API requests. `GET /api/health/mongodb` reports the verified state.
 *
 * Supported environment variables (see `.env.example`):
 *   MONGODB_URI                  Full primary URI. Works for Atlas or local.
 *   MONGODB_ATLAS_URI            Atlas URI, preferred in production when
 *                                MONGODB_URI is absent.
 *   MONGODB_LOCAL_URI            Local URI, preferred in development when both
 *                                Atlas and local are configured.
 *   MONGODB_DB_NAME              Database name (default: ksrce_mentor_mentee).
 *   MONGODB_SERVER_SELECTION_TIMEOUT_MS  Server selection timeout (default 10000).
 *   MONGODB_MAX_POOL_SIZE        Connection pool size (default 10).
 *   MONGODB_HEALTH_PING_TIMEOUT_MS      Health ping timeout (default 3000).
 *
 * Credentials must live only in the environment/secret manager. This module
 * never embeds a username, password or Atlas cluster host in source code, and
 * every log line uses a redacted URI.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose, { type ClientSession, type Connection } from 'mongoose';
import dotenv from 'dotenv';

dotenv.config();

export interface MongoConnectionConfig {
  /** Full MongoDB connection string, already resolved from environment. */
  uri: string;
  /** Redacted copy that is safe to log. */
  redactedUri: string;
  databaseName: string;
  /** Where the URI came from, for diagnostics only. */
  source: 'MONGODB_URI' | 'MONGODB_ATLAS_URI' | 'MONGODB_LOCAL_URI' | 'default-local';
}

export interface MongoStartupResult {
  configured: boolean;
  connected: boolean;
  status: 'not_configured' | 'connected' | 'failed';
  source?: string;
  redactedUri?: string;
  database?: string;
  error?: string;
}

export interface MongoHealthResult {
  configured: boolean;
  connected: boolean;
  status: 'not_configured' | 'connected' | 'connecting' | 'disconnected' | 'error';
  healthy: boolean;
  readyState: number;
  database: string;
  source: string;
  /** Redacted URI; safe for logs and health responses. */
  uri: string;
  message: string;
  error?: string;
}

const DEFAULT_DATABASE_NAME = 'ksrce_mentor_mentee';
const DEFAULT_LOCAL_URI = 'mongodb://127.0.0.1:27017';
const DEFAULT_SERVER_SELECTION_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_POOL_SIZE = 10;
const DEFAULT_HEALTH_PING_TIMEOUT_MS = 3_000;

const LOCAL_MONGO_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

let pendingConnection: Promise<Connection> | null = null;
let listenersAttached = false;

/**
 * Carries the active MongoDB session through controller/service call stacks.
 * Only the opt-in hybrid write operations read it; health checks and startup never
 * open a session.
 */
const mongoSessionContext = new AsyncLocalStorage<ClientSession>();

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : undefined;
}

function positiveInt(name: string, fallback: number): number {
  const value = Number.parseInt(process.env[name] || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Never log a URI containing Atlas credentials. */
export function redactMongoUri(uri: string): string {
  try {
    const parsed = new URL(uri);
    if (parsed.username || parsed.password) {
      parsed.username = '***';
      parsed.password = '***';
    }
    return parsed.toString();
  } catch {
    return '<invalid MongoDB URI>';
  }
}

/**
 * True only when an operator explicitly configured a MongoDB target. This keeps
 * the default application from connecting to an accidental localhost `mongod`.
 */
export function isMongoConfigured(): boolean {
  return Boolean(
    env('MONGODB_URI') || env('MONGODB_ATLAS_URI') || env('MONGODB_LOCAL_URI')
  );
}

function isTruthyEnv(name: string): boolean {
  const value = env(name)?.toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

function csvEnv(name: string): string[] {
  const value = env(name);
  if (!value) return [];
  return value
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeHostToken(host: string): string {
  return host.trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
}

export function extractMongoHosts(uri: string): string[] {
  try {
    const parsed = new URL(uri);
    if (parsed.hostname) return [normalizeHostToken(parsed.hostname)];
  } catch {
    // mongodb+srv:// and some mongodb:// forms can be parsed below.
  }

  const withoutScheme = uri.replace(/^[a-z0-9+]+:\/\//i, '');
  const authority = withoutScheme.split('/')[0]?.split('?')[0] ?? '';
  const withoutAuth = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
  if (!withoutAuth) return [];

  return withoutAuth
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      // IPv6 in brackets: [::1]:27017
      if (part.startsWith('[')) {
        const end = part.indexOf(']');
        return normalizeHostToken(end >= 0 ? part.slice(0, end + 1) : part);
      }
      const [host = ''] = part.split(':');
      return normalizeHostToken(host);
    })
    .filter(Boolean);
}

export function isLocalMongoUri(uri: string): boolean {
  const hosts = extractMongoHosts(uri);
  return hosts.length > 0 && hosts.every((host) => LOCAL_MONGO_HOSTS.has(host));
}

export interface MongoTargetSafetyResult {
  ok: boolean;
  configured: boolean;
  stagingMode: boolean;
  persistenceEnabled: boolean;
  source: MongoConnectionConfig['source'];
  redactedUri: string;
  databaseName: string;
  hosts: string[];
  reasons: string[];
}

export function getMongoTargetSafety(
  config: MongoConnectionConfig = resolveMongoConfig(),
  configured = isMongoConfigured()
): MongoTargetSafetyResult {
  const reasons: string[] = [];
  const hosts = extractMongoHosts(config.uri);
  const localTarget = isLocalMongoUri(config.uri);
  const stagingMode = isTruthyEnv('MONGODB_STAGING_MODE');
  const persistenceEnabled = isMongoPersistenceEnabled();
  const allowedHosts = csvEnv('MONGODB_ALLOWED_HOSTS');
  const allowedDbNames = csvEnv('MONGODB_ALLOWED_DB_NAMES');
  const allowRemoteInProduction = isTruthyEnv('MONGODB_ALLOW_REMOTE_IN_PRODUCTION');
  const nodeEnv = (process.env.NODE_ENV || '').toLowerCase();

  if (!configured) {
    return {
      ok: true,
      configured: false,
      stagingMode,
      persistenceEnabled,
      source: config.source,
      redactedUri: config.redactedUri,
      databaseName: config.databaseName,
      hosts,
      reasons,
    };
  }

  if (persistenceEnabled && !stagingMode) {
    reasons.push(
      'MONGODB_PERSISTENCE_ENABLED requires MONGODB_STAGING_MODE=true (Phase 10 staging-only guard; persistence remains disabled by default).'
    );
  }

  if (!localTarget) {
    if (!stagingMode) {
      reasons.push(
        'Remote/non-local MongoDB targets require MONGODB_STAGING_MODE=true and explicit Phase 10 authorization.'
      );
    }
    if (allowedHosts.length === 0) {
      reasons.push(
        'Remote/non-local MongoDB targets require MONGODB_ALLOWED_HOSTS to contain the exact staging host(s).'
      );
    } else {
      const disallowed = hosts.filter((host) => !allowedHosts.includes(host));
      if (disallowed.length > 0 || hosts.length === 0) {
        reasons.push('MongoDB target host is not in MONGODB_ALLOWED_HOSTS.');
      }
    }
    if (allowedDbNames.length === 0) {
      reasons.push(
        'Remote/non-local MongoDB targets require MONGODB_ALLOWED_DB_NAMES to contain the exact staging database name.'
      );
    } else if (!allowedDbNames.includes(config.databaseName.toLowerCase())) {
      reasons.push('MongoDB database name is not in MONGODB_ALLOWED_DB_NAMES.');
    }
    if (nodeEnv === 'production' && !allowRemoteInProduction) {
      reasons.push(
        'Remote MongoDB connections are blocked when NODE_ENV=production unless MONGODB_ALLOW_REMOTE_IN_PRODUCTION=true and staging allowlists match.'
      );
    }
  } else {
    // Local targets are allowed for dev/test. Still block accidental persistence enablement without staging mode.
    if (allowedHosts.length > 0) {
      const disallowed = hosts.filter((host) => !allowedHosts.includes(host));
      if (disallowed.length > 0) {
        reasons.push('Local MongoDB target host is not in MONGODB_ALLOWED_HOSTS.');
      }
    }
    if (allowedDbNames.length > 0 && !allowedDbNames.includes(config.databaseName.toLowerCase())) {
      reasons.push('MongoDB database name is not in MONGODB_ALLOWED_DB_NAMES.');
    }
  }

  return {
    ok: reasons.length === 0,
    configured: true,
    stagingMode,
    persistenceEnabled,
    source: config.source,
    redactedUri: config.redactedUri,
    databaseName: config.databaseName,
    hosts,
    reasons,
  };
}

export function assertMongoTargetSafe(
  config: MongoConnectionConfig = resolveMongoConfig(),
  configured = isMongoConfigured()
): MongoTargetSafetyResult {
  const result = getMongoTargetSafety(config, configured);
  if (!result.ok) {
    const details = result.reasons.join(' ');
    throw new Error(
      `MongoDB target blocked by Phase 10 staging safety guard. ${details} ` +
        `Target=${result.redactedUri} db=${result.databaseName} source=${result.source}`
    );
  }
  return result;
}

/**
 * Resolve the target URI without hardcoding any credential or host.
 *
 * Precedence:
 *   1. MONGODB_URI (explicit choice, works for Atlas or local).
 *   2. Production + MONGODB_ATLAS_URI.
 *   3. MONGODB_LOCAL_URI.
 *   4. MONGODB_ATLAS_URI as the only configured target.
 *   5. Default local MongoDB socket, useful for `mongod` on the developer host.
 */
export function resolveMongoConfig(): MongoConnectionConfig {
  const explicit = env('MONGODB_URI');
  const atlas = env('MONGODB_ATLAS_URI');
  const local = env('MONGODB_LOCAL_URI');
  const isProduction = (process.env.NODE_ENV || '').toLowerCase() === 'production';

  let uri: string;
  let source: MongoConnectionConfig['source'];

  if (explicit) {
    uri = explicit;
    source = 'MONGODB_URI';
  } else if (isProduction && atlas) {
    uri = atlas;
    source = 'MONGODB_ATLAS_URI';
  } else if (local) {
    uri = local;
    source = 'MONGODB_LOCAL_URI';
  } else if (atlas) {
    uri = atlas;
    source = 'MONGODB_ATLAS_URI';
  } else {
    uri = DEFAULT_LOCAL_URI;
    source = 'default-local';
  }

  return {
    uri,
    redactedUri: redactMongoUri(uri),
    databaseName: env('MONGODB_DB_NAME') || DEFAULT_DATABASE_NAME,
    source,
  };
}

/** Attach connection lifecycle logs once, even if this module is re-imported. */
function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    console.log(`MongoDB event: connected (${resolveMongoConfig().redactedUri})`);
  });
  mongoose.connection.on('reconnected', () => {
    console.log(`MongoDB event: reconnected (${resolveMongoConfig().redactedUri})`);
  });
  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB event: disconnected; local file storage remains authoritative.');
  });
  mongoose.connection.on('error', (error: unknown) => {
    console.error(
      'MongoDB event: error:',
      error instanceof Error ? error.message : String(error)
    );
  });
}

/** Numeric view of readyState; avoids enum narrowing across async event waits. */
function connectionState(): number {
  return mongoose.connection.readyState as number;
}

export function isMongoConnected(): boolean {
  return connectionState() === 1;
}

/**
 * Open the shared Mongoose connection. Idempotent, so startup scripts and a
 * future integration can call it any number of times without duplicate sockets.
 */
export async function connectMongo(): Promise<Connection> {
  attachConnectionListeners();

  if (connectionState() === 1) return mongoose.connection;
  if (pendingConnection) return pendingConnection;

  // A previous close may still be draining; wait for it before opening again.
  if (connectionState() === 3) {
    await new Promise<void>((resolve) => {
      mongoose.connection.once('disconnected', () => resolve());
    });
    if (connectionState() === 1) return mongoose.connection;
  }

  const config = resolveMongoConfig();
  assertMongoTargetSafe(config, true);

  pendingConnection = mongoose
    .connect(config.uri, {
      dbName: config.databaseName,
      serverSelectionTimeoutMS: positiveInt(
        'MONGODB_SERVER_SELECTION_TIMEOUT_MS',
        DEFAULT_SERVER_SELECTION_TIMEOUT_MS
      ),
      maxPoolSize: positiveInt('MONGODB_MAX_POOL_SIZE', DEFAULT_MAX_POOL_SIZE),
      retryWrites: true,
    })
    .then(() => {
      console.log(
        `MongoDB connected: ${config.redactedUri} ` +
          `(database: ${config.databaseName}, source: ${config.source})`
      );
      return mongoose.connection;
    })
    .catch((error: unknown) => {
      pendingConnection = null;
      console.error(
        `MongoDB connection failed (${config.redactedUri}, source: ${config.source}):`,
        error instanceof Error ? error.message : error
      );
      throw error;
    });

  return pendingConnection;
}

/**
 * Startup helper. Missing configuration is an expected state, and a failed
 * connection is non-fatal: the local JSON/file store continues serving every
 * request. Errors are returned for logging instead of escaping to the caller.
 */
export async function connectMongoIfConfigured(): Promise<MongoStartupResult> {
  if (!isMongoConfigured()) {
    return { configured: false, connected: false, status: 'not_configured' };
  }

  const config = resolveMongoConfig();
  try {
    await connectMongo();
    return {
      configured: true,
      connected: true,
      status: 'connected',
      source: config.source,
      redactedUri: config.redactedUri,
      database: config.databaseName,
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      status: 'failed',
      source: config.source,
      redactedUri: config.redactedUri,
      database: config.databaseName,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Close cleanly, including a connection that is still being established. */
export async function disconnectMongo(): Promise<void> {
  if (pendingConnection) {
    try {
      await pendingConnection;
    } catch {
      // A failed startup connection is expected; nothing is open to close.
    }
    pendingConnection = null;
  }

  if (connectionState() === 0) return;

  if (connectionState() === 3) {
    await new Promise<void>((resolve) => {
      mongoose.connection.once('disconnected', () => resolve());
    });
  }

  if (connectionState() !== 0) {
    await mongoose.disconnect();
  }
}

async function pingMongo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB connection has no active database handle');

  const timeoutMs = positiveInt('MONGODB_HEALTH_PING_TIMEOUT_MS', DEFAULT_HEALTH_PING_TIMEOUT_MS);
  let timer: NodeJS.Timeout | undefined;

  try {
    await Promise.race([
      db.admin().ping(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`MongoDB ping timed out after ${timeoutMs}ms`)), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Active health check for `/api/health/mongodb`. It pings the server instead of
 * trusting only `readyState`, so a stale socket is reported as unhealthy.
 */
export async function getMongoHealth(): Promise<MongoHealthResult> {
  const config = resolveMongoConfig();
  const base = {
    configured: isMongoConfigured(),
    readyState: mongoose.connection.readyState,
    database: config.databaseName,
    source: config.source,
    uri: config.redactedUri,
  };

  if (!base.configured) {
    return {
      ...base,
      connected: false,
      status: 'not_configured',
      healthy: true,
      message: 'MongoDB is not configured; local file storage remains authoritative.',
    };
  }

  if (connectionState() === 2) {
    return {
      ...base,
      connected: false,
      status: 'connecting',
      healthy: false,
      message: 'MongoDB connection attempt is still in progress.',
    };
  }

  if (!isMongoConnected()) {
    return {
      ...base,
      connected: false,
      status: 'disconnected',
      healthy: false,
      message:
        'MongoDB is configured but not connected; local file storage remains authoritative.',
    };
  }

  try {
    await pingMongo();
    return {
      ...base,
      connected: true,
      status: 'connected',
      healthy: true,
      message: 'MongoDB connection verified.',
    };
  } catch (error) {
    return {
      ...base,
      connected: false,
      status: 'error',
      healthy: false,
      message: 'MongoDB is configured but did not answer a health ping.',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * True when the operator has explicitly opted into MongoDB-backed writes for
 * the opt-in hybrid models. Absent/false keeps the local JSON store
 * authoritative, so existing deployments are unchanged.
 */
export function isMongoPersistenceEnabled(): boolean {
  const value = env('MONGODB_PERSISTENCE_ENABLED')?.toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

/**
 * Strict mode lets an operator make a MongoDB write failure fail the request.
 * Default is non-fatal: local JSON is still written first and remains readable.
 */
export function isMongoPersistenceStrict(): boolean {
  const value = env('MONGODB_PERSISTENCE_STRICT')?.toLowerCase();
  return value === '1' || value === 'true' || value === 'yes' || value === 'on';
}

/** Session for the current hybrid write, if it is inside a Mongo transaction. */
export function currentMongoSession(): ClientSession | null {
  return mongoSessionContext.getStore() ?? null;
}

function mongoOptions(): { session?: ClientSession } {
  const session = currentMongoSession();
  return session ? { session } : {};
}

function isStandaloneTransactionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(message) ||
    /Transaction.*not supported/i.test(message) ||
    /does not support transactions/i.test(message)
  );
}

/**
 * Run related MongoDB writes in one transaction when the server supports it.
 * Standalone MongoDB servers and the no-connection/local-store path simply run
 * the callback without a session; local JSON writes remain unaffected either
 * way, so this never blocks an existing feature.
 */
export async function withMongoTransaction<T>(
  operation: (session: ClientSession | null) => Promise<T>
): Promise<T> {
  if (!isMongoPersistenceEnabled() || !isMongoConnected()) return operation(null);

  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    let result: T;
    try {
      result = await mongoSessionContext.run(session, () => operation(session));
      await session.commitTransaction();
      return result;
    } catch (error) {
      try {
        await session.abortTransaction();
      } catch {
        // A failed transaction may already be aborted by the driver.
      }
      if (isStandaloneTransactionError(error)) {
        console.warn('MongoDB transactions are unavailable on this server; continuing without a session.');
        return operation(null);
      }
      throw error;
    }
  } finally {
    await session.endSession();
  }
}

/** Options object passed to Mongoose writes from the opt-in hybrid models. */
export function mongoWriteOptions(): { session?: ClientSession } {
  return mongoOptions();
}

/** Non-connecting diagnostics for scripts and future health fields. */
export function getMongoDiagnostics() {
  const config = resolveMongoConfig();
  return {
    configured: isMongoConfigured(),
    connected: isMongoConnected(),
    readyState: mongoose.connection.readyState,
    database: config.databaseName,
    source: config.source,
    uri: config.redactedUri,
  };
}

export default {
  connectMongo,
  connectMongoIfConfigured,
  disconnectMongo,
  isMongoConfigured,
  isMongoConnected,
  resolveMongoConfig,
  getMongoHealth,
  getMongoDiagnostics,
  redactMongoUri,
  isMongoPersistenceEnabled,
  isMongoPersistenceStrict,
  withMongoTransaction,
  mongoWriteOptions,
};
