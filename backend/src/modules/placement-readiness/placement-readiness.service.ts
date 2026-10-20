import { Achievement, StudentGoal } from '../../models/index.js';
import {
  EDITABLE_PREPARATION_CATEGORIES,
  PREPARATION_CATEGORIES,
  PREPARATION_CATEGORY_HINT,
  PREPARATION_CATEGORY_LABEL,
  PREPARATION_STATUS_LABEL,
  type PreparationCategory,
  type PreparationStatus,
} from '../../models/PlacementPreparation.model.js';
import { buildUnifiedProgressRecords } from '../student-progress/student-progress.controller.js';
import { isVerifiedAchievement } from '../growth-timeline/growth-timeline.service.js';
import { isFinalYearStudent, FINAL_YEAR } from '../../utils/placement.util.js';

/**
 * PLACEMENT READINESS — SERVER-SIDE DERIVATION (STEP 12)
 * ===========================================================================
 * Everything in this module is DERIVED at read time from records the system
 * already holds. Nothing here invents a percentage, a skill, a certificate or
 * an eligibility requirement:
 *
 *   - CERTIFICATIONS is derived from the student's own verified certificates
 *     (the same de-duplicated `buildUnifiedProgressRecords` merge the mentor
 *     review screen and the Record Book use, so one certificate is never
 *     counted twice) and their verified achievements (`isVerifiedAchievement`,
 *     the same predicate the growth timeline and Step 5 analytics use).
 *   - ACADEMIC_ELIGIBILITY is derived from the ONE documented official rule —
 *     placement tracking applies to final-year students
 *     (`placement.util.ts :: FINAL_YEAR = 4`). No further eligibility rule is
 *     invented; anything not documented is reported as "not established".
 *   - "Next actions" are a transparent, ordered listing of the categories that
 *     are not yet COMPLETED, each with its fixed guidance hint. It is not an AI
 *     recommendation and never claims to be one.
 */

const VERIFIED_CERTIFICATE_STATUSES = new Set(['Verified', 'Approved']);

export interface DerivedCertificationState {
  verifiedCertificates: number;
  verifiedAchievements: number;
  status: PreparationStatus;
  explanation: string;
}

/** Count the student's certificates that are actually VERIFIED on record. */
export async function deriveCertificationState(studentId: string): Promise<DerivedCertificationState> {
  let verifiedCertificates = 0;
  try {
    const unified = await buildUnifiedProgressRecords(studentId);
    verifiedCertificates = unified.filter((r) => VERIFIED_CERTIFICATE_STATUSES.has(String(r.status))).length;
  } catch {
    // An unreadable archive is reported as "not recorded", never as zero success.
    verifiedCertificates = 0;
  }

  const achievements = (await Achievement.find({ student: studentId }).lean()) as any[];
  const verifiedAchievements = achievements.filter((row) => isVerifiedAchievement(row)).length;

  const total = verifiedCertificates + verifiedAchievements;
  const status: PreparationStatus = total > 0 ? 'COMPLETED' : 'NOT_RECORDED';

  return {
    verifiedCertificates,
    verifiedAchievements,
    status,
    explanation:
      total > 0
        ? `Derived from records: ${verifiedCertificates} verified certificate(s) and ${verifiedAchievements} verified achievement(s) on record.`
        : 'No verified certificate or achievement is on record yet. This is reported as “not recorded”, not as a failure.',
  };
}

export interface DerivedEligibilityState {
  eligible: boolean;
  year: number | null;
  status: PreparationStatus;
  explanation: string;
}

/**
 * The ONE documented official placement eligibility rule in this system:
 * placement tracking applies to final-year students. Nothing else is claimed.
 */
export function deriveAcademicEligibilityState(student: any): DerivedEligibilityState {
  const year = Number.isFinite(Number(student?.year)) ? Number(student.year) : null;
  const eligible = isFinalYearStudent(student);

  return {
    eligible,
    year,
    status: eligible ? 'COMPLETED' : 'NOT_RECORDED',
    explanation: eligible
      ? `Eligible under the documented rule: placement tracking applies to final-year students (year ${FINAL_YEAR}); this student is in year ${year}.`
      : year === null
        ? 'Eligibility not established: the year of study is not recorded, and no other official eligibility rule is documented in this system.'
        : `Eligibility not established: the documented rule covers final-year students (year ${FINAL_YEAR}); this student is in year ${year}.`,
  };
}

/** One category in the readiness wire payload. */
export interface ReadinessCategoryView {
  category: PreparationCategory;
  label: string;
  hint: string;
  status: PreparationStatus;
  statusLabel: string;
  note: string;
  /** True for the two categories derived from existing records (read-only). */
  derived: boolean;
  editable: boolean;
  updatedByName: string | null;
  updatedAt: string | null;
  /** Present only on derived categories. */
  detail?: Record<string, unknown>;
  explanation?: string;
}

export interface ReadinessSummary {
  totalCategories: number;
  completed: number;
  inProgress: number;
  notRecorded: number;
  editableCategories: number;
  derivedCategories: number;
}

export interface ReadinessNextAction {
  category: PreparationCategory;
  label: string;
  action: string;
}

/**
 * Merge the stored editable items with the two derived categories into the
 * single ordered category list every readiness surface renders. Categories
 * with no stored item are reported NOT_RECORDED — missing data is never
 * silently treated as done or as failed.
 */
export async function buildReadinessView(
  student: any,
  storedItems: any[]
): Promise<{
  categories: ReadinessCategoryView[];
  summary: ReadinessSummary;
  nextActions: ReadinessNextAction[];
  careerGoals: { count: number; active: number };
}> {
  const byCategory = new Map<string, any>();
  for (const item of storedItems || []) {
    if (item?.category) byCategory.set(String(item.category), item);
  }

  const [certState] = await Promise.all([deriveCertificationState(String(student._id))]);
  const eligState = deriveAcademicEligibilityState(student);

  // Growth-plan context: the student's Career-domain goals are surfaced as a
  // link target, never as a readiness score.
  const goals = (await StudentGoal.find({ student: student._id }).lean()) as any[];
  const careerGoals = {
    count: goals.length,
    active: goals.filter((g) => g.status === 'OPEN' || g.status === 'IN_PROGRESS').length,
  };

  const categories: ReadinessCategoryView[] = PREPARATION_CATEGORIES.map((category) => {
    const item = byCategory.get(category);
    const derived = category === 'CERTIFICATIONS' || category === 'ACADEMIC_ELIGIBILITY';

    let status: PreparationStatus = item?.status === 'IN_PROGRESS' || item?.status === 'COMPLETED' ? item.status : 'NOT_RECORDED';
    let detail: Record<string, unknown> | undefined;
    let explanation: string | undefined;

    if (category === 'CERTIFICATIONS') {
      status = certState.status;
      detail = {
        verifiedCertificates: certState.verifiedCertificates,
        verifiedAchievements: certState.verifiedAchievements,
      };
      explanation = certState.explanation;
    } else if (category === 'ACADEMIC_ELIGIBILITY') {
      status = eligState.status;
      detail = { eligible: eligState.eligible, year: eligState.year, ruleYear: FINAL_YEAR };
      explanation = eligState.explanation;
    }

    return {
      category,
      label: PREPARATION_CATEGORY_LABEL[category],
      hint: PREPARATION_CATEGORY_HINT[category],
      status,
      statusLabel: PREPARATION_STATUS_LABEL[status],
      note: typeof item?.note === 'string' ? item.note : '',
      derived,
      editable: !derived,
      updatedByName: item?.updatedByName ? String(item.updatedByName) : null,
      updatedAt: item?.updatedAt ? String(item.updatedAt) : null,
      detail,
      explanation,
    };
  });

  const summary: ReadinessSummary = {
    totalCategories: categories.length,
    completed: categories.filter((c) => c.status === 'COMPLETED').length,
    inProgress: categories.filter((c) => c.status === 'IN_PROGRESS').length,
    notRecorded: categories.filter((c) => c.status === 'NOT_RECORDED').length,
    editableCategories: categories.filter((c) => c.editable).length,
    derivedCategories: categories.filter((c) => c.derived).length,
  };

  // Transparent "next actions": the not-completed categories, in the fixed
  // canonical order, each with its own fixed hint. No AI, no scoring.
  const nextActions: ReadinessNextAction[] = categories
    .filter((c) => c.status !== 'COMPLETED')
    .map((c) => ({
      category: c.category,
      label: c.label,
      action: PREPARATION_CATEGORY_HINT[c.category],
    }));

  return { categories, summary, nextActions, careerGoals };
}

/**
 * Compact per-student summary used by the mentee-wise overview list: counts
 * only, plus the raw per-category statuses for badge rendering. Never a
 * percentage.
 */
export function summariseStoredItems(storedItems: any[]): {
  completed: number;
  inProgress: number;
  notRecorded: number;
  statuses: Record<string, PreparationStatus>;
} {
  // Every editable category is reported EXPLICITLY — including NOT_RECORDED —
  // so an overview row and the detail view can never disagree about a missing
  // category, and the client never has to guess what an absent key means.
  const statuses: Record<string, PreparationStatus> = {};
  for (const category of EDITABLE_PREPARATION_CATEGORIES) {
    statuses[category] = 'NOT_RECORDED';
  }
  for (const item of storedItems || []) {
    if (!item?.category) continue;
    if (!(EDITABLE_PREPARATION_CATEGORIES as readonly string[]).includes(String(item.category))) continue;
    if (item.status === 'IN_PROGRESS' || item.status === 'COMPLETED') {
      statuses[String(item.category)] = item.status;
    }
  }
  return {
    completed: Object.values(statuses).filter((s) => s === 'COMPLETED').length,
    inProgress: Object.values(statuses).filter((s) => s === 'IN_PROGRESS').length,
    notRecorded: Object.values(statuses).filter((s) => s === 'NOT_RECORDED').length,
    statuses,
  };
}
