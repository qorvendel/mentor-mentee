import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import bcrypt from 'bcryptjs';
import {
  Student,
  Faculty,
  User,
  Department,
  Batch,
  AcademicRecord,
} from '../../models/index.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { toIdString } from '../../utils/access.util.js';
import { scopeFieldsForWrite } from '../../utils/recordScope.util.js';
import { isValidId } from '../../services/localId.js';
import { ALL_BLOOD_GROUPS, parseBloodGroup } from '../../utils/bloodGroup.util.js';
import {
  academicYearOptionsFromBatches,
  currentAcademicYear,
  isValidAcademicYear,
  normalizeAcademicYear,
} from '../../utils/academicYear.util.js';
import { generateTemporaryPassword } from '../../utils/temporary-password.util.js';
import { neutralizeCsvFormula } from '../../utils/csv-safety.util.js';

export type RowStatus = 'VALID' | 'INVALID' | 'DUPLICATE' | 'ALREADY_EXISTS';

export interface BulkPreviewRow {
  rowNumber: number;
  identifier: string;
  name: string;
  department: string;
  /** Explains a case/whitespace resolution or an unknown department in the preview. */
  departmentNote?: string;
  status: RowStatus;
  reason: string;
  rawData?: Record<string, any>;
  parsedData?: any;
}

export interface BulkSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  existingRecords: number;
  readyForImport: number;
}

export interface FacultyDepartmentOption {
  id: string;
  code: string;
  name: string;
}

export interface DetectedDepartment {
  rawName: string;
  key: string;
  rowCount: number;
  rowNumbers: number[];
  status: 'MATCHED' | 'MAPPED' | 'UNMATCHED';
  canonicalName?: string;
  canonicalCode?: string;
  departmentId?: string;
  /** Human-readable explanation of an automatic resolution or a pending mapping. */
  note?: string;
  /** Similar master entries; suggestions are never applied without Admin confirmation. */
  suggestions?: FacultyDepartmentOption[];
}

export interface DepartmentDuplicateGroup {
  key: string;
  variants: string[];
  rowNumbers: number[];
}

export interface FacultyDepartmentResolution {
  detected: DetectedDepartment[];
  matched: number;
  mapped: number;
  unmatched: number;
  duplicateGroups: DepartmentDuplicateGroup[];
  availableDepartments: FacultyDepartmentOption[];
}

export type FacultyDepartmentMapping =
  | { source: string; action: 'map'; departmentId: string }
  | {
      source: string;
      action: 'create';
      code: string;
      name: string;
      /** Required, explicit opt-in; nothing is created from a bare upload value. */
      confirm: true;
    };

export interface FacultyValidationOptions {
  mappings?: FacultyDepartmentMapping[];
  adminUserId?: string;
  req?: any;
}

export interface ValidationResponse {
  summary: BulkSummary;
  rows: BulkPreviewRow[];
  /** Faculty only: every distinct uploaded department and how it was resolved. */
  departments?: FacultyDepartmentResolution;
}

export interface BulkImportResultRow {
  rowNumber: number;
  identifier: string;
  name: string;
  department?: string;
  status: 'Imported' | 'Skipped' | 'Failed';
  reason: string;
  /** One-time generated credential, returned ONLY on a successful import row. */
  temporaryPassword?: string;
  rawData?: Record<string, any>;
}

export interface ImportResponse {
  summary: {
    totalRows: number;
    imported: number;
    skipped: number;
    failed: number;
  };
  results: BulkImportResultRow[];
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/* -------------------------------------------------------------------------
 * 1. Template Generation
 * -------------------------------------------------------------------------
 * Every template is a three-sheet workbook:
 *   1. "Instructions"     — purpose, rules, mandatory fields, sample-row note
 *   2. "<Students|Faculty>" — the exact header row + one clearly marked sample row
 *   3. "Reference Values" — live departments / batches plus controlled lists
 *
 * The header rows are the single source of truth for both the template and the
 * validator below: the validator reads headers by (normalised) name, so the two
 * can never silently drift apart.
 * ------------------------------------------------------------------------- */

/** KSRCE Navy & Gold theme (same values the original templates used). */
const XL_NAVY = 'FF0B2545';
const XL_NAVY_LIGHT = 'FF13315C';
const XL_GOLD = 'FF997316';
const XL_SLATE = 'FF64748B';
const XL_SAMPLE_FILL = 'FFFFF7E6';

/** How many data rows (below the header) receive Excel dropdown validation. */
const TEMPLATE_DROPDOWN_ROWS = 200;

interface TemplateColumn {
  header: string;
  key: string;
  width: number;
}

/** The 25 Student columns, in the exact order of the spec's three sections. */
export const STUDENT_TEMPLATE_COLUMNS: TemplateColumn[] = [
  // Section 1 — Student Basic Information
  { header: 'Student Name', key: 'studentName', width: 24 },
  { header: 'Register No.', key: 'registerNo', width: 16 },
  { header: 'Department', key: 'department', width: 16 },
  { header: 'Academic Batch', key: 'academicBatch', width: 16 },
  { header: 'Academic Year', key: 'academicYear', width: 14 },
  { header: 'Year', key: 'year', width: 8 },
  { header: 'Section', key: 'section', width: 9 },
  { header: 'Residential Status', key: 'residentialStatus', width: 18 },
  { header: 'Blood Group', key: 'bloodGroup', width: 12 },
  { header: 'Mobile', key: 'mobile', width: 14 },
  // Section 2 — Personal & Family Information
  { header: 'Date of Birth', key: 'dateOfBirth', width: 15 },
  { header: 'Email Address', key: 'emailAddress', width: 28 },
  { header: "Father's Name", key: 'fatherName', width: 22 },
  { header: 'Father Contact', key: 'fatherContact', width: 15 },
  { header: "Father's Occupation / Job", key: 'fatherJob', width: 24 },
  { header: "Mother's Name", key: 'motherName', width: 22 },
  { header: 'Mother Contact', key: 'motherContact', width: 15 },
  { header: "Mother's Occupation / Job", key: 'motherJob', width: 24 },
  { header: 'Permanent Address', key: 'permanentAddress', width: 30 },
  // Section 3 — Schooling & Admission Particulars
  { header: '10th Mark', key: 'tenthMark', width: 13 },
  { header: '10th School', key: 'tenthSchool', width: 30 },
  { header: '12th Mark', key: 'twelfthMark', width: 13 },
  { header: '12th School', key: 'twelfthSchool', width: 30 },
  { header: 'TNEA Cut-off Mark', key: 'tneaCutoff', width: 16 },
  { header: 'Admission Mode', key: 'admissionMode', width: 16 },
  { header: 'Scholarship Details', key: 'scholarship', width: 24 },
];

/**
 * Faculty columns. The first six are the supported subset of the requested
 * 16-column layout (the Faculty/User models carry no date of birth, gender,
 * blood group, residential status, address, qualification, specialisation,
 * experience, joining date or employment type — see the Instructions sheet,
 * which lists those explicitly instead of collecting and discarding them).
 * Cabin Location and Username pre-date this redesign, are stored by the model
 * and stay supported as optional trailing columns.
 */
export const FACULTY_TEMPLATE_COLUMNS: TemplateColumn[] = [
  { header: 'Faculty Name', key: 'facultyName', width: 26 },
  { header: 'Employee ID', key: 'employeeId', width: 16 },
  { header: 'Department', key: 'department', width: 16 },
  { header: 'Designation', key: 'designation', width: 26 },
  { header: 'Mobile', key: 'mobile', width: 14 },
  { header: 'Email Address', key: 'emailAddress', width: 28 },
  { header: 'Cabin Location', key: 'cabinLocation', width: 22 },
  { header: 'Username', key: 'username', width: 18 },
];

/** Requested Faculty fields the current Faculty/User models cannot store. */
export const FACULTY_UNSUPPORTED_FIELDS = [
  'Date of Birth',
  'Gender',
  'Blood Group',
  'Residential Status',
  'Permanent Address',
  'Qualification',
  'Specialization',
  'Experience',
  'Date of Joining',
  'Employment Type',
];

const REFERENCE_YEARS = ['1', '2', '3', '4'];
const REFERENCE_SECTIONS = ['A', 'B', 'C', 'D'];
const REFERENCE_RESIDENTIAL = ['Day Scholar', 'Hosteller'];
export const REFERENCE_BLOOD_GROUPS = [...ALL_BLOOD_GROUPS];
const REFERENCE_ADMISSION_MODES = ['Counselling', 'Management', 'Lateral Entry'];
const REFERENCE_DESIGNATIONS = [
  'Assistant Professor',
  'Associate Professor',
  'Professor',
  'Head of Department',
];

function styleHeaderRow(row: ExcelJS.Row, argb: string = XL_NAVY): void {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.height = 28;
}

/** Mark the sample row so it can never be mistaken for real data. */
function styleSampleRow(row: ExcelJS.Row): void {
  row.font = { italic: true, color: { argb: XL_SLATE }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_SAMPLE_FILL } };
}

type InstructionLine =
  | { kind: 'title'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'numbered'; text: string }
  | { kind: 'spacer' };

function buildInstructionsSheet(wb: ExcelJS.Workbook, lines: InstructionLine[]): void {
  const ws = wb.addWorksheet('Instructions', { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 112 }];

  let r = 1;
  for (const line of lines) {
    const row = ws.getRow(r++);
    if (line.kind === 'spacer') {
      row.height = 8;
      continue;
    }
    const cell = row.getCell(1);
    cell.value = line.text;
    cell.alignment = { vertical: 'top', wrapText: true };
    switch (line.kind) {
      case 'title':
        row.height = 30;
        cell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_NAVY } };
        cell.alignment = { vertical: 'middle', indent: 1 };
        break;
      case 'heading':
        row.height = 20;
        cell.font = { bold: true, size: 11, color: { argb: XL_GOLD } };
        break;
      case 'bullet':
        cell.value = `     •  ${line.text}`;
        cell.font = { size: 10, color: { argb: 'FF334155' } };
        break;
      case 'numbered':
        cell.font = { size: 10, color: { argb: 'FF334155' } };
        break;
      default:
        cell.font = { size: 10, color: { argb: 'FF334155' } };
        break;
    }
  }
}

/** Apply an Excel list dropdown sourced from the Reference Values sheet. */
function applyListValidation(
  sheet: ExcelJS.Worksheet,
  columnKey: string,
  formula: string
): void {
  const column = sheet.getColumn(columnKey);
  const letter = column.letter;
  for (let r = 2; r <= TEMPLATE_DROPDOWN_ROWS + 1; r++) {
    const cell = sheet.getCell(`${letter}${r}`);
    cell.dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [formula],
      showErrorMessage: true,
      errorStyle: 'stop',
      errorTitle: 'Value not allowed',
      error: 'Please choose one of the values from the Reference Values sheet.',
    };
  }
}

function refRange(colLetter: string, count: number): string {
  return `'Reference Values'!$${colLetter}$2:$${colLetter}$${Math.max(2, count + 1)}`;
}

/** One clearly marked, never-importable sample row, shared by XLSX and CSV. */
function studentTemplateSample(
  deptCodes: string[],
  batchNames: string[]
): Record<string, string> {
  return {
    studentName: 'Sample Student',
    registerNo: 'SAMPLE001',
    department: deptCodes[0] || 'CSE',
    academicBatch: batchNames[0] || '2023-2027',
    academicYear: currentAcademicYear(),
    year: '2',
    section: 'A',
    residentialStatus: 'Hosteller',
    bloodGroup: 'A+',
    mobile: '9000000000',
    dateOfBirth: '2006-01-01',
    emailAddress: 'sample.student@example.com',
    fatherName: 'Sample Father',
    fatherContact: '9000000001',
    fatherJob: 'Sample Occupation',
    motherName: 'Sample Mother',
    motherContact: '9000000002',
    motherJob: 'Sample Occupation',
    permanentAddress: 'Sample Address',
    tenthMark: '450/500',
    tenthSchool: 'Sample Higher Secondary School',
    twelfthMark: '500/600',
    twelfthSchool: 'Sample Higher Secondary School',
    tneaCutoff: '150',
    admissionMode: 'Management',
    scholarship: 'None',
  };
}

function facultyTemplateSample(deptCodes: string[]): Record<string, string> {
  return {
    facultyName: 'Sample Faculty',
    employeeId: 'SAMPLEFAC001',
    department: deptCodes[0] || 'CSE',
    designation: REFERENCE_DESIGNATIONS[1],
    mobile: '9000000010',
    emailAddress: 'sample.faculty@example.com',
    cabinLocation: 'Faculty Cabin',
    username: 'sample.faculty',
  };
}

export async function generateStudentTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KSRCE Digital Mentor–Mentee Management System';
  workbook.created = new Date();

  // Live reference values — never hard-coded department/batch lists.
  const [depts, batches] = await Promise.all([Department.find({}), Batch.find({})]);
  const deptCodes = depts.map((d: any) => String(d.code || '')).filter(Boolean);
  const deptNames = depts.map((d: any) => String(d.name || '')).filter(Boolean);
  const batchNames = batches.map((b: any) => String(b.name || '')).filter(Boolean);
  const academicYears = academicYearOptionsFromBatches(batches as any);

  /* ---- Sheet 1: Instructions ------------------------------------------ */
  buildInstructionsSheet(workbook, [
    { kind: 'title', text: 'KSRCE — STUDENT BULK IMPORT TEMPLATE' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'PURPOSE' },
    {
      kind: 'text',
      text:
        'This workbook is the official template for importing student records in bulk into the ' +
        'KSRCE Digital Mentor–Mentee Management System. Download it, fill in one row per student, ' +
        'then upload the completed file from Admin → Bulk Upload.',
    },
    { kind: 'spacer' },
    { kind: 'heading', text: 'HOW TO FILL THIS FILE' },
    { kind: 'numbered', text: '1. Do NOT change, reorder, rename or delete any column header in the "Students" sheet.' },
    { kind: 'numbered', text: '2. Do NOT merge cells anywhere in the "Students" sheet.' },
    { kind: 'numbered', text: '3. Enter exactly one student per row, starting from row 2.' },
    { kind: 'numbered', text: '4. Do not leave the mandatory fields empty (see the list below).' },
    { kind: 'numbered', text: '5. Use only valid Department / Academic Batch / Academic Year / Year / Section values (drop-downs are provided; the live lists are on the "Reference Values" sheet).' },
    { kind: 'numbered', text: '6. Academic Year is mandatory and must be a consecutive July–June session in YYYY-YYYY format (e.g. 2026-2027).' },
    { kind: 'numbered', text: '7. Register No. must be unique. Register Nos. that already exist in the system are reported as ALREADY_EXISTS and are never overwritten.' },
    { kind: 'numbered', text: '8. Dates use YYYY-MM-DD (e.g. 2006-01-01). Marks accept a plain number (450) or a scored-out form (450/500).' },
    { kind: 'numbered', text: '9. Save the file as .xlsx before uploading. Maximum upload size is 10 MB.' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'MANDATORY FIELDS' },
    { kind: 'bullet', text: 'Register No., Student Name, Department, Academic Batch, Academic Year.' },
    { kind: 'text', text: 'All other columns are optional, but any value you do supply must be valid — an invalid value marks the whole row INVALID.' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'COLUMN SECTIONS (same order as the header row)' },
    { kind: 'bullet', text: 'Section 1 — Student Basic Information: Student Name, Register No., Department, Academic Batch, Academic Year, Year, Section, Residential Status, Blood Group, Mobile.' },
    { kind: 'bullet', text: 'Section 2 — Personal & Family Information: Date of Birth, Email Address, Father’s Name, Father Contact, Father’s Occupation / Job, Mother’s Name, Mother Contact, Mother’s Occupation / Job, Permanent Address.' },
    { kind: 'bullet', text: 'Section 3 — Schooling & Admission Particulars: 10th Mark, 10th School, 12th Mark, 12th School, TNEA Cut-off Mark, Admission Mode, Scholarship Details.' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'SAMPLE ROW' },
    {
      kind: 'text',
      text:
        'Row 2 of the "Students" sheet is a clearly marked SAMPLE row (Register No. SAMPLE001, shown in ' +
        'italic on a tinted background). It demonstrates the expected format only: any row whose Register No. ' +
        'starts with "SAMPLE" is always reported as INVALID and can never be imported. Replace it with real ' +
        'data or delete it before uploading.',
    },
    { kind: 'spacer' },
    { kind: 'heading', text: 'WHAT HAPPENS ON UPLOAD' },
    { kind: 'bullet', text: 'Every row is validated first and shown as VALID / INVALID / DUPLICATE / ALREADY_EXISTS before anything is written.' },
    { kind: 'bullet', text: 'Only VALID rows are imported. Existing records are NEVER overwritten automatically and are never deleted.' },
    { kind: 'bullet', text: 'Rows duplicated inside the same file are reported as DUPLICATE and skipped.' },
  ]);

  /* ---- Sheet 2: Students ---------------------------------------------- */
  const sheet = workbook.addWorksheet('Students', { views: [{ showGridLines: false }] });
  sheet.columns = STUDENT_TEMPLATE_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));
  styleHeaderRow(sheet.getRow(1));

  const sampleRow = sheet.addRow(studentTemplateSample(deptCodes, batchNames));
  styleSampleRow(sampleRow);

  // Controlled fields get Excel drop-downs sourced from the Reference Values sheet.
  applyListValidation(sheet, 'department', refRange('A', deptCodes.length));
  applyListValidation(sheet, 'academicBatch', refRange('C', batchNames.length));
  applyListValidation(sheet, 'academicYear', refRange('D', academicYears.length));
  applyListValidation(sheet, 'year', refRange('E', REFERENCE_YEARS.length));
  applyListValidation(sheet, 'section', refRange('F', REFERENCE_SECTIONS.length));
  applyListValidation(sheet, 'residentialStatus', refRange('G', REFERENCE_RESIDENTIAL.length));
  applyListValidation(sheet, 'bloodGroup', refRange('H', REFERENCE_BLOOD_GROUPS.length));
  applyListValidation(sheet, 'admissionMode', refRange('Y', REFERENCE_ADMISSION_MODES.length));

  /* ---- Sheet 3: Reference Values --------------------------------------- */
  const refSheet = workbook.addWorksheet('Reference Values', { views: [{ showGridLines: false }] });
  refSheet.columns = [
    { header: 'Department Code', key: 'deptCode', width: 20 },
    { header: 'Department Name', key: 'deptName', width: 46 },
    { header: 'Academic Batch', key: 'batch', width: 18 },
    { header: 'Academic Year', key: 'academicYear', width: 16 },
    { header: 'Year', key: 'year', width: 8 },
    { header: 'Section', key: 'section', width: 10 },
    { header: 'Residential Status', key: 'residential', width: 18 },
    { header: 'Blood Group', key: 'bloodGroup', width: 13 },
    { header: 'Admission Mode', key: 'admissionMode', width: 16 },
  ];
  styleHeaderRow(refSheet.getRow(1), XL_NAVY_LIGHT);

  const refRows = Math.max(
    deptCodes.length,
    batchNames.length,
    academicYears.length,
    REFERENCE_YEARS.length,
    REFERENCE_SECTIONS.length,
    REFERENCE_RESIDENTIAL.length,
    REFERENCE_BLOOD_GROUPS.length,
    REFERENCE_ADMISSION_MODES.length
  );
  for (let i = 0; i < refRows; i++) {
    refSheet.addRow({
      deptCode: deptCodes[i] || '',
      deptName: deptNames[i] || '',
      batch: batchNames[i] || '',
      academicYear: academicYears[i] || '',
      year: REFERENCE_YEARS[i] || '',
      section: REFERENCE_SECTIONS[i] || '',
      residential: REFERENCE_RESIDENTIAL[i] || '',
      bloodGroup: REFERENCE_BLOOD_GROUPS[i] || '',
      admissionMode: REFERENCE_ADMISSION_MODES[i] || '',
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function generateFacultyTemplate(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KSRCE Digital Mentor–Mentee Management System';
  workbook.created = new Date();

  const depts = await Department.find({});
  const deptCodes = depts.map((d: any) => String(d.code || '')).filter(Boolean);
  const deptNames = depts.map((d: any) => String(d.name || '')).filter(Boolean);

  /* ---- Sheet 1: Instructions ------------------------------------------ */
  buildInstructionsSheet(workbook, [
    { kind: 'title', text: 'KSRCE — FACULTY / MENTOR BULK IMPORT TEMPLATE' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'PURPOSE' },
    {
      kind: 'text',
      text:
        'This workbook is the official template for importing faculty (mentor) records in bulk into the ' +
        'KSRCE Digital Mentor–Mentee Management System. Download it, fill in one row per faculty member, ' +
        'then upload the completed file from Admin → Bulk Upload.',
    },
    { kind: 'spacer' },
    { kind: 'heading', text: 'HOW TO FILL THIS FILE' },
    { kind: 'numbered', text: '1. Do NOT change, reorder, rename or delete any column header in the "Faculty" sheet.' },
    { kind: 'numbered', text: '2. Do NOT merge cells anywhere in the "Faculty" sheet.' },
    { kind: 'numbered', text: '3. Enter exactly one faculty member per row, starting from row 2.' },
    { kind: 'numbered', text: '4. Employee ID must be unique. Employee IDs that already exist are reported as ALREADY_EXISTS and are never overwritten.' },
    { kind: 'numbered', text: '5. Department and Email Address are required; use a valid Department from the drop-down / "Reference Values" sheet.' },
    { kind: 'numbered', text: '6. Email Address must be unique — it becomes the login e-mail of the new account.' },
    { kind: 'numbered', text: '7. Cabin Location and Username are optional. When Username is blank it is derived from the e-mail address.' },
    { kind: 'numbered', text: '8. Save the file as .xlsx before uploading. Maximum upload size is 10 MB.' },
    { kind: 'spacer' },
    { kind: 'heading', text: 'SAMPLE ROW' },
    {
      kind: 'text',
      text:
        'Row 2 of the "Faculty" sheet is a clearly marked SAMPLE row (Employee ID SAMPLEFAC001, italic on a ' +
        'tinted background). Any row whose Employee ID starts with "SAMPLE" is always reported as INVALID and ' +
        'can never be imported. Replace it with real data or delete it before uploading.',
    },
    { kind: 'spacer' },
    { kind: 'heading', text: 'FIELDS NOT YET SUPPORTED BY THE FACULTY PROFILE' },
    {
      kind: 'text',
      text:
        'The following fields were requested for the faculty template but the current Faculty / User models do ' +
        'not store them, so they are deliberately NOT collected here (data that cannot be stored must not be ' +
        'gathered and silently discarded):',
    },
    ...FACULTY_UNSUPPORTED_FIELDS.map(
      (f): InstructionLine => ({ kind: 'bullet', text: f })
    ),
    {
      kind: 'text',
      text:
        'If these become required, add them to the Faculty/User models and the faculty profile screens first, ' +
        'then extend this template and the bulk validator together.',
    },
    { kind: 'spacer' },
    { kind: 'heading', text: 'WHAT HAPPENS ON UPLOAD' },
    { kind: 'bullet', text: 'Every row is validated first and shown as VALID / INVALID / DUPLICATE / ALREADY_EXISTS before anything is written.' },
    { kind: 'bullet', text: 'Only VALID rows are imported. Existing faculty records and user accounts are NEVER overwritten automatically.' },
  ]);

  /* ---- Sheet 2: Faculty ------------------------------------------------ */
  const sheet = workbook.addWorksheet('Faculty', { views: [{ showGridLines: false }] });
  sheet.columns = FACULTY_TEMPLATE_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));
  styleHeaderRow(sheet.getRow(1));

  const sampleRow = sheet.addRow(facultyTemplateSample(deptCodes));
  styleSampleRow(sampleRow);

  applyListValidation(sheet, 'department', refRange('A', deptCodes.length));

  /* ---- Sheet 3: Reference Values --------------------------------------- */
  const refSheet = workbook.addWorksheet('Reference Values', { views: [{ showGridLines: false }] });
  refSheet.columns = [
    { header: 'Department Code', key: 'deptCode', width: 20 },
    { header: 'Department Name', key: 'deptName', width: 46 },
    { header: 'Designation', key: 'designation', width: 28 },
    { header: 'Notes', key: 'notes', width: 60 },
  ];
  styleHeaderRow(refSheet.getRow(1), XL_NAVY_LIGHT);

  const refRows = Math.max(deptCodes.length, REFERENCE_DESIGNATIONS.length);
  for (let i = 0; i < refRows; i++) {
    refSheet.addRow({
      deptCode: deptCodes[i] || '',
      deptName: deptNames[i] || '',
      designation: REFERENCE_DESIGNATIONS[i] || '',
      notes:
        i === 0
          ? 'Designation is free text in the system; the listed values are the ones in common use.'
          : '',
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/* -------------------------------------------------------------------------
 * CSV templates and parser
 * -------------------------------------------------------------------------
 * CSV uses the exact same header constants, live department/batch master and
 * sample rows as the Excel templates. RFC-4180 quoting and a UTF-8 BOM keep
 * names with commas/unicode intact in Excel.
 * ------------------------------------------------------------------------- */

function escapeCsvCell(value: unknown): string {
  const text = neutralizeCsvFormula(value === null || value === undefined ? '' : String(value));
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsvBuffer(
  columns: Array<{ header: string; key: string }>,
  sample: Record<string, string>
): Buffer {
  const lines = [
    columns.map((c) => escapeCsvCell(c.header)).join(','),
    columns.map((c) => escapeCsvCell(sample[c.key] || '')).join(','),
  ];
  return Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8');
}

export async function generateStudentCsvTemplate(): Promise<Buffer> {
  const [depts, batches] = await Promise.all([Department.find({}), Batch.find({})]);
  const deptCodes = depts.map((d: any) => String(d.code || '')).filter(Boolean);
  const batchNames = batches.map((b: any) => String(b.name || '')).filter(Boolean);
  return toCsvBuffer(STUDENT_TEMPLATE_COLUMNS, studentTemplateSample(deptCodes, batchNames));
}

export async function generateFacultyCsvTemplate(): Promise<Buffer> {
  const depts = await Department.find({});
  const deptCodes = depts.map((d: any) => String(d.code || '')).filter(Boolean);
  return toCsvBuffer(FACULTY_TEMPLATE_COLUMNS, facultyTemplateSample(deptCodes));
}

/** RFC-4180 field parser (quoted commas, doubled quotes and embedded newlines). */
export function parseCsv(buffer: Buffer): { headers: string[]; dataRows: string[][] } {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    if (row.some((cell) => cell.trim() !== '')) records.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      pushField();
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) pushRow();

  const headers = records.length > 0 ? records[0].map((cell) => cell.trim()) : [];
  return { headers, dataRows: records.slice(1) };
}

/** Adapt parsed CSV rows to the same ExcelJS worksheet API the validators use. */
function worksheetFromCsv(buffer: Buffer, sheetName: string): ExcelJS.Worksheet {
  const { headers, dataRows } = parseCsv(buffer);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  if (headers.length > 0) sheet.addRow(headers);
  for (const cells of dataRows) sheet.addRow(cells);
  return sheet;
}

/* -------------------------------------------------------------------------
 * Helper: Normalized Cell Value Reader
 * ------------------------------------------------------------------------- */

function getCellValue(cell: ExcelJS.Cell | undefined): string {
  if (!cell || cell.value === null || cell.value === undefined) return '';
  const val = cell.value;
  if (typeof val === 'object') {
    if (val instanceof Date) {
      return Number.isNaN(val.getTime()) ? '' : val.toISOString().split('T')[0];
    }
    if ('richText' in val && Array.isArray((val as any).richText)) {
      return (val as any).richText.map((p: any) => String(p?.text ?? '')).join('').trim();
    }
    if ('text' in val && typeof (val as any).text === 'string') {
      return (val as any).text.trim();
    }
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    return String(val).trim();
  }
  // Numeric Excel cells (e.g. a 10-digit mobile number) must keep every digit
  // and must not be rounded or rendered in exponential notation.
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  return String(val).trim();
}

/**
 * A merged header cell stores its value only in the master cell. Read through
 * the master so an uploaded sheet with a merged title row can still be parsed.
 */
function getHeaderCellValue(sheet: ExcelJS.Worksheet, row: number, col: number): string {
  const cell = sheet.getCell(row, col);
  if (cell.value !== null && cell.value !== undefined) return getCellValue(cell);
  const master = (cell as any).master as ExcelJS.Cell | undefined;
  return master ? getCellValue(master) : '';
}

function normalizeKey(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Case-insensitive key for matching an uploaded Excel value against a stored
 * reference record (department code/name, batch name, id). Trims and collapses
 * internal whitespace before case-folding. This key is used ONLY for matching;
 * persisted values always come from the canonical record so their official
 * capitalisation is preserved.
 */
function normalizeReferenceKey(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Sections are stored as the official single-letter reference (A-D). An
 * uploaded " a " / "b" resolves to the canonical "A" / "B". Values outside the
 * reference list are kept as entered so the existing permissive behaviour and
 * required-field rules are unchanged.
 */
function normalizeSection(raw: string): string {
  const value = String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!value) return 'A';
  const canonical = REFERENCE_SECTIONS.find(
    (section) => normalizeReferenceKey(section) === normalizeReferenceKey(value)
  );
  return canonical || value;
}

/* -------------------------------------------------------------------------
 * 1b. Cell value parsers (shared by both validators)
 * ------------------------------------------------------------------------- */

/**
 * Preview wording for department reference resolution. The stored department
 * is always the canonical master record; this only explains what happened to
 * the uploaded text (case/whitespace variants are resolved, never created).
 */
function describeDepartmentInput(
  deptVal: string,
  resolvedDept: any,
  mapping?: FacultyDepartmentMapping
): string | undefined {
  const entered = deptVal.trim();
  if (!entered) return undefined;
  if (!resolvedDept) {
    return `Entered "${entered}" does not match any department in the master list — map it below before importing`;
  }
  if (mapping) {
    const verb = mapping.action === 'create' ? 'Created and mapped' : 'Admin-mapped';
    return `${verb} "${entered}" resolved to ${resolvedDept.name} (${resolvedDept.code})`;
  }
  // Anything other than an exact canonical code/name is called out so an
  // Admin can see how a padded or differently-cased value was interpreted.
  if (entered !== resolvedDept.code && entered !== resolvedDept.name) {
    return `Entered "${entered}" resolved to ${resolvedDept.name} (${resolvedDept.code})`;
  }
  return undefined;
}

/** Pick the first alias that exists in the (normalised) header map. */
function pickCol(map: Map<string, number>, aliases: string[]): number | undefined {
  for (const alias of aliases) {
    const idx = map.get(alias);
    if (idx !== undefined) return idx;
  }
  return undefined;
}

/** Header aliases are names, not department data — adding one never creates a department. */
const STUDENT_HEADER_ALIASES: Record<string, string[]> = {
  register: ['registerno', 'registernumber', 'regno', 'register', 'rollno'],
  name: ['studentname', 'fullname', 'name', 'studentfullname'],
  department: ['department', 'dept', 'deptcode', 'departmentname'],
  batch: ['academicbatch', 'batch', 'batchname'],
  academicYear: ['academicyear', 'academicyearofstudy', 'ay'],
  email: ['emailaddress', 'email', 'studentemail', 'emailid', 'mailid', 'officialemail'],
  mobile: ['mobile', 'mobilenumber', 'phone', 'contactnumber', 'phonenumber'],
  year: ['year', 'yearofstudy'],
  section: ['section', 'sec'],
  dob: ['dateofbirth', 'dob'],
  residential: ['residentialstatus', 'residentialtype', 'residential'],
  blood: ['bloodgroup', 'blood'],
  fatherName: ['fathersname', 'fathername'],
  fatherContact: ['fathercontact', 'fatherphone', 'fathermobile'],
  fatherJob: ['fathersoccupationjob', 'fatheroccupation', 'fathersjob'],
  motherName: ['mothersname', 'mothername'],
  motherContact: ['mothercontact', 'motherphone', 'mothermobile'],
  motherJob: ['mothersoccupationjob', 'motheroccupation', 'mothersjob'],
  address: ['permanentaddress', 'address', 'permanentplace'],
  tenthMark: ['10thmark', 'tenthmark', 'sslcmark'],
  tenthSchool: ['10thschool', 'tenthschool'],
  twelfthMark: ['12thmark', 'twelfthmark', 'hscmark', 'plustwomark'],
  twelfthSchool: ['12thschool', 'twelfthschool', 'plustwoschool'],
  cutoff: ['tneacutoffmark', 'tneacutoff', 'cutoffmark', 'cutoff'],
  admission: ['admissionmode', 'admissiontype'],
  scholarship: ['scholarshipdetails', 'scholarship'],
};

const FACULTY_HEADER_ALIASES: Record<string, string[]> = {
  employee: ['employeeid', 'empid', 'facultyid', 'employeecode'],
  name: ['facultyname', 'fullname', 'name', 'facultyfullname'],
  department: ['department', 'dept', 'deptcode', 'departmentname'],
  designation: ['designation', 'role', 'designationname'],
  mobile: ['mobile', 'phonenumber', 'phone', 'contactnumber', 'mobilenumber'],
  email: [
    'emailaddress',
    'email',
    'facultyemail',
    'facultyemailid',
    'emailid',
    'mailid',
    'officialemail',
    'officialemailaddress',
    'collegeemail',
  ],
  cabin: ['cabinlocation', 'cabin', 'room'],
  username: ['username', 'loginid', 'userid'],
  dateOfJoining: ['dateofjoining', 'joiningdate', 'doj'],
};

/** Broader fallback for alternative spellings that still clearly name the field. */
const HEADER_PATTERNS: Record<string, RegExp> = {
  email: /email|mailaddress|mailid/,
  mobile: /mobile|phone|contact/,
  department: /department|^dept/,
  name: /name/,
  register: /register|rollno/,
  employee: /employee|empid|facultyid/,
  dateOfJoining: /dateofjoining|joiningdate|^doj/,
};

interface HeaderInfo {
  rowNumber: number;
  headers: string[];
  columns: Map<string, number>;
  hasRecognizedHeaders: boolean;
}

/**
 * Real uploads often carry a merged title/banner above the actual header row.
 * Find the best header row by counting recognised field names instead of
 * assuming row 1; CSV files and the generated templates still resolve to row 1.
 */
function detectHeaderRow(
  sheet: ExcelJS.Worksheet,
  aliases: Record<string, string[]>
): HeaderInfo {
  const maxRow = Math.min(sheet.rowCount, 10);
  let best: HeaderInfo = {
    rowNumber: 1,
    headers: [],
    columns: new Map(),
    hasRecognizedHeaders: false,
  };
  let bestScore = 0;

  for (let r = 1; r <= maxRow; r++) {
    const columns = new Map<string, number>();
    const headers: string[] = [];
    for (let c = 1; c <= sheet.columnCount; c++) {
      const raw = getHeaderCellValue(sheet, r, c);
      if (!raw) continue;
      headers.push(raw);
      const key = normalizeKey(raw);
      if (key && !columns.has(key)) columns.set(key, c);
    }
    const score = Object.values(aliases).filter((list) =>
      list.some((alias) => columns.has(alias))
    ).length;
    if (score > bestScore) {
      bestScore = score;
      best = {
        rowNumber: r,
        headers,
        columns,
        hasRecognizedHeaders: score > 0,
      };
    }
  }
  return best;
}

/** Positional indexes apply only to genuinely headerless legacy files. */
function resolveColumn(
  info: HeaderInfo,
  aliases: string[],
  pattern?: RegExp,
  legacyIndex?: number
): number | undefined {
  const exact = pickCol(info.columns, aliases);
  if (exact !== undefined) return exact;
  if (pattern) {
    for (const [key, idx] of info.columns) {
      if (pattern.test(key)) return idx;
    }
  }
  return info.hasRecognizedHeaders ? undefined : legacyIndex;
}

/**
 * The template workbooks open with an "Instructions" sheet, so sheet 0 is not
 * necessarily the data sheet. Prefer the expected sheet name, then the first
 * non-instructions/reference sheet, then sheet 0 (legacy single-sheet files).
 */
function pickDataSheet(wb: ExcelJS.Workbook, preferredName: string): ExcelJS.Worksheet | undefined {
  const norm = (name: string) => (name || '').trim().toLowerCase();
  const skip = new Set(['instructions', 'reference values', 'reference values sheet']);
  return (
    wb.worksheets.find((ws) => norm(ws.name) === norm(preferredName)) ||
    wb.worksheets.find((ws) => !skip.has(norm(ws.name))) ||
    wb.worksheets[0]
  );
}

/** "Day Scholar" / "DAY_SCHOLAR" / "Hosteller" → model enum, or null. */
function parseResidentialStatus(raw: string): 'DAY_SCHOLAR' | 'HOSTELLER' | null {
  const v = normalizeKey(raw);
  if (!v) return null;
  if (v === 'dayscholar' || v === 'day' || v === 'ds') return 'DAY_SCHOLAR';
  if (v === 'hosteller' || v === 'hostel' || v === 'hosteler' || v === 'h') return 'HOSTELLER';
  return null;
}

/** "Counselling" / "Management" / "Lateral Entry" → model enum, or null. */
function parseAdmissionMode(raw: string): 'COUNSELLING' | 'MANAGEMENT' | 'LATERAL_ENTRY' | null {
  const v = normalizeKey(raw);
  if (!v) return null;
  if (v.includes('lateral')) return 'LATERAL_ENTRY';
  if (v.includes('management') || v === 'mq' || v === 'mgmt') return 'MANAGEMENT';
  if (v.includes('counselling') || v.includes('counseling') || v === 'tnea' || v === 'ea') {
    return 'COUNSELLING';
  }
  return null;
}

/**
 * "450" | "450/500" | "90%" → { value, of }. `of` is null when no total given.
 * Returns { value: null } when the text is not a number.
 */
function parseMarkValue(raw: string): { value: number | null; of: number | null } {
  const v = (raw || '').trim();
  if (!v) return { value: null, of: null };
  const slash = v.match(/^(\d+(?:\.\d+)?)\s*(?:\/|of)\s*(\d+(?:\.\d+)?)$/i);
  if (slash) return { value: Number(slash[1]), of: Number(slash[2]) };
  const n = Number(v.replace(/%$/, ''));
  return { value: Number.isFinite(n) ? n : null, of: null };
}

/**
 * Indian mobile: the FINAL normalised value must be exactly 10 digits.
 * A country/STD prefix is removed only when doing so still yields 10 digits —
 * a genuine 10-digit number that happens to start with 91 (e.g. 9171346521)
 * must never be truncated into an 8-digit false negative.
 */
export function parseContactNumber(raw: unknown): string | null {
  let v = String(raw ?? '')
    .trim()
    .replace(/[\s\-().]/g, '')
    .replace(/^\+/, '');
  if (!/^\d+$/.test(v)) return null;
  if (/^\d{10}$/.test(v)) return v;
  const withoutPrefix = v.replace(/^(?:\+?91|0)/, '');
  return /^\d{10}$/.test(withoutPrefix) ? withoutPrefix : null;
}

/** Build an ISO date without rolling an out-of-range day/month into the next month. */
function isoDateParts(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(d.getTime())) return null;
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Date cell / "YYYY-MM-DD" / "DD/MM/YYYY" / "DD.MM.YYYY" → ISO yyyy-mm-dd.
 * A value containing an e-mail address is deliberately rejected: date and
 * e-mail columns stay separate and one is never mined out of the other.
 */
export function parseIsoDate(raw: string): string | null {
  const v = (raw || '').trim();
  if (!v || v.includes('@')) return null;
  const dmy = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dmy) {
    return isoDateParts(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));
  }
  const iso = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    return isoDateParts(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  // Excel serial date, when a joining-date cell was typed as a number.
  if (/^\d{4,5}$/.test(v)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Number(v) * 86400000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * Template sample rows (identifier starting with "SAMPLE") are demonstrations
 * only and must NEVER be importable — they are always INVALID.
 */
function isSampleIdentifier(...values: string[]): boolean {
  return values.some((v) => (v || '').trim().toUpperCase().startsWith('SAMPLE'));
}

/* -------------------------------------------------------------------------
 * ZIP bomb guard: inspect an .xlsx archive before handing it to ExcelJS so a
 * small compressed payload cannot expand into a multi-gigabyte decompression.
 * ------------------------------------------------------------------------- */

const MAX_ZIP_ENTRIES = 100;
const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB decompressed ceiling

async function inspectZipArchive(buffer: Buffer): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Corrupted or unreadable Excel (.xlsx) file.');
  }
  const files = zip.files;
  let totalUncompressed = 0;
  let entryCount = 0;
  for (const name of Object.keys(files)) {
    const file = files[name];
    if (file.dir) continue;
    entryCount += 1;
    if (entryCount > MAX_ZIP_ENTRIES) {
      throw new Error('Excel archive contains too many entries.');
    }
    totalUncompressed += Number((file as any).uncompressedSize || 0);
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error('Excel archive decompressed size exceeds the allowed limit.');
    }
  }
}

/* -------------------------------------------------------------------------
 * 2. Validate Student Excel
 * ------------------------------------------------------------------------- */

export async function validateStudentExcel(buffer: Buffer): Promise<ValidationResponse> {
  await inspectZipArchive(buffer);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as any);
  } catch (err: any) {
    throw new Error('Corrupted or unreadable Excel (.xlsx) file.');
  }
  // The student template opens with an "Instructions" sheet — never assume sheet 0.
  return await validateStudentSheet(pickDataSheet(workbook, 'Students'));
}

export async function validateStudentCsv(buffer: Buffer): Promise<ValidationResponse> {
  return await validateStudentSheet(worksheetFromCsv(buffer, 'Students'));
}

async function validateStudentSheet(sheet: ExcelJS.Worksheet | undefined): Promise<ValidationResponse> {
  if (!sheet || sheet.rowCount < 2) {
    return {
      summary: {
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        duplicateRows: 0,
        existingRecords: 0,
        readyForImport: 0,
      },
      rows: [],
    };
  }

  // Pre-load reference maps for performance
  const [allDepts, allBatches, existingStudents, existingUsers] = await Promise.all([
    Department.find({}),
    Batch.find({}),
    Student.find({}).select('registerNumber'),
    User.find({}).select('username email'),
  ]);

  // Reference maps are keyed by a case-folded, whitespace-normalised value so
  // "CSE", "cse", " Cse " and "Computer Science and Engineering" (in any
  // casing) all resolve to the SAME canonical department/batch record.
  const deptMap = new Map<string, any>();
  for (const d of allDepts) {
    for (const key of [d.code, d.name, toIdString(d._id)]) {
      const normalized = normalizeReferenceKey(key);
      if (normalized && !deptMap.has(normalized)) deptMap.set(normalized, d);
    }
  }

  const batchMap = new Map<string, any>();
  for (const b of allBatches) {
    for (const key of [b.name, toIdString(b._id)]) {
      const normalized = normalizeReferenceKey(key);
      if (normalized && !batchMap.has(normalized)) batchMap.set(normalized, b);
    }
  }

  const existingRegSet = new Set<string>(
    existingStudents.map((s: any) => String(s.registerNumber || '').toUpperCase().trim()).filter(Boolean)
  );
  const existingUsernames = new Set<string>(
    existingUsers.map((u: any) => String(u.username || '').toLowerCase().trim()).filter(Boolean)
  );

  // Locate the real header row (it may sit below a merged banner row).
  const header = detectHeaderRow(sheet, STUDENT_HEADER_ALIASES);
  const a = STUDENT_HEADER_ALIASES;

  /* Column lookup — exact/normalised names and clear aliases first; positional
   * fallbacks apply only to genuinely headerless legacy files. */
  const regCol = resolveColumn(header, a.register, HEADER_PATTERNS.register, 1);
  const nameCol = resolveColumn(header, a.name, HEADER_PATTERNS.name, 2);
  const deptCol = resolveColumn(header, a.department, HEADER_PATTERNS.department, 3);
  const batchCol = resolveColumn(header, a.batch, undefined, 4);
  const academicYearCol = resolveColumn(header, a.academicYear);
  const emailCol = resolveColumn(header, a.email, HEADER_PATTERNS.email);
  const mobileCol = resolveColumn(header, a.mobile, HEADER_PATTERNS.mobile);
  const yearCol = resolveColumn(header, a.year);
  const secCol = resolveColumn(header, a.section);
  const dobCol = resolveColumn(header, a.dob);
  const residentialCol = resolveColumn(header, a.residential);
  const bloodCol = resolveColumn(header, a.blood);
  const fatherNameCol = resolveColumn(header, a.fatherName);
  const fatherContactCol = resolveColumn(header, a.fatherContact);
  const fatherJobCol = resolveColumn(header, a.fatherJob);
  const motherNameCol = resolveColumn(header, a.motherName);
  const motherContactCol = resolveColumn(header, a.motherContact);
  const motherJobCol = resolveColumn(header, a.motherJob);
  const addressCol = resolveColumn(header, a.address);
  const tenthMarkCol = resolveColumn(header, a.tenthMark);
  const tenthSchoolCol = resolveColumn(header, a.tenthSchool);
  const twelfthMarkCol = resolveColumn(header, a.twelfthMark);
  const twelfthSchoolCol = resolveColumn(header, a.twelfthSchool);
  const cutoffCol = resolveColumn(header, a.cutoff);
  const admissionCol = resolveColumn(header, a.admission);
  const scholarshipCol = resolveColumn(header, a.scholarship);

  const rows: BulkPreviewRow[] = [];
  const seenInFile = new Set<string>();

  for (let r = header.rowNumber + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cell = (col?: number) => (col ? getCellValue(row.getCell(col)) : '');
    const regVal = cell(regCol).toUpperCase();
    const nameVal = cell(nameCol);
    const deptVal = cell(deptCol);
    const batchVal = cell(batchCol);
    const academicYearRaw = cell(academicYearCol);
    const emailVal = cell(emailCol);
    const mobileVal = cell(mobileCol);
    const yearVal = cell(yearCol);
    const secVal = cell(secCol) || 'A';
    const dobVal = cell(dobCol);
    const residentialVal = cell(residentialCol);
    const bloodVal = cell(bloodCol);
    const fatherNameVal = cell(fatherNameCol);
    const fatherContactVal = cell(fatherContactCol);
    const fatherJobVal = cell(fatherJobCol);
    const motherNameVal = cell(motherNameCol);
    const motherContactVal = cell(motherContactCol);
    const motherJobVal = cell(motherJobCol);
    const addressVal = cell(addressCol);
    const tenthMarkVal = cell(tenthMarkCol);
    const tenthSchoolVal = cell(tenthSchoolCol);
    const twelfthMarkVal = cell(twelfthMarkCol);
    const twelfthSchoolVal = cell(twelfthSchoolCol);
    const cutoffVal = cell(cutoffCol);
    const admissionVal = cell(admissionCol);
    const scholarshipVal = cell(scholarshipCol);

    // If whole row is empty, skip
    if (!regVal && !nameVal && !deptVal && !batchVal) {
      continue;
    }

    const issues: string[] = [];

    // Sample rows from the template must never become real records.
    if (isSampleIdentifier(regVal)) {
      issues.push(
        'This is the template SAMPLE row — replace it with real data (sample rows are never imported)'
      );
    }

    if (!regVal) issues.push('Register Number is required');
    if (!nameVal) issues.push('Student Name is required');
    if (!deptVal) issues.push('Department is required');
    if (!batchVal) issues.push('Academic Batch is required');

    // Department match (case-insensitive, whitespace-normalised)
    const resolvedDept = deptMap.get(normalizeReferenceKey(deptVal));
    if (deptVal && !resolvedDept) {
      issues.push(`Unknown department: "${deptVal}"`);
    }

    // Batch match (case-insensitive, whitespace-normalised)
    const resolvedBatch = batchMap.get(normalizeReferenceKey(batchVal));
    if (batchVal && !resolvedBatch) {
      issues.push(`Unknown batch: "${batchVal}"`);
    }

    // Academic Year is mandatory on every row. It is the July–June session
    // (2026-2027), never the four-year admission cohort stored in Batch.
    const academicYear = normalizeAcademicYear(academicYearRaw);
    if (!academicYear) {
      issues.push(
        academicYearCol
          ? 'Academic Year is required (use a consecutive session such as 2026-2027)'
          : 'Academic Year column is required (use a consecutive session such as 2026-2027)'
      );
    } else if (!isValidAcademicYear(academicYear)) {
      issues.push(
        `Invalid Academic Year: "${academicYearRaw}" (use a consecutive session such as 2026-2027)`
      );
    }

    // Email validation if supplied
    if (emailVal && !EMAIL_RE.test(emailVal)) {
      issues.push(`Invalid email format: "${emailVal}"`);
    }

    // Mobile validation if supplied
    const mobileNumber = parseContactNumber(mobileVal);
    if (mobileVal && !mobileNumber) {
      issues.push(`Mobile must be a 10-digit number (got "${mobileVal}")`);
    }

    // Year / Section
    let effectiveYear = 1;
    if (yearVal) {
      const y = Number(yearVal);
      if (!Number.isInteger(y) || y < 1 || y > 4) {
        issues.push(`Year must be 1, 2, 3 or 4 (got "${yearVal}")`);
      } else {
        effectiveYear = y;
      }
    }

    // Residential status / Blood group / Admission mode (controlled lists)
    const residentialType = parseResidentialStatus(residentialVal);
    if (residentialVal && !residentialType) {
      issues.push(`Residential Status must be "Day Scholar" or "Hosteller" (got "${residentialVal}")`);
    }

    const bloodGroup = parseBloodGroup(bloodVal);
    if (bloodVal && !bloodGroup) {
      issues.push(`Unknown Blood Group: "${bloodVal}"`);
    }

    const admissionType = parseAdmissionMode(admissionVal);
    if (admissionVal && !admissionType) {
      issues.push(
        `Admission Mode must be "Counselling", "Management" or "Lateral Entry" (got "${admissionVal}")`
      );
    }

    // Date of birth
    const dobIso = parseIsoDate(dobVal);
    if (dobVal && !dobIso) {
      issues.push(`Invalid Date of Birth: "${dobVal}" (use YYYY-MM-DD)`);
    }

    // Parent contact numbers
    const fatherContact = parseContactNumber(fatherContactVal);
    if (fatherContactVal && !fatherContact) {
      issues.push(`Father Contact must be a 10-digit number (got "${fatherContactVal}")`);
    }
    const motherContact = parseContactNumber(motherContactVal);
    if (motherContactVal && !motherContact) {
      issues.push(`Mother Contact must be a 10-digit number (got "${motherContactVal}")`);
    }

    // Marks — accept "450" or "450/500"
    const tenthMark = parseMarkValue(tenthMarkVal);
    if (tenthMarkVal && tenthMark.value === null) {
      issues.push(`Invalid 10th Mark: "${tenthMarkVal}" (use 450 or 450/500)`);
    }
    const twelfthMark = parseMarkValue(twelfthMarkVal);
    if (twelfthMarkVal && twelfthMark.value === null) {
      issues.push(`Invalid 12th Mark: "${twelfthMarkVal}" (use 450 or 450/500)`);
    }
    const cutoffMark = parseMarkValue(cutoffVal);
    if (cutoffVal && cutoffMark.value === null) {
      issues.push(`Invalid TNEA Cut-off Mark: "${cutoffVal}"`);
    }

    // Determine status & reason
    let status: RowStatus = 'VALID';
    let reason = 'Ready for import';

    if (issues.length > 0) {
      status = 'INVALID';
      reason = issues.join(', ');
    } else if (regVal && seenInFile.has(regVal)) {
      status = 'DUPLICATE';
      reason = `Duplicate Register No (${regVal}) in uploaded file`;
    } else if (regVal && (existingRegSet.has(regVal) || existingUsernames.has(regVal.toLowerCase()))) {
      status = 'ALREADY_EXISTS';
      reason = `Student with Register No ${regVal} already exists in system`;
    }

    if (regVal) {
      seenInFile.add(regVal);
    }

    const effectiveEmail = emailVal || (regVal ? `${regVal.toLowerCase()}@ksrce.ac.in` : '');

    rows.push({
      rowNumber: r,
      identifier: regVal || '—',
      name: nameVal || '—',
      department: resolvedDept ? `${resolvedDept.name} (${resolvedDept.code})` : deptVal || '—',
      departmentNote: describeDepartmentInput(deptVal, resolvedDept),
      status,
      reason,
      rawData: {
        studentName: nameVal,
        registerNo: regVal,
        department: deptVal,
        academicBatch: batchVal,
        academicYear: academicYearRaw,
        year: yearVal,
        section: secVal,
        residentialStatus: residentialVal,
        bloodGroup: bloodVal,
        mobile: mobileVal,
        dateOfBirth: dobVal,
        emailAddress: emailVal,
        fatherName: fatherNameVal,
        fatherContact: fatherContactVal,
        fatherJob: fatherJobVal,
        motherName: motherNameVal,
        motherContact: motherContactVal,
        motherJob: motherJobVal,
        permanentAddress: addressVal,
        tenthMark: tenthMarkVal,
        tenthSchool: tenthSchoolVal,
        twelfthMark: twelfthMarkVal,
        twelfthSchool: twelfthSchoolVal,
        tneaCutoff: cutoffVal,
        admissionMode: admissionVal,
        scholarship: scholarshipVal,
      },
      parsedData:
        status === 'VALID'
          ? {
              registerNumber: regVal,
              fullName: nameVal.trim(),
              departmentId: toIdString(resolvedDept._id),
              batchId: toIdString(resolvedBatch._id),
              academicYear,
              email: effectiveEmail.toLowerCase().trim(),
              mobileNumber: mobileNumber || '',
              year: effectiveYear,
              section: normalizeSection(secVal),
              dob: dobIso || '',
              residentialType: residentialType || 'DAY_SCHOLAR',
              bloodGroup: bloodGroup || '',
              address: addressVal.trim(),
              parent: {
                fatherName: fatherNameVal.trim(),
                fatherContact: fatherContact || '',
                fatherOccupation: fatherJobVal.trim(),
                motherName: motherNameVal.trim(),
                motherContact: motherContact || '',
                motherOccupation: motherJobVal.trim(),
              },
              school: {
                tenthMark: tenthMark.value ?? 0,
                tenthSchool: tenthSchoolVal.trim(),
                twelfthMark: twelfthMark.value ?? 0,
                twelfthSchool: twelfthSchoolVal.trim(),
                cutoffMark: cutoffMark.value ?? 0,
                admissionType: admissionType || 'COUNSELLING',
                scholarshipDetails: scholarshipVal.trim() || 'Nil',
              },
            }
          : undefined,
    });
  }

  const validRows = rows.filter((r) => r.status === 'VALID').length;
  const invalidRows = rows.filter((r) => r.status === 'INVALID').length;
  const duplicateRows = rows.filter((r) => r.status === 'DUPLICATE').length;
  const existingRecords = rows.filter((r) => r.status === 'ALREADY_EXISTS').length;

  return {
    summary: {
      totalRows: rows.length,
      validRows,
      invalidRows,
      duplicateRows,
      existingRecords,
      readyForImport: validRows,
    },
    rows,
  };
}

/* -------------------------------------------------------------------------
 * 3a. Faculty department resolution (preview + explicit Admin mapping)
 * -------------------------------------------------------------------------
 * Nothing in this section infers a new department from an upload. Values are
 * matched case/whitespace-insensitively against the live Department Master;
 * only an explicit Admin mapping or a confirmed create may resolve an unknown
 * value, and the resulting department ID is revalidated again at import time.
 * ------------------------------------------------------------------------- */

interface FacultyInputRow {
  rowNumber: number;
  empVal: string;
  nameVal: string;
  emailVal: string;
  deptVal: string;
  desigVal: string;
  phoneVal: string;
  cabinVal: string;
  userVal: string;
  dateOfJoiningVal: string;
}

interface UploadedDepartmentGroup {
  key: string;
  rawName: string;
  variants: string[];
  rowNumbers: number[];
}

interface AppliedDepartmentMapping {
  dept: any;
  mapping: FacultyDepartmentMapping;
}

function departmentOption(dept: any): FacultyDepartmentOption {
  return {
    id: String(toIdString(dept._id) || ''),
    code: String(dept.code || ''),
    name: String(dept.name || ''),
  };
}

function collectUploadedDepartments(inputs: FacultyInputRow[]): UploadedDepartmentGroup[] {
  const groups = new Map<string, UploadedDepartmentGroup>();
  for (const input of inputs) {
    const raw = String(input.deptVal || '').trim();
    if (!raw) continue;
    const key = normalizeReferenceKey(raw);
    if (!key) continue;
    const group = groups.get(key) ?? {
      key,
      rawName: raw,
      variants: [],
      rowNumbers: [],
    };
    if (!group.variants.includes(raw)) group.variants.push(raw);
    group.rowNumbers.push(input.rowNumber);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Small edit-distance score used only to suggest master values, never to apply one. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function suggestDepartments(
  rawName: string,
  allDepts: any[],
  limit = 3
): FacultyDepartmentOption[] {
  const key = normalizeReferenceKey(rawName);
  if (!key) return [];
  const scored = new Map<string, { dept: any; score: number }>();
  for (const dept of allDepts) {
    const option = departmentOption(dept);
    for (const candidate of [option.name, option.code]) {
      const candidateKey = normalizeReferenceKey(candidate);
      if (!candidateKey) continue;
      const score =
        candidateKey === key
          ? 0
          : candidateKey.includes(key) || key.includes(candidateKey)
          ? 1 + Math.abs(candidateKey.length - key.length) / 100
          : editDistance(key, candidateKey) / Math.max(key.length, candidateKey.length);
      const previous = scored.get(option.id);
      if (!previous || score < previous.score) scored.set(option.id, { dept, score });
    }
  }
  return [...scored.values()]
    .filter((entry) => entry.score <= 0.55)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((entry) => departmentOption(entry.dept));
}

function addDepartmentKeys(deptMap: Map<string, any>, dept: any): void {
  for (const key of [dept.code, dept.name, toIdString(dept._id)]) {
    const normalized = normalizeReferenceKey(key);
    if (normalized && !deptMap.has(normalized)) deptMap.set(normalized, dept);
  }
}

/**
 * Apply Admin-supplied mappings. `create` is applied only with an explicit
 * `confirm: true` and never when the source already resolves to a master value.
 */
async function applyFacultyDepartmentMappings(
  groups: UploadedDepartmentGroup[],
  allDepts: any[],
  deptMap: Map<string, any>,
  options: FacultyValidationOptions
): Promise<Map<string, AppliedDepartmentMapping>> {
  const applied = new Map<string, AppliedDepartmentMapping>();
  for (const mapping of options.mappings ?? []) {
    if (!mapping || typeof mapping.source !== 'string') continue;
    const key = normalizeReferenceKey(mapping.source);
    const group = groups.find((g) => g.key === key);
    if (!group) continue; // stale mapping from a different file — no side effects
    if (deptMap.has(key)) continue; // automatic canonical match wins

    if (mapping.action === 'map') {
      const id = String((mapping as any).departmentId || '').trim();
      if (!isValidId(id)) {
        throw new Error(`Mapping for "${group.rawName}" has an invalid department ID.`);
      }
      const dept = await Department.findById(id);
      if (!dept) {
        throw new Error(`Mapping for "${group.rawName}" references an unknown department ID.`);
      }
      applied.set(key, { dept, mapping });
      addDepartmentKeys(deptMap, dept);
      deptMap.set(key, dept); // the uploaded alias itself resolves to the chosen master record
      continue;
    }

    if (mapping.action === 'create') {
      if ((mapping as any).confirm !== true) {
        throw new Error(`Creating "${group.rawName}" requires explicit Admin confirmation.`);
      }
      const code = String((mapping as any).code || '')
        .trim()
        .toUpperCase();
      const name = String((mapping as any).name || '')
        .trim()
        .replace(/\s+/g, ' ');
      if (!code || !name) {
        throw new Error(`A code and name are required to create a department for "${group.rawName}".`);
      }
      if (!/^[A-Z0-9][A-Z0-9._&-]{0,29}$/.test(code)) {
        throw new Error(`Invalid department code "${code}" (use letters, digits, dot, dash, underscore or ampersand).`);
      }
      const codeKey = normalizeReferenceKey(code);
      const nameKey = normalizeReferenceKey(name);
      const conflict = allDepts.find(
        (d) =>
          normalizeReferenceKey(d.code) === codeKey || normalizeReferenceKey(d.name) === nameKey
      );
      if (conflict) {
        // Idempotent revalidation of the same confirmed create uses the existing record.
        if (
          normalizeReferenceKey(conflict.code) === codeKey &&
          normalizeReferenceKey(conflict.name) === nameKey
        ) {
          applied.set(key, { dept: conflict, mapping });
          addDepartmentKeys(deptMap, conflict);
          deptMap.set(key, conflict);
          continue;
        }
        throw new Error(
          `Cannot create "${name}" (${code}) — code or name already belongs to ${conflict.name} (${conflict.code}).`
        );
      }
      const dept = await Department.create({ code, name });
      allDepts.push(dept);
      addDepartmentKeys(deptMap, dept);
      deptMap.set(key, dept);
      applied.set(key, { dept, mapping });
      await logAudit({
        userId: options.adminUserId,
        action: 'CREATE_DEPARTMENT',
        entity: 'DEPARTMENT',
        entityId: toIdString(dept._id),
        details: {
          code,
          name,
          source: group.rawName,
          origin: 'FACULTY_BULK_UPLOAD_MAPPING',
        },
        req: options.req,
      });
    }
  }
  return applied;
}

function buildFacultyDepartmentResolution(
  groups: UploadedDepartmentGroup[],
  initialDeptMap: Map<string, any>,
  applied: Map<string, AppliedDepartmentMapping>,
  allDepts: any[]
): FacultyDepartmentResolution {
  const detected: DetectedDepartment[] = [];
  const duplicateTargets = new Map<
    string,
    { variants: Set<string>; rowNumbers: Set<number>; key: string }
  >();

  for (const group of groups) {
    const matching = applied.get(group.key);
    const automatic = !matching ? initialDeptMap.get(group.key) : undefined;
    const dept = matching?.dept ?? automatic;
    const variants = [...group.variants];
    const item: DetectedDepartment = {
      rawName: group.rawName,
      key: group.key,
      rowCount: group.rowNumbers.length,
      rowNumbers: [...group.rowNumbers],
      status: matching ? 'MAPPED' : dept ? 'MATCHED' : 'UNMATCHED',
    };

    if (dept) {
      const option = departmentOption(dept);
      item.canonicalName = option.name;
      item.canonicalCode = option.code;
      item.departmentId = option.id;
      if (matching) {
        const verb = matching.mapping.action === 'create' ? 'Created and mapped' : 'Admin-mapped';
        item.note = `${verb} "${group.rawName}" → ${option.name} (${option.code})`;
      } else if (variants.some((v) => v !== option.name && v !== option.code)) {
        item.note = `Uploaded as ${variants.map((v) => `"${v}"`).join(', ')} → ${option.name} (${option.code})`;
      }
    } else {
      item.note = `No match in Department Master — map to an existing department or confirm creation below`;
      item.suggestions = suggestDepartments(group.rawName, allDepts);
    }
    detected.push(item);

    const targetKey = optionKey(dept, group.key);
    const duplicate = duplicateTargets.get(targetKey) ?? {
      variants: new Set<string>(),
      rowNumbers: new Set<number>(),
      key: targetKey,
    };
    for (const variant of variants) duplicate.variants.add(variant);
    for (const rowNumber of group.rowNumbers) duplicate.rowNumbers.add(rowNumber);
    duplicateTargets.set(targetKey, duplicate);
  }

  const duplicateGroups: DepartmentDuplicateGroup[] = [...duplicateTargets.values()]
    .filter((group) => group.variants.size > 1 || group.rowNumbers.size > 1)
    .map((group) => ({
      key: group.key,
      variants: [...group.variants].sort((a, b) => a.localeCompare(b)),
      rowNumbers: [...group.rowNumbers].sort((a, b) => a - b),
    }));

  return {
    detected,
    matched: detected.filter((d) => d.status === 'MATCHED').length,
    mapped: detected.filter((d) => d.status === 'MAPPED').length,
    unmatched: detected.filter((d) => d.status === 'UNMATCHED').length,
    duplicateGroups,
    availableDepartments: allDepts.map(departmentOption),
  };
}

function optionKey(dept: any | undefined, fallback: string): string {
  return dept ? `dept:${toIdString(dept._id)}` : `unmatched:${fallback}`;
}

/* -------------------------------------------------------------------------
 * 3. Validate Faculty Excel
 * ------------------------------------------------------------------------- */

export async function validateFacultyExcel(
  buffer: Buffer,
  options: FacultyValidationOptions = {}
): Promise<ValidationResponse> {
  await inspectZipArchive(buffer);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as any);
  } catch (err: any) {
    throw new Error('Corrupted or unreadable Excel (.xlsx) file.');
  }
  // The faculty template opens with an "Instructions" sheet — never assume sheet 0.
  return await validateFacultySheet(pickDataSheet(workbook, 'Faculty'), options);
}

export async function validateFacultyCsv(
  buffer: Buffer,
  options: FacultyValidationOptions = {}
): Promise<ValidationResponse> {
  return await validateFacultySheet(worksheetFromCsv(buffer, 'Faculty'), options);
}

async function validateFacultySheet(
  sheet: ExcelJS.Worksheet | undefined,
  options: FacultyValidationOptions = {}
): Promise<ValidationResponse> {
  const [allDepts, existingFaculties, existingUsers] = await Promise.all([
    Department.find({}),
    Faculty.find({}).select('employeeId'),
    User.find({}).select('username email'),
  ]);

  const emptySummary: BulkSummary = {
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    duplicateRows: 0,
    existingRecords: 0,
    readyForImport: 0,
  };
  if (!sheet || sheet.rowCount < 2) {
    return {
      summary: emptySummary,
      rows: [],
      departments: {
        detected: [],
        matched: 0,
        mapped: 0,
        unmatched: 0,
        duplicateGroups: [],
        availableDepartments: allDepts.map(departmentOption),
      },
    };
  }

  const deptMap = new Map<string, any>();
  for (const d of allDepts) addDepartmentKeys(deptMap, d);
  const initialDeptMap = new Map(deptMap);

  const existingEmpSet = new Set<string>(
    existingFaculties.map((f: any) => String(f.employeeId || '').toUpperCase().trim()).filter(Boolean)
  );
  const existingEmailSet = new Set<string>(
    existingUsers.map((u: any) => String(u.email || '').toLowerCase().trim()).filter(Boolean)
  );
  const existingUsernameSet = new Set<string>(
    existingUsers.map((u: any) => String(u.username || '').toLowerCase().trim()).filter(Boolean)
  );

  /* Locate the real header row by recognised field names: merged banner rows,
   * reordered columns, extra columns and line breaks in a header all resolve by
   * name instead of by a fixed column index. */
  const header = detectHeaderRow(sheet, FACULTY_HEADER_ALIASES);
  const a = FACULTY_HEADER_ALIASES;
  const empCol = resolveColumn(header, a.employee, HEADER_PATTERNS.employee, 1);
  const nameCol = resolveColumn(header, a.name, HEADER_PATTERNS.name, 2);
  const deptCol = resolveColumn(header, a.department, HEADER_PATTERNS.department, 3);
  const desigCol = resolveColumn(header, a.designation, undefined, 4);
  const phoneCol = resolveColumn(header, a.mobile, HEADER_PATTERNS.mobile, 5);
  const emailCol = resolveColumn(header, a.email, HEADER_PATTERNS.email, 6);
  const cabinCol = resolveColumn(header, a.cabin, undefined, 7);
  const userCol = resolveColumn(header, a.username, undefined, 8);
  // Recognised only to keep this value separate from the e-mail column. The
  // current Faculty/User models do not store joining date, so it is never
  // carried into parsedData and is not part of the template.
  const dojCol = resolveColumn(header, a.dateOfJoining, HEADER_PATTERNS.dateOfJoining);

  const inputs: FacultyInputRow[] = [];
  for (let r = header.rowNumber + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cell = (col?: number) => (col ? getCellValue(row.getCell(col)) : '');
    const input: FacultyInputRow = {
      rowNumber: r,
      empVal: cell(empCol).toUpperCase(),
      nameVal: cell(nameCol),
      emailVal: cell(emailCol).toLowerCase(),
      deptVal: cell(deptCol),
      desigVal: cell(desigCol) || 'Assistant Professor',
      phoneVal: cell(phoneCol),
      cabinVal: cell(cabinCol) || 'Faculty Cabin',
      userVal: cell(userCol),
      dateOfJoiningVal: cell(dojCol),
    };
    if (!input.empVal && !input.nameVal && !input.emailVal && !input.deptVal) continue;
    inputs.push(input);
  }

  const groups = collectUploadedDepartments(inputs);
  const applied = await applyFacultyDepartmentMappings(groups, allDepts, deptMap, options);
  const departments = buildFacultyDepartmentResolution(groups, initialDeptMap, applied, allDepts);

  const rows: BulkPreviewRow[] = [];
  const seenEmpInFile = new Set<string>();
  const seenEmailInFile = new Set<string>();

  for (const input of inputs) {
    const {
      rowNumber: r,
      empVal,
      nameVal,
      emailVal,
      deptVal,
      desigVal,
      phoneVal,
      cabinVal,
      userVal,
      dateOfJoiningVal,
    } = input;
    const issues: string[] = [];

    // Sample rows from the template must never become real records.
    if (isSampleIdentifier(empVal)) {
      issues.push(
        'This is the template SAMPLE row — replace it with real data (sample rows are never imported)'
      );
    }

    if (!empVal) issues.push('Employee ID is required');
    if (!nameVal) issues.push('Faculty Name is required');
    if (!emailVal) issues.push('Email Address is required');
    if (!deptVal) issues.push('Department is required');
    if (!desigVal) issues.push('Designation is required');

    if (emailVal && !EMAIL_RE.test(emailVal)) {
      issues.push(`Invalid email format: "${emailVal}"`);
    }

    // Date-of-joining text that contains an e-mail address is never mined for
    // the login e-mail: it must be in the Email Address column instead.
    if (dateOfJoiningVal) {
      if (dateOfJoiningVal.includes('@')) {
        issues.push(
          `Date of Joining must be a date only ("${dateOfJoiningVal}") — enter the e-mail in the Email Address column`
        );
      } else if (!parseIsoDate(dateOfJoiningVal)) {
        issues.push(
          `Invalid Date of Joining: "${dateOfJoiningVal}" (use YYYY-MM-DD, DD/MM/YYYY or DD.MM.YYYY)`
        );
      }
    }

    if (phoneVal && !parseContactNumber(phoneVal)) {
      issues.push(`Mobile must be a 10-digit number (got "${phoneVal}")`);
    }

    const deptKey = normalizeReferenceKey(deptVal);
    const resolvedDept = deptMap.get(deptKey);
    const appliedMapping = applied.get(deptKey);
    if (deptVal && !resolvedDept) {
      issues.push(`Unknown department: "${deptVal}"`);
    }

    let effectiveUsername = userVal.trim().toLowerCase();
    if (!effectiveUsername && emailVal) {
      effectiveUsername = emailVal.split('@')[0].trim().toLowerCase();
    }
    if (!effectiveUsername && empVal) {
      effectiveUsername = empVal.toLowerCase();
    }

    let status: RowStatus = 'VALID';
    let reason = 'Ready for import';

    if (issues.length > 0) {
      status = 'INVALID';
      reason = issues.join(', ');
    } else if (empVal && seenEmpInFile.has(empVal)) {
      status = 'DUPLICATE';
      reason = `Duplicate Employee ID (${empVal}) in uploaded file`;
    } else if (emailVal && seenEmailInFile.has(emailVal)) {
      status = 'DUPLICATE';
      reason = `Duplicate Email (${emailVal}) in uploaded file`;
    } else if (empVal && existingEmpSet.has(empVal)) {
      status = 'ALREADY_EXISTS';
      reason = `Faculty with Employee ID ${empVal} already exists in system`;
    } else if (emailVal && existingEmailSet.has(emailVal)) {
      status = 'ALREADY_EXISTS';
      reason = `User with email ${emailVal} already exists in system`;
    } else if (effectiveUsername && existingUsernameSet.has(effectiveUsername)) {
      status = 'ALREADY_EXISTS';
      reason = `Username "${effectiveUsername}" is already in use`;
    }

    if (empVal) seenEmpInFile.add(empVal);
    if (emailVal) seenEmailInFile.add(emailVal);

    rows.push({
      rowNumber: r,
      identifier: empVal || '—',
      name: nameVal || '—',
      department: resolvedDept ? `${resolvedDept.name} (${resolvedDept.code})` : deptVal || '—',
      departmentNote: describeDepartmentInput(deptVal, resolvedDept, appliedMapping?.mapping),
      status,
      reason,
      rawData: {
        facultyName: nameVal,
        fullName: nameVal,
        employeeId: empVal,
        department: deptVal,
        designation: desigVal,
        mobile: phoneVal,
        phoneNumber: phoneVal,
        emailAddress: emailVal,
        email: emailVal,
        cabinLocation: cabinVal,
        username: userVal,
        ...(dateOfJoiningVal ? { dateOfJoining: dateOfJoiningVal } : {}),
      },
      parsedData:
        status === 'VALID'
          ? {
              employeeId: empVal,
              fullName: nameVal.trim(),
              email: emailVal.trim(),
              departmentId: toIdString(resolvedDept._id),
              designation: desigVal.trim(),
              phoneNumber: parseContactNumber(phoneVal) || '',
              cabinLocation: cabinVal.trim() || 'Faculty Cabin',
              username: effectiveUsername,
            }
          : undefined,
    });
  }

  const validRows = rows.filter((r) => r.status === 'VALID').length;
  const invalidRows = rows.filter((r) => r.status === 'INVALID').length;
  const duplicateRows = rows.filter((r) => r.status === 'DUPLICATE').length;
  const existingRecords = rows.filter((r) => r.status === 'ALREADY_EXISTS').length;

  return {
    summary: {
      totalRows: rows.length,
      validRows,
      invalidRows,
      duplicateRows,
      existingRecords,
      readyForImport: validRows,
    },
    rows,
    departments,
  };
}

/* -------------------------------------------------------------------------
 * 4. Execute Student Bulk Import
 * ------------------------------------------------------------------------- */

/**
 * Import rows arrive from the browser as JSON. Re-resolve every reference
 * against the live master on the server so a tampered preview cannot write a
 * foreign or non-existent department/batch, and cannot smuggle in an invalid
 * academic year. Nothing here creates a department or batch.
 */
async function revalidateImportRow(
  row: BulkPreviewRow,
  kind: 'STUDENT' | 'FACULTY'
): Promise<string | null> {
  if (row.status !== 'VALID' || !row.parsedData) return `Row is not marked VALID (${row.status})`;
  const parsed = row.parsedData;
  const id = String(parsed.departmentId || '');
  if (!isValidId(id)) return `Unknown department ID "${id}"`;
  const department = await Department.findById(id);
  if (!department) return `Unknown department ID "${id}"`;
  if (kind === 'STUDENT') {
    const batch = await Batch.findById(parsed.batchId);
    if (!batch) return `Unknown academic batch ID "${parsed.batchId || ''}"`;
    if (!isValidAcademicYear(parsed.academicYear)) {
      return `Missing or invalid Academic Year "${parsed.academicYear || ''}" (use a consecutive session such as 2026-2027)`;
    }
  }
  return null;
}

export async function executeStudentImport(
  previewRows: BulkPreviewRow[],
  adminUserId: string,
  req: any
): Promise<ImportResponse> {
  const results: BulkImportResultRow[] = [];
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const row of previewRows) {
    if (row.status !== 'VALID' || !row.parsedData) {
      results.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        name: row.name,
        department: row.department,
        status: row.status === 'ALREADY_EXISTS' || row.status === 'DUPLICATE' ? 'Skipped' : 'Failed',
        reason: row.reason,
        rawData: row.rawData,
      });
      if (row.status === 'ALREADY_EXISTS' || row.status === 'DUPLICATE') {
        skippedCount++;
      } else {
        failedCount++;
      }
      continue;
    }

    const revalidationError = await revalidateImportRow(row, 'STUDENT');
    if (revalidationError) {
      results.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        name: row.name,
        department: row.department,
        status: 'Failed',
        reason: revalidationError,
        rawData: row.rawData,
      });
      failedCount++;
      continue;
    }

    const {
      registerNumber,
      fullName,
      departmentId,
      batchId,
      academicYear,
      email,
      mobileNumber,
      year,
      section,
      dob,
      residentialType,
      bloodGroup,
      address,
      parent,
      school,
    } = row.parsedData;

    // Re-resolve the live Department master: the preview payload is never the
    // source of truth for the redundant scope fields.
    const department = await Department.findById(departmentId);
    if (!department) {
      results.push({
        rowNumber: row.rowNumber,
        identifier: registerNumber,
        name: fullName,
        department: row.department,
        status: 'Failed',
        reason: `Unknown department ID "${departmentId || ''}"`,
        rawData: row.rawData,
      });
      failedCount++;
      continue;
    }
    const recordScope = scopeFieldsForWrite(department, academicYear);

    try {
      // Re-check for race conditions
      const existing = await Student.findOne({ registerNumber });
      if (existing) {
        results.push({
          rowNumber: row.rowNumber,
          identifier: registerNumber,
          name: fullName,
          department: row.department,
          status: 'Skipped',
          reason: `Student ${registerNumber} already exists in database`,
          rawData: row.rawData,
        });
        skippedCount++;
        continue;
      }

      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await bcrypt.hash(temporaryPassword, 10);
      const effectiveUsername = registerNumber.toLowerCase();

      const user = await User.create({
        username: effectiveUsername,
        passwordHash,
        role: 'STUDENT',
        email: email || `${effectiveUsername}@ksrce.ac.in`,
        fullName,
        department: departmentId,
        isActive: true,
        mustChangePassword: true,
      });

      const student = await Student.create({
        user: user._id,
        registerNumber,
        fullName,
        department: departmentId,
        ...recordScope,
        batch: batchId,
        email: email || `${effectiveUsername}@ksrce.ac.in`,
        mobileNumber: mobileNumber || '',
        year: year || 1,
        section: section || 'A',
        dob: dob || '',
        bloodGroup: bloodGroup || '',
        residentialType: residentialType || 'DAY_SCHOLAR',
        address: address || '',
        profileCompleted: false,
        isActive: true,
        parent: parent || {},
        siblings: [],
        school: school || {},
      });

      // 8 Semesters
      for (let s = 1; s <= 8; s++) {
        await AcademicRecord.create({
          student: student._id,
          ...recordScope,
          semesterNumber: s,
          cgpa: 0,
          sgpa: 0,
          arrearsCount: 0,
          arrearsSubjects: '',
        });
      }

      importedCount++;
      results.push({
        rowNumber: row.rowNumber,
        identifier: registerNumber,
        name: fullName,
        department: row.department,
        status: 'Imported',
        reason: 'Successfully created student account and academic record book',
        temporaryPassword,
        rawData: row.rawData,
      });
    } catch (err: any) {
      console.error(`Import failed for row ${row.rowNumber} (${registerNumber}):`, err);
      failedCount++;
      results.push({
        rowNumber: row.rowNumber,
        identifier: registerNumber,
        name: fullName,
        department: row.department,
        status: 'Failed',
        reason: err?.message || 'Database write error',
        rawData: row.rawData,
      });
    }
  }

  await logAudit({
    userId: adminUserId,
    action: 'BULK_IMPORT_STUDENTS',
    entity: 'STUDENT',
    entityId: 'BULK_IMPORT',
    details: {
      totalRows: previewRows.length,
      importedCount,
      skippedCount,
      failedCount,
    },
    req,
  });

  return {
    summary: {
      totalRows: previewRows.length,
      imported: importedCount,
      skipped: skippedCount,
      failed: failedCount,
    },
    results,
  };
}

/* -------------------------------------------------------------------------
 * 5. Execute Faculty Bulk Import
 * ------------------------------------------------------------------------- */

export async function executeFacultyImport(
  previewRows: BulkPreviewRow[],
  adminUserId: string,
  req: any
): Promise<ImportResponse> {
  const results: BulkImportResultRow[] = [];
  let importedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const row of previewRows) {
    if (row.status !== 'VALID' || !row.parsedData) {
      results.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        name: row.name,
        department: row.department,
        status: row.status === 'ALREADY_EXISTS' || row.status === 'DUPLICATE' ? 'Skipped' : 'Failed',
        reason: row.reason,
        rawData: row.rawData,
      });
      if (row.status === 'ALREADY_EXISTS' || row.status === 'DUPLICATE') {
        skippedCount++;
      } else {
        failedCount++;
      }
      continue;
    }

    const {
      employeeId,
      fullName,
      email,
      departmentId,
      designation,
      phoneNumber,
      cabinLocation,
      username,
    } = row.parsedData;

    const revalidationError = await revalidateImportRow(row, 'FACULTY');
    if (revalidationError) {
      results.push({
        rowNumber: row.rowNumber,
        identifier: row.identifier,
        name: row.name,
        department: row.department,
        status: 'Failed',
        reason: revalidationError,
        rawData: row.rawData,
      });
      failedCount++;
      continue;
    }

    try {
      // Re-resolve the live Department master. The preview payload is never the
      // source of truth for the redundant scope fields, and no session is
      // invented when the faculty row (or template) has no explicit year.
      const department = await Department.findById(departmentId);
      if (!department) {
        results.push({
          rowNumber: row.rowNumber,
          identifier: employeeId,
          name: fullName,
          department: row.department,
          status: 'Failed',
          reason: `Unknown department ID "${departmentId || ''}"`,
          rawData: row.rawData,
        });
        failedCount++;
        continue;
      }
      const facultyScope = scopeFieldsForWrite(
        department,
        (row.parsedData as any).academicYear
      );

      const existing = await Faculty.findOne({ employeeId });
      if (existing) {
        results.push({
          rowNumber: row.rowNumber,
          identifier: employeeId,
          name: fullName,
          department: row.department,
          status: 'Skipped',
          reason: `Faculty ${employeeId} already exists in database`,
          rawData: row.rawData,
        });
        skippedCount++;
        continue;
      }

      const temporaryPassword = generateTemporaryPassword();
      const passwordHash = await bcrypt.hash(temporaryPassword, 10);

      const user = await User.create({
        username: username || employeeId.toLowerCase(),
        passwordHash,
        role: 'FACULTY',
        email,
        fullName,
        department: departmentId,
        isActive: true,
        mustChangePassword: true,
      });

      await Faculty.create({
        user: user._id,
        employeeId,
        department: departmentId,
        ...facultyScope,
        designation: designation || 'Assistant Professor',
        cabinLocation: cabinLocation || 'Faculty Cabin',
        phoneNumber: phoneNumber || '',
        maxMentees: 25,
        isActive: true,
      });

      importedCount++;
      results.push({
        rowNumber: row.rowNumber,
        identifier: employeeId,
        name: fullName,
        department: row.department,
        status: 'Imported',
        reason: 'Successfully created faculty profile and login account',
        temporaryPassword,
        rawData: row.rawData,
      });
    } catch (err: any) {
      console.error(`Import failed for row ${row.rowNumber} (${employeeId}):`, err);
      failedCount++;
      results.push({
        rowNumber: row.rowNumber,
        identifier: employeeId,
        name: fullName,
        department: row.department,
        status: 'Failed',
        reason: err?.message || 'Database write error',
        rawData: row.rawData,
      });
    }
  }

  await logAudit({
    userId: adminUserId,
    action: 'BULK_IMPORT_FACULTY',
    entity: 'FACULTY',
    entityId: 'BULK_IMPORT',
    details: {
      totalRows: previewRows.length,
      importedCount,
      skippedCount,
      failedCount,
    },
    req,
  });

  return {
    summary: {
      totalRows: previewRows.length,
      imported: importedCount,
      skipped: skippedCount,
      failed: failedCount,
    },
    results,
  };
}

/* -------------------------------------------------------------------------
 * 6. Generate Error Report (.xlsx)
 * ------------------------------------------------------------------------- */

export async function generateErrorReport(
  rows: (BulkImportResultRow | BulkPreviewRow)[],
  type: 'STUDENTS' | 'FACULTY'
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KSRCE Digital Mentor System';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Invalid Records', {
    views: [{ showGridLines: true }],
  });

  // Strict filter: ONLY records that failed validation (INVALID or Failed).
  // Skipped (DUPLICATE, ALREADY_EXISTS, Skipped) and Imported (VALID, Imported) MUST NOT appear.
  const invalidRows = rows.filter((r) => {
    const s = String(r.status || '').toUpperCase();
    return s === 'INVALID' || s === 'FAILED';
  });

  if (invalidRows.length === 0) {
    throw new Error('No invalid records found in this upload.');
  }

  const templateColumns = type === 'STUDENTS' ? STUDENT_TEMPLATE_COLUMNS : FACULTY_TEMPLATE_COLUMNS;

  // Build report columns:
  // 1. Source Row Number
  // 2. Original uploaded columns using exact template headers
  // 3. Status ('Invalid')
  // 4. Validation Error (reason)
  sheet.columns = [
    { header: 'Row Number', key: 'rowNumber', width: 14 },
    ...templateColumns.map((col) => ({
      header: col.header,
      key: col.key,
      width: Math.max(col.width, 16),
    })),
    { header: 'Status', key: 'status', width: 14 },
    { header: 'Validation Error', key: 'reason', width: 50 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF991B1B' }, // Dark Red
  };
  headerRow.height = 26;
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };

  // Alignment helpers
  const rowNumCol = sheet.getColumn('rowNumber');
  if (rowNumCol) rowNumCol.alignment = { vertical: 'middle', horizontal: 'center' };
  const statusCol = sheet.getColumn('status');
  if (statusCol) statusCol.alignment = { vertical: 'middle', horizontal: 'center' };
  const reasonCol = sheet.getColumn('reason');
  if (reasonCol) reasonCol.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

  for (const r of invalidRows) {
    const raw = (r as any).rawData || {};
    const rowValues: Record<string, any> = {
      rowNumber: r.rowNumber,
      status: 'Invalid',
      reason: r.reason || 'Validation failed',
    };

    for (const col of templateColumns) {
      let val = raw[col.key];
      if (val === undefined || val === null || val === '') {
        // Fallbacks for known aliases
        if (col.key === 'studentName') val = raw.name || r.name || '';
        else if (col.key === 'facultyName') val = raw.fullName || raw.name || r.name || '';
        else if (col.key === 'registerNo') val = raw.regNo || r.identifier || '';
        else if (col.key === 'employeeId') val = raw.empId || r.identifier || '';
        else if (col.key === 'department') val = raw.dept || (r as any).department || '';
        else if (col.key === 'mobile') val = raw.phoneNumber || raw.phone || '';
        else if (col.key === 'emailAddress') val = raw.email || '';
        else val = '';
      }
      rowValues[col.key] = val;
    }

    const addedRow = sheet.addRow(rowValues);
    addedRow.height = 24;
    addedRow.alignment = { vertical: 'middle' };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
