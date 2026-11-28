import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { COUNSELLING_5_CATEGORIES } from '../config/constants.js';
import type { ActionStatus } from './MentorActionItem.model.js';

/**
 * STUDENT GOALS — the Student Growth Plan (Step 10)
 * ===========================================================================
 * A growth plan is the set of forward-looking GOALS a mentor (or HOD/Admin)
 * agrees with one student, grouped by the institution's existing 5 mentoring
 * domains, with a target date and tracked status. It answers "what is this
 * student working towards, in which area of their development, by when, and
 * how far along are they".
 *
 * WHAT THIS RECORD IS — AND IS NOT
 * ---------------------------------------------------------------------------
 * It is deliberately NOT a MentorActionItem (Step 9/15): those are dated,
 * short-horizon ACTIONS ("meet Arjun by Friday about the arrear"). A goal is
 * the longer-horizon outcome the actions serve ("Clear the DBMS arrear",
 * "Complete the NPTEL course"). It is NOT a CounsellingRecord (the formal
 * observed 5-domain record with evidence photos) and NOT a MonthlyProgress
 * snapshot. One collection per concern keeps each query and each rule honest.
 *
 * SHARED VOCABULARY, ONE STATE MACHINE
 * ---------------------------------------------------------------------------
 * `status` reuses the Step 9 action-status vocabulary (OPEN / IN_PROGRESS /
 * COMPLETED / CANCELLED) and `targetDate` is a "YYYY-MM-DD" calendar string,
 * so goal urgency is derived by the SAME server-side engine
 * (`follow-up.service.ts :: deriveActionState`) — one place decides what
 * "overdue" means for every dated record in this system. Plan-level progress
 * (completion percentage, counts per domain) is DERIVED from stored statuses
 * on every read; no progress percentage is ever stored or client-supplied.
 *
 * TRUST BOUNDARY
 * ---------------------------------------------------------------------------
 * The client sends only: student id, domain category, title, description,
 * target date, note, status. It never sends `createdBy`, `completedAt`,
 * `completedBy`, or any derived/progress field — the server stamps identity
 * fields from the auth token and computes all progress itself.
 */

/** Goal domains are exactly the institution's 5 mentoring domains. */
export const GOAL_CATEGORIES = COUNSELLING_5_CATEGORIES;
export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export function isGoalCategory(value: unknown): value is GoalCategory {
  return (
    typeof value === 'string' && (GOAL_CATEGORIES as readonly string[]).includes(value)
  );
}

/**
 * Goal status IS the Step 9 action-status vocabulary (imported type), so one
 * derivation engine and one chip vocabulary serve goals and actions alike.
 */
export type GoalStatus = ActionStatus;

export interface IStudentGoal extends LocalDocument {
  /** The student this goal is about. Access is always checked via this id. */
  student: LocalId;
  /** One of the 5 mentoring domains (Academic / Skill / Career / Personal / Extra-Curricular). */
  category: GoalCategory;
  title: string;
  description: string;
  /** "YYYY-MM-DD" — calendar date, same convention as Meeting.meetingDate and dueDate. */
  targetDate: string;
  status: GoalStatus;
  /** Latest mentor remark (status changes, progress notes). */
  note: string;
  /** Stamped server-side the moment the status becomes COMPLETED. */
  completedAt?: string;
  completedBy?: LocalId;
  createdBy: LocalId;
  /** Denormalised so lists render a name without a join. */
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

const StudentGoalSchema = new Schema<IStudentGoal>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: GOAL_CATEGORIES,
      required: [true, 'A goal category (mentoring domain) is required'],
      index: true,
    },
    title: {
      type: String,
      required: [true, 'A goal title is required'],
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 2000,
    },
    targetDate: {
      type: String,
      required: [true, 'A target date is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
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

StudentGoalSchema.index({ student: 1, targetDate: 1 });
StudentGoalSchema.index({ status: 1, targetDate: 1 });
StudentGoalSchema.index({ category: 1, status: 1 });

export const StudentGoal = defineModel<IStudentGoal>('StudentGoal', StudentGoalSchema);
