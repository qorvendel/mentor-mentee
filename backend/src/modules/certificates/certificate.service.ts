import { AuditLog } from '../../models/index.js';

/**
 * CERTIFICATE INTELLIGENCE (STEP 13) — shared helpers
 * ===========================================================================
 * Two responsibilities, both read-only:
 *
 *   1. `loadCertificateHistory()` — the per-record status timeline, DERIVED
 *      from the immutable AuditLog (the one trail every write path already
 *      stamps). History is never stored on the certificate record itself, so
 *      no client and no later edit can rewrite it, and the certificate-visibility
 *      and record-state contracts stay the single authority on what a status
 *      MEANS while this module only reports what HAPPENED.
 *
 *   2. Presentation labels for the audit actions that touch a certificate, so
 *      the timeline reads as sentences instead of enum values.
 *
 * Nothing here computes points, ranks or verification decisions — those belong
 * to the leaderboard engine and the record-permission state machine.
 */

/** Audit actions that can appear on a certificate's timeline, in label form. */
export const CERTIFICATE_HISTORY_LABEL: Record<string, string> = {
  UPLOAD_DOCUMENT: 'Uploaded (lands in Pending automatically)',
  UPDATE_DOCUMENT: 'Record details edited by the student',
  SUBMIT_DOCUMENT: 'Submitted for mentor review',
  APPROVE_DOCUMENT: 'Approved by mentor — student may edit and resubmit',
  VERIFY_DOCUMENT: 'Verified by mentor — permanently locked',
  REJECT_DOCUMENT: 'Sent back by mentor — student may correct and resubmit',
  DELETE_DOCUMENT: 'Record deleted',
  CREATE_STUDENT_PROGRESS: 'Uploaded through My Progress (lands in Pending automatically)',
  UPDATE_STUDENT_PROGRESS: 'Achievement details edited by the student',
  SUBMIT_STUDENT_PROGRESS: 'Submitted for mentor review',
  VERIFY_STUDENT_PROGRESS: 'Reviewed by mentor',
  DELETE_STUDENT_PROGRESS: 'Record deleted',
};

export interface CertificateHistoryEntry {
  at: string | null;
  action: string;
  actionLabel: string;
  from: string | null;
  to: string | null;
  byName: string;
  byRole: string;
  rejectionReason: string;
}

/**
 * The status timeline for ONE certificate record, oldest first. Entries with
 * no recognisable action are omitted rather than shown as mystery rows; an
 * entry whose actor name was never captured is shown with an honest
 * "Unknown (system)" rather than being dropped.
 */
export async function loadCertificateHistory(
  entityId: string,
  entities: string[]
): Promise<CertificateHistoryEntry[]> {
  const rows = (await AuditLog.find({
    entity: { $in: entities },
    entityId,
  })
    .sort({ createdAt: 1 })
    .lean()) as any[];

  return rows
    .filter((row) => CERTIFICATE_HISTORY_LABEL[String(row.action)] !== undefined)
    .map((row) => ({
      at: row.createdAt ? new Date(row.createdAt).toISOString() : null,
      action: String(row.action),
      actionLabel: CERTIFICATE_HISTORY_LABEL[String(row.action)],
      from: row.details?.from ? String(row.details.from) : null,
      to: row.details?.to ? String(row.details.to) : null,
      byName: row.userName ? String(row.userName) : 'Unknown (system)',
      byRole: row.role ? String(row.role) : '',
      rejectionReason: row.details?.rejectionReason ? String(row.details.rejectionReason) : '',
    }));
}
