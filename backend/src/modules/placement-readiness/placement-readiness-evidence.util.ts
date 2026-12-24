import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  resolveWritableUploadsDir,
  sniffStoredFileType,
} from '../../config/storage.js';
import { sendError } from '../../utils/response.js';
import type { PlacementUrlRule } from '../../models/PlacementReadinessTask.model.js';

export const PLACEMENT_EVIDENCE_UPLOAD_SUBDIR = 'placement-evidence';
export const PLACEMENT_EVIDENCE_DIR = resolveWritableUploadsDir(PLACEMENT_EVIDENCE_UPLOAD_SUBDIR);
export const MAX_PLACEMENT_PDF_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PLACEMENT_EVIDENCE_FILES = 5;

const ALLOWED_PDF_MIME = new Set([
  'application/pdf',
  'application/x-pdf',
  'application/acrobat',
  'applications/vnd.pdf',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const dir = resolveWritableUploadsDir(PLACEMENT_EVIDENCE_UPLOAD_SUBDIR);
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase().slice(0, 10);
    const stem = path
      .basename(file.originalname || 'evidence', ext)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 50) || 'evidence';
    const rand = crypto.randomBytes(4).toString('hex');
    cb(null, `pr-${Date.now()}-${rand}-${stem}${ext || '.pdf'}`);
  },
});

const pdfFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback
) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase().trim();
  if (ext !== '.pdf' || !ALLOWED_PDF_MIME.has(mime)) {
    cb(new Error('Only genuine PDF files (.pdf) are allowed for placement evidence uploads.'));
    return;
  }
  cb(null, true);
};

const evidenceMulter = multer({
  storage,
  fileFilter: pdfFileFilter,
  limits: {
    fileSize: MAX_PLACEMENT_PDF_BYTES,
    files: MAX_PLACEMENT_EVIDENCE_FILES,
  },
});

/**
 * Middleware supporting both `multipart/form-data` (files + JSON fields) and plain
 * `application/json` requests, translating Multer upload errors into crisp HTTP 400 responses.
 */
export function handlePlacementEvidenceUpload(req: Request, res: Response, next: NextFunction): void {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    next();
    return;
  }

  evidenceMulter.array('files', MAX_PLACEMENT_EVIDENCE_FILES)(req, res, (err: any) => {
    if (!err) {
      next();
      return;
    }
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        sendError(
          res,
          `Uploaded PDF exceeds the maximum allowed size of ${Math.round(MAX_PLACEMENT_PDF_BYTES / (1024 * 1024))} MB.`,
          400
        );
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        sendError(
          res,
          `A maximum of ${MAX_PLACEMENT_EVIDENCE_FILES} PDF files may be attached per submission.`,
          400
        );
        return;
      }
      sendError(res, err.message || 'Invalid file upload payload.', 400);
      return;
    }
    sendError(res, err?.message || 'Unsupported upload format. Please upload PDF files only.', 400);
  });
}

export function cleanupUploadedTempFiles(files: Express.Multer.File[] | undefined): void {
  if (!Array.isArray(files)) return;
  for (const f of files) {
    try {
      if (f?.path && fs.existsSync(f.path)) {
        fs.unlinkSync(f.path);
      }
    } catch {
      // Best-effort cleanup of rejected temp uploads.
    }
  }
}

/**
 * Verifies PDF size, magic bytes (`%PDF`), and structure signature after disk landing,
 * returning SHA-256 hash and normalized private storage URL metadata.
 */
export function validateUploadedPdfFile(file: Express.Multer.File):
  | {
      ok: true;
      fileName: string;
      storedFileName: string;
      fileUrl: string;
      fileType: 'application/pdf';
      fileSize: number;
      contentHash: string;
    }
  | { ok: false; message: string } {
  if (!file || !file.path || !fs.existsSync(file.path)) {
    return { ok: false, message: 'Uploaded PDF file could not be read on server.' };
  }

  const stat = fs.statSync(file.path);
  if (!stat.isFile() || stat.size <= 0) {
    return { ok: false, message: 'Uploaded PDF file is empty (0 bytes).' };
  }
  if (stat.size > MAX_PLACEMENT_PDF_BYTES) {
    return {
      ok: false,
      message: `PDF file "${file.originalname}" exceeds ${Math.round(MAX_PLACEMENT_PDF_BYTES / (1024 * 1024))} MB limit.`,
    };
  }

  const sniffed = sniffStoredFileType(file.path);
  if (sniffed !== 'application/pdf') {
    return {
      ok: false,
      message: `File "${file.originalname || 'upload'}" failed PDF signature verification (%PDF header missing or mismatched file content).`,
    };
  }

  const bytes = fs.readFileSync(file.path);
  const head = bytes.subarray(0, 12).toString('latin1');
  if (!/^%PDF-\d\.\d/i.test(head)) {
    return {
      ok: false,
      message: `File "${file.originalname || 'upload'}" is not a valid PDF header.`,
    };
  }

  try {
    fs.chmodSync(file.path, 0o600);
  } catch {
    // Non-fatal on Windows NTFS.
  }

  const contentHash = crypto.createHash('sha256').update(bytes).digest('hex');
  const storedFileName = path.basename(file.path);
  return {
    ok: true,
    fileName: path.basename(file.originalname || storedFileName).slice(0, 160),
    storedFileName,
    fileUrl: `/uploads/${PLACEMENT_EVIDENCE_UPLOAD_SUBDIR}/${storedFileName}`,
    fileType: 'application/pdf',
    fileSize: stat.size,
    contentHash,
  };
}

function isDisallowedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  if (ipVersion === 6) {
    return host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80');
  }

  // Must look like a real domain with at least one dot and valid TLD characters.
  if (!host.includes('.')) return true;
  const labels = host.split('.');
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/i.test(tld)) return true;
  return false;
}

/**
 * Validates URL format, scheme (`http:` / `https:`), public hostname safety, and
 * optional task domain rules (`LINKEDIN`, `GOOGLE_DRIVE`, `GITHUB`).
 */
export function validateAndNormalizeEvidenceUrl(
  rawUrl: unknown,
  rule: PlacementUrlRule = 'ANY_URL'
): { ok: true; url: string; domain: string } | { ok: false; message: string } {
  if (typeof rawUrl !== 'string') {
    return { ok: false, message: 'Submitted URL must be a text string.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'URL cannot be empty.' };
  }
  if (trimmed.length > 2048 || /[\s\r\n]/.test(trimmed)) {
    return { ok: false, message: 'Submitted URL contains invalid whitespace or exceeds maximum length.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'Invalid URL format. Enter a full URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, message: 'Only https:// or http:// URLs are permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (isDisallowedHostname(host)) {
    return { ok: false, message: 'URL must use a valid public web domain.' };
  }

  if (rule === 'LINKEDIN') {
    const isLinkedInHost = host === 'linkedin.com' || host.endsWith('.linkedin.com');
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!isLinkedInHost || cleanPath.length < 2) {
      return {
        ok: false,
        message: 'Please provide a valid LinkedIn profile URL on linkedin.com (for example https://www.linkedin.com/in/your-profile).',
      };
    }
  } else if (rule === 'GOOGLE_DRIVE') {
    const isDriveHost = host === 'drive.google.com' || host === 'docs.google.com';
    if (!isDriveHost) {
      return {
        ok: false,
        message: 'Please provide a valid Google Drive or Google Docs URL (drive.google.com or docs.google.com).',
      };
    }
  } else if (rule === 'GITHUB') {
    const isGithubHost = host === 'github.com' || host.endsWith('.github.com');
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (!isGithubHost || cleanPath.length < 2) {
      return {
        ok: false,
        message: 'Please provide a valid GitHub profile or repository URL on github.com.',
      };
    }
  }

  return {
    ok: true,
    url: parsed.toString(),
    domain: host,
  };
}
