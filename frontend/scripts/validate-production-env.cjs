/**
 * Production frontend build guard.
 *
 * `VITE_API_URL` is compiled into the bundle. When it is missing the client
 * silently falls back to a same-origin `/api` prefix, which is correct for the
 * Vite dev proxy but wrong for the separate static site on Render: every API
 * call would go to the frontend domain and fail. Fail the production build
 * instead of shipping a broken bundle.
 *
 * Variable names only are printed; values are never echoed.
 */
const raw = String(process.env.VITE_API_URL || '').trim();

function fail(message) {
  console.error(`[frontend-build] ${message}`);
  process.exit(1);
}

if (!raw) {
  fail('VITE_API_URL must be set for a production build (backend API origin or host).');
}

const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
let parsed;
try {
  parsed = new URL(candidate);
} catch {
  fail('VITE_API_URL is not a valid origin or hostname.');
}

if (parsed.username || parsed.password) {
  fail('VITE_API_URL must not contain embedded credentials.');
}
if (parsed.pathname !== '/' && parsed.pathname !== '') {
  fail('VITE_API_URL must be an origin only, without a path suffix.');
}
if (parsed.search || parsed.hash) {
  fail('VITE_API_URL must be an origin only, without query or fragment.');
}
if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) {
  fail('VITE_API_URL must use HTTPS in production.');
}

console.log('[frontend-build] VITE_API_URL is configured and valid.');
