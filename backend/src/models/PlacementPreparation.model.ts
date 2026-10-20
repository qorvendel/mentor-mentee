import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * PLACEMENT READINESS TRACKER (STEP 12) — the placement-preparation checklist
 * ===========================================================================
 * WHAT THIS RECORD IS
 * ---------------------------------------------------------------------------
 * One document per student holding that student's placement-PREPARATION
 * checklist: has a resume been drafted, is aptitude practice under way, and so
 * on. It is deliberately NOT a `Placement` row (the final-year placement
 * LIFECYCLE record — TRAINING/APPLYING/INTERVIEW/PLACED) and NOT a
 * `StudentGoal` (the growth-plan record). It answers "is this student preparing?"
 * while `Placement` answers "is this student being placed?".
 *
 * NO READINESS PERCENTAGE EXISTS
 * ---------------------------------------------------------------------------
 * The task's readiness rule is explicit: with no approved scoring model, the
 * status is a CHECKLIST / CATEGORY status, never an arbitrary percentage. The
 * stored vocabulary is exactly NOT_RECORDED / IN_PROGRESS / COMPLETED, the
 * summary counts categories in each state, and `NOT_RECORDED` is what a
 * category nobody has touched reports — missing data is surfaced as "not
 * recorded", never silently treated as failure or success.
 *
 * TWO SERVER-DERIVED, READ-ONLY CATEGORIES
 * ---------------------------------------------------------------------------
 * `CERTIFICATIONS` (derived from the student's actual verified certificates and
 * achievements) and `ACADEMIC_ELIGIBILITY` (derived from the ONE documented
 * official rule — final-year scope, `placement.util.ts :: FINAL_YEAR = 4`) are
 * NEVER writable through the checklist API. They are computed at read time from
 * existing records, so a student cannot self-declare a verified certification,
 * and no eligibility requirement is invented.
 *
 * EDITABLE CATEGORIES
 * ---------------------------------------------------------------------------
 * The remaining seven categories (resume, technical skills, aptitude,
 * communication, projects, mock interviews, career goals) hold only the
 * student's (or their mentor's) own preparation progress plus an optional note.
 * `updatedBy` / `updatedByName` / `updatedAt` are stamped server-side from the
 * token on every write.
 */

export const PREPARATION_CATEGORIES = [
  'RESUME',
  'TECHNICAL_SKILLS',
  'APTITUDE',
  'COMMUNICATION',
  'PROJECTS',
  'MOCK_INTERVIEWS',
  'CERTIFICATIONS',
  'CAREER_GOALS',
  'ACADEMIC_ELIGIBILITY',
] as const;
export type PreparationCategory = (typeof PREPARATION_CATEGORIES)[number];

export const PREPARATION_CATEGORY_LABEL: Record<PreparationCategory, string> = {
  RESUME: 'Resume Preparation',
  TECHNICAL_SKILLS: 'Technical Skills',
  APTITUDE: 'Aptitude Preparation',
  COMMUNICATION: 'Communication Skills',
  PROJECTS: 'Projects & Practical Experience',
  MOCK_INTERVIEWS: 'Mock Interviews',
  CERTIFICATIONS: 'Verified Certifications',
  CAREER_GOALS: 'Career Goals',
  ACADEMIC_ELIGIBILITY: 'Academic Eligibility',
};

/** Short, factual guidance shown with each category (no AI, no scoring). */
export const PREPARATION_CATEGORY_HINT: Record<PreparationCategory, string> = {
  RESUME: 'Draft and mentor-review a resume.',
  TECHNICAL_SKILLS: 'Record the technical skills being built for placements.',
  APTITUDE: 'Track aptitude preparation progress.',
  COMMUNICATION: 'Track communication-skills practice.',
  PROJECTS: 'Record project and practical-experience preparation.',
  MOCK_INTERVIEWS: 'Track mock-interview practice sessions.',
  CERTIFICATIONS: 'Derived from certificates and achievements already verified on record.',
  CAREER_GOALS: 'Record the student’s stated career goal for placement preparation.',
  ACADEMIC_ELIGIBILITY: 'Derived from the documented placement eligibility rule (final-year scope).',
};

/** The categories a student or their mentor may update. The rest are derived. */
export const EDITABLE_PREPARATION_CATEGORIES: readonly PreparationCategory[] = Object.freeze([
  'RESUME',
  'TECHNICAL_SKILLS',
  'APTITUDE',
  'COMMUNICATION',
  'PROJECTS',
  'MOCK_INTERVIEWS',
  'CAREER_GOALS',
]);

/** Derived at read time from existing records; never accepted from a client. */
export const DERIVED_PREPARATION_CATEGORIES: readonly PreparationCategory[] = Object.freeze([
  'CERTIFICATIONS',
  'ACADEMIC_ELIGIBILITY',
]);

export const PREPARATION_STATUSES = ['NOT_RECORDED', 'IN_PROGRESS', 'COMPLETED'] as const;
export type PreparationStatus = (typeof PREPARATION_STATUSES)[number];

export const PREPARATION_STATUS_LABEL: Record<PreparationStatus, string> = {
  NOT_RECORDED: 'Not recorded',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
};

export function isPreparationCategory(value: unknown): value is PreparationCategory {
  return typeof value === 'string' && (PREPARATION_CATEGORIES as readonly string[]).includes(value);
}

export function isEditablePreparationCategory(value: unknown): value is PreparationCategory {
  return (
    typeof value === 'string' &&
    (EDITABLE_PREPARATION_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isPreparationStatus(value: unknown): value is PreparationStatus {
  return typeof value === 'string' && (PREPARATION_STATUSES as readonly string[]).includes(value);
}

export interface IPreparationItem {
  category: PreparationCategory;
  status: PreparationStatus;
  note: string;
  /** Stamped server-side from the token; never accepted from the client. */
  updatedBy?: LocalId;
  updatedByName: string;
  updatedAt: string;
}

export interface IPlacementPreparation extends LocalDocument {
  /** One checklist per student (unique). */
  student: LocalId;
  department?: LocalId;
  registerNumber: string;
  /** Only the editable categories ever appear here; derived ones are computed. */
  items: IPreparationItem[];
  createdBy?: LocalId;
  createdAt: Date;
  updatedAt: Date;
}

const PlacementPreparationSchema = new Schema<IPlacementPreparation>(
  {
    student: {
      type: 'ObjectId',
      ref: 'Student',
      required: true,
      unique: true,
      index: true,
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
    },
    registerNumber: {
      type: String,
      trim: true,
      default: '',
    },
    items: [
      {
        category: {
          type: String,
          enum: PREPARATION_CATEGORIES,
          required: true,
        },
        status: {
          type: String,
          enum: PREPARATION_STATUSES,
          default: 'NOT_RECORDED',
        },
        note: {
          type: String,
          trim: true,
          maxlength: 500,
          default: '',
        },
        updatedBy: { type: 'ObjectId', ref: 'User' },
        updatedByName: { type: String, trim: true, default: '' },
        updatedAt: { type: String },
      },
    ],
    createdBy: { type: 'ObjectId', ref: 'User' },
  },
  {
    timestamps: true,
  }
);

PlacementPreparationSchema.index({ department: 1 });

export const PlacementPreparation = defineModel<IPlacementPreparation>(
  'PlacementPreparation',
  PlacementPreparationSchema
);
