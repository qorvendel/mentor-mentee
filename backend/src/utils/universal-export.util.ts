import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Response } from 'express';
import { INSTITUTION_INFO } from '../config/constants.js';
import { csvCell } from './csv-safety.util.js';

export type UniversalExportFormat = 'xlsx' | 'csv' | 'pdf';
export const UNIVERSAL_EXPORT_FORMATS: readonly UniversalExportFormat[] = Object.freeze([
  'xlsx',
  'csv',
  'pdf',
]);

export interface UniversalExportTable {
  title: string;
  subtitle?: string;
  scopeLabel?: string;
  scopeDescription?: string;
  columns: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  orientation?: 'portrait' | 'landscape';
  generatedAt?: string;
  fileNameBase?: string;
}

export interface BuiltUniversalExport {
  filename: string;
  contentType: string;
  buffer: Buffer;
  rowCount: number;
  columnCount: number;
}

/** Sanitize file name for safe attachment headers. */
export function sanitizeFileName(name: string): string {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * RFC-4180 CSV escaping plus formula-injection neutralisation. Quoting alone
 * does not stop a spreadsheet from evaluating a cell beginning with `=`, `+`,
 * `-` or `@`; caller-controlled report text must be rendered as text.
 */
function csvEscape(val: unknown): string {
  return csvCell(val);
}

/**
 * Generate CSV buffer with UTF-8 BOM so Excel opens it with full character integrity.
 */
export function generateCsv(table: UniversalExportTable): Buffer {
  const lines: string[] = [];
  lines.push(table.columns.map(csvEscape).join(','));
  for (const row of table.rows) {
    lines.push(row.map(csvEscape).join(','));
  }
  const csvContent = `${lines.join('\r\n')}\r\n`;
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const textBuf = Buffer.from(csvContent, 'utf8');
  return Buffer.concat([bom, textBuf]);
}

/**
 * Generate professionally branded Excel (.xlsx) workbook.
 */
export async function generateExcel(
  table: UniversalExportTable,
  generatedAtStr?: string
): Promise<Buffer> {
  const generatedAt = generatedAtStr || table.generatedAt || new Date().toISOString();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = INSTITUTION_INFO.SYSTEM_TITLE;
  workbook.created = new Date(generatedAt);

  const sheetName = sanitizeFileName(table.title).slice(0, 31) || 'Report';
  const sheet = workbook.addWorksheet(sheetName, {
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
  titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(1).height = 24;

  const accreditationCell = sheet.getCell(2, 1);
  accreditationCell.value = INSTITUTION_INFO.ACCREDITATION;
  accreditationCell.font = { italic: true, size: 9, color: { argb: 'FF475569' } };
  accreditationCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(2).height = 18;

  const reportCell = sheet.getCell(3, 1);
  reportCell.value = `${table.title}${table.scopeLabel ? ' — ' + table.scopeLabel : ''}`;
  reportCell.font = { bold: true, size: 11, color: { argb: 'FF24497A' } };
  reportCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(3).height = 20;

  const metaCell = sheet.getCell(4, 1);
  metaCell.value = `Generated: ${generatedAt.slice(0, 19).replace('T', ' ')}   |   Total Rows: ${table.rows.length}${
    table.scopeDescription ? '   |   ' + table.scopeDescription : ''
  }`;
  metaCell.font = { size: 9, color: { argb: 'FF64748B' } };
  metaCell.alignment = { horizontal: 'center', vertical: 'middle' };
  sheet.getRow(4).height = 18;

  // Row 5 is a spacer.
  sheet.getRow(5).height = 8;

  // Row 6 is the header row.
  const headerRow = sheet.getRow(6);
  table.columns.forEach((heading, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = heading;
    c.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B2545' } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    c.border = {
      bottom: { style: 'medium', color: { argb: 'FFC59B27' } },
      right: { style: 'thin', color: { argb: 'FF1E3A5F' } },
    };
  });
  headerRow.height = 28;

  // Data rows
  table.rows.forEach((row, rowIndex) => {
    const excelRow = sheet.getRow(7 + rowIndex);
    row.forEach((value, colIndex) => {
      const cell = excelRow.getCell(colIndex + 1);
      if (value === null || value === undefined) {
        cell.value = '';
      } else if (typeof value === 'boolean') {
        cell.value = value ? 'Yes' : 'No';
      } else if (typeof value === 'number' && Number.isFinite(value)) {
        cell.value = value;
      } else {
        cell.value = String(value);
      }

      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      if (rowIndex % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    });
    excelRow.height = 20;
  });

  // Calculate column widths
  table.columns.forEach((heading, colIndex) => {
    const longest = Math.max(
      String(heading).length,
      ...table.rows.map((r) => String(r[colIndex] ?? '').length),
      8
    );
    sheet.getColumn(colIndex + 1).width = Math.min(50, Math.max(12, longest + 4));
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
 * Generate publication-quality PDF report with repeating institutional header and footers.
 */
export async function generatePdf(
  table: UniversalExportTable,
  generatedAtStr?: string
): Promise<Buffer> {
  const generatedAt = generatedAtStr || table.generatedAt || new Date().toISOString();
  const isLandscape =
    table.orientation === 'landscape' ||
    (!table.orientation && table.columns.length > 6);

  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const sideMargin = 12;

  // Header geometry
  const barTop = 8;
  const barHeight = 2.2;
  const titleY = 15;
  const subtitleY = 19;
  const addressY = 22.5;
  const docTitleY = 27.5;
  const metaY = 32;
  const ruleY = 34.5;
  const startTableY = 37;

  function drawHeaderOnPage() {
    // 1. Navy accent top bar
    doc.setFillColor(11, 37, 69); // #0B2545
    doc.rect(sideMargin, barTop, pageWidth - sideMargin * 2, barHeight, 'F');

    // 2. College Name
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(11, 37, 69);
    doc.text(INSTITUTION_INFO.NAME, pageWidth / 2, titleY, { align: 'center' });

    // 3. Subtitle / Affiliation
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(INSTITUTION_INFO.ACCREDITATION, pageWidth / 2, subtitleY, { align: 'center' });

    // 4. Postal address
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu | www.ksrce.ac.in',
      pageWidth / 2,
      addressY,
      { align: 'center' }
    );

    // 5. Document title & scope
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(197, 155, 39); // Institutional Gold #C59B27
    const fullTitle = `${table.title}${table.scopeLabel ? ' — ' + table.scopeLabel : ''}`;
    doc.text(fullTitle, pageWidth / 2, docTitleY, { align: 'center' });

    // 6. Metadata string
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    const dateFormatted = generatedAt.slice(0, 19).replace('T', ' ');
    const metaText = `Generated: ${dateFormatted}   |   Total Records: ${table.rows.length}${
      table.subtitle ? '   |   ' + table.subtitle : ''
    }`;
    doc.text(metaText, pageWidth / 2, metaY, { align: 'center' });

    // 7. Divider line
    doc.setDrawColor(200, 200, 200);
    doc.setLineWidth(0.4);
    doc.line(sideMargin, ruleY, pageWidth - sideMargin, ruleY);
  }

  // Draw header on the first page
  drawHeaderOnPage();

  // Prepare table body
  const body = table.rows.map((row) =>
    row.map((cell) => {
      if (cell === null || cell === undefined) return '';
      if (typeof cell === 'boolean') return cell ? 'Yes' : 'No';
      return String(cell);
    })
  );

  const colCount = table.columns.length;
  const isDense = colCount > 8;
  const fontSize = isDense ? 6.5 : colCount > 5 ? 7 : 8;

  autoTable(doc, {
    startY: startTableY,
    margin: { left: sideMargin, right: sideMargin, top: startTableY, bottom: 14 },
    head: [table.columns],
    body,
    theme: 'grid',
    headStyles: {
      fillColor: [11, 37, 69],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: fontSize + 0.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: 2,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    bodyStyles: {
      fontSize,
      textColor: [30, 41, 59],
      cellPadding: 1.8,
      lineColor: [226, 232, 240],
      lineWidth: 0.15,
      valign: 'middle',
    },
    styles: {
      overflow: 'linebreak',
      cellWidth: 'auto',
    },
    showHead: 'everyPage',
    didDrawPage: (data) => {
      // Re-draw header on subsequent pages
      if (data.pageNumber > 1) {
        drawHeaderOnPage();
      }

      // Draw footer on every page
      const current = data.pageNumber;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);

      // Left footer
      doc.text(
        'K.S.R. College of Engineering — Confidential & Official Report',
        sideMargin,
        pageHeight - 6
      );

      // Right footer with total page count resolved by jsPDF
      const pageStr = `Page ${current}`;
      doc.text(pageStr, pageWidth - sideMargin, pageHeight - 6, { align: 'right' });
    },
  });

  return Buffer.from(doc.output('arraybuffer'));
}

/**
 * Build export file in universal formats ('xlsx' | 'csv' | 'pdf').
 */
export async function buildUniversalExportFile(
  table: UniversalExportTable,
  formatInput: string,
  baseNameInput?: string
): Promise<BuiltUniversalExport> {
  const format = String(formatInput || 'xlsx').trim().toLowerCase() as UniversalExportFormat;
  if (!UNIVERSAL_EXPORT_FORMATS.includes(format)) {
    throw new Error(
      `Format "${formatInput}" is invalid. Must be one of: ${UNIVERSAL_EXPORT_FORMATS.join(', ')}.`
    );
  }

  const generatedAt = table.generatedAt || new Date().toISOString();
  const stamp = generatedAt.slice(0, 10);
  const rawBase = baseNameInput || table.fileNameBase || table.title;
  const safeBase = sanitizeFileName(`KSRCE_${rawBase}_${stamp}`);

  if (format === 'csv') {
    const buffer = generateCsv(table);
    return {
      filename: `${safeBase}.csv`,
      contentType: 'text/csv; charset=utf-8',
      buffer,
      rowCount: table.rows.length,
      columnCount: table.columns.length,
    };
  }

  if (format === 'pdf') {
    const buffer = await generatePdf(table, generatedAt);
    return {
      filename: `${safeBase}.pdf`,
      contentType: 'application/pdf',
      buffer,
      rowCount: table.rows.length,
      columnCount: table.columns.length,
    };
  }

  // Default: xlsx
  const buffer = await generateExcel(table, generatedAt);
  return {
    filename: `${safeBase}.xlsx`,
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
    rowCount: table.rows.length,
    columnCount: table.columns.length,
  };
}

/**
 * Express helper to send a universal export directly with appropriate HTTP headers.
 */
export async function sendUniversalExport(
  res: Response,
  table: UniversalExportTable,
  formatInput: string,
  baseNameInput?: string
): Promise<any> {
  const built = await buildUniversalExportFile(table, formatInput, baseNameInput);

  res.setHeader('Content-Type', built.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);
  res.setHeader('Content-Length', String(built.buffer.length));
  res.setHeader('X-Export-Row-Count', String(built.rowCount));
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  return res.status(200).send(built.buffer);
}
