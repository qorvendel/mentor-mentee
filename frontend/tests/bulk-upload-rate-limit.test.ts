import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ApiError,
  formatApiError,
  formatRetryAfter,
  parseRetryAfter,
} from '../src/api/errorHandler.ts';

describe('HTTP 429 Retry-After parsing and safe error formatting', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
  });
  it('parses delta-seconds Retry-After headers', () => {
    assert.equal(parseRetryAfter('45'), 45);
    assert.equal(parseRetryAfter(' 120 '), 120);
    assert.equal(parseRetryAfter('0'), undefined);
    assert.equal(parseRetryAfter('-5'), undefined);
    assert.equal(parseRetryAfter(null), undefined);
  });

  it('formats retry countdown durations cleanly', () => {
    assert.equal(formatRetryAfter(1), '1 second');
    assert.equal(formatRetryAfter(45), '45 seconds');
    assert.equal(formatRetryAfter(60), '1 minute');
    assert.equal(formatRetryAfter(125), '2 minutes 5 seconds');
  });

  it('surfaces safe server 429 messages with retry countdown', () => {
    const err = new ApiError(
      429,
      'Too many bulk upload requests. Please try again later.',
      '/admin/bulk-upload/faculty/validate',
      undefined,
      undefined,
      120
    );
    assert.equal(err.statusCode, 429);
    assert.equal(err.type, 'TOO_MANY_REQUESTS');
    assert.equal(err.retryAfterSeconds, 120);
    assert.equal(
      err.message,
      'Too many bulk upload requests. Please try again later. Retry in 2 minutes.'
    );
  });

  it('filters internal stack traces or paths from 429 messages', () => {
    const formatted = formatApiError(
      429,
      'Error at foo (/app/src/server.ts:42:10)',
      '/admin/bulk-upload/faculty/validate',
      30
    );
    assert.equal(
      formatted.message,
      'Too many requests sent. Please wait a moment before trying again. Retry in 30 seconds.'
    );
  });

  it('protects AdminBulkUpload validate, mapping, and import handlers with ref guards', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/admin/AdminBulkUpload.tsx'),
      'utf8'
    );
    assert.match(src, /validatingRef\.current/);
    assert.match(src, /mappingRef\.current/);
    assert.match(src, /importingRef\.current/);
    assert.match(src, /retryCountdown/);
  });
});
