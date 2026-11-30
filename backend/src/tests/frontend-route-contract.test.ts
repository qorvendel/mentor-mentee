import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

/**
 * FRONTEND <-> BACKEND ROUTE CONTRACT
 * ============================================================================
 * Every request the browser makes goes through one helper in
 * `frontend/src/api/client.ts`:
 *
 *     request('/some/path', { method: 'POST', body: ... })
 *
 * The verb and the path are matched by Express against the routers that
 * `backend/src/index.ts` mounts. If the two disagree on EITHER the path or
 * the verb, Express answers "API endpoint ... not found" (HTTP 404) and the
 * screen silently keeps its old data — which is exactly how the admin
 * identity-correction review broke: the client sent `PATCH` while the route
 * was registered as `PUT`.
 *
 * This test is a STATIC contract check: it parses the mounted routers and the
 * client, and asserts that every client call resolves to a real route with
 * the same verb. It needs no server and no data.
 * ============================================================================
 */

const HERE = __dirname;
const BACKEND_SRC = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(BACKEND_SRC, '..', '..');
const CLIENT_FILE = path.join(REPO_ROOT, 'frontend', 'src', 'api', 'client.ts');
const INDEX_FILE = path.join(BACKEND_SRC, 'index.ts');

interface Route {
  method: string;
  path: string;
  file: string;
  line: number;
}

/* ------------------------------------------------------------------ helpers */

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

function lineOf(src: string, index: number): number {
  return src.slice(0, index).split(/\r?\n/).length;
}

/** Collect every `*.routes.ts` file under backend/src/modules. */
function routeFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) routeFiles(full, out);
    else if (entry.name.endsWith('.routes.ts')) out.push(full);
  }
  return out;
}

/**
 * Parse one router file.
 *
 * Returns the routes it declares plus the routers it mounts inside itself
 * (`router.use('/bulk', bulkAssignmentRoutes)`), so a nested mount keeps its
 * full path.
 */
function parseRouter(
  file: string,
  prefix: string,
  visited: Set<string>
): Route[] {
  const src = read(file);
  const routes: Route[] = [];

  // `import xRoutes from './modules/.../x.routes.js'`
  const imports = new Map<string, string>();
  const importRe = /import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(src))) {
    if (/\.routes(\.js)?$/.test(m[2])) imports.set(m[1], m[2]);
  }

  const resolveImport = (rel: string): string | null => {
    const base = path.resolve(path.dirname(file), rel.replace(/\.js$/, ''));
    for (const candidate of [base + '.ts', base + '.tsx']) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  };

  // `router.get('/x', ...)` — the path literal may sit on the next line.
  const routeRe = /router\.(get|post|put|patch|delete)\(\s*['"]([^'"]*)['"]/g;
  while ((m = routeRe.exec(src))) {
    routes.push({
      method: m[1].toUpperCase(),
      path: (prefix + m[2]).replace(/\/{2,}/g, '/'),
      file: path.relative(REPO_ROOT, file),
      line: lineOf(src, m.index),
    });
  }

  // `router.use('/sub', subRoutes)` — a nested mount.
  const useRe = /router\.use\(\s*['"]([^'"]*)['"]\s*,\s*([A-Za-z0-9_]+)\s*\)/g;
  while ((m = useRe.exec(src))) {
    const rel = imports.get(m[2]);
    if (!rel) continue;
    const child = resolveImport(rel);
    if (!child || visited.has(child)) continue;
    visited.add(child);
    routes.push(...parseRouter(child, prefix + m[1], visited));
  }

  return routes;
}

/** Every route the server actually exposes. */
function backendRoutes(): Route[] {
  const indexSrc = read(INDEX_FILE);
  const routes: Route[] = [];

  // `import xRoutes from './modules/.../x.routes.js'`
  const imports = new Map<string, string>();
  const importRe = /import\s+([A-Za-z0-9_]+)\s+from\s+['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(indexSrc))) {
    if (/\.routes(\.js)?$/.test(m[2])) imports.set(m[1], m[2]);
  }

  // `app.use('/api/xyz', xyzRoutes)`
  const mounts: Array<{ mount: string; varName: string }> = [];
  const mountRe = /app\.use\(\s*['"]([^'"]+)['"]\s*,\s*([A-Za-z0-9_]+)\s*\)/g;
  while ((m = mountRe.exec(indexSrc))) mounts.push({ mount: m[1], varName: m[2] });

  for (const [varName, rel] of imports) {
    const base = path.resolve(BACKEND_SRC, rel.replace(/\.js$/, ''));
    const file = fs.existsSync(base + '.ts') ? base + '.ts' : null;
    if (!file) continue;
    for (const mount of mounts.filter((x) => x.varName === varName)) {
      routes.push(...parseRouter(file, mount.mount, new Set([file])));
    }
  }

  return routes;
}

interface ClientCall {
  method: string;
  path: string;
  line: number;
}

/** Every `request('/path', { method: 'VERB' })` call in the API client. */
function clientCalls(): ClientCall[] {
  const src = read(CLIENT_FILE);
  const calls: ClientCall[] = [];
  const callRe = /\brequest(?:<[^>]*>)?\(/g;
  let m: RegExpExecArray | null;

  while ((m = callRe.exec(src))) {
    const open = m.index + m[0].length - 1;

    // Walk to the matching close paren, skipping quoted and template text.
    let depth = 1;
    let i = open + 1;
    let quote: string | null = null;
    while (i < src.length && depth > 0) {
      const c = src[i];
      if (quote) {
        if (c === '\\') i += 2;
        else if (c === quote) quote = null;
        else if (quote === '`' && c === '$' && src[i + 1] === '{') {
          let d = 1;
          i += 2;
          while (i < src.length && d > 0) {
            if (src[i] === '{') d++;
            else if (src[i] === '}') d--;
            i++;
          }
          continue;
        }
        i++;
        continue;
      }
      if (c === "'" || c === '"' || c === '`') {
        quote = c;
        i++;
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      i++;
    }
    const args = src.slice(open + 1, i - 1);

    const pathMatch = /^\s*[`'"](\/[^`'"]*)[`'"]/.exec(args);
    if (!pathMatch) continue;

    const verb = /method:\s*['"](GET|POST|PUT|PATCH|DELETE)['"]/i.exec(args);
    calls.push({
      method: verb ? verb[1].toUpperCase() : 'GET',
      path: pathMatch[1],
      line: lineOf(src, m.index),
    });
  }

  return calls;
}

/**
 * Compare one client path with one route path, segment by segment.
 *
 * - `/api` is the server mount point and is not part of a client path.
 * - A `:param` route segment matches any single client segment.
 * - A client segment built from a template (`${id}`) matches any single
 *   route segment.
 */
function pathMatches(clientPath: string, routePath: string): boolean {
  const strip = (p: string) =>
    p
      .split('?')[0]
      .replace(/^\/api/, '')
      .replace(/\/+$/, '')
      .split('/')
      .filter(Boolean);

  const c = strip(clientPath);
  const r = strip(routePath);
  if (c.length !== r.length) return false;

  return c.every((seg, idx) => {
    const routeSeg = r[idx];
    if (routeSeg.startsWith(':')) return seg.length > 0;
    if (seg.includes('${')) return true;
    return seg === routeSeg;
  });
}

/* -------------------------------------------------------------------- tests */

describe('Frontend / backend route contract', () => {
  const routes = backendRoutes();
  const calls = clientCalls();

  it('parses a non-empty set of backend routes', () => {
    assert.ok(routes.length > 100, `expected many backend routes, found ${routes.length}`);
  });

  it('parses a non-empty set of client calls', () => {
    assert.ok(calls.length > 100, `expected many client calls, found ${calls.length}`);
  });

  it('every client call resolves to a backend route with the SAME verb', () => {
    const broken: string[] = [];

    for (const call of calls) {
      const pathHit = routes.filter((r) => pathMatches(call.path, r.path));
      if (pathHit.length === 0) {
        broken.push(
          `client.ts:${call.line} ${call.method} ${call.path} -> no backend route matches this path`
        );
        continue;
      }
      if (!pathHit.some((r) => r.method === call.method)) {
        const verbs = [...new Set(pathHit.map((r) => r.method))].join('/');
        broken.push(
          `client.ts:${call.line} ${call.method} ${call.path} -> backend only answers ${verbs} ` +
            `(routes: ${pathHit.map((r) => `${r.method} ${r.path} (${r.file}:${r.line})`).join(', ')})`
        );
      }
    }

    assert.deepStrictEqual(
      broken,
      [],
      `\n${broken.length} client call(s) do not match a backend route:\n` +
        broken.map((b) => '  - ' + b).join('\n')
    );
  });

  it('the admin identity-correction review uses the verb the server registers', () => {
    // Regression: the client used to send PATCH while the route is a PUT, so
    // every approval/rejection answered "API endpoint not found".
    const route = routes.find(
      (r) => r.path.endsWith('/identity-edit-requests/:id/review') && r.method === 'PUT'
    );
    assert.ok(route, 'backend must expose PUT /api/admin/identity-edit-requests/:id/review');

    const call = calls.find((c) => c.path.includes('/identity-edit-requests/') && c.path.includes('/review'));
    assert.ok(call, 'the client must call the identity-edit-request review');
    assert.strictEqual(call!.method, 'PUT', 'the client must use PUT for the review');
  });

  it('student monthly attendance uses the registered /monthly-attendance route', () => {
    // Regression: the client called /students/:id/attendance/monthly, which no
    // Express route serves, so the Academics attendance card always got 404.
    const route = routes.find(
      (r) => r.path.endsWith('/students/:id/monthly-attendance') && r.method === 'GET'
    );
    assert.ok(route, 'backend must expose GET /api/students/:id/monthly-attendance');

    const call = calls.find((c) => c.path.includes('/monthly-attendance'));
    assert.ok(call, 'the client must call the registered monthly-attendance route');
    assert.strictEqual(call!.method, 'GET');
    assert.ok(
      !calls.some((c) => c.path.endsWith('/attendance/monthly')),
      'the legacy /attendance/monthly path must not return'
    );
  });

  it('HOD class attendance records use the registered /records route', () => {
    // Regression: the client called /hod/class-management/attendance?... while
    // the server registers /hod/class-management/attendance/records?....
    const route = routes.find(
      (r) => r.path.endsWith('/hod/class-management/attendance/records') && r.method === 'GET'
    );
    assert.ok(route, 'backend must expose GET /api/hod/class-management/attendance/records');

    const call = calls.find((c) => c.path.startsWith('/hod/class-management/attendance/records?'));
    assert.ok(call, 'the client must call the registered attendance records route');
    assert.strictEqual(call!.method, 'GET');
    assert.ok(
      !calls.some((c) => c.path.startsWith('/hod/class-management/attendance?')),
      'the legacy unqualified attendance path must not return'
    );
  });

  it('no client call uses a verb the server never registers for that path', () => {
    // A weaker but broader guard: no PATCH may target a path that only exists
    // as GET/PUT/POST/DELETE, and vice versa.
    const mismatches: string[] = [];
    for (const call of calls) {
      const pathHit = routes.filter((r) => pathMatches(call.path, r.path));
      if (!pathHit.length) continue;
      if (pathHit.some((r) => r.method === call.method)) continue;
      mismatches.push(`${call.method} ${call.path} vs ${pathHit.map((r) => r.method).join('/')}`);
    }
    assert.deepStrictEqual(mismatches, []);
  });
});
