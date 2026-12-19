import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import type { PlacementEvidenceType } from './PlacementReadinessTask.model.js';

/**
 * PLACEMENT READINESS COMPLETION — INDIVIDUAL STUDENT EVIDENCE & VERIFICATION
 * ===========================================================================
 * One document per (student, task) pair keyed uniquely by `studentTaskKey`.
 *
 *   - Stores active submitted evidence (`evidenceItems`), immutable historical
 *     submission/verification history (`submissionHistory`), and reviewer
 *     decision metadata (`verifiedBy`, `verifiedAt`, `rejectedBy`, `rejectedAt`,
 *     `reviewerRemarks`).
 *   - Preserves historical task snapshots (`taskTitleSnapshot`,
 *     `taskCategorySnapshot`, `taskEvidenceTypeSnapshot`, etc.) across master
 *     task edits or soft archival.
 *   - `status` (`COMPLETED` | `PENDING`) is derived STRICTLY from verification:
 *     only `VERIFIED` counts as `COMPLETED`.
 */

export const PLACEMENT_COMPLETION_STATUSES = ['PENDING', 'COMPLETED'] as const;
export type PlacementCompletionStatus = (typeof PLACEMENT_COMPLETION_STATUSES)[number];

export const PLACEMENT_VERIFICATION_STATUSES = [
  'NOT_SUBMITTED',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED',
] as const;
export type PlacementVerificationStatus = (typeof PLACEMENT_VERIFICATION_STATUSES)[number];

export const PLACEMENT_VERIFICATION_STATUS_LABEL: Record<PlacementVerificationStatus, string> = {
  NOT_SUBMITTED: 'Not Submitted',
  PENDING_VERIFICATION: 'Pending Verification',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
};

export interface IPlacementEvidenceItem {
  itemId: string;
  kind: 'PDF' | 'URL';
  label?: string;
  /** Original uploaded file name (PDF only). */
  fileName?: string;
  /** Sanitized stored filename on local disk (PDF only). */
  storedFileName?: string;
  /** Logical private `/uploads/placement-evidence/<file>` path resolved via locateStoredUpload. */
  fileUrl?: string;
  fileType?: string;
  fileSize?: number;
  contentHash?: string;
  /** Validated external URL (URL only). */
  url?: string;
  domain?: string;
  submittedAt: Date | string;
}

export interface IPlacementSubmissionHistoryEntry {
  historyId: string;
  version: number;
  action: 'SUBMITTED' | 'UPDATED' | 'RESUBMITTED' | 'APPROVED' | 'REJECTED';
  statusBefore: PlacementVerificationStatus;
  statusAfter: PlacementVerificationStatus;
  actorId?: LocalId | string;
  actorName: string;
  actorRole: string;
  remarks?: string;
  evidenceSnapshot: IPlacementEvidenceItem[];
  createdAt: Date | string;
}

export function isPlacementCompletionStatus(value: unknown): value is PlacementCompletionStatus {
  return (
    typeof value === 'string' &&
    (PLACEMENT_COMPLETION_STATUSES as readonly string[]).includes(value.trim().toUpperCase())
  );
}

export function normalisePlacementCompletionStatus(value: unknown): PlacementCompletionStatus | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  return isPlacementCompletionStatus(upper) ? (upper as PlacementCompletionStatus) : null;
}

export function isPlacementVerificationStatus(value: unknown): value is PlacementVerificationStatus {
  return (
    typeof value === 'string' &&
    (PLACEMENT_VERIFICATION_STATUSES as readonly string[]).includes(value.trim().toUpperCase())
  );
}

export function normalisePlacementVerificationStatus(
  value: unknown
): PlacementVerificationStatus | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return isPlacementVerificationStatus(upper) ? (upper as PlacementVerificationStatus) : null;
}

/**
 * Resolves effective verification status across both new evidence-backed rows
 * and any pre-existing historical `COMPLETED` records preserved before this workflow.
 */
export function resolveEffectiveVerificationStatus(doc: any): PlacementVerificationStatus {
  const explicit = normalisePlacementVerificationStatus(doc?.verificationStatus);
  if (explicit) return explicit;
  if (String(doc?.status || '').toUpperCase() === 'COMPLETED') {
    return 'VERIFIED';
  }
  if (Array.isArray(doc?.evidenceItems) && doc.evidenceItems.length > 0) {
    return 'PENDING_VERIFICATION';
  }
  return 'NOT_SUBMITTED';
}

export interface IPlacementReadinessCompletion extends LocalDocument {
  student: LocalId;
  task: LocalId;
  /** Composite key `<studentId>::<taskId>` enforcing one record per student-task pair. */
  studentTaskKey: string;
  /** Derived completion flag: COMPLETED only when verificationStatus === 'VERIFIED'. */
  status: PlacementCompletionStatus;
  verificationStatus: PlacementVerificationStatus;
  submissionStatus: 'NOT_SUBMITTED' | 'SUBMITTED' | 'RESUBMITTED';
  evidenceItems: IPlacementEvidenceItem[];
  submissionCount: number;
  submittedAt?: Date | null;
  studentRemarks?: string;

  verifiedBy?: LocalId | null;
  verifiedByName?: string;
  verifiedByRole?: string;
  verifiedAt?: Date | null;

  rejectedBy?: LocalId | null;
  rejectedByName?: string;
  rejectedByRole?: string;
  rejectedAt?: Date | null;
  reviewerRemarks?: string;

  submissionHistory: IPlacementSubmissionHistoryEntry[];

  completedAt?: Date | null;
  lastUpdatedAt: Date;
  updatedBy?: LocalId;
  updatedByName?: string;

  /** Historical snapshots preserved across master task edits/archival. */
  taskTitleSnapshot: string;
  taskDescriptionSnapshot?: string;
  taskCategorySnapshot: string;
  taskEvidenceTypeSnapshot?: PlacementEvidenceType | string;
  taskRequiredSnapshot?: boolean;
  academicYearAtUpdate?: number | null;
  studentDepartmentIdSnapshot?: string;
  studentDepartmentNameSnapshot?: string;

  createdAt: Date;
  updatedAt: Date;
}

const PlacementReadinessCompletionSchema = new Schema<IPlacementReadinessCompletion>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    task: {
      type: 'ObjectId',
      ref: 'PlacementReadinessTask',
      required: true,
      index: true,
    },
    studentTaskKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    status: {
      type: String,
      enum: PLACEMENT_COMPLETION_STATUSES,
      default: 'PENDING',
      required: true,
      index: true,
    },
    verificationStatus: {
      type: String,
      enum: PLACEMENT_VERIFICATION_STATUSES,
      default: 'NOT_SUBMITTED',
      required: true,
      index: true,
    },
    submissionStatus: {
      type: String,
      enum: ['NOT_SUBMITTED', 'SUBMITTED', 'RESUBMITTED'],
      default: 'NOT_SUBMITTED',
    },
    evidenceItems: {
      type: 'Mixed',
      default: () => [],
    },
    submissionCount: {
      type: Number,
      default: 0,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    studentRemarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    verifiedBy: { type: 'ObjectId', ref: 'User', default: null },
    verifiedByName: { type: String, trim: true, default: '' },
    verifiedByRole: { type: String, trim: true, default: '' },
    verifiedAt: { type: Date, default: null },
    rejectedBy: { type: 'ObjectId', ref: 'User', default: null },
    rejectedByName: { type: String, trim: true, default: '' },
    rejectedByRole: { type: String, trim: true, default: '' },
    rejectedAt: { type: Date, default: null },
    reviewerRemarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    submissionHistory: {
      type: 'Mixed',
      default: () => [],
    },
    completedAt: {
      type: Date,
      default: null,
    },
    lastUpdatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    updatedBy: { type: 'ObjectId', ref: 'User' },
    updatedByName: { type: String, trim: true, default: '' },
    taskTitleSnapshot: { type: String, trim: true, default: '' },
    taskDescriptionSnapshot: { type: String, trim: true, default: '' },
    taskCategorySnapshot: { type: String, trim: true, default: '' },
    taskEvidenceTypeSnapshot: { type: String, trim: true, default: 'PDF_OR_URL' },
    taskRequiredSnapshot: { type: Boolean, default: true },
    academicYearAtUpdate: { type: Number, default: null },
    studentDepartmentIdSnapshot: { type: String, trim: true, default: '' },
    studentDepartmentNameSnapshot: { type: String, trim: true, default: '' },
  },
  {
    timestamps: true,
  }
);

PlacementReadinessCompletionSchema.index({ student: 1, status: 1 });
PlacementReadinessCompletionSchema.index({ student: 1, verificationStatus: 1 });
PlacementReadinessCompletionSchema.index({ task: 1, status: 1 });
PlacementReadinessCompletionSchema.index({ verificationStatus: 1, submittedAt: -1 });

export const PlacementReadinessCompletion = defineModel<IPlacementReadinessCompletion>(
  'PlacementReadinessCompletion',
  PlacementReadinessCompletionSchema
);
