import mongoose, { Schema, Types } from 'mongoose';
import {
  ACADEMIC_YEAR_PATTERN,
  BASE_SCHEMA_OPTIONS,
  EMAIL_PATTERN,
  MONGO_COLLECTIONS,
  MONGO_MODEL_NAMES,
  REGISTER_NUMBER_PATTERN,
  registerModel,
} from '../common.js';

export interface IStudentGuardian {
  name?: string;
  contact?: string;
  occupation?: string;
}

export interface IStudentSibling {
  /** Relationship-catalogue field. Optional so active app records using
   * `siblingName` validate without a redundant alias. */
  name?: string;
  age?: number;
  education?: string;
  /** Fields used by the running application's Student profile. */
  siblingName?: string;
  siblingContact?: string;
  siblingOccupation?: string;
}

/** Active-app guardian profile; kept alongside the catalogue's father/mother. */
export interface IStudentParent {
  fatherName?: string;
  fatherContact?: string;
  fatherOccupation?: string;
  motherName?: string;
  motherContact?: string;
  motherOccupation?: string;
}

/** Active-app school profile; kept alongside the catalogue's previousSchool. */
export interface IStudentSchool {
  tenthMark?: number;
  tenthSchool?: string;
  tenthSchoolId?: Types.ObjectId;
  twelfthMark?: number;
  twelfthSchool?: string;
  twelfthSchoolId?: Types.ObjectId;
  cutoffMark?: number;
  admissionType?: 'COUNSELLING' | 'MANAGEMENT' | 'LATERAL_ENTRY';
  scholarshipDetails?: string;
  lateralEntry?: {
    previousCollegeName?: string;
    previousCourseDiploma?: string;
    previousInstitution?: string;
    previousQualificationDetails?: string;
    admissionYear?: number;
  };
}

export interface IClearedSubject {
  subjectCode: string;
  clearedInSemester: number;
  originalSemester?: number;
  clearedDate?: string;
  remarks?: string;
}

export interface IArrearHistoryItem {
  subjectCode: string;
  originalSemester: number;
  attempt?: number;
  clearedInSemester?: number;
  clearedDate?: string;
  status: 'ACTIVE' | 'CLEARED';
  remarks?: string;
}

export interface IMongoStudent {
  user: Types.ObjectId;
  registerNumber: string;
  fullName: string;
  email?: string;
  department: Types.ObjectId;
  /** Active app's redundant department reference; mirrors `department`. */
  departmentId?: Types.ObjectId;
  departmentCode?: string;
  academicYear?: string;
  batch?: Types.ObjectId;
  classSection?: Types.ObjectId;
  year: number;
  section: string;
  residentialType: 'DAY_SCHOLAR' | 'HOSTELLER' | string;
  mobileNumber?: string;
  /** Catalogue name for date of birth. */
  dateOfBirth?: Date;
  /** Running app's string date-of-birth field. */
  dob?: string;
  bloodGroup?: string;
  address?: string;
  father?: IStudentGuardian;
  mother?: IStudentGuardian;
  /** Running app's combined guardian fields. */
  parent?: IStudentParent;
  siblings: IStudentSibling[];
  previousSchool?: {
    name?: string;
    board?: string;
    percentage?: number;
  };
  /** Running app's detailed school fields. */
  school?: IStudentSchool;
  clearedSubjects?: IClearedSubject[];
  arrearHistory?: IArrearHistoryItem[];
  documents: Types.ObjectId[];
  profileCompleted: boolean;
  profileCompletedAt?: Date;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const GuardianSchema = new Schema<IStudentGuardian>(
  {
    name: { type: String, trim: true },
    contact: { type: String, trim: true },
    occupation: { type: String, trim: true },
  },
  { _id: false }
);

const SiblingSchema = new Schema<IStudentSibling>(
  {
    name: { type: String, trim: true },
    age: { type: Number, min: 0, max: 120 },
    education: { type: String, trim: true },
    siblingName: { type: String, trim: true },
    siblingContact: { type: String, trim: true },
    siblingOccupation: { type: String, trim: true },
  },
  { _id: false }
);

const ParentSchema = new Schema<IStudentParent>(
  {
    fatherName: { type: String, trim: true, default: '' },
    fatherContact: { type: String, trim: true, default: '' },
    fatherOccupation: { type: String, trim: true, default: '' },
    motherName: { type: String, trim: true, default: '' },
    motherContact: { type: String, trim: true, default: '' },
    motherOccupation: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const SchoolSchema = new Schema<IStudentSchool>(
  {
    tenthMark: { type: Number, default: 0 },
    tenthSchool: { type: String, trim: true, default: '' },
    tenthSchoolId: { type: Schema.Types.ObjectId, index: true },
    twelfthMark: { type: Number, default: 0 },
    twelfthSchool: { type: String, trim: true, default: '' },
    twelfthSchoolId: { type: Schema.Types.ObjectId, index: true },
    cutoffMark: { type: Number, default: 0 },
    admissionType: {
      type: String,
      enum: ['COUNSELLING', 'MANAGEMENT', 'LATERAL_ENTRY'],
      default: 'COUNSELLING',
    },
    scholarshipDetails: { type: String, trim: true, default: 'Nil' },
    lateralEntry: {
      previousCollegeName: { type: String, trim: true, default: '' },
      previousCourseDiploma: { type: String, trim: true, default: '' },
      previousInstitution: { type: String, trim: true, default: '' },
      previousQualificationDetails: { type: String, trim: true, default: '' },
      admissionYear: { type: Number },
    },
  },
  { _id: false }
);

const ClearedSubjectSchema = new Schema<IClearedSubject>(
  {
    subjectCode: { type: String, trim: true, uppercase: true },
    clearedInSemester: { type: Number, min: 1, max: 8 },
    originalSemester: { type: Number, min: 1, max: 8 },
    clearedDate: { type: String },
    remarks: { type: String, trim: true },
  },
  { _id: false }
);

const ArrearHistorySchema = new Schema<IArrearHistoryItem>(
  {
    subjectCode: { type: String, trim: true, uppercase: true, required: true },
    originalSemester: { type: Number, required: true, min: 1, max: 8 },
    attempt: { type: Number, default: 1 },
    clearedInSemester: { type: Number, min: 1, max: 8 },
    clearedDate: { type: String },
    status: { type: String, enum: ['ACTIVE', 'CLEARED'], default: 'ACTIVE' },
    remarks: { type: String, trim: true },
  },
  { _id: false }
);

const StudentSchema = new Schema<IMongoStudent>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.User,
      required: [true, 'User account is required'],
      unique: true,
    },
    registerNumber: {
      type: String,
      required: [true, 'Register number is required'],
      unique: true,
      uppercase: true,
      trim: true,
      match: [REGISTER_NUMBER_PATTERN, 'Enter a valid register number'],
    },
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      unique: true,
      sparse: true,
      match: [EMAIL_PATTERN, 'Enter a valid email address'],
    },
    department: {
      type: Schema.Types.ObjectId,
      ref: MONGO_MODEL_NAMES.Department,
      required: [true, 'Department is required'],
    },
    departmentId: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Department, index: true },
    departmentCode: { type: String, uppercase: true, trim: true, index: true },
    academicYear: {
      type: String,
      trim: true,
      index: true,
      match: [ACADEMIC_YEAR_PATTERN, 'Academic session must look like 2026-2027'],
    },
    batch: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.Batch },
    classSection: { type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.ClassSection },
    year: { type: Number, required: true, min: 1, max: 6 },
    section: { type: String, required: true, uppercase: true, trim: true, maxlength: 10 },
    residentialType: {
      type: String,
      enum: ['DAY_SCHOLAR', 'HOSTELLER'],
      default: 'DAY_SCHOLAR',
    },
    mobileNumber: { type: String, trim: true },
    dateOfBirth: { type: Date },
    dob: { type: String, trim: true },
    bloodGroup: { type: String, trim: true },
    address: { type: String, trim: true },
    father: { type: GuardianSchema, default: () => ({}) },
    mother: { type: GuardianSchema, default: () => ({}) },
    parent: { type: ParentSchema, default: () => ({}) },
    siblings: { type: [SiblingSchema], default: () => [] },
    previousSchool: {
      name: { type: String, trim: true },
      board: { type: String, trim: true },
      percentage: { type: Number, min: 0, max: 100 },
    },
    school: { type: SchoolSchema, default: () => ({}) },
    clearedSubjects: { type: [ClearedSubjectSchema], default: () => [] },
    arrearHistory: { type: [ArrearHistorySchema], default: () => [] },
    documents: {
      type: [{ type: Schema.Types.ObjectId, ref: MONGO_MODEL_NAMES.UploadedFile }],
      default: () => [],
    },
    profileCompleted: { type: Boolean, default: false },
    profileCompletedAt: { type: Date },
    isActive: { type: Boolean, default: true },
  },
  { ...BASE_SCHEMA_OPTIONS, collection: MONGO_COLLECTIONS.students }
);

StudentSchema.index({ department: 1, year: 1, section: 1 });
StudentSchema.index({ batch: 1, section: 1 });
StudentSchema.index({ fullName: 1 });
StudentSchema.index({ isActive: 1 });

export const MongoStudent = registerModel<IMongoStudent>(
  mongoose,
  MONGO_MODEL_NAMES.Student,
  StudentSchema
);
