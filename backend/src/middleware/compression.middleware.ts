/**
 * Lightweight HTTP gzip compression middleware using Node's built-in `zlib`.
 *
 * Scope & safety guarantees:
 * - Zero external dependencies.
 * - Compresses only safe, compressible payloads (`application/json`, `text/*`,
 *   `application/javascript`, `image/svg+xml`) >= 1024 bytes when the client
 *   explicitly advertises `gzip` with non-zero quality in `Accept-Encoding`.
 * - Skips `/api/auth` routes (BREACH protection), `HEAD` requests, responses
 *   with `Cache-Control: no-transform`, already-encoded responses, and binary
 *   or streaming downloads (PDF, XLSX, ZIP, images).
 * - Always runs asynchronously on libuv's threadpool and preserves byte-for-byte
 *   identical decoded response bodies.
 */
import type { Request, Response, NextFunction } from 'express';
import zlib from 'node:zlib';

export const MIN_COMPRESS_BYTES = 1024;
const GZIP_LEVEL = 4;

const COMPRESSIBLE_TYPE_RE =
  /^(application\/(json|javascript|xml|problem\+json)|text\/(plain|csv|html|css|javascript)|image\/svg\+xml)(?:;|$)/i;

/** Exported for unit testing. Returns true iff gzip is permitted by RFC 9110 q-values. */
export function acceptsGzip(headerValue?: string | string[]): boolean {
  if (!headerValue) return false;
  const raw = Array.isArray(headerValue) ? headerValue.join(',') : headerValue;
  const tokens = raw.split(',');
  let gzipQ: number | null = null;
  let wildcardQ: number | null = null;

  for (const token of tokens) {
    const parts = token.trim().split(';');
    const coding = parts[0]?.trim().toLowerCase();
    if (!coding) continue;
    let q = 1;
    for (let i = 1; i < parts.length; i++) {
      const m = /^q\s*=\s*([0-9.]+)$/i.exec(parts[i].trim());
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = parsed;
      }
    }
    if (coding === 'gzip') gzipQ = q;
    else if (coding === '*') wildcardQ = q;
  }

  if (gzipQ !== null) return gzipQ > 0;
  return wildcardQ !== null && wildcardQ > 0;
}

function appendVaryAcceptEncoding(res: Response): void {
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const value = Array.isArray(existing) ? existing.join(', ') : String(existing);
  const parts = value.split(',').map((s) => s.trim().toLowerCase());
  if (!parts.includes('accept-encoding')) {
    res.setHeader('Vary', `${value}, Accept-Encoding`);
  }
}

function shouldSkipPath(req: Request): boolean {
  const p = (req.originalUrl || req.path || '').split('?')[0].toLowerCase();
  return p.startsWith('/api/auth/') || p === '/api/auth' || p.startsWith('/api/password-reset/');
}

export function gzipCompression(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD' || shouldSkipPath(req)) {
    next();
    return;
  }

  const originalSend = res.send.bind(res);
  let intercepted = false;

  res.send = function compressedSend(this: Response, body?: any): Response {
    if (intercepted) return originalSend(body);
    intercepted = true;

    if (
      res.headersSent ||
      res.writableEnded ||
      res.destroyed ||
      body === undefined ||
      body === null ||
      res.getHeader('Content-Encoding')
    ) {
      return originalSend(body);
    }

    const cacheControl = String(res.getHeader('Cache-Control') || '');
    if (/no-transform/i.test(cacheControl)) {
      return originalSend(body);
    }

    const contentType = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_TYPE_RE.test(contentType.trim())) {
      return originalSend(body);
    }

    let raw: Buffer;
    if (Buffer.isBuffer(body)) {
      raw = body;
    } else if (typeof body === 'string') {
      raw = Buffer.from(body, 'utf8');
    } else {
      return originalSend(body);
    }

    if (raw.length < MIN_COMPRESS_BYTES) {
      return originalSend(body);
    }

    appendVaryAcceptEncoding(res);
    if (!acceptsGzip(req.headers['accept-encoding'])) {
      return originalSend(body);
    }

    zlib.gzip(raw, { level: GZIP_LEVEL }, (err, compressed) => {
      if (res.headersSent || res.writableEnded || res.destroyed) return;
      if (err || !compressed || compressed.length >= raw.length) {
        originalSend(raw);
        return;
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(compressed.length));
      originalSend(compressed);
    });

    return res;
  } as Response['send'];

  next();
}
