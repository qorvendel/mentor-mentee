/**
 * MONGODB HEALTH ENDPOINT — real server regression suite
 * -------------------------------------------------------
 * Boots the real Express entrypoint against an isolated local JSON store with
 * no MongoDB URI configured. It proves the new health endpoint is reachable,
 * reports the optional connection state without leaking credentials, and leaves
 * the existing health and authentication contracts unchanged.
 *
 * Run: npm run test:mongodb-health
 */
import { useTemporaryLocalStore } from './helpers/local-test-store.js';

const store = useTemporaryLocalStore('mongodb-health-runtime');
process.env.TMPDIR = store.dataDir;
process.env.TMP = store.dataDir;
process.env.TEMP = store.dataDir;

const PORT = 5181;
process.env.PORT = String(PORT);
process.env.NODE_ENV = 'development';
process.env.RENDER = '';
process.env.JWT_SECRET = 'mongodb-health-runtime-secret-not-for-production';
process.env.ADMIN_USERNAME = 'mongo.health.admin';
process.env.ADMIN_EMAIL = 'mongo.health.admin@ksrce.test';
process.env.ADMIN_PASSWORD = 'MongoHealthAdmin@123';
process.env.ADMIN_DEPT = 'Administration';
for (const key of [
  'MONGODB_URI',
  'MONGODB_ATLAS_URI',
  'MONGODB_LOCAL_URI',
  'MONGODB_DB_NAME',
]) {
  delete process.env[key];
}

const BASE = `http://127.0.0.1:${PORT}`;

type Status = 'PASS' | 'FAIL';
const rows: Array<{ requirement: string; status: Status; evidence: string }> = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function check(requirement: string, fn: () => Promise<string> | string): Promise<void> {
  try {
    const evidence = await fn();
    rows.push({ requirement, status: 'PASS', evidence });
    console.log(`  [PASS] ${requirement}\n         ${evidence}`);
  } catch (err: any) {
    const evidence = err?.message || String(err);
    rows.push({ requirement, status: 'FAIL', evidence });
    console.log(`  [FAIL] ${requirement}\n         ${evidence}`);
  }
}

async function http(method: string, urlPath: string, token?: string, body?: any) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as any };
}

async function waitForHealth(path = '/api/health'): Promise<void> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${BASE}${path}`);
      if (res.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`server never became healthy on ${path}`);
}

async function main(): Promise<void> {
  console.log(`\n### Isolated local store: ${store.dataDir}`);
  await import('../index.js');
  await waitForHealth();
  console.log(`### Real server listening on ${BASE}\n`);

  await check('Existing /api/health contract is unchanged', async () => {
    const res = await http('GET', '/api/health');
    assert(res.status === 200, `health -> ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body?.status === 'ok', `expected status=ok, got ${res.body?.status}`);
    assert(
      typeof res.body?.database === 'string',
      'health response no longer reports the local database store'
    );
    assert(res.body?.storage?.healthy === true, 'storage health flag missing');
    return '200 with status=ok, database and storage.healthy intact';
  });

  await check('MongoDB health endpoint reports the unconfigured state', async () => {
    const res = await http('GET', '/api/health/mongodb');
    assert(res.status === 200, `mongo health -> ${res.status}: ${JSON.stringify(res.body)}`);
    assert(res.body?.configured === false, 'MongoDB should be unconfigured in this suite');
    assert(res.body?.connected === false, 'unconfigured MongoDB must not be connected');
    assert(res.body?.status === 'not_configured', `unexpected status ${res.body?.status}`);
    assert(res.body?.healthy === true, 'unconfigured optional connection should be healthy');
    assert(
      /local file storage remains authoritative/i.test(res.body?.message || ''),
      'message must state that local storage remains authoritative'
    );
    return '200, status=not_configured, healthy=true, no connection opened';
  });

  await check('Mongo health response never exposes credentials', async () => {
    const res = await http('GET', '/api/health/mongodb');
    const serialized = JSON.stringify(res.body);
    assert(!/password|secret|passwd/i.test(serialized), `sensitive key in response: ${serialized}`);
    assert(typeof res.body?.uri === 'string', 'redacted uri field missing');
    assert(!res.body.uri.includes('@') || res.body.uri.includes('***'), 'uri was not redacted');
    return `uri=${res.body.uri}`;
  });

  await check('Existing admin authentication still works', async () => {
    const login = await http('POST', '/api/auth/login', undefined, {
      username: process.env.ADMIN_USERNAME,
      password: process.env.ADMIN_PASSWORD,
    });
    assert(login.status === 200, `login -> ${login.status}: ${JSON.stringify(login.body)}`);
    const token = login.body?.data?.token || login.body?.token;
    assert(token, 'login returned no token');

    const me = await http('GET', '/api/auth/me', token);
    assert(me.status === 200, `auth/me -> ${me.status}`);
    return 'login 200 and authenticated /api/auth/me 200';
  });

  const passed = rows.filter((row) => row.status === 'PASS').length;
  const failed = rows.length - passed;
  console.log(`\n================================================================`);
  console.log(`MONGODB HEALTH RUNTIME: ${passed} passed, ${failed} failed`);
  console.log(`================================================================\n`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await store.teardown();
    process.exit(process.exitCode ?? 0);
  });
