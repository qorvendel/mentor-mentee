import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatApiError,
  type ApiErrorType,
} from '../src/api/errorHandler.js';

// The error handler classifies by HTTP status only when the browser reports
// the connection as online. In node:test there is no real navigator, so pin it
// to "online" to mirror real browser behaviour (status-driven classification).
if (typeof globalThis.navigator === 'undefined') {
  (globalThis as any).navigator = { onLine: true };
} else {
  globalThis.navigator.onLine = true;
}

describe('Centralized API error handling (maintenance / system-status)', () => {
  it('maps HTTP 503 to SERVICE_UNAVAILABLE (maintenance / store unavailable)', () => {
    const e = formatApiError(503, 'The system is temporarily unavailable for maintenance. Please try again later.');
    assert.equal(e.type, 'SERVICE_UNAVAILABLE' as ApiErrorType);
    assert.equal(e.statusCode, 503);
    assert.equal(e.title, 'Service Temporarily Unavailable');
  });

  it('maps HTTP 502 to SERVICE_UNAVAILABLE', () => {
    const e = formatApiError(502, 'Bad Gateway');
    assert.equal(e.type, 'SERVICE_UNAVAILABLE' as ApiErrorType);
    assert.equal(e.statusCode, 502);
  });

  it('maps HTTP 504 to SERVICE_UNAVAILABLE', () => {
    const e = formatApiError(504, 'Gateway Timeout');
    assert.equal(e.type, 'SERVICE_UNAVAILABLE' as ApiErrorType);
    assert.equal(e.statusCode, 504);
  });

  it('maps HTTP 500 to SERVER_ERROR without exposing internals', () => {
    const e = formatApiError(500, 'Unexpected DB error at /data/users.json');
    assert.equal(e.type, 'SERVER_ERROR' as ApiErrorType);
    assert.equal(e.statusCode, 500);
    assert.equal(e.title, 'Something Went Wrong');
    assert.ok(!e.message.includes('/data/'), 'internal path must not be leaked');
  });

  it('maps HTTP 403 to FORBIDDEN', () => {
    const e = formatApiError(403, 'You are not authorized to perform this operation.');
    assert.equal(e.type, 'FORBIDDEN' as ApiErrorType);
    assert.equal(e.statusCode, 403);
    assert.equal(e.title, 'Access Denied');
  });

  it('maps HTTP 401 to UNAUTHORIZED', () => {
    const e = formatApiError(401, 'Session expired or invalid authentication token.');
    assert.equal(e.type, 'UNAUTHORIZED' as ApiErrorType);
    assert.equal(e.statusCode, 401);
    assert.equal(e.title, 'Authentication Failed');
  });

  it('maps HTTP 404 to NOT_FOUND', () => {
    const e = formatApiError(404, "API endpoint 'GET /api/ghost' not found.");
    assert.equal(e.type, 'NOT_FOUND' as ApiErrorType);
    assert.equal(e.statusCode, 404);
    assert.equal(e.title, 'Page Not Found');
  });

  it('maps HTTP 400 to VALIDATION_ERROR', () => {
    const e = formatApiError(400, 'Required fields missing.');
    assert.equal(e.type, 'VALIDATION_ERROR' as ApiErrorType);
    assert.equal(e.statusCode, 400);
    assert.equal(e.title, 'Invalid Request');
  });

  it('maps status 0 / network failure to NETWORK_ERROR', () => {
    const e = formatApiError(0, 'Failed to fetch');
    assert.equal(e.type, 'NETWORK_ERROR' as ApiErrorType);
    assert.equal(e.statusCode, 0);
    assert.equal(e.title, 'Unable to Connect');
  });

  it('maps a timeout (408) to TIMEOUT', () => {
    const e = formatApiError(408, 'The server took too long to respond.');
    assert.equal(e.type, 'TIMEOUT' as ApiErrorType);
    assert.equal(e.statusCode, 408);
    assert.equal(e.title, 'Request Timed Out');
  });

  it('returns a safe generic message for 503 maintenance (never leaks internals)', () => {
    const e = formatApiError(503, 'raw internal detail that must not leak');
    assert.equal(e.type, 'SERVICE_UNAVAILABLE' as ApiErrorType);
    assert.equal(e.statusCode, 503);
    assert.equal(e.message, "We're having trouble loading your data. Please try again shortly.");
    assert.ok(!e.message.includes('raw internal detail'));
  });

  it('uses a safe default message when none is provided', () => {
    const e = formatApiError(503);
    assert.equal(e.type, 'SERVICE_UNAVAILABLE' as ApiErrorType);
    assert.ok(e.message.length > 0);
    assert.ok(!e.message.toLowerCase().includes('error at'));
  });
});
