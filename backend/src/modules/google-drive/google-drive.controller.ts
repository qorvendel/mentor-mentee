import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import type { NextFunction, Request, Response } from 'express';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { sendError, sendSuccess } from '../../utils/response.js';
import { StudentDocument } from '../../models/index.js';
import {
  UPLOAD_ROOTS,
  locateStoredUpload,
  resolveWritableUploadsDir,
  sniffStoredFileType,
} from '../../config/storage.js';
import { isValidId } from '../../services/localId.js';
import { readGoogleDriveConfig } from './google-drive.config.js';
import { listQueueItems, toPublicQueueItem, type DriveQueueStatus } from './google-drive-queue.service.js';
import {
  createAuthorizationRequest,
  disconnectGoogleDrive,
  exchangeAuthorizationCode,
  getGoogleDrivePublicStatus,
  retryAllFailedDriveUploads,
  retryDriveUploadJob,
  sanitizeGoogleDriveError,
  uploadLocalFileToDrive,
} from './google-drive.service.js';

const DRIVE_LOCAL_SUBDIR = 'google-drive';
const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'text/plain',
  'application/json',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      const dir = resolveWritableUploadsDir(DRIVE_LOCAL_SUBDIR);
      cb(null, dir);
    } catch (err) {
      cb(err as Error, '');
    }
  },
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname).toLowerCase().slice(0, 10);
    const allowedExts = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.txt', '.json']);
    const mimeExtMap: Record<string, string> = {
      'application/pdf': '.pdf',
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/png': '.png',
      'text/plain': '.txt',
      'application/json': '.json',
    };
    const ext = allowedExts.has(rawExt) ? rawExt : (mimeExtMap[file.mimetype] || '.bin');
    const sanitizedName = path
      .basename(file.originalname, rawExt)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60);
    const uniqueSuffix = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    cb(null, `drive-${uniqueSuffix}-${sanitizedName}${ext}`);
  },
});

const uploadMiddleware = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file format for Google Drive upload. Allowed: PDF, JPG, PNG, TXT, JSON.'));
    }
  },
});

/** Only invoke multer for multipart uploads so JSON bodies pass straight through. */
export function optionalDriveMultipartUpload(req: Request, res: Response, next: NextFunction): void {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.startsWith('multipart/form-data')) {
    return next();
  }
  uploadMiddleware.single('file')(req, res, (err: any) => {
    if (err) {
      return sendError(res, err.message || 'Invalid file upload.', 400);
    }
    return next();
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackPage(res: Response, statusCode: number, title: string, message: string): Response {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline';");
  res.type('html');
  return res.status(statusCode).send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #071d38; color: #f8fafc; margin: 0; padding: 3rem 1.25rem; display: flex; justify-content: center; }
    .card { max-width: 520px; width: 100%; background: #ffffff; color: #0f172a; border-radius: 14px; border: 2px solid #e8ad26; padding: 2rem; box-shadow: 0 20px 40px rgba(0,0,0,0.3); }
    h1 { margin: 0 0 0.75rem; font-size: 1.35rem; color: #071d38; }
    p { margin: 0; line-height: 1.6; color: #334155; }
    .tag { display: inline-block; margin-bottom: 0.9rem; padding: 0.25rem 0.65rem; border-radius: 999px; font-size: 0.75rem; font-weight: 700; letter-spacing: 0.04em; background: #fef3c7; color: #92400e; }
  </style>
</head>
<body>
  <main class="card">
    <div class="tag">LOCAL DEVELOPMENT ONLY</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
  </main>
</body>
</html>`);
}

function wantsJsonOnly(req: Request): boolean {
  const accept = String(req.headers.accept || '').toLowerCase();
  return accept.includes('application/json') && !accept.includes('text/html');
}

function resolveExistingLocalPath(candidatePath: string): string | null {
  let realCandidate: string;
  try {
    realCandidate = fs.realpathSync(path.resolve(candidatePath));
    if (!fs.statSync(realCandidate).isFile()) return null;
  } catch {
    return null;
  }

  for (const root of UPLOAD_ROOTS) {
    try {
      const realRoot = fs.realpathSync(path.resolve(root));
      const rel = path.relative(realRoot, realCandidate);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        return realCandidate;
      }
    } catch {
      // Skip non-existent upload root candidate.
    }
  }
  return null;
}

function guessMimeType(filePath: string): string {
  const sniffed = sniffStoredFileType(filePath);
  if (sniffed) return sniffed;
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  return 'application/octet-stream';
}

function ensureLocalDevOrFail(res: Response) {
  let config;
  try {
    config = readGoogleDriveConfig();
  } catch (err) {
    sendError(res, sanitizeGoogleDriveError(err), 500);
    return null;
  }
  if (!config.localDevelopmentAllowed) {
    sendError(
      res,
      'Google Drive OAuth integration is disabled outside local development.',
      403
    );
    return null;
  }
  return config;
}

export async function getStatus(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const status = await getGoogleDrivePublicStatus(config);
    return sendSuccess(res, status, 'Google Drive local-development status retrieved.');
  } catch (err) {
    return sendError(res, sanitizeGoogleDriveError(err, config), 500);
  }
}

export async function startOAuthAuthorization(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const data = createAuthorizationRequest(req.user!.id, config);
    await logAudit({
      userId: req.user!.id,
      action: 'GOOGLE_DRIVE_OAUTH_STARTED',
      entity: 'GoogleDriveIntegration',
      details: { redirectUri: data.redirectUri, localDevelopmentOnly: true },
      req,
    });

    if (String(req.query.redirect || '').toLowerCase() === 'true') {
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, data.authorizationUrl);
    }

    return sendSuccess(
      res,
      { ...data, localDevelopmentOnly: true },
      'Google Drive OAuth authorization URL generated.'
    );
  } catch (err) {
    const message = sanitizeGoogleDriveError(err, config);
    const code = /not configured|disabled|missing/i.test(message) ? 503 : 400;
    return sendError(res, message, code);
  }
}

export async function handleOAuthCallback(req: Request, res: Response) {
  let config;
  try {
    config = readGoogleDriveConfig();
  } catch (err) {
    const message = sanitizeGoogleDriveError(err);
    return wantsJsonOnly(req)
      ? sendError(res, message, 500)
      : renderCallbackPage(res, 500, 'Configuration Error', message);
  }

  if (!config.localDevelopmentAllowed) {
    const message = 'Google Drive OAuth integration is disabled outside local development.';
    return wantsJsonOnly(req)
      ? sendError(res, message, 403)
      : renderCallbackPage(res, 403, 'Not Available', message);
  }

  const oauthError = String(req.query.error || '').trim();
  if (oauthError) {
    const desc = String(req.query.error_description || oauthError).trim();
    const safeMsg = sanitizeGoogleDriveError(`Authorization declined: ${desc}`, config);
    return wantsJsonOnly(req)
      ? sendError(res, safeMsg, 400)
      : renderCallbackPage(res, 400, 'Google Drive Authorization Cancelled', safeMsg);
  }

  const code = String(req.query.code || '').trim();
  const state = String(req.query.state || '').trim();
  if (!code || !state) {
    const message = 'Missing required OAuth callback parameters (code or state).';
    return wantsJsonOnly(req)
      ? sendError(res, message, 400)
      : renderCallbackPage(res, 400, 'Invalid OAuth Callback', message);
  }

  try {
    const result = await exchangeAuthorizationCode({ code, state }, config);
    await logAudit({
      userId: result.connectedByUserId,
      action: 'GOOGLE_DRIVE_CONNECTED',
      entity: 'GoogleDriveIntegration',
      details: {
        redirectUri: result.redirectUri,
        scope: result.scope,
        localDevelopmentOnly: true,
      },
      req,
    });

    const safePayload = {
      connected: true,
      hasRefreshToken: true,
      localDevelopmentOnly: true,
      redirectUri: result.redirectUri,
      scope: result.scope,
    };

    if (wantsJsonOnly(req)) {
      res.setHeader('Cache-Control', 'no-store');
      return sendSuccess(res, safePayload, 'Google Drive connected for local development.');
    }

    return renderCallbackPage(
      res,
      200,
      'Google Drive Connected',
      'Authorization succeeded and the refresh token has been stored securely on the backend (encrypted locally). You may close this window and return to the application.'
    );
  } catch (err) {
    const message = sanitizeGoogleDriveError(err, config);
    return wantsJsonOnly(req)
      ? sendError(res, message, 400)
      : renderCallbackPage(res, 400, 'Google Drive Connection Failed', message);
  }
}

export async function disconnectIntegration(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const result = await disconnectGoogleDrive(config);
    await logAudit({
      userId: req.user!.id,
      action: 'GOOGLE_DRIVE_DISCONNECTED',
      entity: 'GoogleDriveIntegration',
      details: result,
      req,
    });
    return sendSuccess(res, result, 'Google Drive local OAuth session disconnected.');
  } catch (err) {
    return sendError(res, sanitizeGoogleDriveError(err, config), 500);
  }
}

export async function uploadFile(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) {
    // Multer may have already written the file to disk; remove it so a
    // rejected Drive upload cannot leave an orphan behind.
    if (req.file) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        /* best effort */
      }
    }
    return;
  }

  // Declared outside try so the catch block can clean up a freshly written
  // local file if the Drive upload fails entirely.
  let targetPath: string | null = null;

  try {
    const requestedFolderId =
      typeof req.body?.folderId === 'string' && req.body.folderId.trim()
        ? req.body.folderId.trim()
        : undefined;
    const requestedName =
      typeof req.body?.fileName === 'string' && req.body.fileName.trim()
        ? req.body.fileName.trim()
        : undefined;

    let fileUrl: string | undefined;
    let documentId: string | undefined;
    let fileName = requestedName;
    let mimeType: string | undefined;

    if (req.file) {
      targetPath = req.file.path;
      fileName = fileName || req.file.originalname;
      mimeType = req.file.mimetype || guessMimeType(req.file.path);
      fileUrl = `/uploads/${DRIVE_LOCAL_SUBDIR}/${req.file.filename}`;

      // Magic-byte verification: trust the bytes on disk, not the client-claimed
      // MIME type. Reject detectable file types that are not in the allowlist.
      const sniffed = sniffStoredFileType(targetPath);
      if (sniffed && !ALLOWED_UPLOAD_MIMES.has(sniffed)) {
        try {
          fs.unlinkSync(targetPath);
        } catch {
          /* best effort */
        }
        return sendError(res, 'Uploaded file contents are not an allowed file type.', 400);
      }
    } else if (req.body?.documentId) {
      const docId = String(req.body.documentId).trim();
      if (!isValidId(docId)) {
        return sendError(res, 'Invalid documentId.', 400);
      }
      const doc: any = await StudentDocument.findById(docId).lean();
      if (!doc) {
        return sendError(res, 'Student document not found.', 404);
      }
      const located = doc.fileUrl
        ? locateStoredUpload(doc.fileUrl, {
            fileName: doc.fileName,
            fileSize: doc.fileSize,
            fileType: doc.fileType,
          })
        : null;
      if (!located?.path) {
        return sendError(res, 'Stored local file for this document could not be located.', 404);
      }
      targetPath = located.path;
      documentId = docId;
      fileUrl = doc.fileUrl;
      fileName = fileName || doc.fileName || path.basename(located.path);
      mimeType = doc.fileType || guessMimeType(located.path);
    } else if (req.body?.fileUrl) {
      const requestedUrl = String(req.body.fileUrl).trim();
      const located = locateStoredUpload(requestedUrl);
      if (!located?.path) {
        return sendError(res, 'Local upload for the requested fileUrl could not be located.', 404);
      }
      targetPath = located.path;
      fileUrl = requestedUrl;
      fileName = fileName || path.basename(located.path);
      mimeType = guessMimeType(located.path);
    } else if (req.body?.localPath) {
      const resolved = resolveExistingLocalPath(String(req.body.localPath));
      if (!resolved) {
        return sendError(
          res,
          'localPath must reference an existing file strictly inside the configured upload roots.',
          400
        );
      }
      targetPath = resolved;
      fileName = fileName || path.basename(resolved);
      mimeType = guessMimeType(resolved);
    } else {
      return sendError(
        res,
        'Provide a multipart file upload or one of: documentId, fileUrl, or localPath.',
        400
      );
    }

    const result = await uploadLocalFileToDrive(
      {
        localPath: targetPath,
        fileName,
        mimeType,
        fileUrl,
        documentId,
        folderId: requestedFolderId,
      },
      config
    );

    await logAudit({
      userId: req.user!.id,
      action: result.uploaded ? 'GOOGLE_DRIVE_UPLOAD_SUCCEEDED' : 'GOOGLE_DRIVE_UPLOAD_QUEUED',
      entity: 'GoogleDriveIntegration',
      entityId: result.queueItem.id,
      details: {
        fileName: result.queueItem.fileName,
        status: result.queueItem.status,
        localFilePreserved: result.localFilePreserved,
      },
      req,
    });

    if (result.uploaded) {
      return sendSuccess(
        res,
        result,
        'File uploaded to Google Drive; local file preserved.',
        201
      );
    }

    return sendSuccess(
      res,
      result,
      'Google Drive upload failed. Local file was preserved and queued for retry.',
      202
    );
  } catch (err) {
    // The Drive upload threw entirely: the local file was never queued, so
    // remove it to avoid an orphan.
    if (targetPath) {
      try {
        fs.unlinkSync(targetPath);
      } catch {
        /* best effort */
      }
    }
    return sendError(res, sanitizeGoogleDriveError(err, config), 400);
  }
}

export async function listQueue(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const rawStatus = String(req.query.status || '').trim().toLowerCase();
    const filter: DriveQueueStatus | undefined =
      rawStatus === 'pending' || rawStatus === 'failed' || rawStatus === 'uploaded'
        ? rawStatus
        : undefined;
    const items = await listQueueItems(config, filter);
    return sendSuccess(
      res,
      { items: items.map(toPublicQueueItem), count: items.length },
      'Google Drive upload queue retrieved.'
    );
  } catch (err) {
    return sendError(res, sanitizeGoogleDriveError(err, config), 500);
  }
}

export async function retryJob(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const jobId = String(req.params.jobId || '').trim();
    if (!jobId) return sendError(res, 'jobId is required.', 400);

    const result = await retryDriveUploadJob(jobId, config);
    await logAudit({
      userId: req.user!.id,
      action: result.uploaded ? 'GOOGLE_DRIVE_RETRY_SUCCEEDED' : 'GOOGLE_DRIVE_RETRY_FAILED',
      entity: 'GoogleDriveIntegration',
      entityId: jobId,
      details: {
        status: result.queueItem.status,
        attempts: result.queueItem.attempts,
        localFilePreserved: result.localFilePreserved,
      },
      req,
    });

    if (result.uploaded) {
      return sendSuccess(res, result, 'Queued file uploaded to Google Drive on retry.');
    }

    return sendSuccess(
      res,
      result,
      'Retry failed. Local file remains preserved for subsequent retry.',
      202
    );
  } catch (err) {
    const msg = sanitizeGoogleDriveError(err, config);
    const code = /not found/i.test(msg) ? 404 : 400;
    return sendError(res, msg, code);
  }
}

export async function retryAllJobs(req: AuthRequest, res: Response) {
  const config = ensureLocalDevOrFail(res);
  if (!config) return;
  try {
    const limit = Number(req.body?.limit || 25) || 25;
    const summary = await retryAllFailedDriveUploads(config, limit);
    await logAudit({
      userId: req.user!.id,
      action: 'GOOGLE_DRIVE_RETRY_ALL',
      entity: 'GoogleDriveIntegration',
      details: {
        attempted: summary.attempted,
        succeeded: summary.succeeded,
        failed: summary.failed,
      },
      req,
    });
    return sendSuccess(
      res,
      summary,
      'Google Drive retry batch completed; all local files remain preserved.'
    );
  } catch (err) {
    return sendError(res, sanitizeGoogleDriveError(err, config), 500);
  }
}
