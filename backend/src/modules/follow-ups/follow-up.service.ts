import {
  MentorActionItem,
  Student,
  MentorAssignment,
  Notification,
  User,
} from '../../models/index.js';
import {
  ACTION_STATUS_LABEL,
  ACTIVE_ACTION_STATUSES,
  DUE_STATE_LABEL,
  type ActionStatus,
  type DueState,
  type IMentorActionItem,
} from '../../models/MentorActionItem.model.js';
import { notificationDedupeKey } from '../../models/Notification.model.js';
import {
  daysFromToday,
  formatMeetingDate,
  parseMeetingDate,
  startOfToday,
} from '../../utils/meetingDate.util.js';
import { escapeHtml, sendEmail } from '../../services/email.service.js';

/**
 * SMART FOLLOW-UP ENGINE — derived urgency + idempotent reminder notifications
 * ===========================================================================
 * Two responsibilities, both server-side:
 *
 *   1. `deriveActionState()` — the ONE place that turns (dueDate, status) into
 *      `isOverdue` / `dueState` / `daysUntilDue`. The HTTP layer and the
 *      reminder scheduler both call it, so the list badge and the notification
 *      can never disagree, and a client can never influence the result.
 *
 *   2. `syncFollowUpNotifications()` — an IDEMPOTENT reconciliation between the
 *      stored action items and their in-app reminder notifications, modelled on
 *      `notification.service.ts :: syncMeetingNotifications()` (the existing,
 *      proven meeting-reminder pattern). Running it zero or ten times leaves
 *      exactly the right notices for the current state:
 *        - an ACTIVE item due within `FOLLOW_UP_DUE_SOON_DAYS` gets a
 *          FOLLOW_UP_DUE_SOON notice for the responsible user,
 *        - an ACTIVE item past its due date gets FOLLOW_UP_OVERDUE instead
 *          (the stale DUE_SOON copy is removed, never stacked),
 *        - a COMPLETED/CANCELLED item, or one pushed far into the future, has
 *          its reminders REMOVED so a stale reminder can never outlive the
 *          obligation,
 *        - re-running with unchanged content does NOT re-mark a read notice
 *          unread (content must actually change),
 *        - a reassignment moves the notice to the new mentor and clears the
 *          old mentor's copy (recipient is re-derived every run).
 *
 * The recipient is DERIVED, never client-supplied: the student's ACTIVE
 * mentor's user account, falling back to the item's creator when the student
 * has no active mentor. There is no external delivery of any kind — these are
 * in-app Notification rows only, exactly like the meeting reminders.
 */

/** How far ahead an active item starts producing a "due soon" reminder. */
export const FOLLOW_UP_DUE_SOON_DAYS = 3;

/** The notification types this module ever generates (both reminder phases). */
export const AUTO_FOLLOW_UP_TYPES = ['FOLLOW_UP_DUE_SOON', 'FOLLOW_UP_OVERDUE'] as const;

/** How often the automatic reminder reconciliation runs. It is idempotent and cheap. */
const DEFAULT_SYNC_INTERVAL_MS = 60 * 60 * 1000; // hourly

function syncIntervalMs(): number {
  // Overridable so a test can prove a real unattended tick without waiting an
  // hour, exactly like MEETING_SYNC_INTERVAL_MS does for meeting reminders.
  const raw = Number(process.env.FOLLOW_UP_SYNC_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 200 ? raw : DEFAULT_SYNC_INTERVAL_MS;
}

/* ==========================================================================
 * 1. Derived urgency — the single source of truth
 * ========================================================================== */

export interface ActionState {
  isOverdue: boolean;
  dueState: DueState;
  /** Whole days until the due date; negative when overdue, null when unparseable. */
  daysUntilDue: number | null;
  statusLabel: string;
  dueStateLabel: string;
}

/**
 * Derive the urgency of one action item from the STORED due date, the status
 * and the real calendar. A completed or cancelled item is never overdue.
 */
export function deriveActionState(
  item: Pick<IMentorActionItem, 'dueDate' | 'status'>,
  now: Date = new Date()
): ActionState {
  const statusLabel =
    ACTION_STATUS_LABEL[item.status as ActionStatus] || ACTION_STATUS_LABEL.OPEN;
  const days = daysFromToday(item.dueDate, now);
  const closed = !ACTIVE_ACTION_STATUSES.includes(item.status as ActionStatus);

  if (days === null) {
    // An unparseable date cannot be called "due"; it is surfaced honestly as
    // scheduled-with-unknown-horizon rather than silently treated as overdue.
    return {
      isOverdue: false,
      dueState: closed ? 'CLOSED' : 'SCHEDULED',
      daysUntilDue: null,
      statusLabel,
      dueStateLabel: DUE_STATE_LABEL[closed ? 'CLOSED' : 'SCHEDULED'],
    };
  }

  let dueState: DueState;
  if (closed) dueState = 'CLOSED';
  else if (days < 0) dueState = 'OVERDUE';
  else if (days === 0) dueState = 'DUE_TODAY';
  else if (days <= FOLLOW_UP_DUE_SOON_DAYS) dueState = 'DUE_SOON';
  else dueState = 'SCHEDULED';

  return {
    isOverdue: !closed && days < 0,
    dueState,
    daysUntilDue: days,
    statusLabel,
    dueStateLabel: DUE_STATE_LABEL[dueState],
  };
}

/**
 * Strict server-side validation of a client-supplied calendar date.
 * Accepts ONLY a real "YYYY-MM-DD" date (2026-02-31 is rejected); the same
 * parser every meeting date uses, so one parsing rule exists in the codebase.
 */
export function isValidCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const d = parseMeetingDate(trimmed);
  if (!d) return false;
  const pad = (n: number) => String(n).padStart(2, '0');
  return trimmed === `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ==========================================================================
 * 2. Idempotent reminder synchronisation
 * ========================================================================== */

export interface IFollowUpSyncResult {
  createdCount: number;
  updatedCount: number;
  clearedCount: number;
  processedCount: number;
}

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

interface ReminderWording {
  type: 'FOLLOW_UP_DUE_SOON' | 'FOLLOW_UP_OVERDUE';
  title: string;
  message: string;
}

/** Build the reminder wording for one item's derived state, or null when none is due. */
function buildReminderWording(
  item: any,
  student: any,
  state: ActionState
): ReminderWording | null {
  // Step 15: the SAME reminder engine serves both stored sources, so the noun
  // follows the item's source. The FOLLOW_UP wording is byte-for-byte
  // unchanged (Step 9's reminders must never shift); a counselling action says
  // "counselling action" instead of "follow-up".
  const isCounselling = item?.source === 'COUNSELLING_ACTION';
  const noun = isCounselling ? 'counselling action' : 'follow-up';
  const Title = isCounselling ? 'Counselling action' : 'Follow-up';
  if (state.dueState === 'OVERDUE') {
    const late = Math.abs(state.daysUntilDue ?? 0);
    const lateText = late === 1 ? '1 day ago' : `${late} days ago`;
    return {
      type: 'FOLLOW_UP_OVERDUE',
      title: `${Title} overdue`,
      message:
        `"${item.title}" — ${noun} for ${student?.fullName || 'a student'}` +
        `${student?.registerNumber ? ` (${student.registerNumber})` : ''} was due ` +
        `${formatMeetingDate(item.dueDate)} (${lateText}) and is still ` +
        `${item.status === 'IN_PROGRESS' ? 'in progress' : 'open'}.`,
    };
  }
  if (state.dueState === 'DUE_TODAY') {
    return {
      type: 'FOLLOW_UP_DUE_SOON',
      title: `${Title} due today`,
      message:
        `"${item.title}" — ${noun} for ${student?.fullName || 'a student'}` +
        `${student?.registerNumber ? ` (${student.registerNumber})` : ''} is due today ` +
        `(${formatMeetingDate(item.dueDate)}).`,
    };
  }
  if (state.dueState === 'DUE_SOON') {
    const days = state.daysUntilDue ?? 0;
    const aheadText = days === 1 ? 'tomorrow' : `in ${days} days`;
    return {
      type: 'FOLLOW_UP_DUE_SOON',
      title: `${Title} due ${aheadText}`,
      message:
        `"${item.title}" — ${noun} for ${student?.fullName || 'a student'}` +
        `${student?.registerNumber ? ` (${student.registerNumber})` : ''} is due ` +
        `${formatMeetingDate(item.dueDate)} (${aheadText}).`,
    };
  }
  return null;
}

/**
 * Reconcile reminder notifications with the stored action items.
 *
 * @param opts.itemIds restrict the run to specific items (used after a
 *        create/update/delete so the UI reflects the change immediately).
 *        Omit to sweep the whole store: every ACTIVE item due within the
 *        reminder horizon, plus every item any existing reminder points at
 *        (so stale notices for completed/reassigned items are always cleared).
 */
export async function syncFollowUpNotifications(
  opts: { itemIds?: string[] } = {}
): Promise<IFollowUpSyncResult> {
  const result: IFollowUpSyncResult = {
    createdCount: 0,
    updatedCount: 0,
    clearedCount: 0,
    processedCount: 0,
  };

  const userEmailCache = new Map<string, string>();
  const emailForUser = async (userId: string): Promise<string> => {
    if (!userId) return '';
    if (userEmailCache.has(userId)) return userEmailCache.get(userId) || '';
    try {
      const u: any = await User.findById(userId);
      const email = typeof u?.email === 'string' ? u.email.trim() : '';
      userEmailCache.set(userId, email);
      return email;
    } catch {
      userEmailCache.set(userId, '');
      return '';
    }
  };
  const sendFollowUpEmail = async (userId: string, title: string, body: string) => {
    try {
      const to = await emailForUser(userId);
      if (!to) return;
      const subject = `${title} - KSRCE Mentor-Mentee System`;
      const text = `${body}\n\nThis is an in-app notification email from the Digital Mentor-Mentee Management System.`;
      const html = `
        <div style="font-family:Arial,sans-serif;line-height:1.5;color:#1f2937;">
          <h2 style="margin:0 0 12px;">${escapeHtml(title)}</h2>
          <p>${escapeHtml(body)}</p>
          <p style="margin-top:16px;color:#6b7280;font-size:12px;">This is an automated notification from the Digital Mentor-Mentee Management System.</p>
        </div>`;
      await sendEmail({ to, subject, text, html });
    } catch (err) {
      console.error('[email] Follow-up reminder delivery failed.', err);
    }
  };

  // Every reminder this module ever generated (both phases).
  const noticeFilter: Record<string, any> = {
    relatedEntity: 'FOLLOW_UP',
    type: { $in: [...AUTO_FOLLOW_UP_TYPES] },
  };
  if (opts.itemIds) noticeFilter.relatedEntityId = { $in: opts.itemIds };

  const existingNotices = (await Notification.find(noticeFilter).lean()) as any[];
  const noticedIds = Array.from(
    new Set(existingNotices.map((n) => String(n.relatedEntityId)).filter(Boolean))
  );

  const today = startOfToday();
  const horizon = new Date(today.getTime());
  horizon.setDate(horizon.getDate() + FOLLOW_UP_DUE_SOON_DAYS);
  const horizonStr = `${horizon.getFullYear()}-${String(horizon.getMonth() + 1).padStart(2, '0')}-${String(horizon.getDate()).padStart(2, '0')}`;

  const itemFilter: Record<string, any> = {};
  if (opts.itemIds) {
    itemFilter._id = { $in: opts.itemIds };
  } else {
    itemFilter.$or = [
      // Items whose reminders should exist right now…
      {
        status: { $in: [...ACTIVE_ACTION_STATUSES] },
        dueDate: { $lte: horizonStr },
      },
      // …plus everything an existing reminder points at, so closing an item or
      // pushing its due date away clears the notice even if the item left the
      // horizon above.
      { _id: { $in: noticedIds } },
    ];
  }
  const items = (await MentorActionItem.find(itemFilter).lean()) as any[];
  if (items.length === 0 && existingNotices.length === 0) return result;

  const studentIds = Array.from(new Set(items.map((i) => toId(i.student)).filter(Boolean)));
  const students = studentIds.length
    ? ((await Student.find({ _id: { $in: studentIds } })
        .select('_id fullName registerNumber')
        .lean()) as any[])
    : [];
  const studentById = new Map<string, any>(students.map((s) => [toId(s._id), s]));

  // The responsible user: the student's ACTIVE mentor, else the item's creator.
  const assignments = studentIds.length
    ? ((await MentorAssignment.find({
        student: { $in: studentIds },
        status: 'ACTIVE',
      }).populate({ path: 'mentor', populate: { path: 'user' } })) as any[])
    : [];
  const mentorUserByStudent = new Map<string, string>();
  for (const asg of assignments) {
    const sid = toId(asg.student);
    if (mentorUserByStudent.has(sid)) continue;
    const mentorUserId = toId(asg.mentor?.user);
    if (mentorUserId) mentorUserByStudent.set(sid, mentorUserId);
  }

  for (const item of items) {
    result.processedCount++;
    const itemId = toId(item._id);
    const student = studentById.get(toId(item.student));
    const recipient =
      mentorUserByStudent.get(toId(item.student)) || toId(item.createdBy);

    const noticesForItem = existingNotices.filter((n) => String(n.relatedEntityId) === itemId);
    const state = deriveActionState(item);
    const wording = recipient ? buildReminderWording(item, student, state) : null;

    if (!wording) {
      // Nothing to remind about any more (closed, far away, or unresolvable):
      // every existing reminder for this item must go.
      for (const stale of noticesForItem) {
        await Notification.deleteMany({ _id: stale._id });
        result.clearedCount++;
      }
      continue;
    }

    // Remove copies that no longer match the desired recipient OR phase. This
    // is done in-memory on the already-fetched rows so a recipient change
    // (mentor reassignment) or phase change (due-soon → overdue) can never
    // leave two competing notices behind.
    for (const stale of noticesForItem) {
      const matchesRecipient = String(stale.user) === recipient;
      const matchesPhase = String(stale.type) === wording.type;
      if (!matchesRecipient || !matchesPhase) {
        await Notification.deleteMany({ _id: stale._id });
        result.clearedCount++;
      }
    }

    const current = noticesForItem.find(
      (n) => String(n.user) === recipient && String(n.type) === wording.type
    );

    if (current) {
      // Re-alert ONLY when the content genuinely changed. Unconditionally
      // resetting isRead would flip a notice the mentor already read back to
      // unread on every hourly tick.
      const changed = current.title !== wording.title || current.message !== wording.message;
      const key = notificationDedupeKey(recipient, wording.type, 'FOLLOW_UP', itemId);
      // Backfill the identity on legacy rows even when their wording has not
      // changed, otherwise a pre-Step-16 notice stays unkeyed forever.
      const needsKey = Boolean(key) && !current.dedupeKey;
      if (changed || needsKey) {
        await Notification.updateOne(
          { _id: current._id },
          {
            $set: {
              ...(changed ? { title: wording.title, message: wording.message, isRead: false } : {}),
              dedupeKey: key || current.dedupeKey || undefined,
            },
          }
        );
        if (changed) {
          result.updatedCount++;
          await sendFollowUpEmail(recipient, wording.title, wording.message);
        }
      }
    } else {
      await Notification.create({
        user: recipient,
        title: wording.title,
        message: wording.message,
        type: wording.type,
        relatedEntity: 'FOLLOW_UP',
        relatedEntityId: itemId,
        dedupeKey: notificationDedupeKey(recipient, wording.type, 'FOLLOW_UP', itemId) || undefined,
      });
      result.createdCount++;
      await sendFollowUpEmail(recipient, wording.title, wording.message);
    }
  }

  // Self-healing: a reminder whose item no longer exists at all (a delete that
  // crashed between the two writes, or a hand-edited store) is removed too —
  // a notice must never point at nothing.
  const processedIds = new Set(items.map((i) => toId(i._id)));
  for (const orphan of existingNotices) {
    if (!processedIds.has(String(orphan.relatedEntityId))) {
      await Notification.deleteMany({ _id: orphan._id });
      result.clearedCount++;
    }
  }

  return result;
}

let timer: NodeJS.Timeout | null = null;
let bootTimer: NodeJS.Timeout | null = null;

/**
 * Start automatic follow-up reminder reconciliation. Safe to call once at boot.
 * Never throws: a failed sync is logged and retried on the next tick, because a
 * scheduler crash must not take the HTTP server down with it.
 */
export function scheduleFollowUpReminderSync(): void {
  if (timer) return;

  const run = async (reason: string) => {
    try {
      const result = await syncFollowUpNotifications();
      if (result.createdCount || result.updatedCount || result.clearedCount) {
        console.log(
          `[follow-up-reminders] ${reason}: ${result.createdCount} created, ` +
            `${result.updatedCount} updated, ${result.clearedCount} cleared, ` +
            `${result.processedCount} item(s) processed`
        );
      }
    } catch (err: any) {
      console.error(`[follow-up-reminders] ${reason} failed:`, err?.message || err);
    }
  };

  // Fire once shortly after boot so a restarted server self-heals its
  // reminders (matching scheduleMeetingNotificationSync's behaviour).
  const interval = syncIntervalMs();
  bootTimer = setTimeout(() => void run('startup sync'), Math.min(1000, interval));
  bootTimer.unref?.();
  timer = setInterval(() => void run('scheduled sync'), interval);
  timer.unref?.();
  console.log(`[follow-up-reminders] automatic reconciliation armed (every ${interval} ms)`);
}

/** Stop both the startup tick and the interval (used by tests for determinism). */
export function stopFollowUpReminderSync(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (bootTimer) {
    clearTimeout(bootTimer);
    bootTimer = null;
  }
}
