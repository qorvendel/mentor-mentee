/**
 * MEETING NOTIFICATION SYNCHRONISATION — SINGLE SOURCE OF TRUTH
 * ---------------------------------------------------------------------------
 * This is the only place that creates/updates/removes the automatic meeting
 * notices. It is invoked from three callers:
 *
 *   1. `scheduleMeetingNotificationSync()`  - automatically, on server start and
 *      then on a fixed interval, so reminders genuinely fire without any human
 *      pressing a button.
 *   2. `POST /api/notifications/trigger-saturday-reminders` - the manual
 *      admin/HOD re-sync, for the rare case an operator wants to force it.
 *   3. Tests, which call `syncMeetingNotifications()` directly.
 *
 * Correctness rules:
 *  - The stored `Meeting.meetingDate` is the only source of the notice wording.
 *    Nothing here assumes the meeting is on a Saturday.
 *  - Sync is IDEMPOTENT. It is keyed on (user, meetingId), so running it many
 *    times updates the same notice instead of creating duplicates.
 *  - A meeting that is no longer upcoming has its notices REMOVED, so a stale
 *    "upcoming" reminder can never be shown after the meeting has passed.
 */
import {
  Notification,
  MentorAssignment,
  SystemSetting,
  Meeting,
} from '../../models/index.js';
import { notificationDedupeKey } from '../../models/Notification.model.js';
import { describeMeetingDate, formatMeetingDate } from '../../utils/meetingDate.util.js';
import { toIdString } from '../../utils/access.util.js';

const AUTO_MEETING_TYPES = [
  'MEETING_TODAY_SATURDAY',
  'MEETING_REMINDER_FRIDAY',
  'MEETING_REMINDER',
];

/** How often the automatic re-sync runs. The sync is idempotent and cheap. */
const DEFAULT_SYNC_INTERVAL_MS = 60 * 60 * 1000; // hourly

function syncIntervalMs(): number {
  // Overridable so the runtime-verification harness can observe a real
  // unattended scheduler tick instead of only the manual endpoint.
  const raw = Number(process.env.MEETING_SYNC_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 200 ? raw : DEFAULT_SYNC_INTERVAL_MS;
}

export interface IMeetingSyncResult {
  createdCount: number;
  updatedCount: number;
  clearedCount: number;
  skippedNoMeeting: number;
}

export async function syncMeetingNotifications(): Promise<IMeetingSyncResult> {
  const settings = await SystemSetting.find({
    key: { $in: ['saturday_meeting_time', 'saturday_meeting_location'] },
  });
  const settingsMap = Object.fromEntries(settings.map((s) => [s.key, s.value]));
  const defaultTime = settingsMap['saturday_meeting_time'] || '10:30 AM';
  const defaultLocation = settingsMap['saturday_meeting_location'] || 'Faculty Cabin';

  const activeAssignments = await MentorAssignment.find({ status: 'ACTIVE' })
    .populate('student')
    .populate({ path: 'mentor', populate: { path: 'user' } });

  // Assignment history is needed for cleanup: a notice held by a former mentor
  // must not survive a reassignment just because that mentor is no longer in
  // the ACTIVE loop below.
  const allAssignments = await MentorAssignment.find({})
    .populate('student')
    .populate({ path: 'mentor', populate: { path: 'user' } });
  const mentorUsersByStudent = new Map<string, Set<string>>();
  for (const asg of allAssignments as any[]) {
    const studentKey = String(asg.student?._id || asg.student || '');
    const mentorUserId = asg.mentor?.user?._id ? String(asg.mentor.user._id) : '';
    if (!studentKey || !mentorUserId) continue;
    if (!mentorUsersByStudent.has(studentKey)) mentorUsersByStudent.set(studentKey, new Set());
    mentorUsersByStudent.get(studentKey)!.add(mentorUserId);
  }

  let createdCount = 0;
  let updatedCount = 0;
  let clearedCount = 0;
  let skippedNoMeeting = 0;

  for (const asg of activeAssignments as any[]) {
    const student = asg.student;
    const mentorUser = asg.mentor?.user;
    const studentUserId = toIdString(student?.user);
    const mentorUserId = toIdString(mentorUser?._id ?? asg.mentor?.user);
    if (!student || !studentUserId || !mentorUserId) continue;

    // The most recent meeting record for this student is the source of truth.
    const meeting = await Meeting.findOne({ student: student._id })
      .sort({ meetingDate: -1, createdAt: -1 })
      .select('_id meetingDate meetingTime location')
      .lean();

    if (!meeting) {
      skippedNoMeeting++;
      continue;
    }

    const meetingId = String(meeting._id);
    const label = describeMeetingDate(meeting.meetingDate);
    const time = meeting.meetingTime || defaultTime;
    const location = meeting.location || defaultLocation;
    const dateText = formatMeetingDate(meeting.meetingDate);

    // Remove any previously generated notice for this meeting (all phases).
    const staleFilter: Record<string, unknown> = {
      relatedEntity: 'MEETING',
      relatedEntityId: meetingId,
      type: { $in: AUTO_MEETING_TYPES },
    };

    // The newest meeting is the only valid one for this student. Older meeting
    // notices — including copies held by a previous mentor — are stale even
    // though the old meeting id is no longer visited by the loop.
    const allStudentMeetings = (await Meeting.find({ student: student._id })
      .select('_id')
      .lean()) as any[];
    const olderMeetingIds = allStudentMeetings
      .map((m) => String(m._id))
      .filter((id) => id !== meetingId);
    if (olderMeetingIds.length > 0) {
      const oldNoticeFilter = {
        relatedEntity: 'MEETING',
        relatedEntityId: { $in: olderMeetingIds },
        type: { $in: AUTO_MEETING_TYPES },
      };
      // Older meeting rows are superseded for everyone (student and any
      // current/former mentor recipients). Remove them globally by meeting id
      // so stale "upcoming" notices cannot survive reassignment/history edges.
      const removedOld = await Notification.deleteMany(oldNoticeFilter as any);
      clearedCount += removedOld.deletedCount || 0;
    }

    // Also remove stale meeting notices already addressed to the current
    // recipients when their meeting id is not the latest one (e.g. a notice
    // inserted before sync ran, or a previous mentor copy that is no longer in
    // the historical recipient set because assignments were compacted).
    const currentRecipientStale = {
      relatedEntity: 'MEETING',
      type: { $in: AUTO_MEETING_TYPES },
      $or: [
        { relatedEntityId: { $ne: meetingId } },
        { relatedEntityId: { $exists: false } },
      ],
    } as Record<string, unknown>;
    const staleStudent = await Notification.deleteMany({ ...currentRecipientStale, user: studentUserId });
    const staleMentor = await Notification.deleteMany({ ...currentRecipientStale, user: mentorUserId });
    clearedCount += (staleStudent.deletedCount || 0) + (staleMentor.deletedCount || 0);

    if (!label.isUpcoming) {
      // Past meeting: must not be presented as current/upcoming.
      const res1 = await Notification.deleteMany({ ...staleFilter, user: studentUserId });
      const res2 = await Notification.deleteMany({ ...staleFilter, user: mentorUserId });
      if ((res1.deletedCount || 0) + (res2.deletedCount || 0) > 0) clearedCount++;
      continue;
    }

    const noticeType =
      label.phase === 'TODAY'
        ? 'MEETING_TODAY_SATURDAY'
        : label.phase === 'TOMORROW'
          ? 'MEETING_REMINDER_FRIDAY'
          : 'MEETING_REMINDER';

    const studentBody = `${label.description} Time: ${time}. Venue: ${location}.`;
    const mentorBody = `${label.description} Mentee: ${student.fullName} (${student.registerNumber}). Time: ${time}. Venue: ${location}.`;

    // Event identity per recipient (Step 16): one meeting + one person + one
    // notice type maps to exactly one row, so repeated sweeps can never stack.
    const studentKey = notificationDedupeKey(studentUserId, noticeType, 'MEETING', meetingId);
    const mentorKey = notificationDedupeKey(mentorUserId, noticeType, 'MEETING', meetingId);

    const existingStudent =
      (await Notification.findOne({ ...staleFilter, user: studentUserId })) ||
      (studentKey ? await Notification.findOne({ dedupeKey: studentKey }) : null);
    const existingMentor =
      (await Notification.findOne({ ...staleFilter, user: mentorUserId })) ||
      (mentorKey ? await Notification.findOne({ dedupeKey: mentorKey }) : null);

    if (existingStudent) {
      // Only re-alert when the notice content actually changed. Resetting
      // `isRead` unconditionally would make the hourly scheduler mark a
      // notice unread again after the student had already read it.
      const changed =
        existingStudent.title !== label.title ||
        existingStudent.message !== studentBody ||
        existingStudent.type !== noticeType;
      existingStudent.title = label.title;
      existingStudent.message = studentBody;
      existingStudent.type = noticeType;
      existingStudent.dedupeKey = studentKey || undefined;
      if (changed) existingStudent.isRead = false;
      await existingStudent.save();
      updatedCount++;
    } else {
      await Notification.create({
        user: studentUserId,
        title: label.title,
        message: studentBody,
        type: noticeType,
        relatedEntity: 'MEETING',
        relatedEntityId: meetingId,
        dedupeKey: studentKey || undefined,
      });
      createdCount++;
    }

    if (existingMentor) {
      const mentorChanged =
        existingMentor.title !== label.title ||
        existingMentor.message !== mentorBody ||
        existingMentor.type !== noticeType;
      existingMentor.title = label.title;
      existingMentor.message = mentorBody;
      existingMentor.type = noticeType;
      existingMentor.dedupeKey = mentorKey || undefined;
      if (mentorChanged) existingMentor.isRead = false;
      await existingMentor.save();
      updatedCount++;
    } else {
      await Notification.create({
        user: mentorUserId,
        title: label.title,
        message: mentorBody,
        type: noticeType,
        relatedEntity: 'MEETING',
        relatedEntityId: meetingId,
        dedupeKey: mentorKey || undefined,
      });
      createdCount++;
    }

    // `dateText` is intentionally resolved above so the formatter stays the one
    // place that turns a stored date into display text.
    void dateText;
  }

  return { createdCount, updatedCount, clearedCount, skippedNoMeeting };
}

let timer: NodeJS.Timeout | null = null;

/**
 * Start automatic reminder synchronisation. Safe to call once at boot.
 * Never throws: a failed sync is logged and retried on the next tick, because a
 * scheduler crash must not take the HTTP server down with it.
 */
export function scheduleMeetingNotificationSync(): void {
  if (timer) return;

  const run = async (reason: string) => {
    try {
      const result = await syncMeetingNotifications();
      if (result.createdCount || result.updatedCount || result.clearedCount) {
        console.log(
          `[meeting-reminders] ${reason}: ${result.createdCount} created, ` +
            `${result.updatedCount} updated, ${result.clearedCount} cleared, ` +
            `${result.skippedNoMeeting} assignment(s) without a meeting`
        );
      }
    } catch (err: any) {
      console.error(`[meeting-reminders] ${reason} failed:`, err?.message || err);
    }
  };

  // Fire once shortly after boot so a restarted server self-heals its reminders.
  const interval = syncIntervalMs();
  setTimeout(() => void run('startup sync'), Math.min(1000, interval)).unref?.();
  timer = setInterval(() => void run('scheduled sync'), interval);
  timer.unref?.();
  console.log(`[meeting-reminders] automatic synchronisation armed (every ${interval} ms)`);
}

export function stopMeetingNotificationSync(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
