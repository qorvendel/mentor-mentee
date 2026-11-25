import ExcelJS from 'exceljs';
import {
  Student,
  MonthlyAttendance,
  Department,
} from '../../models/index.js';
import { toLocalId } from '../../services/localId.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { studentMatchesBatchYear } from '../../utils/academicYear.util.js';

export interface AttendanceValidationRow {
  rowNumber: number;
  studentId: string;
  registerNumber: string;
  studentName: string;
  batchId?: string;
  workingDays: number;
  presentDays: number;
  absentDays: number;
  attendancePercentage: number;
  isLowAttendance: boolean;
  status: 'VALID' | 'INVALID';
  errors: string[];
}

export interface AttendanceValidationResult {
  isValid: boolean;
  totalRows: number;
  validCount: number;
  invalidCount: number;
  errors: Array<{ rowNumber: number; registerNumber?: string; message: string }>;
  preview: AttendanceValidationRow[];
  alreadyExists: boolean;
  existingCount: number;
  month: string;
}

/**
 * Helper to safely extract cell text / numeric value from an ExcelJS cell.
 */
function getCellRawValue(cell: ExcelJS.Cell | undefined): any {
  if (!cell || cell.value === null || cell.value === undefined) return '';
  const val: any = cell.value;
  if (typeof val === 'object' && val !== null) {
    if ('result' in val) return val.result;
    if ('text' in val) return val.text;
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((t: any) => t.text).join('');
    }
  }
  return val;
}

/**
 * Generate a downloadable Excel template pre-filled with the students of the selected class.
 */
export async function generateAttendanceTemplate(
  hodDepartmentId: string,
  year: number,
  section: string,
  academicYear?: string,
  month?: string
): Promise<Buffer> {
  const deptId = toLocalId(hodDepartmentId);
  const department = await Department.findById(deptId).lean<any>();
  const deptName = department?.name || 'Department';

  const allStudents = await Student.find({ department: deptId })
    .populate('batch')
    .populate('user')
    .lean<any[]>();

  const classStudents = allStudents
    .filter((s: any) =>
      studentMatchesBatchYear(s, {
        year: Number(year),
        section: String(section || '').trim().toUpperCase(),
        academicYear: academicYear || undefined,
      })
    )
    .sort((a: any, b: any) =>
      String(a.registerNumber || '').localeCompare(String(b.registerNumber || ''))
    );

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'KSRCE Digital Mentor-Mentee System';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Monthly Attendance');

  // Institution Banner
  worksheet.mergeCells('A1:E1');
  const titleCell = worksheet.getCell('A1');
  titleCell.value = 'K.S.R. COLLEGE OF ENGINEERING (AUTONOMOUS)';
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(1).height = 30;

  // Subtitle
  worksheet.mergeCells('A2:E2');
  const subCell = worksheet.getCell('A2');
  subCell.value = 'CLASS MANAGEMENT — MONTHLY ATTENDANCE UPLOAD';
  subCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(2).height = 24;

  // Class Metadata
  worksheet.mergeCells('A3:E3');
  const metaCell = worksheet.getCell('A3');
  metaCell.value = `Department: ${deptName} | Year: ${year} | Section: ${section.toUpperCase()} | Academic Year: ${academicYear || 'All'} | Month: ${month || ''}`;
  metaCell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
  metaCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  worksheet.getRow(3).height = 22;

  // Header Row
  const headerRow = worksheet.getRow(4);
  headerRow.values = [
    'Student Register Number',
    'Student Name',
    'Working Days',
    'Present Days',
    'Absent Days',
  ];
  headerRow.height = 26;

  headerRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0B2545' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCD34D' } }; // Institutional gold
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF0B2545' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });

  // Populate Students
  let currentRowIndex = 5;
  for (const s of classStudents) {
    const row = worksheet.getRow(currentRowIndex);
    const regNo = String(s.registerNumber || '').trim();
    const fullName = String(s.user?.name || s.name || '').trim();

    row.values = [regNo, fullName, '', '', ''];
    row.height = 20;

    row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    row.getCell(1).font = { name: 'Calibri', size: 10, bold: true };
    row.getCell(2).alignment = { horizontal: 'left', vertical: 'middle' };
    row.getCell(2).font = { name: 'Calibri', size: 10 };
    row.getCell(3).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(4).alignment = { horizontal: 'right', vertical: 'middle' };
    row.getCell(5).alignment = { horizontal: 'right', vertical: 'middle' };

    for (let c = 1; c <= 5; c++) {
      row.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    }

    currentRowIndex++;
  }

  // Instructions Block
  currentRowIndex += 2;
  worksheet.mergeCells(`A${currentRowIndex}:E${currentRowIndex}`);
  const instrHeader = worksheet.getCell(`A${currentRowIndex}`);
  instrHeader.value = 'IMPORTANT INSTRUCTIONS FOR ATTENDANCE UPLOAD:';
  instrHeader.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFB91C1C' } };

  const instructions = [
    '1. Do NOT modify the Student Register Numbers listed above.',
    '2. Working Days must be a positive integer greater than zero (e.g. 22).',
    '3. Present Days and Absent Days cannot be negative numbers.',
    '4. Present Days + Absent Days MUST exactly equal Working Days for each student.',
    '5. Attendance Percentage is automatically calculated: (Present Days / Working Days) × 100.',
    '6. Students with Attendance Percentage below 80% are automatically flagged as Low Attendance.',
  ];

  instructions.forEach((text, idx) => {
    const rowNum = currentRowIndex + 1 + idx;
    worksheet.mergeCells(`A${rowNum}:E${rowNum}`);
    const c = worksheet.getCell(`A${rowNum}`);
    c.value = text;
    c.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF475569' } };
  });

  // Column widths
  worksheet.getColumn(1).width = 25;
  worksheet.getColumn(2).width = 32;
  worksheet.getColumn(3).width = 16;
  worksheet.getColumn(4).width = 16;
  worksheet.getColumn(5).width = 16;

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Validate an uploaded attendance Excel file.
 * Returns preview, row errors with row numbers, and counts.
 */
export async function validateAttendanceUpload(
  fileBuffer: Buffer,
  classContext: {
    year: number;
    section: string;
    academicYear?: string;
    month: string;
  },
  hodDepartmentId: string
): Promise<AttendanceValidationResult> {
  const deptId = toLocalId(hodDepartmentId);
  const month = String(classContext.month || '').trim();

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(fileBuffer as any);
  const worksheet = workbook.worksheets[0];

  if (!worksheet) {
    return {
      isValid: false,
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      errors: [{ rowNumber: 1, message: 'The uploaded file contains no worksheets.' }],
      preview: [],
      alreadyExists: false,
      existingCount: 0,
      month,
    };
  }

  // 1. Identify header row and column indices
  let headerRowIndex = -1;
  let colRegNo = -1;
  let colName = -1;
  let colWorking = -1;
  let colPresent = -1;
  let colAbsent = -1;

  for (let r = 1; r <= Math.min(10, worksheet.rowCount); r++) {
    const row = worksheet.getRow(r);
    for (let c = 1; c <= Math.min(10, row.cellCount); c++) {
      const val = String(getCellRawValue(row.getCell(c)) || '').trim().toLowerCase();
      if (!val) continue;

      if (/register|reg\s*no|regno/i.test(val)) colRegNo = c;
      else if (/student\s*name|name/i.test(val) && !/department|institution/i.test(val)) colName = c;
      else if (/working/i.test(val)) colWorking = c;
      else if (/present/i.test(val)) colPresent = c;
      else if (/absent/i.test(val)) colAbsent = c;
    }

    if (colRegNo !== -1 && colWorking !== -1 && colPresent !== -1 && colAbsent !== -1) {
      headerRowIndex = r;
      break;
    }
  }

  if (headerRowIndex === -1 || colRegNo === -1 || colWorking === -1 || colPresent === -1 || colAbsent === -1) {
    return {
      isValid: false,
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      errors: [
        {
          rowNumber: 1,
          message:
            'Could not find required columns in Excel sheet. Must contain: "Student Register Number", "Working Days", "Present Days", and "Absent Days".',
        },
      ],
      preview: [],
      alreadyExists: false,
      existingCount: 0,
      month,
    };
  }

  // 2. Fetch class students for validation
  const allStudents = await Student.find({ department: deptId })
    .populate('batch')
    .populate('user')
    .lean<any[]>();

  const classStudents = allStudents.filter((s: any) =>
    studentMatchesBatchYear(s, {
      year: Number(classContext.year),
      section: String(classContext.section || '').trim().toUpperCase(),
      academicYear: classContext.academicYear || undefined,
    })
  );

  const regMap = new Map<string, any>();
  classStudents.forEach((s) => {
    if (s.registerNumber) {
      regMap.set(String(s.registerNumber).trim().toUpperCase(), s);
    }
  });

  // Map all department students for clearer error messages if student is in another section/year
  const allDeptStudentsMap = new Map<string, any>();
  allStudents.forEach((s) => {
    if (s.registerNumber) {
      allDeptStudentsMap.set(String(s.registerNumber).trim().toUpperCase(), s);
    }
  });

  // 3. Check for existing monthly attendance records
  const existing = await MonthlyAttendance.find({
    department: deptId,
    year: Number(classContext.year),
    section: String(classContext.section).trim().toUpperCase(),
    month,
  }).lean();

  const alreadyExists = existing.length > 0;
  const existingCount = existing.length;

  // 4. Iterate and validate each data row
  const previewRows: AttendanceValidationRow[] = [];
  const errorsList: Array<{ rowNumber: number; registerNumber?: string; message: string }> = [];
  const seenRegNos = new Map<string, number>();

  for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);

    const rawReg = getCellRawValue(row.getCell(colRegNo));
    const rawName = colName !== -1 ? getCellRawValue(row.getCell(colName)) : '';
    const rawWorking = getCellRawValue(row.getCell(colWorking));
    const rawPresent = getCellRawValue(row.getCell(colPresent));
    const rawAbsent = getCellRawValue(row.getCell(colAbsent));

    // If whole row is empty, skip
    if (!rawReg && !rawWorking && !rawPresent && !rawAbsent) {
      continue;
    }

    // Skip instructions section if reached
    const firstCellText = String(rawReg || '').trim();
    if (/^important instructions|^instructions/i.test(firstCellText)) {
      break;
    }

    const rowErrors: string[] = [];
    const regNo = firstCellText.toUpperCase();

    // 4a. Validate Register Number
    if (!regNo) {
      rowErrors.push('Student Register Number is missing.');
    } else if (!regMap.has(regNo)) {
      if (allDeptStudentsMap.has(regNo)) {
        rowErrors.push(
          `Student "${regNo}" belongs to your department but is NOT in Year ${classContext.year} Section ${classContext.section}.`
        );
      } else {
        rowErrors.push(
          `Student "${regNo}" does not belong to Year ${classContext.year} Section ${classContext.section}.`
        );
      }
    } else if (seenRegNos.has(regNo)) {
      rowErrors.push(
        `Duplicate student record: Register Number "${regNo}" was already specified on row ${seenRegNos.get(regNo)}.`
      );
    } else {
      seenRegNos.set(regNo, r);
    }

    // 4b. Validate Working Days
    const workingDays = Number(rawWorking);
    if (rawWorking === '' || rawWorking === null || rawWorking === undefined || isNaN(workingDays)) {
      rowErrors.push('Working Days must be a valid number.');
    } else if (!Number.isInteger(workingDays)) {
      rowErrors.push('Working Days must be a whole integer number.');
    } else if (workingDays <= 0) {
      rowErrors.push(`Working Days must be greater than zero (found ${workingDays}).`);
    }

    // 4c. Validate Present Days
    const presentDays = Number(rawPresent);
    if (rawPresent === '' || rawPresent === null || rawPresent === undefined || isNaN(presentDays)) {
      rowErrors.push('Present Days must be a valid number.');
    } else if (!Number.isInteger(presentDays)) {
      rowErrors.push('Present Days must be a whole integer number.');
    } else if (presentDays < 0) {
      rowErrors.push(`Present Days cannot be negative (found ${presentDays}).`);
    }

    // 4d. Validate Absent Days
    const absentDays = Number(rawAbsent);
    if (rawAbsent === '' || rawAbsent === null || rawAbsent === undefined || isNaN(absentDays)) {
      rowErrors.push('Absent Days must be a valid number.');
    } else if (!Number.isInteger(absentDays)) {
      rowErrors.push('Absent Days must be a whole integer number.');
    } else if (absentDays < 0) {
      rowErrors.push(`Absent Days cannot be negative (found ${absentDays}).`);
    }

    // 4e. Validate Present + Absent == Working
    if (
      !isNaN(workingDays) &&
      workingDays > 0 &&
      !isNaN(presentDays) &&
      presentDays >= 0 &&
      !isNaN(absentDays) &&
      absentDays >= 0
    ) {
      if (presentDays + absentDays !== workingDays) {
        rowErrors.push(
          `Present Days (${presentDays}) + Absent Days (${absentDays}) = ${presentDays + absentDays}, which does NOT equal Working Days (${workingDays}).`
        );
      }
    }

    // Calculate percentage and status
    let percentage = 0;
    if (!isNaN(workingDays) && workingDays > 0 && !isNaN(presentDays) && presentDays >= 0) {
      percentage = Math.round((presentDays / workingDays) * 10000) / 100;
    }
    const isLowAttendance = percentage < 80;

    const matchedStudent = regMap.get(regNo);
    const studentName =
      matchedStudent?.user?.name ||
      matchedStudent?.name ||
      String(rawName || '').trim() ||
      '';

    const rowStatus: 'VALID' | 'INVALID' = rowErrors.length === 0 ? 'VALID' : 'INVALID';

    if (rowErrors.length > 0) {
      rowErrors.forEach((errMsg) => {
        errorsList.push({
          rowNumber: r,
          registerNumber: regNo || undefined,
          message: errMsg,
        });
      });
    }

    previewRows.push({
      rowNumber: r,
      studentId: matchedStudent ? String(matchedStudent._id) : '',
      registerNumber: regNo,
      studentName,
      batchId: matchedStudent?.batch ? String(matchedStudent.batch._id || matchedStudent.batch) : undefined,
      workingDays: isNaN(workingDays) ? 0 : workingDays,
      presentDays: isNaN(presentDays) ? 0 : presentDays,
      absentDays: isNaN(absentDays) ? 0 : absentDays,
      attendancePercentage: percentage,
      isLowAttendance,
      status: rowStatus,
      errors: rowErrors,
    });
  }

  const validCount = previewRows.filter((r) => r.status === 'VALID').length;
  const invalidCount = previewRows.filter((r) => r.status === 'INVALID').length;

  return {
    isValid: errorsList.length === 0 && previewRows.length > 0,
    totalRows: previewRows.length,
    validCount,
    invalidCount,
    errors: errorsList,
    preview: previewRows,
    alreadyExists,
    existingCount,
    month,
  };
}

/**
 * Commit the verified attendance records to the MonthlyAttendance collection.
 */
export async function importAttendanceUpload(
  fileBuffer: Buffer,
  classContext: {
    year: number;
    section: string;
    academicYear?: string;
    month: string;
    allowUpdate?: boolean;
  },
  hodDepartmentId: string,
  userId: string
): Promise<{ success: boolean; count: number; month: string; updated: boolean }> {
  const deptId = toLocalId(hodDepartmentId);
  const month = String(classContext.month || '').trim();

  if (!month) {
    throw new Error('Month is required for attendance upload (e.g. "2026-09" or "September 2026").');
  }

  // Validate the file completely
  const validation = await validateAttendanceUpload(fileBuffer, classContext, hodDepartmentId);

  if (!validation.isValid) {
    const errorPreview = validation.errors.slice(0, 3).map((e) => `Row ${e.rowNumber}: ${e.message}`).join('; ');
    throw new Error(
      `Attendance validation failed with ${validation.errors.length} error(s). ${errorPreview}${validation.errors.length > 3 ? ` (+${validation.errors.length - 3} more)` : ''}`
    );
  }

  if (validation.preview.length === 0) {
    throw new Error('No valid student attendance records found in the uploaded file.');
  }

  // Check if records already exist and overwriting was not explicitly confirmed
  if (validation.alreadyExists && !classContext.allowUpdate) {
    throw new Error(
      `Attendance records for ${month} already exist (${validation.existingCount} student records). Please confirm update to overwrite existing records.`
    );
  }

  // If allowUpdate is true and records exist, remove existing records for this class & month
  if (validation.alreadyExists && classContext.allowUpdate) {
    await MonthlyAttendance.deleteMany({
      department: deptId,
      year: Number(classContext.year),
      section: String(classContext.section).trim().toUpperCase(),
      month,
    });
  }

  // Insert the validated records
  for (const row of validation.preview) {
    await MonthlyAttendance.create({
      student: toLocalId(row.studentId),
      registerNumber: row.registerNumber,
      studentName: row.studentName,
      department: deptId,
      batch: row.batchId ? toLocalId(row.batchId) : undefined,
      year: Number(classContext.year),
      section: String(classContext.section).trim().toUpperCase(),
      academicYear: classContext.academicYear || '',
      month,
      workingDays: row.workingDays,
      presentDays: row.presentDays,
      absentDays: row.absentDays,
      attendancePercentage: row.attendancePercentage,
      isLowAttendance: row.isLowAttendance,
      uploadedBy: toLocalId(userId),
    });
  }

  // Audit log
  await logAudit({
    userId,
    action: validation.alreadyExists ? 'MONTHLY_ATTENDANCE_UPDATE' : 'MONTHLY_ATTENDANCE_UPLOAD',
    entity: 'MONTHLY_ATTENDANCE',
    details: {
      department: String(hodDepartmentId),
      year: classContext.year,
      section: classContext.section,
      month,
      recordCount: validation.preview.length,
      lowAttendanceCount: validation.preview.filter((r) => r.isLowAttendance).length,
      updated: validation.alreadyExists,
    },
  });

  return {
    success: true,
    count: validation.preview.length,
    month,
    updated: validation.alreadyExists,
  };
}

/**
 * Retrieve monthly attendance records for a class, with class statistics and low attendance identification.
 */
export async function getClassAttendanceRecords(
  hodDepartmentId: string,
  year: number,
  section: string,
  academicYear?: string,
  month?: string
): Promise<{
  month: string;
  records: any[];
  totalStudents: number;
  recordedStudents: number;
  averagePercentage: number;
  lowAttendanceCount: number;
  normalAttendanceCount: number;
  availableMonths: string[];
}> {
  const deptId = toLocalId(hodDepartmentId);
  const normalizedSection = String(section || '').trim().toUpperCase();

  // Find all available months for this class
  const allClassRecords = await MonthlyAttendance.find({
    department: deptId,
    year: Number(year),
    section: normalizedSection,
  }).lean<any[]>();

  const monthSet = new Set<string>();
  allClassRecords.forEach((r) => {
    if (r.month) monthSet.add(r.month);
  });
  const availableMonths = Array.from(monthSet).sort().reverse();

  const selectedMonth = month && month.trim() ? month.trim() : availableMonths[0] || '';

  if (!selectedMonth) {
    return {
      month: '',
      records: [],
      totalStudents: 0,
      recordedStudents: 0,
      averagePercentage: 0,
      lowAttendanceCount: 0,
      normalAttendanceCount: 0,
      availableMonths: [],
    };
  }

  const records = allClassRecords
    .filter((r) => r.month === selectedMonth)
    .sort((a, b) => String(a.registerNumber || '').localeCompare(String(b.registerNumber || '')));

  const total = records.length;
  const avg =
    total > 0
      ? Math.round(
          (records.reduce((acc, curr) => acc + (Number(curr.attendancePercentage) || 0), 0) /
            total) *
            100
        ) / 100
      : 0;

  const lowCount = records.filter((r) => r.isLowAttendance === true).length;
  const normalCount = total - lowCount;

  return {
    month: selectedMonth,
    records,
    totalStudents: total,
    recordedStudents: total,
    averagePercentage: avg,
    lowAttendanceCount: lowCount,
    normalAttendanceCount: normalCount,
    availableMonths,
  };
}

/**
 * Retrieve distinct months recorded for a class.
 */
export async function getClassAttendanceMonths(
  hodDepartmentId: string,
  year: number,
  section: string
): Promise<string[]> {
  const deptId = toLocalId(hodDepartmentId);
  const records = await MonthlyAttendance.find({
    department: deptId,
    year: Number(year),
    section: String(section || '').trim().toUpperCase(),
  }).lean<any[]>();

  const months = new Set<string>();
  records.forEach((r) => {
    if (r.month) months.add(r.month);
  });
  return Array.from(months).sort().reverse();
}
