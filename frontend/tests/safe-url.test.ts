import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isExactPdfMime,
  isSafePreviewMime,
  isSafePreviewRasterImageMime,
  normalizeMimeType,
  safeHref,
  safeSameOriginActionHref,
} from '../src/utils/safeUrl.ts';

describe('safeUrl security helpers', () => {
  it('safeHref allows http, https, and strict single-slash relative paths', () => {
    assert.equal(safeHref('https://ksrce.ac.in/'), 'https://ksrce.ac.in/');
    assert.equal(safeHref('http://localhost:5050/api/documents/1/file'), 'http://localhost:5050/api/documents/1/file');
    assert.equal(safeHref('/api/documents/abc/file'), '/api/documents/abc/file');
  });

  it('safeHref rejects dangerous schemes, protocol-relative, and backslash paths', () => {
    assert.equal(safeHref('javascript:alert(1)'), undefined);
    assert.equal(safeHref('JAVASCRIPT:alert(1)'), undefined);
    assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), undefined);
    assert.equal(safeHref('vbscript:msgbox(1)'), undefined);
    assert.equal(safeHref('//evil.example/phish'), undefined);
    assert.equal(safeHref('/\\evil.example/phish'), undefined);
    assert.equal(safeHref('https://ok.example/\u0000evil'), undefined);
    assert.equal(safeHref(''), undefined);
    assert.equal(safeHref(null), undefined);
  });

  it('safeSameOriginActionHref blocks backslash and protocol-relative bypasses', () => {
    assert.equal(safeSameOriginActionHref('/admin'), '/admin');
    assert.equal(safeSameOriginActionHref('/student?tab=documents'), '/student?tab=documents');
    assert.equal(safeSameOriginActionHref('/\\evil.example'), null);
    assert.equal(safeSameOriginActionHref('//evil.example'), null);
    assert.equal(safeSameOriginActionHref('https://evil.example/x'), null);
    assert.equal(safeSameOriginActionHref('javascript:alert(1)'), null);
    assert.equal(safeSameOriginActionHref('/bad path'), null);
  });

  it('MIME helpers enforce exact normalized types and exclude SVG/HTML spoofing', () => {
    assert.equal(normalizeMimeType('Application/PDF; charset=binary'), 'application/pdf');
    assert.equal(isExactPdfMime('application/pdf; charset=utf-8'), true);
    assert.equal(isExactPdfMime('text/html; x=pdf'), false);
    assert.equal(isSafePreviewRasterImageMime('image/png'), true);
    assert.equal(isSafePreviewRasterImageMime('image/jpeg'), true);
    assert.equal(isSafePreviewRasterImageMime('image/svg+xml'), false);
    assert.equal(isSafePreviewMime('image/svg+xml'), false);
    assert.equal(isSafePreviewMime('text/html; filename=a.pdf'), false);
    assert.equal(isSafePreviewMime('application/pdf'), true);
  });
});
