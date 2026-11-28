/**
 * STUDENT GROWTH TIMELINE — pure aggregation engine (Step 4)
 * ===========================================================================
 * Merges a single student's ACTUAL records — internal marks (Step 1 engine),
 * semester results, counselling sessions, achievements, certificates, skill /
 * progress records, early-warning mentor follow-ups and cleared-arrear
 * milestones — into ONE chronologically sorted list of timeline events.
 *
 * HARD RULES (enforced here, unit-testable in isolation):
 *   1. Nothing is fabricated. Every event is derived from a stored record.
 *   2. A missing date is surfaced as `date: null` / `hasDate: false` — it is
 *      NEVER replaced with an invented or "now" timestamp.
 *   3. The same underlying fact reachable through two APIs is emitted once
 *      (see `dedupeEvents` + the achievement↔certificate document link).
 *   4. Dated events sort newest-first; undated events follow, deterministically.
 *   5. Counselling narrative that the caller's role may not see is omitted and
 *      the event is flagged `restricted: true` so the UI can explain why.
 *
 * This module has no Express / database imports so it can be exercised directly
 * by the test suite with hand-built records.
 */

import {
  buildSubjectPerformance,
  type SubjectPerformance,
} from '../academic-performance/academic-performance.service.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';
import {
  WARNING_TYPE_LABEL,
  FOLLOW_UP_STATUS_LABEL,
  type WarningType,
  type FollowUpStatus,
} from '../../models/EarlyWarningFollowUp.model.js';

/* ==========================================================================
 * Event taxonomy
 * ========================================================================== */

export const GROWTH_EVENT_TYPES = [
  'ACADEMIC_MARK',
  'ACADEMIC_RESULT',
  'ACADEMIC_IMPROVEMENT',
  'COUNSELLING',
  'ACHIEVEMENT',
  'CERTIFICATE',
  'SKILL',
  'FOLLOW_UP',
  'MILESTONE',
] as const;

export type GrowthEventType = (typeof GROWTH_EVENT_TYPES)[number];

export const GROWTH_EVENT_TYPE_LABEL: Record<GrowthEventType, string> = {
  ACADEMIC_MARK: 'Academic marks',
  ACADEMIC_RESULT: 'Semester result',
  ACADEMIC_IMPROVEMENT: 'Academic improvement',
  COUNSELLING: 'Counselling session',
  ACHIEVEMENT: 'Achievement',
  CERTIFICATE: 'Certificate',
  SKILL: 'Skill / progress',
  FOLLOW_UP: 'Mentor follow-up',
  MILESTONE: 'Growth milestone',
};

/** The five filter groups requested by the specification. */
export const GROWTH_FILTER_GROUPS = [
  'academic',
  'counselling',
  'achievements',
  'skills',
  'followups',
] as const;

export type GrowthFilterGroup = (typeof GROWTH_FILTER_GROUPS)[number];

export const GROWTH_GROUP_LABEL: Record<GrowthFilterGroup, string> = {
  academic: 'Academic progress',
  counselling: 'Counselling',
  achievements: 'Achievements & certificates',
  skills: 'Skills & milestones',
  followups: 'Mentor follow-ups',
};

/** Which filter group each event type belongs to. */
export const GROWTH_EVENT_GROUP: Record<GrowthEventType, GrowthFilterGroup> = {
  ACADEMIC_MARK: 'academic',
  ACADEMIC_RESULT: 'academic',
  ACADEMIC_IMPROVEMENT: 'academic',
  COUNSELLING: 'counselling',
  ACHIEVEMENT: 'achievements',
  CERTIFICATE: 'achievements',
  SKILL: 'skills',
  MILESTONE: 'skills',
  FOLLOW_UP: 'followups',
};

/** Deterministic tie-break order for events that share a date. */
const TYPE_ORDER: Record<GrowthEventType, number> = {
  MILESTONE: 0,
  ACADEMIC_RESULT: 1,
  ACADEMIC_IMPROVEMENT: 2,
  ACADEMIC_MARK: 3,
  COUNSELLING: 4,
  ACHIEVEMENT: 5,
  CERTIFICATE: 6,
  SKILL: 7,
  FOLLOW_UP: 8,
};

/* ==========================================================================
 * Public shapes
 * ========================================================================== */

export interface GrowthEventDetail {
  label: string;
  value: string;
}

export interface GrowthEventLink {
  /** Which source collection the record lives in. */
  kind: string;
  /** The original record id (or alert key) where one exists. */
  recordId: string;
  /** The student-profile tab the user can open to view the record. */
  tab: string;
  label: string;
}

export interface GrowthTimelineEvent {
  /** Stable identity (also the duplicate-prevention key). */
  id: string;
  type: GrowthEventType;
  typeLabel: string;
  group: GrowthFilterGroup;
  title: string;
  summary: string;
  /** ISO-8601 timestamp, or null when the source record has no usable date. */
  date: string | null;
  /** `YYYY-MM-DD` of `date`, or null. */
  dateOnly: string | null;
  hasDate: boolean;
  dateLabel: string;
  /** True when the record is verified/approved rather than pending. */
  verified: boolean;
  verificationLabel: string;
  details: GrowthEventDetail[];
  link: GrowthEventLink | null;
  /** True when sensitive fields were withheld because of the caller's role. */
  restricted: boolean;
}

export interface GrowthTimelineFiltersApplied {
  groups: GrowthFilterGroup[];
  types: GrowthEventType[];
  from: string | null;
  to: string | null;
  query: string;
  verifiedOnly: 'true' | 'false' | null;
}

export interface GrowthTimelineSummary {
  total: number;
  dated: number;
  undated: number;
  verified: number;
  pending: number;
  byType: Record<string, number>;
  byGroup: Record<string, number>;
  firstEventDate: string | null;
  lastEventDate: string | null;
}

export interface GrowthTimelineScope {
  role: string;
  /** Role-based scope label (e.g. "Assigned mentees"); set by the controller. */
  label: string;
  description: string;
  /** "REGISTER — Full name" identity of the timeline's subject. */
  studentLabel: string;
  canViewCounsellingNotes: boolean;
  canManageFollowUp: boolean;
  studentId: string;
  registerNumber: string;
  fullName: string;
  departmentName: string;
  batchName: string;
  section: string;
  year: number | null;
  mentorName: string;
}

export interface GrowthTimeline {
  scope: GrowthTimelineScope;
  summary: GrowthTimelineSummary;
  filters: {
    applied: GrowthTimelineFiltersApplied;
    returned: number;
    available: number;
  };
  events: GrowthTimelineEvent[];
  generatedAt: string;
}

/* ==========================================================================
 * Raw input
 * ========================================================================== */

export interface GrowthTimelineInput {
  student: any;
  mentorName?: string;
  role: string;
  canViewCounsellingNotes: boolean;
  canManageFollowUp?: boolean;
  marks?: any[];
  records?: any[];
  counselling?: any[];
  achievements?: any[];
  documents?: any[];
  progress?: any[];
  monthlyProgress?: any[];
  followUps?: any[];
  /** Optional pre-parsed filter selections. */
  filterGroups?: GrowthFilterGroup[];
  filterTypes?: GrowthEventType[];
  filterFrom?: string | null;
  filterTo?: string | null;
  filterQuery?: string;
  filterVerified?: 'true' | 'false' | null;
  generatedAt?: string;
}

/* ==========================================================================
 * Small helpers
 * ========================================================================== */

const toId = (value: any): string => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};

const text = (value: any): string => (typeof value === 'string' ? value.trim() : '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format an ISO timestamp as `DD Mon YYYY`, or null. */
function humanDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/**
 * Coerce a stored date-ish value into a canonical ISO timestamp.
 *
 * Accepts Date objects, ISO strings and `YYYY-MM-DD` strings. A date-only value
 * is anchored at 12:00 UTC (midday) so that a same-day event never drifts to the
 * previous/next day under any timezone offset. Returns null for anything that
 * cannot be parsed — callers must treat that as "no date", never as "today".
 */
function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();

  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T12:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** First non-null ISO among the candidates, in priority order. */
function firstIso(...candidates: unknown[]): string | null {
  for (const c of candidates) {
    const iso = toIso(c);
    if (iso) return iso;
  }
  return null;
}

const isNumeric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const num = (v: any): string => (isNumeric(v) ? String(v) : '—');

const pct = (v: number | null): string => (v === null ? 'Not recorded' : `${v}%`);

const VERIFIED_DOC_STATUSES = new Set(['Verified', 'Approved']);
const VERIFIED_PROGRESS_STATUSES = new Set(['Verified', 'Approved']);
const CERTIFICATE_DOC_TYPES = new Set(['certificate']);
const CERTIFICATE_CATEGORIES = new Set([
  'Event Certificate',
  'Workshop Certificate',
  'Hackathon Certificate',
  'SIH Certificate',
  'NPTEL Certificate',
  'Global Certification',
  'MOOC Certificate',
  'Internship Certificate',
  'Paper Presentation',
  'Symposium',
  'Symposium Certificate',
  'Technical Event',
  'Award',
  'Award Certificate',
  'Achievement',
  'Extension Activity',
  'Extra Curricular',
]);

/* --------------------------------------------------------------------------
 * Shared record predicates (exported for the Step 5 analytics module so both
 * surfaces count certificates, achievements and verifications identically).
 * ------------------------------------------------------------------------ */

/** A stored document is a certificate only if it is typed as one or carries a
 *  recognised certificate/award category. Student-details forms never are. */
export function isCertificateDocument(doc: any): boolean {
  const documentType = String(doc?.documentType || '');
  const category = String(doc?.category || '');
  if (documentType === 'student_details_form') return false;
  return CERTIFICATE_DOC_TYPES.has(documentType) || CERTIFICATE_CATEGORIES.has(category);
}

/** Verified/Approved is the only "verified" vocabulary in the archive. */
export function isVerifiedDocument(doc: any): boolean {
  return VERIFIED_DOC_STATUSES.has(String(doc?.verificationStatus || ''));
}

export function isRejectedVerification(status: any): boolean {
  return String(status || '') === 'Rejected';
}

/** An achievement is verified when its flag is set or it was Approved. */
export function isVerifiedAchievement(row: any): boolean {
  return row?.verified === true || String(row?.verificationStatus || '') === 'Approved';
}

/* ==========================================================================
 * Builders — one per source collection
 * ========================================================================== */

function academicMarkEvents(rows: any[]): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const row of rows || []) {
    const perf: SubjectPerformance = buildSubjectPerformance({
      semesterNumber: Number(row.semesterNumber) || 0,
      subjectCode: String(row.subjectCode || ''),
      subjectName: String(row.subjectName || ''),
      ia1: row.ia1,
      ia2: row.ia2,
      endSem: row.endSem,
      updatedByName: row.updatedByName,
      updatedAt: row.updatedAt,
    });

    // A row with no recorded component carries no fact worth showing.
    if (perf.recordedComponents === 0) continue;

    const date = firstIso(row.updatedAt, row.createdAt);
    const comparison = perf.comparisons[0]; // IA1 -> IA2

    const details: GrowthEventDetail[] = [
      { label: 'Subject', value: `${perf.subjectCode} — ${perf.subjectName}`.trim() },
      { label: 'IA1', value: `${num(row.ia1)}/${50} (${pct(perf.ia1.percentage)})` },
      { label: 'IA2', value: `${num(row.ia2)}/${50} (${pct(perf.ia2.percentage)})` },
      { label: 'End Semester', value: `${num(row.endSem)}/${100} (${pct(perf.endSem.percentage)})` },
    ];
    if (perf.internalPercentage !== null) {
      details.push({ label: 'Internal (recorded)', value: `${perf.internalPercentage}%` });
    }
    if (comparison.direction === 'IMPROVED' && comparison.deltaPercentage !== null) {
      details.push({ label: 'IA1 → IA2', value: `Improved +${comparison.deltaPercentage} pp` });
    } else if (comparison.direction === 'DECLINED' && comparison.deltaPercentage !== null) {
      details.push({ label: 'IA1 → IA2', value: `Declined ${comparison.deltaPercentage} pp` });
    }
    if (perf.updatedByName) details.push({ label: 'Recorded by', value: perf.updatedByName });

    events.push({
      id: `ACADEMIC_MARK:${toId(row._id)}`,
      type: 'ACADEMIC_MARK',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.ACADEMIC_MARK,
      group: 'academic',
      title: `Semester ${perf.semesterNumber} · ${perf.subjectCode} marks`,
      summary: `${perf.recordedComponents} of 3 assessment component${perf.recordedComponents === 1 ? '' : 's'} recorded.`,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Recorded ${humanDate(date)}` : 'Date not recorded',
      verified: true,
      verificationLabel: 'Recorded by faculty',
      details,
      link: {
        kind: 'internal-mark',
        recordId: toId(row._id),
        tab: 'academic',
        label: 'Open academic details',
      },
      restricted: false,
    });
  }

  return events;
}

function academicImprovementEvents(rows: any[]): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const row of rows || []) {
    const perf = buildSubjectPerformance({
      semesterNumber: Number(row.semesterNumber) || 0,
      subjectCode: String(row.subjectCode || ''),
      subjectName: String(row.subjectName || ''),
      ia1: row.ia1,
      ia2: row.ia2,
      endSem: row.endSem,
      updatedByName: row.updatedByName,
      updatedAt: row.updatedAt,
    });

    const comparison = perf.comparisons[0];
    if (comparison.direction !== 'IMPROVED' || comparison.deltaPercentage === null) continue;

    const date = firstIso(row.updatedAt, row.createdAt);

    events.push({
      id: `ACADEMIC_IMPROVEMENT:${toId(row._id)}`,
      type: 'ACADEMIC_IMPROVEMENT',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.ACADEMIC_IMPROVEMENT,
      group: 'academic',
      title: `IA1 → IA2 improvement in ${perf.subjectCode}`,
      summary: `Rose ${comparison.deltaPercentage} percentage points (${pct(comparison.fromPercentage)} → ${pct(comparison.toPercentage)}).`,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Recorded ${humanDate(date)}` : 'Date not recorded',
      verified: true,
      verificationLabel: 'Verified by Step-1 academic analysis',
      details: [
        { label: 'Subject', value: `${perf.subjectCode} — ${perf.subjectName}`.trim() },
        { label: 'IA1', value: pct(comparison.fromPercentage) },
        { label: 'IA2', value: pct(comparison.toPercentage) },
        { label: 'Change', value: `+${comparison.deltaPercentage} pp` },
      ],
      link: {
        kind: 'internal-mark',
        recordId: toId(row._id),
        tab: 'academic',
        label: 'Open academic details',
      },
      restricted: false,
    });
  }

  return events;
}

function academicResultEvents(rows: any[]): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const rec of rows || []) {
    const sem = Number(rec.semesterNumber) || 0;
    const date = firstIso(rec.updatedAt, rec.createdAt);
    const cleared = Array.isArray(rec.clearedSubjects) ? rec.clearedSubjects : [];
    const arrears = Array.isArray(rec.arrearSubjectDetails) ? rec.arrearSubjectDetails : [];

    const details: GrowthEventDetail[] = [
      { label: 'SGPA', value: num(rec.sgpa) },
      { label: 'CGPA', value: num(rec.cgpa) },
      { label: 'Arrears recorded', value: num(rec.arrearsCount) },
    ];
    if (arrears.length > 0) {
      details.push({
        label: 'Arrear subjects',
        value: arrears.map((a: any) => a.subjectCode || a).filter(Boolean).join(', '),
      });
    }
    if (cleared.length > 0) {
      details.push({
        label: 'Cleared subjects',
        value: cleared
          .map((c: any) => (c.subjectCode ? `${c.subjectCode} (sem ${c.clearedInSemester})` : ''))
          .filter(Boolean)
          .join(', '),
      });
    }
    if (text(rec.remarks)) details.push({ label: 'Remarks', value: text(rec.remarks) });

    events.push({
      id: `ACADEMIC_RESULT:${toId(rec._id)}`,
      type: 'ACADEMIC_RESULT',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.ACADEMIC_RESULT,
      group: 'academic',
      title: `Semester ${sem} result`,
      summary:
        `SGPA ${num(rec.sgpa)} · CGPA ${num(rec.cgpa)}` +
        (Number(rec.arrearsCount) > 0 ? ` · ${rec.arrearsCount} arrear${Number(rec.arrearsCount) === 1 ? '' : 's'}` : ''),
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Recorded ${humanDate(date)}` : 'Date not recorded',
      verified: true,
      verificationLabel: 'Official academic record',
      details,
      link: {
        kind: 'academic-record',
        recordId: toId(rec._id),
        tab: 'academic',
        label: 'Open academic details',
      },
      restricted: false,
    });
  }

  return events;
}

function counsellingEvents(rows: any[], canViewNotes: boolean): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const rec of rows || []) {
    const id = toId(rec._id);
    const categories: string[] = Array.isArray(rec.categories) && rec.categories.length
      ? rec.categories
      : text(rec.category)
        ? [text(rec.category)]
        : [];
    const kind = text(rec.recordKind) || 'INDIVIDUAL';
    const participants: string[] = Array.isArray(rec.discussionWith) ? rec.discussionWith : [];
    const mentorName = text(rec.mentor?.user?.fullName) || text(rec.mentorId?.user?.fullName);
    const date = firstIso(rec.sessionDate, rec.date, rec.createdAt);

    const details: GrowthEventDetail[] = [];
    if (categories.length) details.push({ label: 'Categories', value: categories.join(', ') });
    details.push({ label: 'Record type', value: kind === 'SATURDAY_COMMON' ? 'Saturday common meeting' : 'Individual' });
    if (participants.length) {
      details.push({
        label: 'Discussed with',
        value: participants.map((p) => (p === 'parent' ? 'Parent' : 'Student')).join(' & '),
      });
    }
    if (mentorName) details.push({ label: 'Mentor', value: mentorName });
    if (rec.followUpDate) details.push({ label: 'Follow-up date', value: String(rec.followUpDate) });
    if (rec.status) details.push({ label: 'Status', value: String(rec.status) });

    // Only roles authorised to read the mentoring narrative receive it.
    let summary: string;
    if (canViewNotes) {
      const narrative =
        text(rec.discussionObservation) || text(rec.concernReason) || text(rec.challengeObserved);
      if (text(rec.correctiveAction)) details.push({ label: 'Corrective action', value: text(rec.correctiveAction) });
      if (text(rec.actionPlan)) details.push({ label: 'Action plan', value: text(rec.actionPlan) });
      if (text(rec.expectedImprovement)) details.push({ label: 'Expected improvement', value: text(rec.expectedImprovement) });
      if (text(rec.studentFeedback)) details.push({ label: 'Student feedback', value: text(rec.studentFeedback) });
      if (text(rec.mentorRemarks)) details.push({ label: 'Mentor remarks', value: text(rec.mentorRemarks) });
      summary = narrative || 'Mentoring session recorded.';
    } else {
      summary = 'Detailed mentoring notes are restricted for your role.';
    }

    events.push({
      id: `COUNSELLING:${id}`,
      type: 'COUNSELLING',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.COUNSELLING,
      group: 'counselling',
      title: categories.length ? `Mentoring — ${categories[0]}` : 'Mentoring session',
      summary,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Session ${humanDate(date)}` : 'Session date not recorded',
      verified: true,
      verificationLabel: 'Institutional mentoring record',
      details,
      link: {
        kind: 'counselling',
        recordId: id,
        tab: 'counselling',
        label: 'Open mentoring record',
      },
      restricted: !canViewNotes,
    });
  }

  return events;
}

function achievementEvents(rows: any[]): { events: GrowthTimelineEvent[]; linkedDocumentIds: Set<string> } {
  const events: GrowthTimelineEvent[] = [];
  const linkedDocumentIds = new Set<string>();

  for (const a of rows || []) {
    const docId = toId(a.documentId);
    if (docId) linkedDocumentIds.add(docId);

    const verified = isVerifiedAchievement(a);
    const rejected = isRejectedVerification(a.verificationStatus);
    const date = firstIso(a.eventDate, a.verifiedAt, a.createdAt);

    const details: GrowthEventDetail[] = [{ label: 'Category', value: text(a.category) || '—' }];
    if (text(a.eventName)) details.push({ label: 'Event', value: text(a.eventName) });
    if (text(a.organizer)) details.push({ label: 'Organizer', value: text(a.organizer) });
    if (text(a.hackathonResult)) details.push({ label: 'Result', value: text(a.hackathonResult) });
    else if (text(a.result)) details.push({ label: 'Result', value: text(a.result) });
    if (a.verifiedAt) details.push({ label: 'Verified on', value: humanDate(toIso(a.verifiedAt)) || '—' });
    if (isNumeric(a.pointsAwarded)) details.push({ label: 'Points', value: String(a.pointsAwarded) });

    events.push({
      id: `ACHIEVEMENT:${toId(a._id)}`,
      type: 'ACHIEVEMENT',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.ACHIEVEMENT,
      group: 'achievements',
      title: text(a.title) || 'Achievement',
      summary: [text(a.category), text(a.eventName)].filter(Boolean).join(' · ') || 'Achievement recorded.',
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date
        ? `${text(a.eventDate) ? 'Event' : 'Recorded'} ${humanDate(date)}`
        : 'Date not recorded',
      verified,
      verificationLabel: rejected ? 'Rejected' : verified ? 'Verified' : 'Pending verification',
      details,
      link: { kind: 'achievement', recordId: toId(a._id), tab: 'progress', label: 'Open achievements' },
      restricted: false,
    });
  }

  return { events, linkedDocumentIds };
}

function certificateEvents(rows: any[], linkedDocumentIds: Set<string>): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const doc of rows || []) {
    const docId = toId(doc._id);
    const documentType = String(doc.documentType || '');
    const category = String(doc.category || '');

    // Student-details forms are not certificates; a certificate must be either
    // explicitly typed as one or carry a recognised certificate/award category.
    if (!isCertificateDocument(doc)) continue;

    // Already represented by its linked Achievement event.
    if (docId && linkedDocumentIds.has(docId)) continue;

    const verified = isVerifiedDocument(doc);
    const date = firstIso(doc.eventDate, doc.uploadedAt, doc.createdAt);

    const details: GrowthEventDetail[] = [{ label: 'Type', value: category || documentType || '—' }];
    if (text(doc.eventName)) details.push({ label: 'Event', value: text(doc.eventName) });
    if (text(doc.organizer)) details.push({ label: 'Organizer', value: text(doc.organizer) });
    details.push({ label: 'Verification', value: String(doc.verificationStatus || 'Pending') });
    if (doc.uploadedAt) details.push({ label: 'Uploaded', value: humanDate(toIso(doc.uploadedAt)) || '—' });

    events.push({
      id: `CERTIFICATE:${docId}`,
      type: 'CERTIFICATE',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.CERTIFICATE,
      group: 'achievements',
      title: text(doc.title) || category || 'Certificate',
      summary: [category, text(doc.eventName)].filter(Boolean).join(' · ') || 'Certificate record.',
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date
        ? `${text(doc.eventDate) ? 'Issued' : 'Uploaded'} ${humanDate(date)}`
        : 'Date not recorded',
      verified,
      verificationLabel: verified ? 'Verified' : String(doc.verificationStatus || 'Pending'),
      details,
      link: { kind: 'document', recordId: docId, tab: 'documents', label: 'Open certificate' },
      restricted: false,
    });
  }

  return events;
}

function skillEvents(progressRows: any[], monthlyRows: any[]): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const p of progressRows || []) {
    const verified = VERIFIED_PROGRESS_STATUSES.has(String(p.status || ''));
    const date = firstIso(p.date, p.reviewedAt, p.createdAt);

    const details: GrowthEventDetail[] = [{ label: 'Category', value: text(p.category) || '—' }];
    if (text(p.organization)) details.push({ label: 'Organization', value: text(p.organization) });
    if (text(p.eventName)) details.push({ label: 'Event', value: text(p.eventName) });
    if (text(p.level)) details.push({ label: 'Level', value: text(p.level) });
    if (text(p.description)) details.push({ label: 'Description', value: text(p.description) });
    details.push({ label: 'Status', value: String(p.status || 'Pending') });

    events.push({
      id: `SKILL:${toId(p._id)}`,
      type: 'SKILL',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.SKILL,
      group: 'skills',
      title: text(p.activityName) || text(p.category) || 'Skill / activity record',
      summary: [text(p.category), text(p.organization)].filter(Boolean).join(' · ') || 'Progress record.',
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date
        ? `${text(p.date) ? 'Completed' : 'Recorded'} ${humanDate(date)}`
        : 'Date not recorded',
      verified,
      verificationLabel: verified ? 'Verified' : String(p.status || 'Pending'),
      details,
      link: { kind: 'student-progress', recordId: toId(p._id), tab: 'progress', label: 'Open progress records' },
      restricted: false,
    });
  }

  for (const m of monthlyRows || []) {
    const date = firstIso(m.createdAt, m.updatedAt);
    const monthLabel = [text(m.monthName), text(m.academicYear)].filter(Boolean).join(' ') || 'Monthly review';

    const details: GrowthEventDetail[] = [
      { label: 'Period', value: monthLabel },
      { label: 'Skill rating', value: `${num(m.skillRating)} / 5` },
      { label: 'Academic rating', value: `${num(m.academicRating)} / 5` },
      { label: 'Placement rating', value: `${num(m.placementRating)} / 5` },
      { label: 'Extra-curricular rating', value: `${num(m.ecRating)} / 5` },
      { label: 'Innovation rating', value: `${num(m.innovationRating)} / 5` },
    ];
    if (text(m.skillNotes)) details.push({ label: 'Skill notes', value: text(m.skillNotes) });
    if (text(m.academicNotes)) details.push({ label: 'Academic notes', value: text(m.academicNotes) });

    events.push({
      id: `SKILL:${toId(m._id)}`,
      type: 'SKILL',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.SKILL,
      group: 'skills',
      title: `Monthly progress review — ${monthLabel}`,
      summary: `Skill ${num(m.skillRating)}/5 · Academic ${num(m.academicRating)}/5`,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Recorded ${humanDate(date)}` : 'Date not recorded',
      verified: true,
      verificationLabel: 'Mentor monthly evaluation',
      details,
      link: { kind: 'monthly-progress', recordId: toId(m._id), tab: 'progress', label: 'Open monthly progress' },
      restricted: false,
    });
  }

  return events;
}

function followUpEvents(rows: any[]): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  for (const f of rows || []) {
    const type = String(f.warningType || '') as WarningType;
    const typeLabel = WARNING_TYPE_LABEL[type] || 'Warning';
    const status = String(f.status || 'OPEN') as FollowUpStatus;
    const statusLabel = FOLLOW_UP_STATUS_LABEL[status] || status;
    const date = firstIso(f.updatedAt, f.createdAt);

    const details: GrowthEventDetail[] = [
      { label: 'Warning', value: typeLabel },
      { label: 'Subject', value: text(f.subjectCode) || '—' },
      { label: 'Period', value: text(f.assessmentPeriod) || '—' },
      { label: 'Status', value: statusLabel },
    ];
    if (text(f.note)) details.push({ label: 'Note', value: text(f.note) });
    if (text(f.updatedByName)) details.push({ label: 'Updated by', value: text(f.updatedByName) });

    events.push({
      id: `FOLLOW_UP:${toId(f._id)}`,
      type: 'FOLLOW_UP',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.FOLLOW_UP,
      group: 'followups',
      title: `Mentor follow-up — ${typeLabel}`,
      summary: `${statusLabel}${text(f.note) ? `: ${text(f.note)}` : ''}`,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Updated ${humanDate(date)}` : 'Date not recorded',
      verified: true,
      verificationLabel: 'Mentor-authored follow-up',
      details,
      link: {
        kind: 'follow-up',
        recordId: toId(f._id) || text(f.alertKey),
        tab: 'early-warning',
        label: 'Open early warning',
      },
      restricted: false,
    });
  }

  return events;
}

function milestoneEvents(input: {
  records: any[];
  clearedSubjects?: any[];
  arrearHistory?: any[];
}): GrowthTimelineEvent[] {
  const events: GrowthTimelineEvent[] = [];

  const stats = calculateArrearStatistics(
    input.records || [],
    input.clearedSubjects || [],
    input.arrearHistory || []
  );

  for (const item of stats.arrearHistory || []) {
    if (item.status !== 'CLEARED') continue;
    const rawDate = item.clearedDate;
    // A milestone with no recorded clearance date stays undated — never invented.
    const date = toIso(rawDate);

    events.push({
      id: `MILESTONE:arrear-cleared:${item.subjectCode}:${rawDate || 'undated'}`,
      type: 'MILESTONE',
      typeLabel: GROWTH_EVENT_TYPE_LABEL.MILESTONE,
      group: 'skills',
      title: `Arrear cleared — ${item.subjectCode}`,
      summary: `${item.subjectName || item.subjectCode} cleared${item.clearedInSemester ? ` in semester ${item.clearedInSemester}` : ''}.`,
      date,
      dateOnly: date ? date.slice(0, 10) : null,
      hasDate: Boolean(date),
      dateLabel: date ? `Cleared ${humanDate(date)}` : 'Clearance date not recorded',
      verified: true,
      verificationLabel: 'Verified academic record',
      details: [
        { label: 'Subject', value: `${item.subjectCode}${item.subjectName ? ` — ${item.subjectName}` : ''}` },
        { label: 'Original semester', value: num(item.originalSemester) },
        { label: 'Cleared in semester', value: num(item.clearedInSemester) },
        { label: 'Attempt', value: num(item.attempt) },
        ...(text(item.remarks) ? [{ label: 'Remarks', value: text(item.remarks) }] : []),
      ],
      link: { kind: 'academic-record', recordId: '', tab: 'academic', label: 'Open academic details' },
      restricted: false,
    });
  }

  return events;
}

/* ==========================================================================
 * Sorting / filtering / summary
 * ========================================================================== */

export function compareGrowthEvents(a: GrowthTimelineEvent, b: GrowthTimelineEvent): number {
  // Dated events lead; undated events follow.
  if (a.hasDate !== b.hasDate) return a.hasDate ? -1 : 1;

  if (a.hasDate && b.hasDate) {
    const diff = Date.parse(b.date as string) - Date.parse(a.date as string);
    if (diff !== 0) return diff;
  }

  const order = TYPE_ORDER[a.type] - TYPE_ORDER[b.type];
  if (order !== 0) return order;

  if (a.title !== b.title) return a.title.localeCompare(b.title);
  return a.id.localeCompare(b.id);
}

/** Remove duplicate events that resolve to the same underlying fact. */
export function dedupeEvents(events: GrowthTimelineEvent[]): GrowthTimelineEvent[] {
  const seen = new Set<string>();
  const out: GrowthTimelineEvent[] = [];
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
  }
  return out;
}

export function summarise(events: GrowthTimelineEvent[]): GrowthTimelineSummary {
  const byType: Record<string, number> = {};
  const byGroup: Record<string, number> = {};

  let dated = 0;
  let undated = 0;
  let verified = 0;
  let pending = 0;
  let first: string | null = null;
  let last: string | null = null;

  for (const e of events) {
    byType[e.type] = (byType[e.type] || 0) + 1;
    byGroup[e.group] = (byGroup[e.group] || 0) + 1;
    if (e.hasDate) {
      dated++;
      if (first === null || Date.parse(e.date as string) < Date.parse(first)) first = e.date;
      if (last === null || Date.parse(e.date as string) > Date.parse(last)) last = e.date;
    } else {
      undated++;
    }
    if (e.verified) verified++;
    else pending++;
  }

  return {
    total: events.length,
    dated,
    undated,
    verified,
    pending,
    byType,
    byGroup,
    firstEventDate: first,
    lastEventDate: last,
  };
}

function applyFilters(
  events: GrowthTimelineEvent[],
  filter: GrowthTimelineFiltersApplied
): GrowthTimelineEvent[] {
  const groupSet = new Set(filter.groups);
  const typeSet = new Set(filter.types);
  const q = filter.query.toLowerCase();
  const from = filter.from ? Date.parse(toIso(filter.from) as string) : null;
  const to = filter.to ? Date.parse(toIso(filter.to) as string) : null;
  const hasRange = from !== null || to !== null;

  return events.filter((e) => {
    if (groupSet.size && !groupSet.has(e.group)) return false;
    if (typeSet.size && !typeSet.has(e.type)) return false;
    if (filter.verifiedOnly === 'true' && !e.verified) return false;
    if (filter.verifiedOnly === 'false' && e.verified) return false;

    if (hasRange) {
      // An undated event cannot satisfy a date range and is excluded while one
      // is active (it is never silently given a synthetic date).
      if (!e.hasDate) return false;
      const t = Date.parse(e.date as string);
      if (from !== null && t < from) return false;
      if (to !== null && t > to) return false;
    }

    if (q) {
      const haystack = [
        e.title,
        e.summary,
        e.typeLabel,
        ...e.details.map((d) => `${d.label} ${d.value}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

/* ==========================================================================
 * Main entry point
 * ========================================================================== */

export function buildGrowthTimeline(input: GrowthTimelineInput): GrowthTimeline {
  const student = input.student || {};
  const department = student.department || {};
  const batch = student.batch || {};

  const marks = input.marks || [];
  const records = input.records || [];

  const achievementResult = achievementEvents(input.achievements || []);

  const all = dedupeEvents([
    ...academicResultEvents(records),
    ...academicMarkEvents(marks),
    ...academicImprovementEvents(marks),
    ...counsellingEvents(input.counselling || [], input.canViewCounsellingNotes),
    ...achievementResult.events,
    ...certificateEvents(input.documents || [], achievementResult.linkedDocumentIds),
    ...skillEvents(input.progress || [], input.monthlyProgress || []),
    ...followUpEvents(input.followUps || []),
    ...milestoneEvents({
      records,
      clearedSubjects: student.clearedSubjects,
      arrearHistory: student.arrearHistory,
    }),
  ]).sort(compareGrowthEvents);

  const summary = summarise(all);

  const applied: GrowthTimelineFiltersApplied = {
    groups: (input.filterGroups || []).filter((g) => (GROWTH_FILTER_GROUPS as readonly string[]).includes(g)),
    types: (input.filterTypes || []).filter((t) => (GROWTH_EVENT_TYPES as readonly string[]).includes(t)),
    from: input.filterFrom || null,
    to: input.filterTo || null,
    query: text(input.filterQuery),
    verifiedOnly: input.filterVerified === 'true' || input.filterVerified === 'false' ? input.filterVerified : null,
  };

  const events = applyFilters(all, applied);

  const studentLabel = `${text(student.registerNumber)} — ${text(student.fullName)}`
    .trim()
    .replace(/^—\s*/, '')
    .trim();

  return {
    scope: {
      role: input.role,
      label: studentLabel,
      description: 'Chronological, record-backed growth timeline.',
      studentLabel,
      canViewCounsellingNotes: Boolean(input.canViewCounsellingNotes),
      canManageFollowUp: Boolean(input.canManageFollowUp),
      studentId: toId(student._id),
      registerNumber: text(student.registerNumber),
      fullName: text(student.fullName),
      departmentName: text(department.name),
      batchName: text(batch.name),
      section: text(student.section),
      year: isNumeric(student.year) ? student.year : null,
      mentorName: text(input.mentorName),
    },
    summary,
    filters: { applied, returned: events.length, available: all.length },
    events,
    generatedAt: input.generatedAt || new Date().toISOString(),
  };
}
