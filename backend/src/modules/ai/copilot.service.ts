/**
 * ============================================================================
 * AI MENTOR COPILOT (STEP 11) — CAPABILITIES, ROLE MATRIX, PROMPT CONTRACT
 * ============================================================================
 * The copilot is NOT a second assistant: it is one structured, task-scoped
 * entry point (`POST /api/ai/copilot`) on the existing `/api/ai` surface,
 * reusing the existing provider selector (`services/ai-provider.service.ts`)
 * and the existing local grammar engine. Nothing is persisted by any
 * capability — every call is read-only over stored records plus, when the
 * configured provider answers, one advisory text generation.
 *
 * The two-part output contract is enforced HERE and rendered by the UI:
 *
 *   facts            -> verified facts, derived SERVER-SIDE from stored
 *                       records (never model-generated, never inferred from
 *                       missing data — absent data is stated as such).
 *   recommendation   -> the model's advisory text, clearly labelled, or null
 *                       when the provider did not answer.
 *
 * The ROLE MATRIX below is the server-side authority for "may this role run
 * this capability on a student record?". The UI only hides what the server
 * already refuses; the client is never trusted.
 */
import { ROLES } from '../../config/constants.js';

/* ==========================================================================
 * Capabilities
 * ========================================================================== */

export const COPILOT_CAPABILITIES = [
  'ACADEMIC_SUMMARY',
  'EARLY_WARNING_EXPLANATION',
  'COUNSELLING_PREP',
  'GROWTH_PLAN_SUGGESTION',
  'FOLLOW_UP_RECOMMENDATION',
  'PROGRESS_SUMMARY',
  'GRAMMAR',
] as const;

export type CopilotCapability = (typeof COPILOT_CAPABILITIES)[number];

export const COPILOT_CAPABILITY_LABEL: Record<CopilotCapability, string> = {
  ACADEMIC_SUMMARY: 'Academic performance summary',
  EARLY_WARNING_EXPLANATION: 'Early-warning explanation',
  COUNSELLING_PREP: 'Counselling preparation',
  GROWTH_PLAN_SUGGESTION: 'Growth plan suggestions',
  FOLLOW_UP_RECOMMENDATION: 'Follow-up recommendations',
  PROGRESS_SUMMARY: 'Student progress summary',
  GRAMMAR: 'Mentoring note grammar check',
};

export function isCopilotCapability(value: unknown): value is CopilotCapability {
  return (
    typeof value === 'string' && (COPILOT_CAPABILITIES as readonly string[]).includes(value)
  );
}

/**
 * Every capability except GRAMMAR operates on exactly ONE authorized student
 * record. GRAMMAR reads only the caller's own pasted text — no student record
 * is read or written for it, so no studentId is accepted or used.
 */
export function isStudentScopedCapability(capability: CopilotCapability): boolean {
  return capability !== 'GRAMMAR';
}

/* ==========================================================================
 * Role matrix (server-enforced)
 * ========================================================================== */

const ALL_ROLES = [
  ROLES.ADMIN,
  ROLES.PRINCIPAL,
  ROLES.DIRECTOR,
  ROLES.HOD,
  ROLES.FACULTY,
  ROLES.STUDENT,
] as const;

const STAFF_ROLES = [ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.DIRECTOR, ROLES.HOD, ROLES.FACULTY] as const;

export const COPILOT_CAPABILITY_ROLES: Record<CopilotCapability, readonly string[]> = {
  // Summaries and suggestions are useful to everyone (STUDENT strictly self).
  ACADEMIC_SUMMARY: ALL_ROLES,
  EARLY_WARNING_EXPLANATION: ALL_ROLES,
  // Counselling preparation is a mentor-facing tool (questions a mentor asks);
  // students are deliberately excluded — the server refuses it for STUDENT.
  COUNSELLING_PREP: STAFF_ROLES,
  GROWTH_PLAN_SUGGESTION: ALL_ROLES,
  FOLLOW_UP_RECOMMENDATION: ALL_ROLES,
  PROGRESS_SUMMARY: ALL_ROLES,
  GRAMMAR: ALL_ROLES,
};

export const COPILOT_CAPABILITY_DENIED_MESSAGE =
  'Counselling preparation is a mentor tool and is not available to student accounts.';

/* ==========================================================================
 * Honest, fixed copy
 * ========================================================================== */

export const COPILOT_DISCLAIMER =
  'Verified facts are derived on the server from stored records and are shown as-is. ' +
  'Recommendations are AI-generated, advisory only, and require human confirmation before ' +
  'anything is saved or changed through the system. The copilot never writes records, ' +
  'never edits marks or documents, and never sends notifications.';

export const COPILOT_SCOPE_LABEL: Record<string, string> = {
  ADMIN: 'college-wide (every department)',
  DIRECTOR: 'college-wide (every department)',
  PRINCIPAL: 'college-wide (all departments) — READ-ONLY role',
  HOD: 'your own department only',
  FACULTY: 'your own assigned mentees only',
  STUDENT: 'your own record only',
};

const COPILOT_ROLE_BRIEF: Record<string, string> = {
  ADMIN:
    'You are assisting an Administrator of the KSRCE Digital Mentor–Mentee Management System.',
  DIRECTOR:
    'You are assisting a Director of the KSRCE Digital Mentor–Mentee Management System, with the same institution-wide operational scope as an Administrator.',
  PRINCIPAL:
    'You are assisting the Principal of KSRCE. The Principal is a READ-ONLY role: recommendations may only describe or suggest, never propose performing edits on the Principal\'s behalf. Confidential mentor-only counselling notes are intentionally excluded from VERIFIED FACTS for this role.',
  HOD:
    'You are assisting a Head of Department of KSRCE, who mentors the students of their own department.',
  FACULTY:
    'You are assisting a Faculty mentor of KSRCE, who mentors the students assigned to them.',
  STUDENT:
    'You are assisting a KSRCE student viewing their OWN record. Write advice the student can act on themselves (study strategies, talking to their mentor). Never imply the student can edit staff-only records. Confidential mentor-only counselling notes are intentionally excluded from VERIFIED FACTS for students.',
};

const GRAMMAR_SCOPE_LABEL =
  'local writing check — no student record is read or written for grammar correction';

/* ==========================================================================
 * Task instructions + prompts
 * ========================================================================== */

/**
 * One instruction per capability. Every instruction points the model back at
 * the verified facts and at the two-section reply contract.
 */
export const COPILOT_CAPABILITY_TASK: Record<CopilotCapability, string> = {
  ACADEMIC_SUMMARY:
    'Summarise this student\'s recorded internal academic performance (IA1, IA2 and End-Semester) for the mentor: overall averages, the direction of IA1-to-IA2 movement, the subjects with the largest recorded declines, and the active arrears on record.',
  EARLY_WARNING_EXPLANATION:
    'Explain each active early warning in plain language: what the recorded evidence means, why its severity was assigned, and what the mentor should look at first. If there are no active warnings, say so and state what data availability limits the conclusion.',
  COUNSELLING_PREP:
    'Prepare this student\'s next mentoring/counselling conversation: 5-7 focused questions grounded ONLY in the verified records (recent topics, open follow-ups, active warnings, growth-plan status), plus 2-3 suggested preparation points for the mentor.',
  GROWTH_PLAN_SUGGESTION:
    'Recommend measurable development goals for this student\'s growth plan, grounded ONLY in the verified facts (existing goals, recorded academic standing, achievements, counselling domains already worked on). Each suggestion must be specific, measurable and time-bound, and must build on — not duplicate or contradict — the goals already on file.',
  FOLLOW_UP_RECOMMENDATION:
    'Recommend the next follow-up actions for this student, grounded ONLY in the verified facts: existing follow-up items and their due states, active early warnings, and recent contact records. Order recommendations by urgency and say what each recommendation is based on.',
  PROGRESS_SUMMARY:
    'Write a concise all-round progress summary for this student covering the recorded academic, counselling, achievement and growth-plan information, ending with 2-3 priorities for the coming month.',
  GRAMMAR:
    'Proofread the mentor\'s note for grammar and spelling.',
};

/**
 * The system prompt carries the role brief, the authorization scope, the
 * VERIFIED FACTS and the safety contract; the user message carries only the
 * task, so the facts travel exactly once per request.
 */
export function buildCopilotSystemPrompt(
  role: string,
  scopeLabel: string,
  capability: CopilotCapability,
  facts: string[]
): string {
  const factLines = facts.map((f) => `- ${f}`).join('\n');
  return [
    'You are the KSRCE AI Mentor Copilot, an advisory assistant inside the KSRCE Digital Mentor–Mentee Management System.',
    COPILOT_ROLE_BRIEF[role] || 'You are assisting an authorised KSRCE user.',
    '',
    `VERIFIED SCOPE (enforced by the server): ${scopeLabel}`,
    `CAPABILITY: ${COPILOT_CAPABILITY_LABEL[capability]}`,
    '',
    'VERIFIED FACTS (derived by the KSRCE server from stored records — treat every number, date and name below as authoritative):',
    factLines,
    '',
    'RULES:',
    '1. Use ONLY the VERIFIED FACTS above for anything specific to this student. Never invent, guess or extrapolate marks, arrears, attendance, achievements, counselling records, dates, counts or percentages. If something you need is absent, write "not recorded" — do not fill the gap.',
    '2. Reply in exactly two sections, in this order:',
    '   Section 1 heading: "VERIFIED FACTS SUMMARY" — a faithful plain-language restatement of the facts above, with NO new numbers or details.',
    '   Section 2 heading: "RECOMMENDATIONS (AI-GENERATED — ADVISORY)" — actionable suggestions, each clearly framed as AI-generated advice that requires the mentor\'s confirmation.',
    '3. Recommendations are advisory only: nothing has been saved, and no record, notification or change exists unless a human confirms it through the system. Never claim that any record was created or updated.',
    '4. Be concise and specific to this student. Do not use markdown tables or headings other than the two section headings.',
    '5. Never reveal or request passwords, tokens, API keys, or any record outside the VERIFIED FACTS above.',
  ].join('\n');
}

export function buildCopilotUserMessage(
  capability: CopilotCapability,
  studentLabel: string | null
): string {
  const target = studentLabel ? ` for ${studentLabel}` : '';
  return `${COPILOT_CAPABILITY_TASK[capability]}${target}. Follow the two-section reply contract exactly.`;
}

export function copilotStudentLabel(student: {
  fullName?: string;
  registerNumber?: string;
} | null): string {
  if (!student) return 'this student';
  const name = String(student.fullName || '').trim();
  const reg = String(student.registerNumber || '').trim();
  if (name && reg) return `${name} (${reg})`;
  return name || reg || 'this student';
}

export { GRAMMAR_SCOPE_LABEL };
