/**
 * Safe URL and MIME validation helpers for dynamic links, images, and blob previews.
 */

/**
 * Normalize an external or same-origin relative link.
 * Allows only `https:`, `http:`, or strict single-slash relative paths (`/path`).
 * Rejects `javascript:`, `data:`, `vbscript:`, protocol-relative `//`, and `/\`.
 */
export function safeHref(value?: string | null): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw || /[\u0000-\u001F\u007F]/.test(raw)) return undefined;

  if (raw.startsWith('/')) {
    if (raw.startsWith('//') || raw.includes('\\')) return undefined;
    return raw;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Same-origin-only relative navigation link validator (e.g. notification actions).
 */
export function safeSameOriginActionHref(value?: string | null): string | null {
  if (!value || typeof value !== 'string') return null;
  const raw = value.trim();
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\') ||
    /[\u0000-\u001F\u007F\s]/.test(raw)
  ) {
    return null;
  }
  try {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const parsed = new URL(raw, origin);
    if (parsed.origin !== origin) return null;
    return raw;
  } catch {
    return null;
  }
}

const RASTER_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'image/bmp',
]);

export function normalizeMimeType(mime?: string | null): string {
  return String(mime || '').split(';')[0].trim().toLowerCase();
}

export function isExactPdfMime(mime?: string | null): boolean {
  return normalizeMimeType(mime) === 'application/pdf';
}

export function isSafePreviewRasterImageMime(mime?: string | null): boolean {
  return RASTER_IMAGE_MIMES.has(normalizeMimeType(mime));
}

export function isSafePreviewMime(mime?: string | null): boolean {
  return isExactPdfMime(mime) || isSafePreviewRasterImageMime(mime);
}
