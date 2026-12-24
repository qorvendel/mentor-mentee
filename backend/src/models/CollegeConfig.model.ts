import { defineModel, Schema, type LocalDocument } from '../services/localModel.js';

export interface ICollegeBrandingTheme {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
}

export interface ICollegeConfig extends LocalDocument {
  collegeName: string;
  collegeShortName: string;
  collegeAddress?: string | null;
  collegeWebsite?: string | null;
  universityAffiliation?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  browserTitle?: string | null;
  faviconUrl?: string | null;
  logoUrl?: string | null;
  theme: ICollegeBrandingTheme;
  isActive: boolean;
  updatedBy?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const CollegeConfigSchema = new Schema<ICollegeConfig>(
  {
    collegeName: {
      type: String,
      required: [true, 'College name is required'],
      trim: true,
    },
    collegeShortName: {
      type: String,
      required: [true, 'College short name is required'],
      trim: true,
      uppercase: true,
    },
    collegeAddress: { type: String, trim: true },
    collegeWebsite: { type: String, trim: true },
    universityAffiliation: { type: String, trim: true },
    contactEmail: { type: String, trim: true, lowercase: true },
    contactPhone: { type: String, trim: true },
    browserTitle: { type: String, trim: true },
    faviconUrl: { type: String, trim: true },
    logoUrl: { type: String, trim: true },
    theme: {
      type: Object,
      required: [true, 'Theme configuration is required'],
      default: () => ({
        primaryColor: '#0B2545',
        secondaryColor: '#13315C',
        accentColor: '#C59B27',
        backgroundColor: '#F8FAFC',
        surfaceColor: '#FFFFFF',
        textColor: '#0F172A',
      }),
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    updatedBy: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

/**
 * College configuration. Persisted via the existing local JSON file store
 * (backend/data/college-configs.json). MongoDB remains disabled
 * (MONGODB_PERSISTENCE_ENABLED=false). Single-writer restrictions apply.
 */
export const CollegeConfig = defineModel<ICollegeConfig>('CollegeConfig', CollegeConfigSchema);
