import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * EARLY WARNING — MENTOR FOLLOW-UP
 * ===========================================================================
 * A deliberately SMALL record that lets a mentor (or HOD/Admin) track the
 * follow-up state of ONE early-warning alert: is it still open, acknowledged,
 * being worked on, resolved or dismissed, and what was the latest note?
 *
 * WHY THIS IS NOT A CounsellingRecord
 * ---------------------------------------------------------------------------
 * `CounsellingRecord` is the institution's formal 5-domain mentoring record
 * (challenges observed, corrective actions, evidence photos, attendance at the
 * Saturday meeting, PDF exports). Re-using it here would either duplicate that
 * workflow or pollute real mentoring records with transient alert state.
 *
 * This record instead stores ONLY the follow-up status + a note + who last
 * touched it. The official mentoring record remains the single place a mentor
 * documents a counselling session, and its table/list/PDF surface is untouched.
 *
 * DEDUPLICATION
 * ---------------------------------------------------------------------------
 * `alertKey` uniquely identifies one alert — student + warning type + subject +
 * assessment period — so the same warning can never accrue two competing
 * follow-up rows. The unique index makes that a storage-level guarantee, not a
 * UI convention (see `early-warning.service.ts :: buildAlertKey`).
 */

export const FOLLOW_UP_STATUSES = [
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
  'RESOLVED',
  'DISMISSED',
] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

export const FOLLOW_UP_STATUS_LABEL: Record<FollowUpStatus, string> = {
  OPEN: 'Open',
  ACKNOWLEDGED: 'Acknowledged',
  IN_PROGRESS: 'In progress',
  RESOLVED: 'Resolved',
  DISMISSED: 'Dismissed',
};

/**
 * The statuses that still represent an ACTIVE, unresolved warning. Everything
 * outside this set is treated as "no longer needs action" for prioritisation.
 */
export const ACTIVE_FOLLOW_UP_STATUSES: readonly FollowUpStatus[] = Object.freeze([
  'OPEN',
  'ACKNOWLEDGED',
  'IN_PROGRESS',
]);

export function isFollowUpStatus(value: unknown): value is FollowUpStatus {
  return typeof value === 'string' && (FOLLOW_UP_STATUSES as readonly string[]).includes(value);
}

/** The two independently-verified warning conditions this phase implements. */
export const WARNING_TYPES = ['MARKS_DECLINE', 'ACTIVE_ARREAR'] as const;
export type WarningType = (typeof WARNING_TYPES)[number];

export const WARNING_TYPE_LABEL: Record<WarningType, string> = {
  MARKS_DECLINE: 'Marks decline',
  ACTIVE_ARREAR: 'Active arrear',
};

export interface IEarlyWarningFollowUp extends LocalDocument {
  /** Stable identity of the alert this row tracks (see buildAlertKey). */
  alertKey: string;
  student: LocalId;
  warningType: WarningType;
  subjectCode: string;
  /** 'IA1-IA2' for a marks decline, 'SEM-<n>' for an arrear. */
  assessmentPeriod: string;
  status: FollowUpStatus;
  note: string;
  updatedBy?: LocalId;
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const EarlyWarningFollowUpSchema = new Schema<IEarlyWarningFollowUp>(
  {
    alertKey: {
      type: String,
      required: [true, 'Alert key is required'],
      trim: true,
      unique: true,
      index: true,
    },
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    warningType: {
      type: String,
      required: true,
      enum: WARNING_TYPES,
      index: true,
    },
    subjectCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    assessmentPeriod: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      required: true,
      enum: FOLLOW_UP_STATUSES,
      default: 'OPEN',
      index: true,
    },
    note: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    updatedBy: { type: 'ObjectId', ref: 'User' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  {
    timestamps: true,
  }
);

EarlyWarningFollowUpSchema.index({ student: 1, warningType: 1, subjectCode: 1, assessmentPeriod: 1 }, {
  unique: true,
});

export const EarlyWarningFollowUp = defineModel<IEarlyWarningFollowUp>(
  'EarlyWarningFollowUp',
  EarlyWarningFollowUpSchema
);
