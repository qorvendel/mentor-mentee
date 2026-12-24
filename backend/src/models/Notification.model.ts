import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoNotification } from '../mongodb/models/Notification.model.js';

export type NotificationType =
  | 'MEETING_REMINDER'
  | 'MEETING_PENDING'
  | 'PROFILE_COMPLETION'
  | 'REASSIGNMENT'
  | 'GENERAL'
  | 'MENTOR_ASSIGNMENT'
  | 'SYSTEM_ANNOUNCEMENT'
  | 'MEETING_REMINDER_FRIDAY'
  | 'MEETING_TODAY_SATURDAY'
  | 'FACULTY_NOTIFICATION'
  | 'FOLLOW_UP_DUE_SOON'
  | 'FOLLOW_UP_OVERDUE'
  | 'PASSWORD_RESET_REQUEST'
  | 'PASSWORD_RESET_COMPLETED'
  | 'PASSWORD_RESET_REJECTED';

export interface INotification extends LocalDocument {
  user: LocalId;
  title: string;
  message: string;
  type: NotificationType | string;
  isRead: boolean;
  relatedEntity?: string;
  relatedEntityId?: string;
  actionUrl?: string;
  scheduledFor?: Date;
  /**
   * Faculty -> HOD notices only. The department is stamped server-side from the
   * sender's own Faculty record, never from the request body, and it is the
   * field every department-scoped read filters on. Every other notification
   * type leaves it undefined.
   */
  department?: LocalId;
  /** Faculty record id of the sender (denormalised so the sent list needs no join). */
  facultyId?: string;
  /** Sender display name at send time. */
  facultyName?: string;
  /**
   * Why this particular copy exists. One logical send produces one document per
   * recipient, so the author's "sent" list filters to the HOD copies instead of
   * listing the same notice once for every recipient.
   */
  recipientRole?: string;
  /**
   * Stable identity of the EVENT this notice announces, for ONE recipient:
   * `<userId>|<type>|<relatedEntity>|<relatedEntityId>`. The automatic producers
   * (the meeting sweep and the follow-up/counselling-action reminder sweep) stamp
   * it on every row they create, so the same event+recipient can never produce a
   * second notification — and the Notification Centre can prove that uniqueness.
   * Left undefined for one-off human notices (e.g. a faculty -> HOD message),
   * which legitimately repeat per send.
   */
  dedupeKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    user: {
      type: 'ObjectId',
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      default: 'GENERAL',
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    relatedEntity: {
      type: String,
    },
    relatedEntityId: {
      type: String,
    },
    actionUrl: {
      type: String,
    },
    scheduledFor: {
      type: Date,
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
      index: true,
    },
    facultyId: {
      type: String,
      index: true,
    },
    facultyName: {
      type: String,
    },
    recipientRole: {
      type: String,
      index: true,
    },
    dedupeKey: {
      type: String,
      index: true,
      // Sparse by the local store's own rule: rows without a key are skipped,
      // so one-off human notices remain unrestricted while two automatic
      // reminders can never claim the same event+recipient identity.
      unique: true,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
NotificationSchema.index({ user: 1, isRead: 1 });
NotificationSchema.index({ createdAt: -1 });
NotificationSchema.index({ department: 1, isRead: 1 });

/** Local store stays first writer; MongoNotification receives opt-in write-through. */
export const Notification = defineHybridModel<INotification>(
  'Notification',
  defineModel<INotification>('Notification', NotificationSchema),
  MongoNotification
);

/**
 * Stable identity of the EVENT a notification announces, for ONE recipient:
 * `<userId>|<type>|<relatedEntity>|<relatedEntityId>`.
 *
 * The automatic producers stamp this on every row they create so the same
 * event+recipient maps to a single identity, and the Notification Centre can
 * assert that no two rows share one. Returns null for notices not tied to a
 * specific entity (one-off human notices), which legitimately repeat per send.
 */
export function notificationDedupeKey(
  user: unknown,
  type: string,
  relatedEntity?: string | null,
  relatedEntityId?: string | null
): string | null {
  const userId =
    user && typeof user === 'object' && '_id' in (user as any) && (user as any)._id !== undefined
      ? String((user as any)._id)
      : user === null || user === undefined || user === ''
        ? ''
        : typeof user === 'object'
          ? ''
          : String(user);
  const entity = (relatedEntity || '').trim();
  const entityId = (relatedEntityId || '').trim();
  if (!userId || !entity || !entityId) return null;
  return `${userId}|${String(type)}|${entity}|${entityId}`;
}
