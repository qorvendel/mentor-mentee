import { defineModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';

/**
 * PLACEMENT READINESS CONTROL — DYNAMIC TASK MASTER
 * ===========================================================================
 * Stores configurable placement readiness tasks managed dynamically by ADMIN,
 * PRINCIPAL, and HOD (department-scoped). Supports:
 *   - Academic year scoping: FIRST_YEAR (1), SECOND_YEAR (2), THIRD_YEAR (3),
 *     FINAL_YEAR (4), or ALL_YEARS (1..4).
 *   - Department scoping: ALL departments or a single authorized Department.
 *   - Soft archival (`isArchived`) when historical student completion records
 *     depend on a task so student progress history is never lost.
 */

export const PLACEMENT_TASK_ACADEMIC_YEARS = [
  'ALL_YEARS',
  'FIRST_YEAR',
  'SECOND_YEAR',
  'THIRD_YEAR',
  'FINAL_YEAR',
] as const;

export type PlacementTaskAcademicYear = (typeof PLACEMENT_TASK_ACADEMIC_YEARS)[number];

export const PLACEMENT_TASK_YEAR_LABEL: Record<PlacementTaskAcademicYear, string> = {
  ALL_YEARS: 'All Years',
  FIRST_YEAR: 'First Year',
  SECOND_YEAR: 'Second Year',
  THIRD_YEAR: 'Third Year',
  FINAL_YEAR: 'Final Year',
};

export const PLACEMENT_TASK_YEAR_NUMBER: Record<Exclude<PlacementTaskAcademicYear, 'ALL_YEARS'>, number> = {
  FIRST_YEAR: 1,
  SECOND_YEAR: 2,
  THIRD_YEAR: 3,
  FINAL_YEAR: 4,
};

export const PLACEMENT_TASK_DEFAULT_CATEGORIES = [
  'Resume & Portfolio',
  'Profile & Networking',
  'Communication & Language',
  'Aptitude & Reasoning',
  'Technical & Coding',
  'Interview Preparation',
  'Projects & Practical',
  'Career & Research',
  'Certifications',
] as const;

const YEAR_ALIAS_MAP: Record<string, PlacementTaskAcademicYear> = {
  ALL: 'ALL_YEARS',
  ALL_YEARS: 'ALL_YEARS',
  'ALL YEARS': 'ALL_YEARS',
  'ALL ACADEMIC YEARS': 'ALL_YEARS',
  '1': 'FIRST_YEAR',
  '1ST': 'FIRST_YEAR',
  '1ST YEAR': 'FIRST_YEAR',
  FIRST: 'FIRST_YEAR',
  FIRST_YEAR: 'FIRST_YEAR',
  'FIRST YEAR': 'FIRST_YEAR',
  'YEAR 1': 'FIRST_YEAR',
  '2': 'SECOND_YEAR',
  '2ND': 'SECOND_YEAR',
  '2ND YEAR': 'SECOND_YEAR',
  SECOND: 'SECOND_YEAR',
  SECOND_YEAR: 'SECOND_YEAR',
  'SECOND YEAR': 'SECOND_YEAR',
  'YEAR 2': 'SECOND_YEAR',
  '3': 'THIRD_YEAR',
  '3RD': 'THIRD_YEAR',
  '3RD YEAR': 'THIRD_YEAR',
  THIRD: 'THIRD_YEAR',
  THIRD_YEAR: 'THIRD_YEAR',
  'THIRD YEAR': 'THIRD_YEAR',
  'YEAR 3': 'THIRD_YEAR',
  '4': 'FINAL_YEAR',
  '4TH': 'FINAL_YEAR',
  '4TH YEAR': 'FINAL_YEAR',
  FINAL: 'FINAL_YEAR',
  FINAL_YEAR: 'FINAL_YEAR',
  'FINAL YEAR': 'FINAL_YEAR',
  FOURTH_YEAR: 'FINAL_YEAR',
  'FOURTH YEAR': 'FINAL_YEAR',
  'YEAR 4': 'FINAL_YEAR',
};

export function normalisePlacementTaskAcademicYear(input: unknown): PlacementTaskAcademicYear | null {
  if (typeof input === 'number') {
    if (input === 1) return 'FIRST_YEAR';
    if (input === 2) return 'SECOND_YEAR';
    if (input === 3) return 'THIRD_YEAR';
    if (input === 4) return 'FINAL_YEAR';
    return null;
  }
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (cleaned in YEAR_ALIAS_MAP) return YEAR_ALIAS_MAP[cleaned];
  const underscored = cleaned.replace(/[\s-]+/g, '_');
  if (underscored in YEAR_ALIAS_MAP) return YEAR_ALIAS_MAP[underscored];
  return null;
}

export function academicYearToTargetYears(year: PlacementTaskAcademicYear): number[] {
  if (year === 'ALL_YEARS') return [1, 2, 3, 4];
  return [PLACEMENT_TASK_YEAR_NUMBER[year]];
}

export function normalisePlacementTaskTitle(title: unknown): string {
  return String(title ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export const PLACEMENT_EVIDENCE_TYPES = [
  'PDF_UPLOAD',
  'EXTERNAL_URL',
  'PDF_OR_URL',
  'MULTIPLE',
] as const;

export type PlacementEvidenceType = (typeof PLACEMENT_EVIDENCE_TYPES)[number];

export const PLACEMENT_EVIDENCE_TYPE_LABEL: Record<PlacementEvidenceType, string> = {
  PDF_UPLOAD: 'PDF Upload',
  EXTERNAL_URL: 'External URL',
  PDF_OR_URL: 'PDF Upload OR External URL',
  MULTIPLE: 'Multiple Evidence Items',
};

export const PLACEMENT_URL_RULES = [
  'ANY_URL',
  'LINKEDIN',
  'GOOGLE_DRIVE',
  'GITHUB',
] as const;

export type PlacementUrlRule = (typeof PLACEMENT_URL_RULES)[number];

export const PLACEMENT_URL_RULE_LABEL: Record<PlacementUrlRule, string> = {
  ANY_URL: 'Any Valid HTTP/HTTPS URL',
  LINKEDIN: 'LinkedIn Domain (linkedin.com)',
  GOOGLE_DRIVE: 'Google Drive Domain (drive.google.com)',
  GITHUB: 'GitHub Domain (github.com)',
};

const EVIDENCE_TYPE_ALIAS: Record<string, PlacementEvidenceType> = {
  PDF: 'PDF_UPLOAD',
  PDF_UPLOAD: 'PDF_UPLOAD',
  'PDF UPLOAD': 'PDF_UPLOAD',
  URL: 'EXTERNAL_URL',
  EXTERNAL_URL: 'EXTERNAL_URL',
  'EXTERNAL URL': 'EXTERNAL_URL',
  PDF_OR_URL: 'PDF_OR_URL',
  'PDF UPLOAD OR EXTERNAL URL': 'PDF_OR_URL',
  PDF_OR_EXTERNAL_URL: 'PDF_OR_URL',
  MULTIPLE: 'MULTIPLE',
  MULTIPLE_EVIDENCE: 'MULTIPLE',
  MULTIPLE_EVIDENCE_ITEMS: 'MULTIPLE',
  'MULTIPLE EVIDENCE ITEMS': 'MULTIPLE',
};

const URL_RULE_ALIAS: Record<string, PlacementUrlRule> = {
  ANY: 'ANY_URL',
  ANY_URL: 'ANY_URL',
  LINKEDIN: 'LINKEDIN',
  LINKEDIN_COM: 'LINKEDIN',
  GOOGLE_DRIVE: 'GOOGLE_DRIVE',
  DRIVE: 'GOOGLE_DRIVE',
  GITHUB: 'GITHUB',
};

export function normalisePlacementEvidenceType(input: unknown): PlacementEvidenceType | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!cleaned) return null;
  if (cleaned in EVIDENCE_TYPE_ALIAS) return EVIDENCE_TYPE_ALIAS[cleaned];
  const spaced = input.trim().toUpperCase().replace(/\s+/g, ' ');
  return EVIDENCE_TYPE_ALIAS[spaced] ?? null;
}

export function normalisePlacementUrlRule(input: unknown): PlacementUrlRule | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (!cleaned) return null;
  return URL_RULE_ALIAS[cleaned] ?? null;
}

export interface ResolvedTaskEvidenceConfig {
  evidenceType: PlacementEvidenceType;
  evidenceTypeLabel: string;
  urlValidationRule: PlacementUrlRule;
  urlValidationRuleLabel: string;
  evidenceInstructions: string;
}

/**
 * Resolves effective evidence configuration for both newly created tasks and
 * pre-existing legacy task records that predate explicit evidence fields.
 */
export function resolveTaskEvidenceConfig(task: any): ResolvedTaskEvidenceConfig {
  const explicitType = normalisePlacementEvidenceType(task?.evidenceType);
  const explicitRule = normalisePlacementUrlRule(task?.urlValidationRule);
  const norm = normalisePlacementTaskTitle(task?.title);

  let evidenceType: PlacementEvidenceType = explicitType || 'PDF_OR_URL';
  let urlValidationRule: PlacementUrlRule = explicitRule || 'ANY_URL';

  if (!explicitType) {
    if (norm.includes('linkedin')) {
      evidenceType = 'EXTERNAL_URL';
      urlValidationRule = explicitRule || 'LINKEDIN';
    } else if (norm.includes('project portfolio')) {
      evidenceType = 'MULTIPLE';
    } else if (norm.includes('internship')) {
      evidenceType = 'PDF_UPLOAD';
    }
  } else if (!explicitRule && evidenceType === 'EXTERNAL_URL' && norm.includes('linkedin')) {
    urlValidationRule = 'LINKEDIN';
  }

  // PDF-only tasks never enforce a URL domain rule.
  if (evidenceType === 'PDF_UPLOAD') {
    urlValidationRule = 'ANY_URL';
  }

  let instructions = typeof task?.evidenceInstructions === 'string' ? task.evidenceInstructions.trim() : '';
  if (!instructions) {
    if (norm.includes('resume')) {
      instructions = 'Upload your Resume PDF (max 5 MB) OR submit a Google Drive URL containing your resume.';
    } else if (urlValidationRule === 'LINKEDIN') {
      instructions = 'Submit your public LinkedIn profile URL (e.g. https://www.linkedin.com/in/your-name).';
    } else if (evidenceType === 'PDF_UPLOAD') {
      instructions = 'Upload a valid PDF document as completion evidence.';
    } else if (evidenceType === 'EXTERNAL_URL') {
      instructions = 'Submit a valid external URL as completion evidence.';
    } else if (evidenceType === 'MULTIPLE') {
      instructions = 'Attach one or more PDF files and/or verified external links as evidence.';
    } else {
      instructions = 'Upload a supporting PDF file OR submit an external proof URL.';
    }
  }

  return {
    evidenceType,
    evidenceTypeLabel: PLACEMENT_EVIDENCE_TYPE_LABEL[evidenceType],
    urlValidationRule,
    urlValidationRuleLabel: PLACEMENT_URL_RULE_LABEL[urlValidationRule],
    evidenceInstructions: instructions,
  };
}

export interface DefaultPlacementTaskSeed {
  title: string;
  description: string;
  academicYear: PlacementTaskAcademicYear;
  category: string;
  evidenceType: PlacementEvidenceType;
  urlValidationRule?: PlacementUrlRule;
  evidenceInstructions?: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: number;
}

export const DEFAULT_PLACEMENT_READINESS_TASKS: readonly DefaultPlacementTaskSeed[] = Object.freeze([
  {
    title: 'Resume / CV Preparation',
    description: 'Draft, format, and mentor-review an up-to-date ATS-friendly resume or CV.',
    academicYear: 'ALL_YEARS',
    category: 'Resume & Portfolio',
    evidenceType: 'PDF_OR_URL',
    urlValidationRule: 'ANY_URL',
    evidenceInstructions: 'Upload your Resume PDF (max 5 MB) OR submit a Google Drive URL containing your resume.',
    isRequired: true,
    isActive: true,
    displayOrder: 1,
  },
  {
    title: 'LinkedIn Profile Creation',
    description: 'Maintain a complete LinkedIn profile with headline, skills, projects, and academic highlights.',
    academicYear: 'ALL_YEARS',
    category: 'Profile & Networking',
    evidenceType: 'EXTERNAL_URL',
    urlValidationRule: 'LINKEDIN',
    evidenceInstructions: 'Submit your public LinkedIn profile URL (https://www.linkedin.com/in/...).',
    isRequired: true,
    isActive: true,
    displayOrder: 2,
  },
  {
    title: 'Communication Skills',
    description: 'Practice structured verbal communication, active listening, and articulation for placement drives.',
    academicYear: 'ALL_YEARS',
    category: 'Communication & Language',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 3,
  },
  {
    title: 'Aptitude Preparation',
    description: 'Complete quantitative aptitude, logical reasoning, and data interpretation practice modules.',
    academicYear: 'ALL_YEARS',
    category: 'Aptitude & Reasoning',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 4,
  },
  {
    title: 'Technical Skills',
    description: 'Strengthen core domain fundamentals, CS/engineering concepts, and applied technical knowledge.',
    academicYear: 'ALL_YEARS',
    category: 'Technical & Coding',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 5,
  },
  {
    title: 'Programming Skills',
    description: 'Gain proficiency in primary programming languages, OOP, debugging, and clean code structure.',
    academicYear: 'ALL_YEARS',
    category: 'Technical & Coding',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 6,
  },
  {
    title: 'Mock Interview',
    description: 'Attend structured mock interview sessions with mentors or peers and address feedback.',
    academicYear: 'ALL_YEARS',
    category: 'Interview Preparation',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 7,
  },
  {
    title: 'Group Discussion',
    description: 'Participate in mock group discussions covering current affairs, technical topics, and case prompts.',
    academicYear: 'ALL_YEARS',
    category: 'Communication & Language',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 8,
  },
  {
    title: 'Technical Interview Preparation',
    description: 'Prepare walkthroughs for core subjects, system design basics, projects, and technical Q&A.',
    academicYear: 'ALL_YEARS',
    category: 'Interview Preparation',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 9,
  },
  {
    title: 'HR Interview Preparation',
    description: 'Prepare responses for career goals, strengths/weaknesses, teamwork, and behavioral HR questions.',
    academicYear: 'ALL_YEARS',
    category: 'Interview Preparation',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 10,
  },
  {
    title: 'Project Portfolio',
    description: 'Document key academic and personal projects with architecture summary, outcomes, and repository links.',
    academicYear: 'ALL_YEARS',
    category: 'Projects & Practical',
    evidenceType: 'MULTIPLE',
    evidenceInstructions: 'Attach project documentation PDF(s) and/or GitHub/live demo links.',
    isRequired: true,
    isActive: true,
    displayOrder: 11,
  },
  {
    title: 'Internship Experience',
    description: 'Complete industrial training, mini-internships, or applied industry exposure aligned with domain.',
    academicYear: 'ALL_YEARS',
    category: 'Projects & Practical',
    evidenceType: 'PDF_UPLOAD',
    evidenceInstructions: 'Upload your internship offer or completion certificate in PDF format.',
    isRequired: false,
    isActive: true,
    displayOrder: 12,
  },
  {
    title: 'Certification Completion',
    description: 'Earn verified domain certifications (NPTEL, Coursera, AWS, Microsoft, or industry credentials).',
    academicYear: 'ALL_YEARS',
    category: 'Certifications',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 13,
  },
  {
    title: 'Coding Practice',
    description: 'Solve progressive algorithmic and programming problems regularly on coding practice platforms.',
    academicYear: 'ALL_YEARS',
    category: 'Technical & Coding',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 14,
  },
  {
    title: 'Problem Solving',
    description: 'Develop structured analytical problem decomposition, complexity analysis, and edge-case thinking.',
    academicYear: 'ALL_YEARS',
    category: 'Aptitude & Reasoning',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 15,
  },
  {
    title: 'English Proficiency',
    description: 'Build workplace English fluency, grammar accuracy, vocabulary, and comprehension.',
    academicYear: 'ALL_YEARS',
    category: 'Communication & Language',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 16,
  },
  {
    title: 'Email Writing',
    description: 'Practice formal workplace email etiquette for recruiter outreach, follow-ups, and cover notes.',
    academicYear: 'ALL_YEARS',
    category: 'Communication & Language',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 17,
  },
  {
    title: 'Presentation Skills',
    description: 'Prepare and deliver concise technical project slides and pitch presentations clearly.',
    academicYear: 'ALL_YEARS',
    category: 'Communication & Language',
    evidenceType: 'PDF_OR_URL',
    isRequired: false,
    isActive: true,
    displayOrder: 18,
  },
  {
    title: 'Company Research',
    description: 'Research target recruiters, roles, hiring patterns, skill expectations, and company profiles.',
    academicYear: 'ALL_YEARS',
    category: 'Career & Research',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 19,
  },
  {
    title: 'Placement Mock Test',
    description: 'Complete timed full-length placement mock assessments combining aptitude, verbal, and coding.',
    academicYear: 'ALL_YEARS',
    category: 'Aptitude & Reasoning',
    evidenceType: 'PDF_OR_URL',
    isRequired: true,
    isActive: true,
    displayOrder: 20,
  },
]);

export interface IPlacementReadinessTask extends LocalDocument {
  title: string;
  normalizedTitle: string;
  description: string;
  academicYear: PlacementTaskAcademicYear;
  targetYears: number[];
  departmentScope: 'ALL' | 'DEPARTMENT';
  department?: LocalId;
  departmentCode: string;
  departmentName: string;
  category: string;
  evidenceType: PlacementEvidenceType;
  urlValidationRule?: PlacementUrlRule;
  evidenceInstructions?: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: number;
  isArchived: boolean;
  archivedAt?: Date;
  archivedBy?: LocalId;
  archivedByName?: string;
  isSystemDefault?: boolean;
  createdBy?: LocalId;
  createdByName?: string;
  updatedBy?: LocalId;
  updatedByName?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PlacementReadinessTaskSchema = new Schema<IPlacementReadinessTask>(
  {
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      maxlength: 120,
    },
    normalizedTitle: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    academicYear: {
      type: String,
      enum: PLACEMENT_TASK_ACADEMIC_YEARS,
      default: 'ALL_YEARS',
      required: true,
      index: true,
    },
    targetYears: {
      type: [Number],
      default: () => [1, 2, 3, 4],
      required: true,
    },
    departmentScope: {
      type: String,
      enum: ['ALL', 'DEPARTMENT'],
      default: 'ALL',
      required: true,
      index: true,
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
      index: true,
    },
    departmentCode: {
      type: String,
      trim: true,
      default: 'ALL',
    },
    departmentName: {
      type: String,
      trim: true,
      default: 'All Departments',
    },
    category: {
      type: String,
      required: [true, 'Task category is required'],
      trim: true,
      maxlength: 60,
      index: true,
    },
    evidenceType: {
      type: String,
      enum: PLACEMENT_EVIDENCE_TYPES,
      default: 'PDF_OR_URL',
      required: true,
    },
    urlValidationRule: {
      type: String,
      enum: PLACEMENT_URL_RULES,
      default: 'ANY_URL',
    },
    evidenceInstructions: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    isRequired: {
      type: Boolean,
      default: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    displayOrder: {
      type: Number,
      min: 1,
      default: 1,
      index: true,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: { type: Date },
    archivedBy: { type: 'ObjectId', ref: 'User' },
    archivedByName: { type: String, trim: true, default: '' },
    isSystemDefault: { type: Boolean, default: false },
    createdBy: { type: 'ObjectId', ref: 'User' },
    createdByName: { type: String, trim: true, default: '' },
    updatedBy: { type: 'ObjectId', ref: 'User' },
    updatedByName: { type: String, trim: true, default: '' },
  },
  {
    timestamps: true,
  }
);

PlacementReadinessTaskSchema.index({ isArchived: 1, isActive: 1, displayOrder: 1 });
PlacementReadinessTaskSchema.index({ departmentScope: 1, department: 1 });

export const PlacementReadinessTask = defineModel<IPlacementReadinessTask>(
  'PlacementReadinessTask',
  PlacementReadinessTaskSchema
);
