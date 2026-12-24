/**
 * MongoDB CONNECTION CONFIGURATION — offline unit checks
 * -------------------------------------------------------
 * Verifies env resolution, redacted logs, safe no-config behaviour and the
 * non-fatal failure path. No live MongoDB/Atlas account is required: the
 * failure case points at an unreachable loopback port with a short timeout.
 *
 * Run: npm run test:mongodb-connection
 */
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  connectMongoIfConfigured,
  disconnectMongo,
  getMongoHealth,
  isMongoConfigured,
  redactMongoUri,
  resolveMongoConfig,
} from '../mongodb/connection.js';

const ENV_KEYS = [
  'NODE_ENV',
  'MONGODB_URI',
  'MONGODB_ATLAS_URI',
  'MONGODB_LOCAL_URI',
  'MONGODB_DB_NAME',
  'MONGODB_SERVER_SELECTION_TIMEOUT_MS',
  'MONGODB_HEALTH_PING_TIMEOUT_MS',
  'MONGODB_MAX_POOL_SIZE',
];
const ORIGINAL = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));

const rows: Array<{ name: string; ok: boolean; detail?: string }> = [];

async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    rows.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    rows.push({ name, ok: false, detail });
    console.log(`FAIL  ${name}: ${detail}`);
  }
}

function clearMongoEnv(): void {
  for (const key of ENV_KEYS) {
    if (key === 'NODE_ENV') continue;
    delete process.env[key];
  }
}

async function main(): Promise<void> {
  console.log('================================================================');
  console.log('MONGODB CONNECTION — offline configuration checks');
  console.log('================================================================\n');

  await check('Connection module alone registers no Mongoose models', () => {
    assert.deepEqual(mongoose.modelNames(), []);
  });

  await check('No URI configured: startup is a no-op and health stays healthy', async () => {
    clearMongoEnv();
    process.env.NODE_ENV = 'development';

    assert.equal(isMongoConfigured(), false);
    const startup = await connectMongoIfConfigured();
    assert.deepEqual(startup, { configured: false, connected: false, status: 'not_configured' });
    assert.equal(mongoose.connection.readyState, 0);

    const health = await getMongoHealth();
    assert.equal(health.configured, false);
    assert.equal(health.healthy, true);
    assert.equal(health.status, 'not_configured');
    assert.match(health.message, /local file storage remains authoritative/i);
  });

  await check('Development prefers the configured local URI', () => {
    clearMongoEnv();
    process.env.NODE_ENV = 'development';
    process.env.MONGODB_LOCAL_URI = 'mongodb://127.0.0.1:27017';
    process.env.MONGODB_ATLAS_URI = 'mongodb+srv://atlas.example/cluster';

    const config = resolveMongoConfig();
    assert.equal(config.source, 'MONGODB_LOCAL_URI');
    assert.equal(config.uri, 'mongodb://127.0.0.1:27017');
    assert.equal(config.databaseName, 'ksrce_mentor_mentee');
  });

  await check('Production prefers the configured Atlas URI', () => {
    clearMongoEnv();
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_LOCAL_URI = 'mongodb://127.0.0.1:27017';
    process.env.MONGODB_ATLAS_URI = 'mongodb+srv://atlas.example/cluster';
    process.env.MONGODB_DB_NAME = 'mentor_prod';

    const config = resolveMongoConfig();
    assert.equal(config.source, 'MONGODB_ATLAS_URI');
    assert.equal(config.uri, 'mongodb+srv://atlas.example/cluster');
    assert.equal(config.databaseName, 'mentor_prod');
  });

  await check('Explicit MONGODB_URI wins for either Atlas or local', () => {
    clearMongoEnv();
    process.env.NODE_ENV = 'production';
    process.env.MONGODB_LOCAL_URI = 'mongodb://127.0.0.1:27017';
    process.env.MONGODB_ATLAS_URI = 'mongodb+srv://atlas.example/cluster';
    process.env.MONGODB_URI = 'mongodb://mongo.internal:27017/explicit';

    const config = resolveMongoConfig();
    assert.equal(config.source, 'MONGODB_URI');
    assert.equal(config.uri, 'mongodb://mongo.internal:27017/explicit');
  });

  await check('Credentials are redacted from every reported URI', () => {
    const redacted = redactMongoUri(
      'mongodb+srv://mentor_user:super-secret@cluster.example/ksrce?retryWrites=true'
    );
    assert.ok(redacted.includes('***'));
    assert.ok(!redacted.includes('super-secret'));
    assert.ok(!redacted.includes('mentor_user'));
    assert.ok(redacted.includes('cluster.example'));

    const configSource = resolveMongoConfig();
    assert.equal(configSource.redactedUri, redactMongoUri(configSource.uri));
  });

  await check('Unreachable MongoDB is reported but never blocks startup', async () => {
    clearMongoEnv();
    process.env.NODE_ENV = 'development';
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/ksrce_connection_test';
    process.env.MONGODB_SERVER_SELECTION_TIMEOUT_MS = '250';
    process.env.MONGODB_HEALTH_PING_TIMEOUT_MS = '250';

    assert.equal(isMongoConfigured(), true);
    const startup = await connectMongoIfConfigured();
    assert.equal(startup.configured, true);
    assert.equal(startup.connected, false);
    assert.equal(startup.status, 'failed');
    assert.ok(startup.error && startup.error.length > 0);
    assert.ok(startup.redactedUri?.includes('127.0.0.1:1'));

    const health = await getMongoHealth();
    assert.equal(health.configured, true);
    assert.equal(health.healthy, false);
    assert.notEqual(health.status, 'connected');
    assert.match(health.message, /local file storage remains authoritative|did not answer/i);

    await disconnectMongo();
    assert.equal(mongoose.connection.readyState, 0);
  });

  await check('Disconnect is idempotent with no configured connection', async () => {
    clearMongoEnv();
    await disconnectMongo();
    await disconnectMongo();
    assert.equal(mongoose.connection.readyState, 0);
  });

  const failed = rows.filter((row) => !row.ok);
  console.log(`\n${rows.length - failed.length}/${rows.length} checks passed.`);
  if (failed.length) {
    console.error(`FAILED: ${failed.map((row) => row.name).join('; ')}`);
    process.exitCode = 1;
  } else {
    console.log('No live MongoDB server was contacted; failure handling used port 1.');
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const [key, value] of ORIGINAL) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
