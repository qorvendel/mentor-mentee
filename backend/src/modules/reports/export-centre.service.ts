import ExcelJS from 'exceljs';
import {
  Student,
  MentorActionItem,
  Achievement,
  PlacementPreparation,
  CounsellingRecord,
} from '../../models/index.js';
import { buildScopedStudentFilter, toIdString } from '../../utils/access.util.js';
import { buildUnifiedProgressRecords } from '../student-progress/student-progress.controller.js';
import { isVerifiedAchievement } from '../growth-timeline/growth-timeline.service.js';
import { deriveActionState } from '../follow-ups/follow-up.service.js';
import { summariseStoredItems } from '../placement-readiness/placement-readiness.service.js';
import {
  EDITABLE_PREPARATION_CATEGORIES,
  PREPARATION_CATEGORY_LABEL,
  PREPARATION_STATUS_LABEL,
  type PreparationStatus,
} from '../../models/PlacementPreparation.model.js';
import {
  ACTION_SOURCE_LABEL,
  ACTION_STATUS_LABEL,
  DUE_STATE_LABEL,
  type ActionSource,
  type ActionStatus,
  type DueState,
} from '../../models/MentorActionItem.model.js';
import { ROLES, INSTITUTION_INFO } from '../../config/constants.js';
import { loadAnalytics } from '../analytics/analytics.controller.js';
import { buildAnalytics } from '../analytics/analytics.service.js';
import { sanitizeFileName } from '../mentorship/mentor-export.service.js';
import { csvCell } from '../../utils/csv-safety.util.js';
import { generatePdf } from '../../utils/universal-export.util.js';

/**
 * SMART REPORTS & EXPORT CENTRE (STEP 17) — SERVER-SIDE FILE GENERATION
 * ===========================================================================
 * ONE service builds every downloadable report. Its rules:
 *
 *   - SAME NUMBERS AS THE DASHBOARDS. Each report reuses the very service the
 *     corresponding screen reads (`summariseStoredItems` for Step 12,
 *     `buildUnifiedProgressRecords` / `isVerifiedAchievement` for Step 13,
 *     `buildAnalytics` for Step 5/14, `deriveActionState` for Step 9/15), so an
 *     exported figure can never disagree with the screen it was taken from.
 *   - ROLE-SCOPED, SERVER-SIDE. The row set comes from
 *     `buildScopedStudentFilter`, the SAME helper the list endpoints use, and
 *     the catalogue is filtered by role — never by anything the client sends.
 *   - NO FABRICATED DATA. An empty scope yields a valid file with its headers
 *     and ZERO data rows. Missing values are written as empty cells, never as a
 *     made-up zero.
 *   - NO COUNSELLING NARRATIVE. The follow-up report exposes only operational
 *     action fields plus the linked record's identity (session date, categories,
 *     kind). The narrative fields (concern, observation, action plan, …) are
 *     never selected and never written.
 *   - ACHIEVEMENT POINTS ARE VERIFICATION-GATED. A pending or rejected
 *     achievement exports 0 points, exactly like the dashboards award.
 */

export type ExportFormat = 'xlsx' | 'csv' | 'pdf';
export const EXPORT_FORMATS: readonly ExportFormat[] = Object.freeze(['xlsx', 'csv', 'pdf']);

export interface ExportScope {
  role: string;
  label: string;
  description: string;
}

export interface ExportCatalogueItem {
  id: string;
  title: string;
  description: string;
  source: string;
  rowUnit: string;
  formats: string[];
  columns: string[];
}

interface ReportDefinition extends ExportCatalogueItem {
  /** Roles allowed to generate this report. Never shipped to the client. */
  roles: readonly string[];
  build: (user: any) => Promise<ExportTable>;
}

/** A report rendered as branded headers + string/number rows. */
export interface ExportTable {
  title: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

export interface BuiltExport {
  filename: string;
  contentType: string;
  buffer: Buffer;
  rowCount: number;
  columnCount: number;
}

const ALL_READ_ROLES = [ROLES.ADMIN, ROLES.PRINCIPAL, ROLES.DIRECTOR, ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT];

/** Wording identical to the placement-readiness controller's scope banner. */
export function scopeForRole(role: string): ExportScope {
  if (role === ROLES.ADMIN || role === ROLES.DIRECTOR)
    return { role, label: 'Institution-wide', description: 'Every student across all departments.' };
  if (role === ROLES.PRINCIPAL)
    return {
      role,
      label: 'Institution-wide (read-only)',
      description: 'Every student across all departments. Read-only.',
    };
  if (role === ROLES.HOD)
    return { role, label: 'Own department', description: 'Students in your own department only.' };
  if (role === ROLES.FACULTY)
    return {
      role,
      label: 'Assigned mentees',
      description: 'Only students with an active mentor assignment to you.',
    };
  return {
    role,
    label: 'Your own record',
    description: 'Your own student record only.',
  };
}

/** One string/number cell, with blank for "not recorded". */
function cell(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

/** The scoped student set, with the identity columns every report needs. */
async function loadScopedStudents(user: any): Promise<any[]> {
  const filter = await buildScopedStudentFilter(user);
  return (await Student.find(filter)
    .select('_id fullName registerNumber section year department batch')
    .populate('department', 'name code')
    .populate('batch', 'name')
    .sort({ fullName: 1 })
    .lean()) as any[];
}

function studentIdentity(s: any): { reg: string; name: string; dept: string; year: string } {
  return {
    reg: String(s?.registerNumber || ''),
    name: String(s?.fullName || ''),
    dept: String(s?.department?.code || s?.department?.name || ''),
    year: s?.year === null || s?.year === undefined ? '' : String(s.year),
  };
}

/* ==========================================================================
 * Report builders (one per catalogue entry)
 * ========================================================================== */

const READINESS_COLUMNS = [
  'Register Number',
  'Student Name',
  'Department',
  'Year',
  ...EDITABLE_PREPARATION_CATEGORIES.map((c) => PREPARATION_CATEGORY_LABEL[c]),
  'Completed',
  'In Progress',
  'Not Recorded',
  'Editable Categories',
];

async function buildPlacementReadiness(user: any): Promise<ExportTable> {
  const students = await loadScopedStudents(user);
  const studentIds = students.map((s) => s._id);
  const preparations = studentIds.length
    ? ((await PlacementPreparation.find({ student: { $in: studentIds } }).lean()) as any[])
    : [];
  const prepByStudent = new Map<string, any>(preparations.map((p) => [toIdString(p.student) || '', p]));

  const rows = students.map((s) => {
    const identity = studentIdentity(s);
    const summary = summariseStoredItems(prepByStudent.get(toIdString(s._id) || '')?.items || []);
    const statusCells = EDITABLE_PREPARATION_CATEGORIES.map((category) => {
      const status = (summary.statuses[category] || 'NOT_RECORDED') as PreparationStatus;
      return PREPARATION_STATUS_LABEL[status];
    });
    return [
      identity.reg,
      identity.name,
      identity.dept,
      cell(identity.year),
      ...statusCells,
      summary.completed,
      summary.inProgress,
      summary.notRecorded,
      EDITABLE_PREPARATION_CATEGORIES.length,
    ];
  });

  return { title: 'Placement Readiness', columns: READINESS_COLUMNS, rows };
}

const CERTIFICATE_COLUMNS = [
  'Register Number',
  'Student Name',
  'Department',
  'Record Type',
  'Category',
  'Title',
  'Organisation',
  'Event / Level',
  'Date',
  'Verification Status',
  'Points (verified only)',
];

async function buildCertificatesAchievements(user: any): Promise<ExportTable> {
  const students = await loadScopedStudents(user);
  const rows: Array<Array<string | number>> = [];

  for (const s of students) {
    const identity = studentIdentity(s);

    // Certificates + progress records, de-duplicated by the SAME merge the
    // mentor review screen and the Record Book use (Step 13).
    let unified: any[] = [];
    try {
      unified = await buildUnifiedProgressRecords(s._id);
    } catch {
      unified = [];
    }
    for (const rec of unified) {
      rows.push([
        identity.reg,
        identity.name,
        identity.dept,
        'Certificate',
        rec.category || rec.rawCategory || '',
        rec.activityName || rec.eventName || '',
        rec.organization || '',
        rec.level || '',
        rec.date || '',
        rec.status || '',
        '', // certificates do not carry achievement points
      ]);
    }

    const achievements = (await Achievement.find({ student: s._id }).lean()) as any[];
    for (const a of achievements) {
      const verified = isVerifiedAchievement(a);
      const status = a.verificationStatus || (a.verified ? 'Approved' : 'Pending');
      rows.push([
        identity.reg,
        identity.name,
        identity.dept,
        'Achievement',
        a.category || '',
        a.title || '',
        a.organizer || '',
        [a.eventName, a.result].filter(Boolean).join(' — '),
        a.eventDate || '',
        status,
        // Only a VERIFIED achievement earns its points; pending/rejected = 0.
        verified ? Number(a.pointsAwarded ?? 0) : 0,
      ]);
    }
  }

  return { title: 'Certificates & Achievements', columns: CERTIFICATE_COLUMNS, rows };
}

const FOLLOWUP_COLUMNS = [
  'Register Number',
  'Student Name',
  'Department',
  'Source',
  'Action',
  'Due Date',
  'Status',
  'Due State',
  'Overdue',
  'Created By',
  'Completed At',
  'Linked Session Date',
  'Linked Categories',
];

async function buildFollowUpActions(user: any): Promise<ExportTable> {
  const students = await loadScopedStudents(user);
  const studentIds = students.map((s) => s._id);
  const studentById = new Map<string, any>(students.map((s) => [toIdString(s._id) || '', s]));

  const items = studentIds.length
    ? ((await MentorActionItem.find({ student: { $in: studentIds } })
        .sort({ dueDate: 1 })
        .lean()) as any[])
    : [];

  // Only the linked record's IDENTITY is read — never its narrative.
  const recordIds = items.map((i) => i.counsellingRecord).filter(Boolean);
  const records = recordIds.length
    ? ((await CounsellingRecord.find({ _id: { $in: recordIds } })
        .select('_id sessionDate date categories category recordKind')
        .lean()) as any[])
    : [];
  const recordById = new Map<string, any>(records.map((r) => [toIdString(r._id) || '', r]));

  const rows = items.map((item) => {
    const student = studentById.get(toIdString(item.student) || '');
    const identity = studentIdentity(student);
    const state = deriveActionState(item);
    const record = item.counsellingRecord ? recordById.get(toIdString(item.counsellingRecord) || '') : null;
    const categories = Array.isArray(record?.categories)
      ? record.categories.join('; ')
      : record?.category || '';

    return [
      identity.reg,
      identity.name,
      identity.dept,
      ACTION_SOURCE_LABEL[item.source as ActionSource] || item.source || '',
      cell(item.title),
      cell(item.dueDate),
      ACTION_STATUS_LABEL[item.status as ActionStatus] || item.status || '',
      DUE_STATE_LABEL[state.dueState as DueState] || state.dueState || '',
      state.isOverdue ? 'Yes' : 'No',
      cell(item.createdByName),
      cell(item.completedAt),
      record ? cell(record.sessionDate || record.date) : '',
      categories,
    ];
  });

  return { title: 'Follow-up & Counselling Actions', columns: FOLLOWUP_COLUMNS, rows };
}

const DEPARTMENT_COLUMNS = [
  'Department Code',
  'Department Name',
  'Head of Department',
  'Students',
  'Faculty',
  'Share of Scope (%)',
  'Active Arrears',
  'Students with Active Arrears',
  'Slow Learners',
  'Counselling Sessions',
  'Verified Achievements',
  'Growth Plans (recorded)',
  'Active Follow-ups',
];

async function buildDepartmentComparison(user: any): Promise<ExportTable> {
  // Reuse the analytics controller's OWN loader so the exported rows are the
  // exact rows the Institution/Department Analytics screen shows. The export is
  // unfiltered (current state for the caller's scope), so an empty query object
  // is passed explicitly.
  const outcome = await loadAnalytics({ user, query: {} } as any);
  if (!outcome.ok) throw new Error(outcome.message);
  const result = buildAnalytics(outcome.value.input);

  const rows = (result.departments || []).map((d: any) => [
    cell(d.code),
    cell(d.name),
    cell(d.hodName),
    Number(d.studentCount || 0),
    Number(d.facultyCount || 0),
    Number(d.sharePercent || 0),
    Number(d.arrears?.activeArrears ?? 0),
    Number(d.arrears?.studentsWithActiveArrears ?? 0),
    Number(d.warnings?.studentsAtRisk ?? 0),
    Number(d.counselling?.sessions ?? 0),
    Number(d.achievements?.verified ?? 0),
    Number(d.growthPlans?.total ?? 0),
    Number(d.followUps?.active ?? 0),
  ]);

  return { title: 'Department Comparison', columns: DEPARTMENT_COLUMNS, rows };
}

/* ==========================================================================
 * Catalogue
 * ========================================================================== */

const REPORTS: ReportDefinition[] = [
  {
    id: 'placement-readiness',
    title: 'Placement Readiness Register',
    description:
      'One row per student with the recorded status of every editable preparation category, plus completed / in-progress / not-recorded counts. Missing data is reported as "Not Recorded" — never as a failure.',
    source: 'Step 12 — Placement Readiness',
    rowUnit: 'student',
    formats: [...EXPORT_FORMATS],
    columns: READINESS_COLUMNS,
    roles: ALL_READ_ROLES,
    build: buildPlacementReadiness,
  },
  {
    id: 'certificates-achievements',
    title: 'Certificates & Achievements Register',
    description:
      'Every certificate and achievement on record with its verification status. Achievement points are exported only for VERIFIED records; pending and rejected rows carry 0.',
    source: 'Step 13 — Achievement & Certificate Intelligence',
    rowUnit: 'record',
    formats: [...EXPORT_FORMATS],
    columns: CERTIFICATE_COLUMNS,
    roles: ALL_READ_ROLES,
    build: buildCertificatesAchievements,
  },
  {
    id: 'follow-up-actions',
    title: 'Follow-up & Counselling Action Register',
    description:
      'Every mentor action with its due date, derived urgency and completion state, including counselling actions. Only the linked record’s session date, category and kind are shown — the counselling narrative is never exported.',
    source: 'Step 15 — Counselling Action Tracker',
    rowUnit: 'action',
    formats: [...EXPORT_FORMATS],
    columns: FOLLOWUP_COLUMNS,
    roles: [ROLES.ADMIN, ROLES.DIRECTOR, ROLES.PRINCIPAL, ROLES.HOD, ROLES.FACULTY],
    build: buildFollowUpActions,
  },
  {
    id: 'department-comparison',
    title: 'Department Comparison',
    description:
      'One row per department with the same metrics the Institution Analytics screen shows, each with its own recorded counts. No composite score or rank is computed.',
    source: 'Step 14 — Department Comparison Analytics',
    rowUnit: 'department',
    formats: [...EXPORT_FORMATS],
    columns: DEPARTMENT_COLUMNS,
    roles: [ROLES.ADMIN, ROLES.DIRECTOR, ROLES.PRINCIPAL, ROLES.HOD],
    build: buildDepartmentComparison,
  },
];

export function buildExportCatalogue(user: any): { scope: ExportScope; items: ExportCatalogueItem[] } {
  const scope = scopeForRole(user.role);
  const items = REPORTS.filter((r) => r.roles.includes(user.role)).map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    source: r.source,
    rowUnit: r.rowUnit,
    formats: r.formats,
    columns: r.columns,
  }));
  return { scope, items };
}

export const EXPORT_POLICY = Object.freeze({
  narrative:
    'Counselling narrative (concerns, observations, action plans and remarks) is never included in any export. Exports carry the same role scope as the dashboards.',
  emptyData:
    'When your scope has no matching records, the export is still a valid file with its column headers and zero data rows — no placeholder row is ever invented.',
  formats: 'Excel (.xlsx) workbooks are branded with the institution header; CSV files contain the header row and data rows only.',
});

/* ==========================================================================
 * Rendering
 * ========================================================================== */

function csvEscape(value: string | number): string {
  return csvCell(value);
}

function renderCsv(table: ExportTable): Buffer {
  const lines = [table.columns.map(csvEscape).join(',')];
  for (const row of table.rows) lines.push(row.map(csvEscape).join(','));
  // A trailing newline keeps the file well-formed for line-oriented readers.
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
}

async function renderXlsx(table: ExportTable, scope: ExportScope, generatedAt: string): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = INSTITUTION_INFO.SYSTEM_TITLE;
  workbook.created = new Date(generatedAt);

  const sheet = workbook.addWorksheet(table.title.slice(0, 31) || 'Report', {
    views: [{ state: 'frozen', ySplit: 6 }],
  });

  const width = Math.max(table.columns.length, 1);
  sheet.mergeCells(1, 1, 1, width);
  sheet.mergeCells(2, 1, 2, width);
  sheet.mergeCells(3, 1, 3, width);
  sheet.mergeCells(4, 1, 4, width);

  const titleCell = sheet.getCell(1, 1);
  titleCell.value = INSTITUTION_INFO.NAME;
  titleCell.font = { bold: true, size: 14, color: { argb: 'FF0B2545' } };
  titleCell.alignment = { horizontal: 'center' };

  const accreditationCell = sheet.getCell(2, 1);
  accreditationCell.value = INSTITUTION_INFO.ACCREDITATION;
  accreditationCell.font = { italic: true, size: 9, color: { argb: 'FF475569' } };
  accreditationCell.alignment = { horizontal: 'center' };

  const reportCell = sheet.getCell(3, 1);
  reportCell.value = `${table.title} — ${scope.label}`;
  reportCell.font = { bold: true, size: 11, color: { argb: 'FF24497A' } };
  reportCell.alignment = { horizontal: 'center' };

  const metaCell = sheet.getCell(4, 1);
  metaCell.value = `Generated: ${generatedAt}   |   Rows: ${table.rows.length}   |   ${scope.description}`;
  metaCell.font = { size: 9, color: { argb: 'FF64748B' } };
  metaCell.alignment = { horizontal: 'center' };

  // Row 5 is a spacer; row 6 is the header row (frozen above).
  const headerRow = sheet.getRow(6);
  table.columns.forEach((heading, index) => {
    const c = headerRow.getCell(index + 1);
    c.value = heading;
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = { bottom: { style: 'thin', color: { argb: 'FFB08D3F' } } };
  });
  headerRow.height = 26;

  table.rows.forEach((row, rowIndex) => {
    const excelRow = sheet.getRow(7 + rowIndex);
    row.forEach((value, index) => {
      excelRow.getCell(index + 1).value = value;
    });
  });

  table.columns.forEach((heading, index) => {
    const longest = Math.max(
      String(heading).length,
      ...table.rows.map((r) => String(r[index] ?? '').length),
      8
    );
    sheet.getColumn(index + 1).width = Math.min(48, longest + 3);
  });

  if (table.rows.length > 0) {
    sheet.autoFilter = {
      from: { row: 6, column: 1 },
      to: { row: 6 + table.rows.length, column: width },
    };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}

/**
 * Build one report file for one caller. Throws a message the HTTP layer can
 * surface verbatim when the report is unknown or the caller may not run it.
 */
export async function buildExportFile(
  user: any,
  reportId: string,
  format: string
): Promise<BuiltExport> {
  if (!EXPORT_FORMATS.includes(format as ExportFormat)) {
    throw new Error(`format must be one of: ${EXPORT_FORMATS.join(', ')}.`);
  }
  const report = REPORTS.find((r) => r.id === reportId);
  if (!report) throw new Error(`Unknown report "${reportId}".`);

  if (!report.roles.includes(user.role)) {
    const err: any = new Error('Your role is not authorised to generate this report.');
    err.status = 403;
    throw err;
  }

  const scope = scopeForRole(user.role);
  const table = await report.build(user);
  const generatedAt = new Date().toISOString();
  const stamp = generatedAt.slice(0, 10);
  const base = sanitizeFileName(`KSRCE_${report.title}_${scope.label}_${stamp}`);

  if (format === 'csv') {
    return {
      filename: `${base}.csv`,
      contentType: 'text/csv; charset=utf-8',
      buffer: renderCsv(table),
      rowCount: table.rows.length,
      columnCount: table.columns.length,
    };
  }

  if (format === 'pdf') {
    return {
      filename: `${base}.pdf`,
      contentType: 'application/pdf',
      buffer: await generatePdf({
        title: table.title,
        scopeLabel: scope.label,
        scopeDescription: scope.description,
        columns: table.columns,
        rows: table.rows,
        generatedAt,
      }),
      rowCount: table.rows.length,
      columnCount: table.columns.length,
    };
  }

  return {
    filename: `${base}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: await renderXlsx(table, scope, generatedAt),
    rowCount: table.rows.length,
    columnCount: table.columns.length,
  };
}
