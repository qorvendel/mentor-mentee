import ExcelJS from 'exceljs';
import {
  Student,
  Faculty,
  User,
  Department,
  Batch,
  MentorAssignment,
  SnhMentorAssignment,
} from '../../models/index.js';
import { INSTITUTION_INFO } from '../../config/constants.js';
import { isValidId } from '../../services/localId.js';
import {
  STUDENT_TEMPLATE_COLUMNS,
  FACULTY_TEMPLATE_COLUMNS,
} from './bulk-upload.service.js';

export interface StudentExportFilters {
  search?: string;
  departmentId?: string;
  batchId?: string;
  isActive?: boolean;
}

export interface FacultyExportFilters {
  search?: string;
  departmentId?: string;
}

export interface ExcelExportResult {
  buffer: Buffer;
  filename: string;
  rowCount: number;
  mentorCount?: number;
  sheetNames: string[];
}

const XL_NAVY = 'FF0B2545';
const XL_GOLD = 'FFC59B27';
const XL_BORDER = 'FFE2E8F0';
const XL_ZEBRA = 'FFF8FAFC';

const STUDENT_TEXT_KEYS = new Set([
  'registerNo',
  'academicBatch',
  'academicYear',
  'mobile',
  'dateOfBirth',
  'fatherContact',
  'motherContact',
]);

const FACULTY_TEXT_KEYS = new Set([
  'employeeId',
  'mobile',
  'username',
]);

const MENTOR_ASSIGNMENT_COLUMNS = [
  { header: 'Employee ID', key: 'employeeId', width: 16 },
  { header: 'Faculty Name', key: 'facultyName', width: 26 },
  { header: 'Department', key: 'department', width: 16 },
  { header: 'Designation', key: 'designation', width: 24 },
  { header: 'Active Regular Mentees', key: 'regularMentees', width: 22 },
  { header: 'Active SNH Mentees', key: 'snhMentees', width: 19 },
  { header: 'Total Active Mentees', key: 'totalMentees', width: 20 },
  { header: 'Max Mentees Capacity', key: 'maxMentees', width: 20 },
  { header: 'Available Capacity', key: 'availableCapacity', width: 18 },
  { header: 'Assignment Status', key: 'assignmentStatus', width: 18 },
  { header: 'Assigned Mentee Register Nos.', key: 'menteeRegisterNos', width: 42 },
  { header: 'Account Status', key: 'accountStatus', width: 15 },
  { header: 'Academic Year(s)', key: 'academicYears', width: 20 },
];

const MENTOR_ASSIGNMENT_TEXT_KEYS = new Set([
  'employeeId',
  'menteeRegisterNos',
  'academicYears',
]);

/** Local YYYY-MM-DD stamp so filenames match the server's calendar date. */
export function formatExportDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatResidentialStatus(raw: unknown): string {
  const value = String(raw || '').trim().toUpperCase();
  if (value === 'HOSTELLER') return 'Hosteller';
  if (value === 'DAY_SCHOLAR') return 'Day Scholar';
  return String(raw || '').trim();
}

function formatAdmissionMode(raw: unknown): string {
  const value = String(raw || '').trim().toUpperCase();
  if (value === 'COUNSELLING') return 'Counselling';
  if (value === 'MANAGEMENT') return 'Management';
  if (value === 'LATERAL_ENTRY') return 'Lateral Entry';
  return String(raw || '').trim();
}

function formatDateValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  if (!str) return '';
  const isoMatch = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  if (isoMatch) return isoMatch[1];
  return str;
}

function numericOrBlank(raw: unknown): number | '' {
  if (raw === null || raw === undefined || raw === '') return '';
  const num = Number(raw);
  return Number.isFinite(num) ? num : '';
}

function textValue(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

function configureWorksheet(
  workbook: ExcelJS.Workbook,
  sheetName: string,
  columns: Array<{ header: string; key: string; width: number }>,
  rows: Array<Record<string, string | number>>,
  textKeys: Set<string>
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  // Track widened widths using header + sampled cell lengths (fast on 2,700+ rows).
  const maxLengths = columns.map((c) => Math.max(c.width, c.header.length + 3));

  sheet.columns = columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  const headerRow = sheet.getRow(1);
  headerRow.height = 28;
  columns.forEach((col, index) => {
    const cell = headerRow.getCell(index + 1);
    cell.value = col.header;
    cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_NAVY } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: XL_NAVY } },
      bottom: { style: 'medium', color: { argb: XL_GOLD } },
      left: { style: 'thin', color: { argb: 'FF1E3A5F' } },
      right: { style: 'thin', color: { argb: 'FF1E3A5F' } },
    };
  });

  rows.forEach((record, rowIdx) => {
    const excelRow = sheet.getRow(rowIdx + 2);
    const isAlt = rowIdx % 2 === 1;
    columns.forEach((col, colIdx) => {
      const cell = excelRow.getCell(colIdx + 1);
      const raw = record[col.key];
      const isTextCol = textKeys.has(col.key);

      if (raw === null || raw === undefined || raw === '') {
        cell.value = '';
        if (isTextCol) cell.numFmt = '@';
      } else if (!isTextCol && typeof raw === 'number' && Number.isFinite(raw)) {
        cell.value = raw;
      } else {
        const str = String(raw);
        cell.value = str;
        if (isTextCol) cell.numFmt = '@';
      }

      cell.font = { size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: !isTextCol && typeof raw === 'number' ? 'right' : 'left',
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: XL_BORDER } },
        right: { style: 'thin', color: { argb: XL_BORDER } },
        left: { style: 'thin', color: { argb: XL_BORDER } },
      };
      if (isAlt) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: XL_ZEBRA } };
      }

      if (rowIdx < 500 && raw !== undefined && raw !== null) {
        const len = String(raw).length + 3;
        if (len > maxLengths[colIdx]) {
          maxLengths[colIdx] = Math.min(len, 48);
        }
      }
    });
    excelRow.height = 20;
  });

  columns.forEach((_, idx) => {
    const colObj = sheet.getColumn(idx + 1);
    colObj.width = Math.min(Math.max(maxLengths[idx], columns[idx].width), 48);
    if (textKeys.has(columns[idx].key)) {
      colObj.numFmt = '@';
    }
  });

  if (columns.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, rows.length + 1), column: columns.length },
    };
  }

  return sheet;
}

function createWorkbook(createdAt: Date = new Date()): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = INSTITUTION_INFO.SYSTEM_TITLE;
  wb.created = createdAt;
  wb.modified = createdAt;
  return wb;
}

function mapStudentRow(
  student: any,
  deptMap: Map<string, any>,
  batchMap: Map<string, any>,
  userMap: Map<string, any>
): Record<string, string | number> {
  const deptId = student.department ? String(student.department?._id || student.department) : '';
  const batchId = student.batch ? String(student.batch?._id || student.batch) : '';
  const userId = student.user ? String(student.user?._id || student.user) : '';

  const dept = (student.department && typeof student.department === 'object' ? student.department : null) || deptMap.get(deptId) || {};
  const batch = (student.batch && typeof student.batch === 'object' ? student.batch : null) || batchMap.get(batchId) || {};
  const user = (student.user && typeof student.user === 'object' ? student.user : null) || userMap.get(userId) || {};
  const parent = student.parent || {};
  const school = student.school || {};

  return {
    studentName: textValue(student.fullName || user.fullName),
    registerNo: textValue(student.registerNumber),
    department: textValue(dept.code || student.departmentCode || dept.name),
    academicBatch: textValue(batch.name),
    academicYear: textValue(student.academicYear),
    year: numericOrBlank(student.year),
    section: textValue(student.section),
    residentialStatus: formatResidentialStatus(student.residentialType),
    bloodGroup: textValue(student.bloodGroup),
    mobile: textValue(student.mobileNumber || user.phoneNumber),
    dateOfBirth: formatDateValue(student.dob),
    emailAddress: textValue(student.email || user.email),
    fatherName: textValue(parent.fatherName),
    fatherContact: textValue(parent.fatherContact),
    fatherJob: textValue(parent.fatherOccupation),
    motherName: textValue(parent.motherName),
    motherContact: textValue(parent.motherContact),
    motherJob: textValue(parent.motherOccupation),
    permanentAddress: textValue(student.address),
    tenthMark: numericOrBlank(school.tenthMark),
    tenthSchool: textValue(school.tenthSchool),
    twelfthMark: numericOrBlank(school.twelfthMark),
    twelfthSchool: textValue(school.twelfthSchool),
    tneaCutoff: numericOrBlank(school.cutoffMark),
    admissionMode: formatAdmissionMode(school.admissionType),
    scholarship: textValue(school.scholarshipDetails),
  };
}

/**
 * Build the Admin Students Master Excel workbook (`KSRCE_Students_YYYY-MM-DD.xlsx`).
 * Preserves the exact 26 columns and order of `Student_Bulk_Upload_Template.xlsx`
 * on the `Students` worksheet. Never paginates and never exports credentials.
 */
export async function buildStudentsExcel(
  filters: StudentExportFilters = {},
  now: Date = new Date()
): Promise<ExcelExportResult> {
  const query: Record<string, any> = {};

  if (filters.departmentId) {
    query.department = filters.departmentId;
  }

  if (filters.batchId) {
    if (isValidId(filters.batchId)) {
      query.batch = filters.batchId;
    } else {
      const matchedBatch = await Batch.findOne({ name: filters.batchId }).lean();
      if (!matchedBatch) {
        // Return valid empty workbook with template headers when batch filter matches nothing.
        const wb = createWorkbook(now);
        configureWorksheet(wb, 'Students', STUDENT_TEMPLATE_COLUMNS, [], STUDENT_TEXT_KEYS);
        const buf = Buffer.from(await wb.xlsx.writeBuffer());
        return {
          buffer: buf,
          filename: `KSRCE_Students_${formatExportDate(now)}.xlsx`,
          rowCount: 0,
          sheetNames: ['Students'],
        };
      }
      query.batch = (matchedBatch as any)._id;
    }
  }

  if (typeof filters.isActive === 'boolean') {
    query.isActive = filters.isActive;
  }

  const trimmedSearch = (filters.search || '').trim();
  if (trimmedSearch) {
    const rx = new RegExp(escapeRegex(trimmedSearch), 'i');
    query.$or = [{ fullName: rx }, { registerNumber: rx }];
  }

  const [students, departments, batches, users] = await Promise.all([
    Student.find(query).sort({ registerNumber: 1 }).lean(),
    Department.find({}).lean(),
    Batch.find({}).lean(),
    User.find({})
      .select('fullName email phoneNumber isActive')
      .lean(),
  ]);

  const deptMap = new Map<string, any>();
  for (const d of departments as any[]) deptMap.set(String(d._id), d);

  const batchMap = new Map<string, any>();
  for (const b of batches as any[]) batchMap.set(String(b._id), b);

  const userMap = new Map<string, any>();
  for (const u of users as any[]) userMap.set(String(u._id), u);

  const seenIds = new Set<string>();
  const rows: Array<Record<string, string | number>> = [];
  for (const stu of students as any[]) {
    const id = String(stu._id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    rows.push(mapStudentRow(stu, deptMap, batchMap, userMap));
  }

  const workbook = createWorkbook(now);
  configureWorksheet(workbook, 'Students', STUDENT_TEMPLATE_COLUMNS, rows, STUDENT_TEXT_KEYS);

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    filename: `KSRCE_Students_${formatExportDate(now)}.xlsx`,
    rowCount: rows.length,
    sheetNames: ['Students'],
  };
}

interface EnrichedFacultyRecord {
  id: string;
  templateRow: Record<string, string | number>;
  mentorRow: Record<string, string | number> | null;
  isActiveMentor: boolean;
  searchHaystack: string;
}

async function loadEnrichedFaculty(filters: FacultyExportFilters = {}): Promise<EnrichedFacultyRecord[]> {
  const query: Record<string, any> = {};
  if (filters.departmentId) {
    query.department = filters.departmentId;
  }

  const [facultyList, departments, users, students, regularAssignments, snhAssignments] = await Promise.all([
    Faculty.find(query).sort({ employeeId: 1 }).lean(),
    Department.find({}).lean(),
    User.find({})
      .select('fullName email username phoneNumber isActive role')
      .lean(),
    Student.find({}).select('registerNumber').lean(),
    MentorAssignment.find({ status: 'ACTIVE' }).lean(),
    SnhMentorAssignment.find({ status: 'ACTIVE' }).lean(),
  ]);

  const deptMap = new Map<string, any>();
  for (const d of departments as any[]) deptMap.set(String(d._id), d);

  const userMap = new Map<string, any>();
  for (const u of users as any[]) userMap.set(String(u._id), u);

  const studentRegMap = new Map<string, string>();
  for (const s of students as any[]) {
    studentRegMap.set(String(s._id), String(s.registerNumber || '').trim());
  }

  interface MentorAggregate {
    regularStudentIds: Set<string>;
    snhStudentIds: Set<string>;
    registerNos: Set<string>;
    academicYears: Set<string>;
  }

  const getAgg = (map: Map<string, MentorAggregate>, mentorId: string): MentorAggregate => {
    let agg = map.get(mentorId);
    if (!agg) {
      agg = {
        regularStudentIds: new Set<string>(),
        snhStudentIds: new Set<string>(),
        registerNos: new Set<string>(),
        academicYears: new Set<string>(),
      };
      map.set(mentorId, agg);
    }
    return agg;
  };

  const mentorAggMap = new Map<string, MentorAggregate>();

  for (const asg of regularAssignments as any[]) {
    const mentorId = String(asg.mentor || '');
    const studentId = String(asg.student || '');
    if (!mentorId || !studentId) continue;
    const agg = getAgg(mentorAggMap, mentorId);
    agg.regularStudentIds.add(studentId);
    const regNo = studentRegMap.get(studentId);
    if (regNo) agg.registerNos.add(regNo);
    if (asg.academicYear) agg.academicYears.add(String(asg.academicYear).trim());
  }

  for (const asg of snhAssignments as any[]) {
    const mentorId = String(asg.mentor || '');
    const studentId = String(asg.student || '');
    if (!mentorId || !studentId) continue;
    const agg = getAgg(mentorAggMap, mentorId);
    agg.snhStudentIds.add(studentId);
    const regNo = studentRegMap.get(studentId);
    if (regNo) agg.registerNos.add(regNo);
    if (asg.academicYear) agg.academicYears.add(String(asg.academicYear).trim());
  }

  const tokens = String(filters.search || '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const seenIds = new Set<string>();
  const results: EnrichedFacultyRecord[] = [];

  for (const fac of facultyList as any[]) {
    const id = String(fac._id);
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    const deptId = fac.department ? String(fac.department?._id || fac.department) : '';
    const userId = fac.user ? String(fac.user?._id || fac.user) : '';
    const dept = deptMap.get(deptId) || {};
    const user = userMap.get(userId) || {};

    const facultyName = textValue(fac.fullName || user.fullName);
    const employeeId = textValue(fac.employeeId);
    const deptCode = textValue(dept.code || fac.departmentCode);
    const deptName = textValue(dept.name);
    const department = deptCode || deptName;
    const designation = textValue(fac.designation);
    const mobile = textValue(fac.phoneNumber || user.phoneNumber);
    const emailAddress = textValue(user.email || fac.email);
    const cabinLocation = textValue(fac.cabinLocation);
    const username = textValue(user.username);

    const haystack = [
      facultyName,
      employeeId,
      emailAddress,
      designation,
      deptCode,
      deptName,
      username,
      mobile,
      cabinLocation,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    if (tokens.length > 0 && !tokens.every((t) => haystack.includes(t))) {
      continue;
    }

    const agg = mentorAggMap.get(id);
    const regularCount = agg ? agg.regularStudentIds.size : 0;
    const snhCount = agg ? agg.snhStudentIds.size : 0;
    const totalCount = regularCount + snhCount;
    const isActiveMentor = totalCount > 0;
    const maxMentees = numericOrBlank(fac.maxMentees);
    const availableCapacity =
      typeof maxMentees === 'number' ? Math.max(0, maxMentees - totalCount) : '';

    const isAccountActive = user.isActive !== false && fac.isActive !== false;

    const templateRow: Record<string, string | number> = {
      facultyName,
      employeeId,
      department,
      designation,
      mobile,
      emailAddress,
      cabinLocation,
      username,
    };

    const mentorRow = isActiveMentor
      ? {
          employeeId,
          facultyName,
          department,
          designation,
          regularMentees: regularCount,
          snhMentees: snhCount,
          totalMentees: totalCount,
          maxMentees,
          availableCapacity,
          assignmentStatus: 'ACTIVE',
          menteeRegisterNos: Array.from(agg!.registerNos).sort().join(', '),
          accountStatus: isAccountActive ? 'Active' : 'Inactive',
          academicYears: Array.from(agg!.academicYears).sort().join(', '),
        }
      : null;

    results.push({
      id,
      templateRow,
      mentorRow,
      isActiveMentor,
      searchHaystack: haystack,
    });
  }

  return results;
}

/**
 * Build the Admin Faculty Excel workbook (`KSRCE_Faculty_YYYY-MM-DD.xlsx`).
 * Preserves the exact 8 columns and order of `Faculty_Bulk_Upload_Template.xlsx`
 * on the `Faculty` worksheet.
 */
export async function buildFacultyExcel(
  filters: FacultyExportFilters = {},
  now: Date = new Date()
): Promise<ExcelExportResult> {
  const enriched = await loadEnrichedFaculty(filters);
  const rows = enriched.map((e) => e.templateRow);

  const workbook = createWorkbook(now);
  configureWorksheet(workbook, 'Faculty', FACULTY_TEMPLATE_COLUMNS, rows, FACULTY_TEXT_KEYS);

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    filename: `KSRCE_Faculty_${formatExportDate(now)}.xlsx`,
    rowCount: rows.length,
    sheetNames: ['Faculty'],
  };
}

/**
 * Build the Admin Mentors Excel workbook (`KSRCE_Mentors_YYYY-MM-DD.xlsx`).
 * Only includes faculty members with actual ACTIVE MentorAssignment or
 * SnhMentorAssignment records — never classifies ordinary faculty as mentors.
 *
 * Sheet 1: `Faculty` — exact 8 columns of `Faculty_Bulk_Upload_Template.xlsx`
 * Sheet 2: `Mentor Assignments` — mentor-specific assignment metrics & mentee register nos.
 */
export async function buildMentorsExcel(
  filters: FacultyExportFilters = {},
  now: Date = new Date()
): Promise<ExcelExportResult> {
  const enriched = await loadEnrichedFaculty(filters);
  const mentorsOnly = enriched.filter((e) => e.isActiveMentor && e.mentorRow !== null);

  const workbook = createWorkbook(now);
  configureWorksheet(
    workbook,
    'Faculty',
    FACULTY_TEMPLATE_COLUMNS,
    mentorsOnly.map((m) => m.templateRow),
    FACULTY_TEXT_KEYS
  );
  configureWorksheet(
    workbook,
    'Mentor Assignments',
    MENTOR_ASSIGNMENT_COLUMNS,
    mentorsOnly.map((m) => m.mentorRow!),
    MENTOR_ASSIGNMENT_TEXT_KEYS
  );

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    filename: `KSRCE_Mentors_${formatExportDate(now)}.xlsx`,
    rowCount: mentorsOnly.length,
    mentorCount: mentorsOnly.length,
    sheetNames: ['Faculty', 'Mentor Assignments'],
  };
}

/**
 * Build combined Faculty & Mentors Excel workbook (`KSRCE_Faculty_And_Mentors_YYYY-MM-DD.xlsx`).
 *
 * Sheet 1: `Faculty` — all matching faculty records (8 template columns)
 * Sheet 2: `Mentors` — only active assigned mentors (8 template columns)
 * Sheet 3: `Mentor Assignments` — mentor-specific assignment details
 */
export async function buildFacultyAndMentorsExcel(
  filters: FacultyExportFilters = {},
  now: Date = new Date()
): Promise<ExcelExportResult> {
  const enriched = await loadEnrichedFaculty(filters);
  const mentorsOnly = enriched.filter((e) => e.isActiveMentor && e.mentorRow !== null);

  const workbook = createWorkbook(now);
  configureWorksheet(
    workbook,
    'Faculty',
    FACULTY_TEMPLATE_COLUMNS,
    enriched.map((e) => e.templateRow),
    FACULTY_TEXT_KEYS
  );
  configureWorksheet(
    workbook,
    'Mentors',
    FACULTY_TEMPLATE_COLUMNS,
    mentorsOnly.map((m) => m.templateRow),
    FACULTY_TEXT_KEYS
  );
  configureWorksheet(
    workbook,
    'Mentor Assignments',
    MENTOR_ASSIGNMENT_COLUMNS,
    mentorsOnly.map((m) => m.mentorRow!),
    MENTOR_ASSIGNMENT_TEXT_KEYS
  );

  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return {
    buffer,
    filename: `KSRCE_Faculty_And_Mentors_${formatExportDate(now)}.xlsx`,
    rowCount: enriched.length,
    mentorCount: mentorsOnly.length,
    sheetNames: ['Faculty', 'Mentors', 'Mentor Assignments'],
  };
}
