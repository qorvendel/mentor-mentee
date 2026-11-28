import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * ============================================================================
 * CLASS RECORD — one persisted class section for one department + academic year
 * ============================================================================
 *
 * The Class Management page has always *derived* its class list from the stored
 * students (study year + section). This model is the missing management layer
 * on top of that derivation: a HOD creates the classes that exist for an
 * academic session so a class can carry a Class Advisor, an associated Batch
 * and an explicit status, independently of how many students happen to match
 * right now.
 *
 * Rules enforced here (and re-checked in the controller):
 *   - `academicYear` is the SESSION label (`2026-2027`), never a batch cohort
 *     (`2024-2028`). `isValidAcademicYear` in `utils/academicYear.util.ts`
 *     defines the accepted shape.
 *   - a class has 1..3 class advisors, stored as `classAdvisors[]`. The older
 *     singular `classAdvisor` / `classAdvisorName` fields are kept in sync with
 *     the FIRST advisor so existing lists and legacy records keep working.
 *   - the compound unique index below is the duplicate-class guard: one record
 *     per department + session + study year + section.
 *   - records are never deleted by the promotion flow; a past session is kept
 *     as history by flipping `status` to `COMPLETED`.
 *
 * JSON storage: `backend/data/class_records.json`.
 */
export type ClassRecordStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';

/** Hard limit enforced by the service AND the HOD form's multi-select. */
export const MAX_CLASS_ADVISORS = 3;

export interface IClassRecord extends LocalDocument {
  /** Department _id the class belongs to (HOD scope boundary). */
  department: LocalId;
  /** Academic SESSION, e.g. `2026-2027`. */
  academicYear: string;
  /** Year of study, 1..courseDuration (derived from the Batch master). */
  yearOfStudy: number;
  /** Section label, e.g. `A`. */
  section: string;
  /** All assigned advisors (Faculty _ids) inside the same department, 1..3. */
  classAdvisors?: LocalId[];
  /** Denormalised advisor names, in the same order as `classAdvisors`. */
  classAdvisorNames?: string[];
  /** Legacy single advisor (Faculty _id) = `classAdvisors[0]`. */
  classAdvisor?: LocalId | null;
  /** Legacy advisor name = `classAdvisorNames[0]`; kept for old lists. */
  classAdvisorName?: string | null;
  /** Associated admission batch (Batch _id). */
  batch?: LocalId | null;
  /** Denormalised batch label for lists that do not populate. */
  batchName?: string | null;
  status: ClassRecordStatus;
  createdBy?: LocalId | null;
  createdByName?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const ClassRecordSchema = new Schema<IClassRecord>(
  {
    department: {
      type: 'ObjectId',
      ref: 'Department',
      required: [true, 'Department is required'],
      index: true,
    },
    academicYear: {
      type: String,
      required: [true, 'Academic year is required'],
      trim: true,
    },
    yearOfStudy: {
      type: Number,
      required: [true, 'Year of study is required'],
      min: 1,
      max: 6,
    },
    section: {
      type: String,
      required: [true, 'Section is required'],
      trim: true,
      uppercase: true,
    },
    classAdvisors: {
      type: ['ObjectId'],
      ref: 'Faculty',
      default: () => [],
    },
    classAdvisorNames: {
      type: [String],
      default: () => [],
    },
    classAdvisor: {
      type: 'ObjectId',
      ref: 'Faculty',
      default: null,
    },
    classAdvisorName: {
      type: String,
      trim: true,
      default: '',
    },
    batch: {
      type: 'ObjectId',
      ref: 'Batch',
      default: null,
    },
    batchName: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'COMPLETED', 'ARCHIVED'],
      default: 'ACTIVE',
      index: true,
    },
    createdBy: {
      type: 'ObjectId',
      ref: 'User',
      default: null,
    },
    createdByName: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
    collection: 'class_records',
  }
);

// Duplicate-class guard: one class per department + session + year + section.
ClassRecordSchema.index(
  { department: 1, academicYear: 1, yearOfStudy: 1, section: 1 },
  { unique: true }
);

export const ClassRecord = defineModel<IClassRecord>('ClassRecord', ClassRecordSchema);
