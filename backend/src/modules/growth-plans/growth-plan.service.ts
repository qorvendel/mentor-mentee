import { deriveActionState, isValidCalendarDate } from '../follow-ups/follow-up.service.js';
import { ACTION_STATUS_LABEL, type ActionStatus } from '../../models/MentorActionItem.model.js';
import { GOAL_CATEGORIES, type IStudentGoal, type GoalCategory } from '../../models/StudentGoal.model.js';

/**
 * STUDENT GROWTH PLAN — derived progress (Step 10)
 * ===========================================================================
 * Two responsibilities, both server-side:
 *
 *   1. Per-goal urgency is NOT reimplemented here — it is the Step 9 engine
 *      (`deriveActionState`) applied to the goal's `targetDate`, so one rule
 *      decides what "overdue" means for every dated record in the system.
 *
 *   2. `derivePlanProgress()` computes the plan-level progress picture
 *      (counts, completion percentage, per-domain breakdown) from STORED
 *      statuses on every read. No completion percentage is ever stored or
 *      client-supplied; a goal row carries only its status.
 *
 * HONEST DENOMINATOR
 * ---------------------------------------------------------------------------
 * The completion percentage excludes CANCELLED goals: a goal the mentor and
 * student dropped should not punish the progress they did make. The tracked
 * (non-cancelled) total is reported alongside the percentage so the number is
 * never ambiguous, and a fully achieved plan reads 100%. With no tracked
 * goals the percentage is 0 (reported, not hidden).
 */

export { isValidCalendarDate };

export interface GoalProgressSlice {
  total: number;
  /** Goals that are not cancelled: the denominator of the completion percentage. */
  tracked: number;
  /** OPEN + IN_PROGRESS: goals still to be worked on (reported separately). */
  active: number;
  open: number;
  inProgress: number;
  completed: number;
  cancelled: number;
  /** Active goals whose target date has passed (derived, never stored). */
  overdue: number;
  /** Active goals due today or within the due-soon horizon (derived). */
  dueSoon: number;
  /**
   * completed / tracked * 100, rounded; 0 when there are no tracked goals.
   * The denominator is ALL non-cancelled goals — a fully achieved plan (every
   * goal COMPLETED) reports 100%, never 0.
   */
  completionPercent: number;
}

export interface PlanProgress extends GoalProgressSlice {
  /** Per mentoring-domain breakdown, in the canonical 5-domain order. */
  byCategory: Array<{ category: GoalCategory; label: string } & GoalProgressSlice>;
}

function emptySlice(): GoalProgressSlice {
  return {
    total: 0,
    tracked: 0,
    active: 0,
    open: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
    overdue: 0,
    dueSoon: 0,
    completionPercent: 0,
  };
}

/**
 * Aggregate one set of goals into a derived progress slice. Each goal's
 * urgency is derived through the shared Step 9 engine at call time, so an
 * overdue count here can never disagree with the badge on the goal row.
 */
export function derivePlanProgress(goals: IStudentGoal[], now: Date = new Date()): PlanProgress {
  const slice = emptySlice();
  const perCategory = new Map<GoalCategory, ReturnType<typeof emptySlice>>();
  for (const c of GOAL_CATEGORIES) perCategory.set(c, emptySlice());

  for (const goal of goals) {
    const state = deriveActionState({ dueDate: goal.targetDate, status: goal.status }, now);
    const cat = perCategory.get(goal.category as GoalCategory) || emptySlice();

    for (const s of [slice, cat]) {
      s.total += 1;
      switch (goal.status) {
        case 'OPEN':
          s.open += 1;
          s.active += 1;
          s.tracked += 1;
          break;
        case 'IN_PROGRESS':
          s.inProgress += 1;
          s.active += 1;
          s.tracked += 1;
          break;
        case 'COMPLETED':
          s.completed += 1;
          s.tracked += 1;
          break;
        case 'CANCELLED':
          s.cancelled += 1;
          break;
      }
      if (state.isOverdue) s.overdue += 1;
      if (state.dueState === 'DUE_TODAY' || state.dueState === 'DUE_SOON') s.dueSoon += 1;
    }
  }

  for (const s of [slice, ...perCategory.values()]) {
    // Denominator is ALL non-cancelled goals: a fully achieved plan (every
    // goal COMPLETED) reports 100%, never 0.
    s.completionPercent = s.tracked > 0 ? Math.round((s.completed / s.tracked) * 100) : 0;
  }

  return {
    ...slice,
    byCategory: GOAL_CATEGORIES.map((c) => ({
      category: c,
      label: c,
      ...(perCategory.get(c) as ReturnType<typeof emptySlice>),
    })),
  };
}

/** Status label helper shared by the controller wire mapping. */
export function goalStatusLabel(status: string): string {
  return ACTION_STATUS_LABEL[status as ActionStatus] || ACTION_STATUS_LABEL.OPEN;
}

/**
 * Plan-level honesty note surfaced verbatim by the UI (the same pattern the
 * follow-up Centre uses for its reminder policy).
 */
export const PLAN_PROGRESS_POLICY_NOTE =
  'Plan progress is derived on the server from stored goal statuses at read time — ' +
  'no completion percentage is stored or client-supplied. The percentage counts ' +
  'COMPLETED goals over all non-cancelled goals (a fully achieved plan reads 100%); ' +
  'cancelled goals are excluded and reported separately. Overdue and due-soon ' +
  'states come from the same calendar engine as mentor follow-ups. Goals send no ' +
  'notifications by themselves; dated actions and their reminders live in the ' +
  'Follow-up Centre. No email or SMS is sent.';
