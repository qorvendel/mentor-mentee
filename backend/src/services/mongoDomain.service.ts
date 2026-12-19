/**
 * ============================================================================
 * PHASE 5 — DOMAIN PROJECTIONS INTO MONGODB
 * ============================================================================
 *
 * Some active records do not use the hybrid façade directly (progress rows,
 * evidence photos, placement PDFs and the reset workflow). This service writes
 * their canonical Mongo projections through small local facades so the local
 * JSON store remains a fallback while MongoDB is authoritative when the
 * persistence flag is enabled. File BYTES are never copied here — only IDs,
 * storage keys, checksums and other metadata.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Certificate, PasswordResetHistory, UploadedFileMetadata } from '../models/index.js';
import { MongoPasswordResetHistory } from '../mongodb/models/PasswordResetHistory.model.js';
import {
  isMongoConnected,
  isMongoPersistenceEnabled,
  isMongoPersistenceStrict,
} from '../mongodb/connection.js';
import { resolveStoredUploadPath } from '../config/storage.js';
import { isValidId } from './localId.js';

const VERIFIED_STATES = new Set(['VERIFIED', 'APPROVED', 'CONFIRMED', 'VERIFIED']);
const REJECTED_STATES = new Set(['REJECTED']);

export function toCertificateVerificationStatus(value: unknown): 'PENDING' | 'VERIFIED' | 'REJECTED' {
  const status = String(value ?? '').trim().toUpperCase();
  if (REJECTED_STATES.has(status)) return 'REJECTED';
  if (VERIFIED_STATES.has(status)) return 'VERIFIED';
  return 'PENDING';
}

export interface CertificateProjection {
  id?: string;
  student: string;
  title: string;
  category: string;
  organization?: string;
  issuedOn?: string | Date;
  description?: string;
  skills?: string[];
  /** MongoUploadedFile id. Omit for URL-only achievements. */
  document?: string;
  verificationStatus?: unknown;
  verifiedBy?: string;
  verifiedAt?: string | Date;
}

function dateValue(value: string | Date | undefined): Date | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Create or update one certificate projection. `id` is the source record's id
 * (StudentDocument or StudentProgress id), so one physical certificate keeps
 * one canonical Mongo document across both local collections.
 */
export async function syncCertificateProjection(input: CertificateProjection): Promise<any | null> {
  const id = input.id && isValidId(input.id) ? String(input.id) : null;
  const status = toCertificateVerificationStatus(input.verificationStatus);
  const documentId = input.document && isValidId(input.document) ? String(input.document) : undefined;
  const issuedOn = dateValue(input.issuedOn) ?? new Date(0);

  const values = {
    student: String(input.student),
    title: String(input.title || 'Certificate'),
    category: String(input.category || 'Other'),
    issuingOrganization: String(input.organization || ''),
    issuedOn,
    description: String(input.description || ''),
    skills: Array.isArray(input.skills) ? input.skills.map(String) : [],
    ...(documentId ? { document: documentId } : {}),
    verificationStatus: status,
    ...(input.verifiedBy && isValidId(input.verifiedBy) ? { verifiedBy: String(input.verifiedBy) } : {}),
    ...(dateValue(input.verifiedAt) ? { verifiedAt: dateValue(input.verifiedAt) } : {}),
  };

  const existing: any = id ? await Certificate.findById(id) : documentId
    ? await Certificate.findOne({ document: documentId })
    : null;
  if (existing) {
    Object.assign(existing, values);
    await existing.save();
    return existing;
  }

  return Certificate.create({ ...(id ? { _id: id } : {}), ...values });
}

export interface UploadedFileProjection {
  id?: string;
  originalName: string;
  storedName: string;
  fileUrl: string;
  mimeType: string;
  size: number;
  checksum?: string;
  uploadedBy?: string;
  /** Canonical Mongo model name (MongoStudent, MongoCertificate, ...). */
  ownerModel?: string;
  ownerId?: string;
  metadata?: Record<string, any>;
}

function storageKeyFromUrl(url: string): string {
  return String(url || '').replace(/^\/uploads\//, '').replace(/^\/+/, '') || 'uploads/unknown';
}

/** Record metadata for a file whose bytes remain on the local filesystem. */
export async function syncUploadedFileMetadata(input: UploadedFileProjection): Promise<any | null> {
  const id = input.id && isValidId(input.id) ? String(input.id) : null;
  const storageKey = storageKeyFromUrl(input.fileUrl);
  const checksum = String(input.checksum || '');
  const values = {
    originalName: String(input.originalName || input.storedName || 'upload'),
    storedName: String(input.storedName || input.originalName || 'upload'),
    storageProvider: 'LOCAL' as const,
    storageKey,
    url: String(input.fileUrl || ''),
    mimeType: String(input.mimeType || 'application/octet-stream'),
    size: Number(input.size) || 0,
    checksum,
    ...(input.uploadedBy && isValidId(input.uploadedBy) ? { uploadedBy: String(input.uploadedBy) } : {}),
    ...(input.ownerModel ? { ownerModel: String(input.ownerModel) } : {}),
    ...(input.ownerId && isValidId(input.ownerId) ? { ownerId: String(input.ownerId) } : {}),
    isPublic: false,
    status: 'ACTIVE' as const,
    metadata: input.metadata || {},
  };

  const existing: any = id
    ? await UploadedFileMetadata.findById(id)
    : await UploadedFileMetadata.findOne({ storageKey });
  if (existing) {
    Object.assign(existing, values);
    await existing.save();
    return existing;
  }

  return UploadedFileMetadata.create({ ...(id ? { _id: id } : {}), ...values });
}

/**
 * A certificate row and its file reference can be derived from either active
 * certificate store (StudentDocument or StudentProgress). One source record
 * always maps to one canonical `_id`, so a later verification never creates a
 * second Mongo certificate.
 */
export function certificateProjectionFromRecord(record: any, options: { documentId?: string } = {}): CertificateProjection | null {
  const id = String(record?._id || '');
  const student = String(record?.studentId || record?.student || '');
  if (!isValidId(id) || !isValidId(student)) return null;

  const fileId =
    options.documentId ||
    (record.certificateUrl ? id : String(record.document || record.documentId || ''));
  return {
    id,
    student,
    title: String(record.title || record.activityName || record.fileName || 'Certificate'),
    category: String(record.category || 'Other'),
    organization: String(record.organization || record.issuedOrganization || record.organizer || ''),
    issuedOn: record.eventDate || record.date || record.issuedOn || record.createdAt,
    description: String(record.description || ''),
    skills: Array.isArray(record.skills) ? record.skills.map(String) : [],
    ...(isValidId(fileId) ? { document: fileId } : {}),
    verificationStatus: record.verificationStatus ?? record.status,
    verifiedBy: record.reviewedBy || record.verifiedBy,
    verifiedAt: record.reviewedAt || record.verifiedAt,
  };
}

function checksumForUpload(url: string): string {
  try {
    const absolute = resolveStoredUploadPath(url);
    if (!absolute || !fs.existsSync(absolute)) return '';
    return crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
  } catch {
    return '';
  }
}

function storedNameForUpload(url: string): string {
  return path.posix.basename(String(url || '').split('?')[0]) || 'upload';
}

/**
 * Mirror one progress/uploaded certificate into the canonical Mongo projection.
 * The source file stays on disk; only its id, URL, size, type and checksum are
 * written to the file metadata collection.
 */
export async function syncProgressProjection(record: any, actorId?: string): Promise<void> {
  try {
    const projection = certificateProjectionFromRecord(record);
    if (!projection) return;
    if (projection.document) {
      await syncUploadedFileMetadata({
        id: projection.document,
        originalName: String(record.fileName || storedNameForUpload(record.certificateUrl || '')),
        storedName: storedNameForUpload(record.certificateUrl || ''),
        fileUrl: String(record.certificateUrl || ''),
        mimeType: String(record.fileType || 'application/octet-stream'),
        size: Number(record.fileSize) || 0,
        checksum: checksumForUpload(String(record.certificateUrl || '')),
        ...(actorId && isValidId(actorId) ? { uploadedBy: String(actorId) } : {}),
        ownerModel: 'MongoCertificate',
        ownerId: projection.id,
        metadata: {
          sourceModel: 'StudentProgress',
          registerNumber: String(record.registerNumber || ''),
          activityName: projection.title,
        },
      });
    }
    await syncCertificateProjection(projection);
  } catch (err: any) {
    console.error('progress Mongo projection failed:', err);
    if (isMongoPersistenceStrict()) throw err;
  }
}

/** Mirror a documents-store certificate that bypasses the projection helpers. */
export async function syncDocumentProjection(record: any, actorId?: string): Promise<void> {
  try {
    const projection = certificateProjectionFromRecord(record, {
      documentId: String(record?._id || ''),
    });
    if (!projection) return;
    await syncCertificateProjection(projection);
    // The StudentDocument hybrid facade is the primary file writer; do not
    // duplicate it here. Only ensure the canonical certificate exists.
    void actorId;
  } catch (err: any) {
    console.error('document Mongo projection failed:', err);
    if (isMongoPersistenceStrict()) throw err;
  }
}

/** Remove or retire projections when the source certificate is deleted. */
export async function removeCertificateProjection(record: any): Promise<void> {
  try {
    const id = String(record?._id || '');
    if (!isValidId(id)) return;
    await Certificate.findByIdAndDelete(id);
    if (record.certificateUrl || record.fileUrl) {
      await UploadedFileMetadata.findByIdAndUpdate(id, { status: 'DELETED' });
    }
  } catch (err: any) {
    console.error('certificate projection cleanup failed:', err);
    if (isMongoPersistenceStrict()) throw err;
  }
}

export interface ResetHistoryProjection {
  requestId: string;
  studentId: string;
  studentName: string;
  registerNumber: string;
  action: 'REQUESTED' | 'COMPLETED' | 'REJECTED';
  status: 'PENDING' | 'COMPLETED' | 'REJECTED';
  requestedAt: string | Date;
  completedAt?: string | Date;
  actor: string;
  actorRole: string;
  processedBy?: string;
  processedByName?: string;
  remarks?: string;
  temporaryPasswordDelivered?: boolean;
  forcePasswordChangeAtNextLogin?: boolean;
  passwordHashUpdatedAt?: string | Date;
}

/** Append one immutable workflow event. Passwords are never accepted here. */
export async function appendPasswordResetHistory(input: ResetHistoryProjection): Promise<any | null> {
  const completedAt = dateValue(input.completedAt);
  const isFinal = input.action !== 'REQUESTED';
  return PasswordResetHistory.create({
    requestId: String(input.requestId),
    studentId: String(input.studentId),
    studentName: String(input.studentName || ''),
    registerNumber: String(input.registerNumber || '').toUpperCase(),
    action: input.action,
    status: input.status,
    requestedAt: dateValue(input.requestedAt) ?? new Date(),
    ...(completedAt || isFinal ? { completedAt: completedAt ?? new Date() } : {}),
    actor: String(input.actor),
    actorRole: String(input.actorRole),
    ...(input.processedBy ? { processedBy: String(input.processedBy) } : {}),
    ...(input.processedBy && input.action !== 'REQUESTED'
      ? { processedByRole: 'ADMIN' as const }
      : {}),
    ...(input.processedByName ? { processedByName: String(input.processedByName) } : {}),
    ...(input.remarks ? { remarks: String(input.remarks).slice(0, 500) } : {}),
    temporaryPasswordDelivered: Boolean(input.temporaryPasswordDelivered),
    forcePasswordChangeAtNextLogin: Boolean(input.forcePasswordChangeAtNextLogin),
    ...(dateValue(input.passwordHashUpdatedAt)
      ? { passwordHashUpdatedAt: dateValue(input.passwordHashUpdatedAt) }
      : {}),
  });
}

/** Diagnostics helper used by the integration tests and health tooling. */
export function mongoProjectionState(): { enabled: boolean; connected: boolean } {
  return { enabled: isMongoPersistenceEnabled(), connected: isMongoConnected() };
}

export { MongoPasswordResetHistory };
