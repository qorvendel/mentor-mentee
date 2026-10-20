import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * MENTOR ACTION ITEMS — the shared follow-up / counselling-action record
 * ===========================================================================
 * Step 9 (Smart Follow-up & Reminder) stores its follow-ups here; Step 15
 * (Counselling Action Tracker) stores its counselling actions in the SAME
 * collection, distinguished only by `source`, so one overdue engine, one
 * reminder scheduler and one list UI serve both instead of three copies of the
 * same rule drifting apart.
 *
 * WHAT THIS RECORD IS
 * ---------------------------------------------------------------------------
 * A small, dated, status-tracked ACTION a mentor (or HOD/Admin) drives to
 * completion for one student: "Meet Arjun about the DBMS arrear — due
 * 2026-10-25". It is deliberately NOT a CounsellingRecord (the formal 5-domain
 * mentoring record with evidence photos) and NOT an EarlyWarningFollowUp (the
 * per-alert acknowledgement row). Those answer "what was observed"; this
 * answers "what must happen next, by when, and is it late".
 *
 * OVERDUE IS NEVER STORED
 * ---------------------------------------------------------------------------
 * `isOverdue` / `dueState` / `daysUntilDue` are DERIVED server-side at read and
 * reminder time from `dueDate` + `status` + the actual calendar (see
 * `follow-up.service.ts :: deriveActionState`). Nothing — client or row — can
 * mark an action "not overdue" while its due date has passed. The client sends
 * only a YYYY-MM-DD due date; it never sends overdue state, never sends
 * `createdBy`, and never sends points or scores of any kind.
 *
 * DEDUPLICATION
 * ---------------------------------------------------------------------------
 * There is no per-item unique key like EarlyWarningFollowUp's `alertKey`:
 * several follow-ups about the same student/subject are legitimate. Reminder
 * notifications instead deduplicate by (user, relatedEntityId, type) inside the
 * idempotent sync (see follow-up.service.ts).
 */

export const ACTION_SOURCES = ['FOLLOW_UP', 'COUNSELLING_ACTION'] as const;
export type ActionSource = (typeof ACTION_SOURCES)[number];

export const ACTION_SOURCE_LABEL: Record<ActionSource, string> = {
  FOLLOW_UP: 'Mentor follow-up',
  COUNSELLING_ACTION: 'Counselling action',
};

export const ACTION_STATUSES = ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const ACTION_STATUS_LABEL: Record<ActionStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

/** Statuses that still require action; only these can become overdue. */
export const ACTIVE_ACTION_STATUSES: readonly ActionStatus[] = Object.freeze([
  'OPEN',
  'IN_PROGRESS',
]);

export function isActionStatus(value: unknown): value is ActionStatus {
  return typeof value === 'string' && (ACTION_STATUSES as readonly string[]).includes(value);
}

export function isActionSource(value: unknown): value is ActionSource {
  return typeof value === 'string' && (ACTION_SOURCES as readonly string[]).includes(value);
}

/** The derived, never-stored urgency state of an ACTIVE action item. */
export const DUE_STATES = ['OVERDUE', 'DUE_TODAY', 'DUE_SOON', 'SCHEDULED', 'CLOSED'] as const;
export type DueState = (typeof DUE_STATES)[number];

export const DUE_STATE_LABEL: Record<DueState, string> = {
  OVERDUE: 'Overdue',
  DUE_TODAY: 'Due today',
  DUE_SOON: 'Due soon',
  SCHEDULED: 'Scheduled',
  CLOSED: 'Closed',
};

export interface IMentorActionItem extends LocalDocument {
  /** FOLLOW_UP (Step 9) or COUNSELLING_ACTION (Step 15). */
  source: ActionSource;
  /** The student this action is about. Access is always checked via this id. */
  student: LocalId;
  /**
   * Step 15 — the CounsellingRecord this action was raised from
   * (COUNSELLING_ACTION only, always null for FOLLOW_UP). A LINK, not a copy:
   * the tracker shows only the record's NON-NARRATIVE identity (session date +
   * domains) and the record's narrative is never copied onto the item nor read
   * back through it.
   */
  counsellingRecord?: LocalId;
  title: string;
  description: string;
  /** "YYYY-MM-DD" — a calendar date, matching Meeting.meetingDate's convention. */
  dueDate: string;
  status: ActionStatus;
  /** Latest mentor remark (status changes, progress notes). */
  note: string;
  /** Stamped server-side the moment the status becomes COMPLETED. */
  completedAt?: string;
  completedBy?: LocalId;
  createdBy: LocalId;
  /** Denormalised so lists render a name without a join (same as EarlyWarningFollowUp). */
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const MentorActionItemSchema = new Schema<IMentorActionItem>(
  {
    source: {
      type: String,
      enum: ACTION_SOURCES,
      default: 'FOLLOW_UP',
      index: true,
    },
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    counsellingRecord: {
      type: 'ObjectId',
      ref: 'CounsellingRecord',
      index: true,
    },
    title: {
      type: String,
      required: [true, 'A follow-up title is required'],
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 2000,
    },
    dueDate: {
      type: String,
      required: [true, 'A due date is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ACTION_STATUSES,
      default: 'OPEN',
      index: true,
    },
    note: {
      type: String,
      trim: true,
      default: '',
      maxlength: 1000,
    },
    completedAt: { type: String },
    completedBy: { type: 'ObjectId', ref: 'User' },
    createdBy: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
    },
    createdByName: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

MentorActionItemSchema.index({ student: 1, dueDate: 1 });
MentorActionItemSchema.index({ status: 1, dueDate: 1 });
MentorActionItemSchema.index({ source: 1, status: 1, dueDate: 1 });

export const MentorActionItem = defineModel<IMentorActionItem>(
  'MentorActionItem',
  MentorActionItemSchema
);
