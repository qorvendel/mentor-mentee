/**
 * ============================================================================
 * AI MENTOR COPILOT (STEP 11) — VERIFIED FACT BUILDER
 * ============================================================================
 * The ONLY thing about a student that reaches the copilot's model. Facts are
 * derived SERVER-SIDE from the SAME stored records and the SAME engines the
 * existing screens use:
 *
 *   academic    -> Step-1 `computeAcademicPerformance` (marks normalisation,
 *                  bands, trends) + the institution's single arrear source of
 *                  truth (`calculateArrearStatistics`).
 *   warnings    -> the Early Warning engine (`computeStudentAlerts`, exported
 *                  Step-8 controller helper) with the SAME stored severity
 *                  rules — the copilot explains exactly what the Early
 *                  Warning screen shows, never a second opinion.
 *   follow-ups  -> `MentorActionItem` + Step-9 `deriveActionState` (urgency
 *                  is always derived, never stored).
 *   goals       -> `StudentGoal` + Step-10 `derivePlanProgress`.
 *   counselling -> `CounsellingRecord` and `Meeting` rows, read-only.
 *   achievements-> `Achievement` rows, read-only.
 *
 * HONESTY CONTRACT:
 *   - Every fact is a statement about STORED data. Nothing is estimated,
 *     averaged over missing rows, or carried over from another student.
 *   - Empty data is stated explicitly ("none on record", "data availability:
 *     0 rows") — a missing record is NEVER presented as a verified zero.
 *   - Long free-text fields are clipped for prompt size; the fact says so.
 */
import {
  Student,
  InternalMark,
  AcademicRecord,
  EarlyWarningFollowUp,
  CounsellingRecord,
  Meeting,
  MentorActionItem,
  StudentGoal,
  Achievement,
  MentorAssignment,
  Faculty,
} from '../../models/index.js';
import { FOLLOW_UP_STATUS_LABEL } from '../../models/EarlyWarningFollowUp.model.js';
import {
  computeAcademicPerformance,
  type AcademicPerformance,
} from '../academic-performance/academic-performance.service.js';
import { calculateArrearStatistics } from '../../utils/arrears.util.js';
import {
  computeStudentAlerts,
  loadEffectiveSeverityRules,
} from '../early-warning/early-warning.controller.js';
import type { EarlyWarningAlert, FollowUpLookup } from '../early-warning/early-warning.service.js';
import { deriveActionState } from '../follow-ups/follow-up.service.js';
import { derivePlanProgress } from '../growth-plans/growth-plan.service.js';
import {
  COUNSELLING_RECORD_SAFE_FIELDS,
  canViewConfidentialCounsellingNarratives,
} from '../../utils/access.util.js';
import type { CopilotCapability } from './copilot.service.js';

/** Per-list cap so one fact string can never blow the prompt window. */
const MAX_LIST = 8;
/** Hard cap on total fact lines sent to the model. */
const MAX_FACTS = 90;
/** Clip free-text fields (observations, notes) to keep facts readable. */
const MAX_TEXT = 170;

function clip(value: unknown, max = MAX_TEXT): string {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function idOf(ref: any): string {
  return String(ref?._id ?? ref ?? '');
}

function dateOf(value: unknown): string {
  if (!value) return '';
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10);
}

export interface CopilotStudentContext {
  student: any; // lean doc with department + batch populated
  mentorName: string;
  marks: any[];
  records: any[]; // AcademicRecord rows
  perf: AcademicPerformance;
  arrearStats: { activeArrearsCount: number; activeArrearDetails: any[] };
  alerts: EarlyWarningAlert[];
  counselling: any[]; // most recent first
  meetings: any[]; // most recent first
  actions: any[]; // active first, due date ascending
  goals: any[];
  achievements: any[]; // most recent first
}

/**
 * Load every read-only slice the copilot may need for ONE already-authorized
 * student. All queries run in parallel; nothing is written anywhere.
 */
export async function loadCopilotStudentContext(
  student: any,
  options: { includeCounsellingNarratives?: boolean } = {}
): Promise<CopilotStudentContext> {
  const includeNarratives = options.includeCounsellingNarratives === true;
  const studentRef = student._id;
  const counsellingQuery = CounsellingRecord.find({ student: studentRef });
  if (!includeNarratives) {
    counsellingQuery.select(COUNSELLING_RECORD_SAFE_FIELDS);
  }
  const [
    marks,
    records,
    followUpRows,
    counselling,
    meetings,
    actions,
    goals,
    achievements,
    assignment,
    { rules },
  ] = await Promise.all([
    InternalMark.find({ student: studentRef })
      .sort({ semesterNumber: 1, subjectCode: 1 })
      .lean(),
    AcademicRecord.find({ student: studentRef }).lean(),
    EarlyWarningFollowUp.find({ student: studentRef }).lean(),
    counsellingQuery.lean(),
    Meeting.find({ student: studentRef }).lean(),
    MentorActionItem.find({ student: studentRef }).lean(),
    StudentGoal.find({ student: studentRef }).lean(),
    Achievement.find({ student: studentRef }).lean(),
    MentorAssignment.findOne({ student: studentRef, status: 'ACTIVE' }).lean(),
    loadEffectiveSeverityRules(),
  ]);

  // ---- Active mentor name (read-only) ------------------------------------
  let mentorName = '';
  const mentorId = idOf((assignment as any)?.mentor);
  if (mentorId) {
    let faculty: any = null;
    try {
      faculty = await Faculty.findById(mentorId).populate('user', 'fullName').lean();
    } catch {
      faculty = null;
    }
    mentorName = String((faculty as any)?.user?.fullName || (faculty as any)?.employeeId || '');
  }

  // ---- Early-warning follow-up lookup (same shape the alert engine uses) --
  const followUpMap = new Map<string, FollowUpLookup>();
  for (const row of followUpRows as any[]) {
    followUpMap.set(String(row.alertKey), {
      status: row.status,
      statusLabel:
        (FOLLOW_UP_STATUS_LABEL as Record<string, string>)[String(row.status)] ||
        FOLLOW_UP_STATUS_LABEL.OPEN,
      note: String(row.note || ''),
      updatedByName: String(row.updatedByName || ''),
      updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
    });
  }

  const alerts = computeStudentAlerts(student, marks as any, records, followUpMap, rules);

  const byDateDesc = (a: any, b: any) =>
    String(b.eventDate || b.sessionDate || b.date || b.meetingDate || b.createdAt || '').localeCompare(
      String(a.eventDate || a.sessionDate || a.date || a.meetingDate || a.createdAt || '')
    );

  const sortedCounselling = [...(counselling as any[])].sort(byDateDesc);
  const sortedMeetings = [...(meetings as any[])].sort(byDateDesc);
  const sortedAchievements = [...(achievements as any[])].sort(byDateDesc);

  const ACTIVE_STATUSES = new Set(['OPEN', 'IN_PROGRESS']);
  const sortedActions = [...(actions as any[])].sort((a, b) => {
    const aActive = ACTIVE_STATUSES.has(String(a.status));
    const bActive = ACTIVE_STATUSES.has(String(b.status));
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (aActive && bActive) return String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999'));
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });

  return {
    student,
    mentorName,
    marks: marks as any[],
    records: records as any[],
    perf: computeAcademicPerformance(marks as any[]),
    arrearStats: calculateArrearStatistics(
      records,
      (student.clearedSubjects || []) as never,
      student.arrearHistory || []
    ),
    alerts,
    counselling: sortedCounselling,
    meetings: sortedMeetings,
    actions: sortedActions,
    goals: (goals as any[]) || [],
    achievements: sortedAchievements,
  };
}

/* ==========================================================================
 * Fact sections (each returns ready-to-read verified fact strings)
 * ========================================================================== */

function headerFacts(c: CopilotStudentContext): string[] {
  const s = c.student;
  const dept: any = s.department || {};
  const batch: any = s.batch || {};
  return [
    `Student: ${s.fullName || '—'} (${s.registerNumber || '—'}).`,
    `Department: ${dept.name || 'not linked'}${dept.code ? ` (${dept.code})` : ''}; Batch: ${
      batch.name || 'not linked'
    }.`,
    `Active mentor: ${c.mentorName || 'no active mentor assignment is on record.'}`,
  ];
}

function sectionAcademic(c: CopilotStudentContext): string[] {
  const facts: string[] = [];
  const summary = c.perf.summary;

  if (summary.totalSubjects === 0) {
    facts.push(
      'Internal marks: NO internal-mark rows are recorded for this student — no averages, trends or subject declines exist to report (missing data is never treated as zero).'
    );
  } else {
    facts.push(
      `Internal marks recorded: ${summary.totalSubjects} subject row(s) across semester(s) ${summary.semesters.join(', ')}.`
    );
    for (const a of summary.assessments) {
      const avg =
        a.averagePercentage === null ? 'not available (no rows recorded)' : `${a.averagePercentage}%`;
      facts.push(
        `${a.label} (max ${a.max}): recorded on ${a.recorded} of ${summary.totalSubjects} row(s); average ${avg}${a.missing ? `; ${a.missing} row(s) not recorded` : ''}.`
      );
    }
    const t = summary.ia1ToIa2;
    facts.push(
      `IA1-to-IA2 movement across subjects: ${t.improved} improved, ${t.declined} declined, ${t.unchanged} unchanged, ${t.insufficientData} with insufficient data.`
    );
    for (const p of c.perf.trend.slice(0, 8)) {
      facts.push(
        `Semester ${p.semesterNumber} (${p.subjectCount} subject(s)): IA1 average ${
          p.ia1Percentage ?? 'n/a'
        }%, IA2 average ${p.ia2Percentage ?? 'n/a'}%, End-Sem average ${p.endSemPercentage ?? 'n/a'}%.`
      );
    }
    const declined = c.perf.subjects
      .filter(
        (sub) =>
          sub.comparisons[0]?.direction === 'DECLINED' &&
          sub.comparisons[0]?.deltaPercentage !== null
      )
      .sort(
        (x, y) =>
          (x.comparisons[0].deltaPercentage as number) - (y.comparisons[0].deltaPercentage as number)
      );
    if (declined.length) {
      const listed = declined
        .slice(0, 6)
        .map((sub) => `${sub.subjectCode} ${sub.subjectName} (${sub.comparisons[0].deltaPercentage} pp)`)
        .join('; ');
      facts.push(
        `Subjects with a recorded IA1-to-IA2 decline: ${listed}${declined.length > 6 ? `; and ${declined.length - 6} more` : ''}.`
      );
    } else {
      facts.push('Subjects with a recorded IA1-to-IA2 decline: none derivable from the recorded rows.');
    }
  }

  const arrears = c.arrearStats;
  if (arrears.activeArrearsCount > 0) {
    const listed = arrears.activeArrearDetails
      .slice(0, MAX_LIST)
      .map((d: any) => `${d.subjectCode} ${d.subjectName || ''} (Semester ${d.semester})`)
      .join('; ');
    facts.push(
      `Active arrears: ${arrears.activeArrearsCount} — ${listed}${arrears.activeArrearsCount > MAX_LIST ? `; and ${arrears.activeArrearsCount - MAX_LIST} more` : ''}.`
    );
  } else {
    facts.push('Active arrears: none on record.');
  }

  return facts;
}

function sectionWarnings(c: CopilotStudentContext): string[] {
  const facts: string[] = [];

  if (c.marks.length === 0 && c.records.length === 0) {
    facts.push(
      'Data availability: 0 internal-mark rows and 0 academic-record rows are on file — an empty warning list below means nothing is recorded yet, not that the record is verified clean.'
    );
  }

  if (c.alerts.length === 0) {
    facts.push(
      'Active early warnings (marks decline, active arrears): none derivable from the recorded data.'
    );
    return facts;
  }

  const high = c.alerts.filter((a) => a.severity === 'HIGH').length;
  const medium = c.alerts.filter((a) => a.severity === 'MEDIUM').length;
  const low = c.alerts.filter((a) => a.severity === 'LOW').length;
  facts.push(`Active early warnings: ${c.alerts.length} (HIGH ${high}, MEDIUM ${medium}, LOW ${low}).`);

  for (const a of c.alerts.slice(0, 12)) {
    const where = `${a.semester ? `Semester ${a.semester}, ` : ''}${a.periodLabel}`;
    const note = a.note ? ` Warning note: ${clip(a.note, 100)}.` : '';
    facts.push(
      `[${a.severityLabel}] ${a.typeLabel}: ${a.subjectCode} ${a.subjectName} (${where}) — ${a.evidence} Severity basis: ${a.severityReason} Warning follow-up status: ${a.statusLabel}.${note}`
    );
  }
  if (c.alerts.length > 12) {
    facts.push(`…and ${c.alerts.length - 12} more active warning(s) not listed individually.`);
  }
  return facts;
}

function sectionCounsellingRecords(
  c: CopilotStudentContext,
  includeNarratives: boolean
): string[] {
  const facts: string[] = [];
  if (c.counselling.length === 0) {
    facts.push('Mentoring records: NONE on file for this student.');
  } else if (!includeNarratives) {
    const latest = c.counselling[0];
    const latestDate = dateOf(latest?.sessionDate) || dateOf(latest?.date) || 'date not recorded';
    facts.push(
      `Mentoring records on file: ${c.counselling.length} session(s) (latest session: ${latestDate}).`
    );
    facts.push(counsellingDomainsLine(c));
    facts.push('Confidential mentoring notes: restricted for your role and omitted from analysis.');
  } else {
    facts.push(
      `Mentoring records on file: showing the ${c.counselling.length} most recent.`
    );
    for (const r of c.counselling.slice(0, 5)) {
      const cats = Array.isArray(r.categories) && r.categories.length ? r.categories.join(', ') : r.category || '—';
      const kind = r.recordKind === 'SATURDAY_COMMON' ? ', Saturday meeting' : '';
      facts.push(
        `Record ${dateOf(r.sessionDate) || dateOf(r.date) || 'date not recorded'} (${cats}${kind}): challenge observed "${clip(r.challengeObserved)}"; corrective action "${clip(r.correctiveAction)}".`
      );
    }
  }
  const lastMeeting = c.meetings[0];
  facts.push(
    lastMeeting
      ? `Latest Saturday meeting: ${dateOf(lastMeeting.meetingDate) || 'date not recorded'}.`
      : 'Saturday meetings: NONE on file.'
  );
  return facts;
}

function sectionFollowUps(c: CopilotStudentContext): string[] {
  const facts: string[] = [];
  const ACTIVE_STATUSES = new Set(['OPEN', 'IN_PROGRESS']);
  const active = c.actions.filter((a) => ACTIVE_STATUSES.has(String(a.status)));
  const overdue = active.filter((a) => deriveActionState(a).isOverdue);

  if (c.actions.length === 0) {
    facts.push('Follow-up actions (mentor action items): NONE on file.');
    return facts;
  }

  facts.push(
    `Follow-up actions on file: ${c.actions.length} total — ${active.length} still active, ${overdue.length} of them past their due date.`
  );
  for (const a of c.actions.slice(0, MAX_LIST)) {
    const st = deriveActionState(a);
    facts.push(
      `"${clip(a.title, 90)}" — ${st.statusLabel}, due ${a.dueDate || 'not set'} (${st.dueStateLabel})${a.createdByName ? `, opened by ${clip(a.createdByName, 40)}` : ''}.`
    );
  }
  if (c.actions.length > MAX_LIST) {
    facts.push(`…and ${c.actions.length - MAX_LIST} more follow-up action(s) not listed individually.`);
  }
  return facts;
}

function sectionGoals(c: CopilotStudentContext): string[] {
  const facts: string[] = [];
  if (c.goals.length === 0) {
    facts.push('Growth-plan goals: NONE on file.');
    return facts;
  }
  const p = derivePlanProgress(c.goals);
  facts.push(
    `Growth-plan goals on file: ${p.total} — ${p.completed} achieved, ${p.active} still active (${p.overdue} past target); plan completion ${p.completionPercent}%.`
  );
  for (const g of c.goals.slice(0, MAX_LIST)) {
    const state = deriveActionState(g);
    facts.push(
      `"${clip(g.title, 90)}" [${g.category}] — ${String(g.status || '')}${g.targetDate ? `, target ${g.targetDate} (${state.dueStateLabel})` : ''}.`
    );
  }
  if (c.goals.length > MAX_LIST) {
    facts.push(`…and ${c.goals.length - MAX_LIST} more goal(s) not listed individually.`);
  }
  return facts;
}

function sectionAchievements(c: CopilotStudentContext): string[] {
  const facts: string[] = [];
  if (c.achievements.length === 0) {
    facts.push('Achievements: NONE on file.');
    return facts;
  }
  const verified = c.achievements.filter((a) => a.verified).length;
  facts.push(`Achievements on file: ${c.achievements.length} (${verified} verified by staff).`);
  for (const a of c.achievements.slice(0, MAX_LIST)) {
    const extra = [a.category, a.result, a.hackathonResult].filter(Boolean).join(', ');
    facts.push(
      `"${clip(a.title, 90)}"${extra ? ` (${extra})` : ''} — ${a.verified ? 'verified' : 'pending verification'}.`
    );
  }
  if (c.achievements.length > MAX_LIST) {
    facts.push(`…and ${c.achievements.length - MAX_LIST} more achievement(s) not listed individually.`);
  }
  return facts;
}

/* ---- Compact one-line summaries (for capabilities that need only context) */

function warningSummaryLine(c: CopilotStudentContext): string {
  if (c.alerts.length === 0) {
    return c.marks.length === 0 && c.records.length === 0
      ? 'Early warnings: none derivable — no marks or academic records are on file yet (data availability, not a verified clean record).'
      : 'Early warnings: none active (no marks-decline or active-arrear condition in the recorded data).';
  }
  const high = c.alerts.filter((a) => a.severity === 'HIGH').length;
  const medium = c.alerts.filter((a) => a.severity === 'MEDIUM').length;
  const low = c.alerts.filter((a) => a.severity === 'LOW').length;
  return `Early warnings active: ${c.alerts.length} (HIGH ${high}, MEDIUM ${medium}, LOW ${low}).`;
}

function goalSummaryLine(c: CopilotStudentContext): string {
  if (c.goals.length === 0) return 'Growth-plan goals: NONE on file.';
  const p = derivePlanProgress(c.goals);
  return `Growth-plan goals: ${p.total} on file — ${p.completed} achieved, ${p.active} active (${p.overdue} past target); completion ${p.completionPercent}%.`;
}

function academicAnchorLine(c: CopilotStudentContext): string {
  const s = c.perf.summary;
  if (s.totalSubjects === 0) {
    return 'Academic anchors: no internal marks recorded (nothing to average).';
  }
  const ia1 = s.assessments[0];
  const ia2 = s.assessments[1];
  return `Academic anchors: IA1 average ${ia1.averagePercentage ?? 'n/a'}% (recorded ${ia1.recorded}/${s.totalSubjects}); IA2 average ${ia2.averagePercentage ?? 'n/a'}% (recorded ${ia2.recorded}/${s.totalSubjects}); IA1-to-IA2 declines: ${s.ia1ToIa2.declined}; active arrears: ${c.arrearStats.activeArrearsCount}.`;
}

function counsellingDomainsLine(c: CopilotStudentContext): string {
  const domains = new Set<string>();
  for (const r of c.counselling) {
    if (Array.isArray(r.categories)) r.categories.forEach((d: any) => domains.add(String(d)));
    if (r.category) domains.add(String(r.category));
  }
  return domains.size
    ? `Counselling domains already worked on: ${Array.from(domains).join(', ')}.`
    : 'Counselling domains already worked on: none recorded.';
}

/* ==========================================================================
 * Composition per capability
 * ========================================================================== */

export async function buildCopilotStudentFacts(
  student: any,
  capability: CopilotCapability,
  callerRole?: string
): Promise<string[]> {
  const includeNarratives = canViewConfidentialCounsellingNarratives(callerRole);
  const c = await loadCopilotStudentContext(student, {
    includeCounsellingNarratives: includeNarratives,
  });
  const facts: string[] = [];

  switch (capability) {
    case 'ACADEMIC_SUMMARY':
      facts.push(...headerFacts(c), ...sectionAcademic(c));
      break;
    case 'EARLY_WARNING_EXPLANATION':
      facts.push(...headerFacts(c), ...sectionWarnings(c), academicAnchorLine(c));
      break;
    case 'COUNSELLING_PREP':
      facts.push(
        ...headerFacts(c),
        ...sectionCounsellingRecords(c, includeNarratives),
        ...sectionFollowUps(c),
        warningSummaryLine(c),
        goalSummaryLine(c),
        academicAnchorLine(c)
      );
      break;
    case 'GROWTH_PLAN_SUGGESTION':
      facts.push(
        ...headerFacts(c),
        ...sectionAcademic(c),
        ...sectionGoals(c),
        ...sectionAchievements(c),
        counsellingDomainsLine(c),
        warningSummaryLine(c)
      );
      break;
    case 'FOLLOW_UP_RECOMMENDATION':
      facts.push(
        ...headerFacts(c),
        ...sectionFollowUps(c),
        ...sectionWarnings(c),
        ...sectionCounsellingRecords(c, includeNarratives),
        goalSummaryLine(c)
      );
      break;
    case 'PROGRESS_SUMMARY':
      facts.push(
        ...headerFacts(c),
        ...sectionAcademic(c),
        ...sectionCounsellingRecords(c, includeNarratives),
        ...sectionAchievements(c),
        ...sectionGoals(c),
        ...sectionFollowUps(c),
        ...sectionWarnings(c)
      );
      break;
    case 'GRAMMAR':
      // Grammar correction reads no student record at all — never happens here.
      break;
  }

  if (facts.length > MAX_FACTS) {
    const omitted = facts.length - MAX_FACTS;
    return [
      ...facts.slice(0, MAX_FACTS),
      `…and ${omitted} additional verified fact line(s) were omitted to keep this request within prompt limits.`,
    ];
  }
  return facts;
}
