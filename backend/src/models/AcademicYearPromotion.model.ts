import { defineModel, Schema, type LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * ACADEMIC YEAR PROMOTION — the Admin's explicit confirmation that the
 * institution has advanced from one academic session to the next.
 *
 * Nothing in this system rolls class assignments forward on its own: the HOD
 * Class Management promotion preview stays "pending" until an Admin posts a
 * row here for the target session. Confirmation is append-only — a confirmed
 * session is never rewritten, and re-confirming the same session is rejected —
 * so the promotion history doubles as the audit trail for every year change.
 *
 * JSON storage: `backend/data/academic_year_promotions.json`.
 */
export interface IAcademicYearPromotion extends LocalDocument {
  /** Target session that has been approved, e.g. `2027-2028`. */
  academicYear: string;
  /** Session that was left behind, e.g. `2026-2027`. */
  fromAcademicYear: string;
  /** User _id of the Admin who confirmed. */
  confirmedBy?: LocalId | null;
  confirmedByName?: string | null;
  /** Class records closed out (status -> COMPLETED) as part of this promotion. */
  completedClassCount: number;
  /** Next-year classes that do not exist yet and need HOD setup. */
  pendingSetupCount: number;
  confirmedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AcademicYearPromotionSchema = new Schema<IAcademicYearPromotion>(
  {
    academicYear: {
      type: String,
      required: [true, 'Target academic year is required'],
      trim: true,
      index: true,
    },
    fromAcademicYear: {
      type: String,
      required: [true, 'Source academic year is required'],
      trim: true,
    },
    confirmedBy: {
      type: 'ObjectId',
      ref: 'User',
      default: null,
    },
    confirmedByName: {
      type: String,
      trim: true,
      default: '',
    },
    completedClassCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    pendingSetupCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    confirmedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    collection: 'academic_year_promotions',
  }
);

// One confirmation per target session — the duplicate-promotion guard.
AcademicYearPromotionSchema.index({ academicYear: 1 }, { unique: true });

export const AcademicYearPromotion = defineModel<IAcademicYearPromotion>(
  'AcademicYearPromotion',
  AcademicYearPromotionSchema
);
