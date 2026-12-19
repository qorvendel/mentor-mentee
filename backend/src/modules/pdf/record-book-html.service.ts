/**
 * Student Record Book — structured HTML/CSS → PDF renderer.
 *
 * The record book is authored as a real HTML document (student banner, section
 * tables, photo montages, annexure pages, signature block) styled with print
 * CSS and rendered to PDF through the system-installed headless Chromium
 * (`--print-to-pdf`). No new runtime dependency is required: an already
 * installed browser is reused.
 *
 * Repeating institutional header: Chrome's print engine supports neither
 * `@page` margin boxes nor a `position: fixed` header that reserves its own
 * space — a fixed header is painted at the CONTENT-box top on every page and
 * overlaps the body (measured: header text y≈107pt vs body y≈96pt with a
 * 34mm top margin). A real top margin (see headerBandMm) is therefore reserved
 * with `@page { margin: <band>mm 12mm 16mm }` and the header (logo + college
 * name + affiliation + optional document title + subtle divider) is stamped
 * into that band with pdf-lib onto EVERY rendered page — the same per-page
 * mechanism already
 * used for the footer. Long tables, image montages and any content that flows
 * onto a new page therefore never cover the header.
 *
 * Watermark: a `position: fixed` "background layer" whose text runs
 * bottom-left → top-right (rotate -45deg, a "/" diagonal), centred on every
 * printed page, ~0.26 alpha grey, painted strictly BENEATH the content wrapper
 * (content z-index 1 > watermark z-index 0) and inert to pointer events.
 * Verified programmatically (MuPDF pixel diff) so it never darkens any ink.
 *
 * If no browser is installed or rendering fails, pdf.service.ts falls back to
 * the historical jsPDF renderer, so the endpoint never breaks.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'node:child_process';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import sharp from 'sharp';
import {
  locateStoredUpload,
  resolveStoredUploadPath,
  describeUploadRoots,
  sniffStoredFileType,
  UPLOADS_BASE,
} from '../../config/storage.js';
import {
  collectRecordBookData,
  evidenceAccuracy,
  evidenceCaption,
  evidenceCapturedBy,
  evidenceContextLabel,
  evidenceDate,
  evidenceLocation,
  evidenceSourceLabel,
  formatDocDate,
  formatEvidenceTimestamp,
  type RecordBookData,
} from './record-book-html.data.js';
import type { StudentPdfMode } from './record-book-html.data.js';
import { withPdfTempDir } from './pdf-temp.js';
import {
  HEADER_COLORS,
  drawInstitutionalHeaderJsPdf,
  drawInstitutionalHeaderPdfLib,
  headerBandMm as sharedHeaderBandMm,
  headerRuleMm as sharedHeaderRuleMm,
} from './institutional-header.js';

// ---------------------------------------------------------------------------
// Logo (optional)
// ---------------------------------------------------------------------------
let logoBase64: string | null = null;
/** Raw logo bytes — reused by the pdf-lib repeating-header stamp. */
let logoPngBytes: Buffer | null = null;
try {
  const logoPath = path.resolve(process.cwd(), 'assets', 'ksrce-logo.png');
  if (fs.existsSync(logoPath)) {
    logoPngBytes = fs.readFileSync(logoPath);
    logoBase64 = `data:image/png;base64,${logoPngBytes.toString('base64')}`;
  }
} catch {
  // logo is optional
}

// ---------------------------------------------------------------------------
// Small shared limits / formats (identical to the legacy jsPDF renderer)
// ---------------------------------------------------------------------------
const EMBED_LIMITS = { images: 25, pdfFiles: 25, photos: 60 };
const IMAGE_FORMATS: Record<string, string> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/jpg': 'JPEG',
};

// ---------------------------------------------------------------------------
// In-renderer institutional watermark appearance
// ---------------------------------------------------------------------------
/**
 * The `K S R C E` watermark painted as a CSS background layer beneath the
 * record-book content.
 *
 * Grey 0.4 (102/255) at alpha 0.26 composites on white to ≈215 — clearly
 * visible while staying translucent, so text, tables and certificate content
 * above it remain fully readable. (The previous 128 grey @ 0.08 alpha
 * composited to ≈245 and was reported as too pale / effectively invisible.)
 */
const WATERMARK_GREY_255 = 102;
const WATERMARK_CSS_ALPHA = 0.26;

// ---------------------------------------------------------------------------
// HTML escaping
// ---------------------------------------------------------------------------
const esc = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// ---------------------------------------------------------------------------
// Print stylesheet
// ---------------------------------------------------------------------------
/**
 * Print stylesheet. `topMm` is the reserved institutional-header band (see
 * headerBandMm): it depends on whether the mode prints a document-title line.
 */
function printCss(topMm: number): string {
  // The watermark box spans the @page CONTENT box (top margin `topMm`, bottom
  // margin 16mm), whose centre sits (topMm - 16)/2 mm BELOW the physical A4
  // page centre; shift the rotated mark up by that half-margin so it is centred
  // on the actual page.
  const watermarkShiftMm = (topMm - 16) / 2;
  return `
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* Top margin reserves the repeating institutional header (stamped per page
     with pdf-lib after rendering); bottom reserves the page footer. The band is
     headerBandMm(mode) — 35mm when the header still carries a document-title
     line, 31.5mm for the full Record Book whose title line was removed, so no
     leftover gap remains. */
  @page { size: A4; margin: ${topMm}mm 12mm 16mm; }
  html, body { background: #fff; }
  body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; font-size: 9.5pt; line-height: 1.38; color: #212529; margin: 0; }

  /* ---- Watermark background layer (never touches content) ---- */
  .wm {
    position: fixed; top: 0; left: 0; right: 0; bottom: 0;
    display: flex; align-items: center; justify-content: center;
    z-index: 0; pointer-events: none; user-select: none;
    /* Clearly visible but translucent, so text/tables/certificates stay
       readable above it (composited on white ≈ luminance 215; the old 0.08
       alpha composited to ≈245 and read as almost invisible). */
    color: rgba(${WATERMARK_GREY_255}, ${WATERMARK_GREY_255}, ${WATERMARK_GREY_255}, ${WATERMARK_CSS_ALPHA});
    font-size: 88pt; font-weight: 700; letter-spacing: 4pt;
    white-space: nowrap;
    /* A position:fixed box here spans the @page CONTENT box (top margin topMm,
       bottom margin 16mm), whose centre sits (topMm-16)/2 mm BELOW the physical
       A4 page centre. Shift the rotated mark up by that half-margin so it is
       centred on the actual page. CSS rotate is positive-clockwise and the y
       axis points down, so -45deg runs the mark from the BOTTOM-LEFT toward the
       TOP-RIGHT (a "/" diagonal), drawn strictly under .content. */
    transform: translateY(-${watermarkShiftMm}mm) rotate(-45deg);
  }
  .content { position: relative; z-index: 1; }

  /* ---- Institutional header ----
     No in-flow header is emitted. The college header is stamped into the
     reserved 31.5mm top band with pdf-lib onto every rendered page (see
     stampPageFurniture) so it repeats on page 1 and every later page without
     ever overlapping the body. */

  /* ---- Student banner: fixed, equal-width columns keep every label/value pair
     aligned and prevent a long mentor name or department from pushing the right
     column out of the page. ---- */
  .banner { background: #F5F7FA; border: 0.4pt solid #0B2545; border-radius: 2mm; padding: 2.2mm 3.2mm; margin-bottom: 3mm; break-inside: avoid; page-break-inside: avoid; }
  .banner .brow { display: flex; gap: 3mm; padding: 0.55mm 0; font-size: 8.4pt; align-items: flex-start; }
  .banner .brow > span { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  .banner .brow > span:first-child { flex: 1.3 1 0; }
  .banner .brow > span:last-child { flex: 1 1 0; text-align: right; }
  .banner .bname { color: #0B2545; font-size: 10.5pt; font-weight: 700; }

  /* ---- Section tables ---- */
  table.grid { width: 100%; border-collapse: collapse; margin: 0 0 2.8mm; table-layout: fixed; }
  table.grid th, table.grid td {
    border: 0.4pt solid #4b5563; padding: 1.2mm 1.4mm;
    vertical-align: top; font-size: 8.5pt; line-height: 1.34;
    /* Prefer natural spaces; only break a long word/email/filename when the
       cell genuinely cannot fit it. No mid-word split on ordinary prose. */
    overflow-wrap: anywhere; word-break: normal;
  }
  table.grid.compact th, table.grid.compact td { font-size: 8.1pt; padding: 1mm 1.3mm; }
  table.grid.compact { break-inside: avoid; page-break-inside: avoid; }
  /* Evidence metadata may span many pages: unlike compact, this table is
     allowed to break so its repeated header keeps every continuation readable. */
  table.grid.evidence-meta th, table.grid.evidence-meta td { font-size: 7.5pt; padding: 0.85mm 1mm; line-height: 1.26; }
  table.grid.evidence-meta th { white-space: normal; }
  /* A short row is never split; long tables still flow onto the next page. */
  table.grid tr { break-inside: avoid; page-break-inside: avoid; }
  /* Repeat the section title + column headers at the top of every page a long
     table continues onto. */
  table.grid thead { display: table-header-group; break-inside: avoid; page-break-inside: avoid; break-after: avoid; }
  table.grid td.b { font-weight: 700; }
  table.grid td.sub, .meta-line { color: #5c6b73; font-size: 7.7pt; line-height: 1.28; }
  .meta-line { margin-top: 0.5mm; }
  .meta-label { font-weight: 700; color: #35465c; }
  table.grid td.c, table.grid th.c { text-align: center; }
  table.grid th {
    background: #283C5A; color: #fff; font-weight: 700; font-size: 8.2pt;
    padding: 1.35mm 1.2mm; text-align: left; white-space: nowrap;
  }
  table.grid tr.shrow td { background: #0B2545; color: #fff; font-weight: 700; font-size: 9pt; white-space: normal; }
  table.grid tr.sheadrow td { background: #10233f; color: #fff; font-weight: 700; white-space: normal; }
  table.grid tr.subhead td { background: #e2e8f0; color: #0B2545; font-weight: 700; }
  table.grid tr.labrow td { background: #F8F9FA; font-weight: 700; }
  table.grid tr.empty td { font-style: italic; color: #6c757d; text-align: left; white-space: normal; }
  h2.section { break-after: avoid; margin: 1.5mm 0 0.8mm; }

  /* ---- Photo montage: exactly two equal cards per row, and NO placeholder card
     when there is only one photo. The omitted <td> leaves the second slot empty
     without drawing a bordered "unavailable" card. ---- */
  table.photos { width: 100%; border-collapse: separate; border-spacing: 1.6mm; table-layout: fixed; }
  table.photos td { width: 50%; border: 0.35pt solid #d7d7d7; border-radius: 1.2mm; padding: 1.4mm; vertical-align: top; break-inside: avoid; page-break-inside: avoid; }
  table.photos thead { display: table-header-group; break-inside: avoid; break-after: avoid; }
  .photoframe { height: 42mm; display: flex; align-items: center; justify-content: center; border: 0.3pt solid #e2e2e2; border-radius: 1mm; background: #fff; overflow: hidden; }
  .photoframe img { display: block; width: auto; height: auto; max-width: 100%; max-height: 100%; object-fit: contain; }
  .photoframe .unavail { color: #964f4f; font-style: italic; font-size: 8pt; }
  .photocap { font-size: 7.7pt; color: #5a5a5a; margin-top: 0.9mm; line-height: 1.3; overflow-wrap: anywhere; }
  .photocap .n { font-weight: 700; }

  /* ---- Annexure pages ---- */
  section.annexure { break-before: page; page-break-before: always; break-inside: avoid; page-break-inside: avoid; }
  .annexhead { font-weight: 700; font-size: 10pt; color: #0B2545; margin: 1mm 0 2mm; overflow-wrap: anywhere; }
  table.grid.annexure-meta { margin-bottom: 3mm; }
  table.grid.annexure-meta td { padding: 1.1mm 1.4mm; }
  .anneximg { display: flex; align-items: center; justify-content: center; min-height: 150mm; max-height: 210mm; overflow: hidden; }
  .anneximg img { display: block; width: auto; height: auto; max-width: 100%; max-height: 210mm; object-fit: contain; }

  /* ---- Signature block ---- */
  /* The "INSTITUTIONAL VERIFICATION & DIGITAL ENDORSEMENT" heading was removed
     by request; only the signing lines + captions remain. The visible block is
     drawn at the bottom of the final page by stampPageFurniture; this in-flow
     copy is an invisible spacer that reserves the room for it. */
  .signatures { margin-top: 9mm; break-inside: avoid; }
  .sigrow { display: flex; justify-content: space-between; }
  .sigcol { width: 23%; text-align: left; font-size: 9pt; color: #3c3c3c; }
  .sigline { height: 7.5mm; border-bottom: 0.6pt solid #7c879a; }
  .sigcol .sigcap { font-size: 8.3pt; color: #444c56; margin-top: 1.6mm; }
  /* The VISIBLE signatures are drawn onto the FINAL page by pdf-lib
     (stampPageFurniture) so they sit at a natural resting place near the page
     bottom instead of floating up under the content. The HTML copy emitted by
     signatureBlockHtml() is kept — identical geometry, sig-reserve hides it —
     so the paginator still reserves exactly its height. That guarantees the
     visible content on the last page always ends above the drawn signature band
     (never overlapped) and the page count is unchanged. */
  .sig-reserve { visibility: hidden; }

  .note { font-size: 8.3pt; font-style: italic; color: #6a6a6a; margin: 1.2mm 0 2.5mm; }
  .small { font-size: 7.8pt; }
`;
}

// ---------------------------------------------------------------------------
// Headless browser discovery + rendering
// ---------------------------------------------------------------------------
function findChromeExecutable(): string | null {
  const fromEnv = process.env.KSRCE_PDF_CHROME_PATH || process.env.PUPPETEER_EXECUTABLE_PATH || '';
  if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    );
    const local = process.env.LOCALAPPDATA;
    if (local) candidates.push(path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

let htmlRendererAvailable: boolean | null = null;
/** True when a headless-capable Chromium-family browser is installed. */
export function isHtmlPdfRendererAvailable(): boolean {
  if (htmlRendererAvailable === null) htmlRendererAvailable = findChromeExecutable() !== null;
  return htmlRendererAvailable;
}

function runChromePrint(exe: string, htmlFile: string, pdfFile: string, headlessFlag: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const args = [
      headlessFlag,
      '--disable-gpu',
      '--no-sandbox',
      '--no-pdf-header-footer',
      '--disable-dev-shm-usage',
      `--print-to-pdf=${pdfFile}`,
      `file:///${htmlFile.replace(/\\/g, '/')}`,
    ];
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
    } catch (err) {
      rejectPromise(err as Error);
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
      rejectPromise(new Error('browser print-to-pdf timed out'));
    }, 90000);
    child.on('error', (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && fs.existsSync(pdfFile)) resolvePromise();
      else rejectPromise(new Error(`browser exited with code ${code}`));
    });
  });
}

async function renderHtmlToPdfBuffer(html: string): Promise<Buffer | null> {
  const exe = findChromeExecutable();
  if (!exe) return null;
  try {
    // One isolated scratch directory per render; withPdfTempDir removes it on
    // every path, including a failed Chrome launch or a read-only temp root.
    return await withPdfTempDir(async (dir) => {
      const htmlFile = path.join(dir, 'record-book.html');
      const pdfFile = path.join(dir, 'record-book.pdf');
      fs.writeFileSync(htmlFile, html, 'utf8');
      try {
        await runChromePrint(exe, htmlFile, pdfFile, '--headless=new');
      } catch {
        // Older headless implementations only accept `--headless`.
        await runChromePrint(exe, htmlFile, pdfFile, '--headless');
      }
      return fs.readFileSync(pdfFile);
    });
  } catch (err) {
    console.error('[record-book-html] headless browser render failed, falling back to jsPDF:', (err as Error)?.message);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Attachment resolution (student documents → inline images + appended PDFs)
// ---------------------------------------------------------------------------
interface AnnexImage {
  d: any;
  mime: string;
  dataUrl: string;
}
interface AnnexPdf {
  meta: any;
  doc: PDFDocument;
  pages: number;
}

async function resolveDocumentFiles(data: RecordBookData): Promise<{
  images: AnnexImage[];
  pdfs: AnnexPdf[];
  notEmbedded: Array<{ name: string; reason: string }>;
  missingFileReasons: Map<string, number>;
}> {
  const images: AnnexImage[] = [];
  const pdfs: AnnexPdf[] = [];
  const notEmbedded: Array<{ name: string; reason: string }> = [];
  const missingFileReasons = new Map<string, number>();

  for (const d of data.studentDocuments) {
    if (d.is_system_form) continue; // never self-embed this dossier

    // A record with no file attached (an achievement recorded without a scan)
    // is still a real, listed record — it simply has nothing to reproduce.
    // Saying so plainly is not the same as claiming a stored file was lost, so
    // it must never be reported as needing administrator repair.
    if (!d.file_url) {
      notEmbedded.push({
        name: d.file_name,
        reason:
          'This record has no certificate file attached, so there is no page to reproduce. The metadata listed in the documents section is the complete official entry.',
      });
      continue;
    }

    const located = locateStoredUpload(d.file_url, {
      fileName: d.file_name,
      fileSize: d.file_size,
      fileType: d.file_type,
    });
    if (!located) {
      if (!resolveStoredUploadPath(d.file_url)) {
        notEmbedded.push({
          name: d.file_name,
          reason: `Stored path "${d.file_url}" is not inside the uploads directory, so it cannot be looked up at all. This record needs administrator repair.`,
        });
        continue;
      }
      notEmbedded.push({
        name: d.file_name,
        reason: `No file with these exact bytes was found in any upload location searched (${describeUploadRoots()}), and no other file matches the recorded size of ${d.file_size} bytes. The record is intact but the file itself was lost.`,
      });
      missingFileReasons.set(d.file_url, (missingFileReasons.get(d.file_url) || 0) + 1);
      continue;
    }

    const absPath = located.path;
    if (!fs.existsSync(absPath)) {
      notEmbedded.push({
        name: d.file_name,
        reason: 'The file was located but disappeared from disk while the record book was being generated. Please retry.',
      });
      continue;
    }

    const sniffed = sniffStoredFileType(absPath);
    const declared = (d.file_type || '').toLowerCase().trim();
    const mime = sniffed || declared;

    if (mime === 'application/pdf') {
      if (pdfs.length >= EMBED_LIMITS.pdfFiles) {
        notEmbedded.push({
          name: d.file_name,
          reason: `Record book annexure limit of ${EMBED_LIMITS.pdfFiles} PDF files reached, so this document was not reproduced. It is still listed in the documents section and remains available in Student Documents.`,
        });
        continue;
      }
      try {
        const src = await PDFDocument.load(fs.readFileSync(absPath), { ignoreEncryption: true });
        pdfs.push({ meta: d, doc: src, pages: src.getPageCount() });
      } catch (e: any) {
        notEmbedded.push({
          name: d.file_name,
          reason: 'The file is present on disk but is not a readable PDF (it is damaged or password-protected), so it could not be reproduced.',
        });
        console.error('record-book-html: could not read document', absPath, e?.message);
      }
      continue;
    }

    if (!IMAGE_FORMATS[mime]) {
      notEmbedded.push({
        name: d.file_name,
        reason: `Unsupported file type "${d.file_type || 'unknown'}". Only PDF, JPEG and PNG can be reproduced as annexures.`,
      });
      continue;
    }
    if (images.length >= EMBED_LIMITS.images) {
      notEmbedded.push({
        name: d.file_name,
        reason: `Record book annexure limit of ${EMBED_LIMITS.images} images reached, so this image was not reproduced. It is still listed in the documents section and remains available in Student Documents.`,
      });
      continue;
    }

    const dataUrl = `data:${mime};base64,${fs.readFileSync(absPath).toString('base64')}`;
    // Verify the bytes decode before embedding (matches legacy behaviour).
    // NOTE: sharp() treats a bare string as a FILE PATH, so the base64 payload
    // must be decoded into a Buffer first — passing the raw base64 text made
    // every valid image fail this check and land in the embedding notice.
    try {
      await sharp(Buffer.from(dataUrl.split(',')[1], 'base64')).metadata();
    } catch {
      notEmbedded.push({
        name: d.file_name,
        reason: 'The image file is present on disk but could not be decoded, so it could not be reproduced.',
      });
      continue;
    }
    images.push({ d, mime, dataUrl });
  }

  if (missingFileReasons.size > 0) {
    console.error(
      `record-book-html: ${missingFileReasons.size} stored file(s) for reg no ${data.registerNumber} could not be resolved ` +
        `after searching every upload root (${describeUploadRoots()}). New uploads are written to ${UPLOADS_BASE}, which is ephemeral unless a persistent disk is mounted. ` +
        `Affected: ${JSON.stringify([...missingFileReasons.keys()])}`
    );
  }
  return { images, pdfs, notEmbedded, missingFileReasons };
}

/**
 * Evidence photo views -> embeddable base64 (deduped by evidence id).
 *
 * The source is the complete set of mentoring evidence records linked to the
 * student. A photo keeps its neutral caption regardless of which workflow
 * originally uploaded it; the removed counselling presentation is not restored.
 * A record whose file cannot be read is still returned with `dataUrl: null`, so
 * its metadata prints and the card states the failure instead of becoming an
 * empty placeholder.
 */
async function resolveEvidencePhotos(data: RecordBookData): Promise<Array<{ caption: string; view: any; dataUrl: string | null }>> {
  const items: Array<{ caption: string; view: any }> = [];
  const seen = new Set<string>();
  for (const view of data.mentoringEvidence as any[]) {
    const key = String(view?.evidenceId || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({
      caption: evidenceCaption(view, data.currentMentor?.mentor_name || ''),
      view,
    });
  }
  const shown = items.slice(0, EMBED_LIMITS.photos);
  const out: Array<{ caption: string; view: any; dataUrl: string | null }> = [];
  for (const item of shown) {
    let dataUrl: string | null = null;
    try {
      const located = locateStoredUpload(item.view.storedPath, {
        fileName: item.view.fileName,
        fileSize: item.view.fileSize,
        fileType: item.view.fileType,
      });
      if (located && fs.existsSync(located.path)) {
        const mime = sniffStoredFileType(located.path) || (item.view.fileType || '').toLowerCase();
        if (IMAGE_FORMATS[mime]) dataUrl = `data:${mime};base64,${fs.readFileSync(located.path).toString('base64')}`;
      }
    } catch (e: any) {
      console.error('record-book-html: could not embed evidence photo', item.view.fileName, e?.message);
    }
    out.push({ ...item, dataUrl });
  }
  return out;
}

// ---------------------------------------------------------------------------
// HTML building helpers
// ---------------------------------------------------------------------------
type Cell =
  | string
  | {
      t: string;
      /** Set ONLY for fragments that were already escaped by this module. */
      html?: boolean;
      span?: number;
      center?: boolean;
      bold?: boolean;
      sub?: boolean;
      empty?: boolean;
    };

function tdHTML(cell: Cell): string {
  // Escape by default: record fields are untrusted. `html: true` is reserved
  // for fragments whose dynamic parts were already escaped by this module.
  const raw = typeof cell === 'string' ? cell : cell.t;
  const content = typeof cell !== 'string' && cell.html === true ? raw : esc(raw);
  const cls = typeof cell === 'string'
    ? ''
    : [
        cell.center ? 'c' : '',
        cell.bold ? 'b' : '',
        cell.sub ? 'sub' : '',
        cell.empty ? 'empty' : '',
      ]
        .filter(Boolean)
        .join(' ');
  return `<td${typeof cell !== 'string' && cell.span ? ` colspan="${cell.span}"` : ''}${cls ? ` class="${cls}"` : ''}>${content}</td>`;
}

function trHTML(cells: Cell[], cls = ''): string {
  return `<tr${cls ? ` class="${cls}"` : ''}>${cells.map(tdHTML).join('')}</tr>`;
}

function gridTable(opts: {
  title?: string;
  cols?: string[];
  colWidths?: string[];
  rows: Cell[][] | Cell[];
  tailRows?: Cell[][];
  titleClass?: string;
  tableClass?: string;
}): string {
  // The section title and the column headers live in a real <thead> so the
  // browser's print engine REPEATS them at the top of every page a long table
  // spills onto (otherwise a reader sees unlabelled columns on continuation
  // pages). <colgroup> must sit at table level, before the <thead>.
  const head: string[] = [];
  if (opts.title) {
    head.push(`<tr class="${esc(opts.titleClass || 'shrow')}"><td colspan="${opts.cols?.length || 99}" class="c">${esc(opts.title)}</td></tr>`);
  }
  if (opts.cols) {
    head.push(`<tr>${opts.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>`);
  }
  // Widths are also valid on a header-less 2-column metadata table (annexures).
  const widths = opts.colWidths || [];
  const colgroup = widths.length
    ? `<colgroup>${widths.map((w) => `<col style="width:${w}%">`).join('')}</colgroup>`
    : '';
  const body: Cell[][] = Array.isArray(opts.rows[0]) ? (opts.rows as Cell[][]) : [opts.rows as Cell[]];
  const bodyRows = body.map((row) => trHTML(row)).join('') + (opts.tailRows || []).map((row) => trHTML(row)).join('');
  const thead = head.length ? `<thead>${head.join('')}</thead>` : '';
  const cls = ['grid', opts.tableClass || ''].filter(Boolean).join(' ');
  return `<table class="${cls}">${colgroup}${thead}<tbody>${bodyRows}</tbody></table>`;
}

function wrapHtml(body: string, watermark: boolean, topMm: number): string {
  const wm = watermark
    ? '<div class="wm" aria-hidden="true">K S R C E</div>'
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>KSRCE Digital Mentor–Mentee System — Record Book</title>
<style>${printCss(topMm)}</style>
</head><body>
${wm}
<div class="content">
${body}
</div>
</body></html>`;
}

// ---------------------------------------------------------------------------
// Header / banner
// ---------------------------------------------------------------------------
// NOTE: there is deliberately no in-flow header builder. The college header is
// stamped into the reserved top band of EVERY rendered page with pdf-lib
// (stampPageFurniture) so it repeats on page 1 and every later page.

function bannerHtml(data: RecordBookData): string {
  const { student, currentMentor } = data;
  const acadExtra = [student.batch_name, student.year, student.section ? `Sec ${student.section}` : '']
    .filter(Boolean)
    .join(' • ');
  return `<div class="banner">
  <div class="brow"><span class="bname">STUDENT: ${esc(String(student.full_name || '').toUpperCase())}</span><span class="bname">REGISTER NO: ${esc(student.register_number || '')}</span></div>
  <div class="brow"><span>Department: B.E. ${esc(student.department_name)} (${esc(student.department_code)})</span><span>Academic Batch: ${esc(acadExtra)}</span></div>
  <div class="brow"><span>Residential: ${esc((student.residential_type || 'DAY SCHOLAR').replace('_', ' '))} &nbsp;|&nbsp; Blood Group: ${esc(student.blood_group || 'N/A')} &nbsp;|&nbsp; Mobile: ${esc(student.mobile_number || 'N/A')}</span><span>Active Mentor: ${esc(currentMentor ? currentMentor.mentor_name : 'Pending Allocation')}</span></div>
</div>`;
}

// ---------------------------------------------------------------------------
// Section: PERSONAL & FAMILY, SCHOOLING & ADMISSION (full mode)
// ---------------------------------------------------------------------------
function section1And2Html(data: RecordBookData): string {
  const { student, parent, school } = data;
  // Equal label/value tracks (19/31/19/31) on every row: labels never borrow
  // width from values, long emails wrap at punctuation only when needed, and
  // long school names wrap at spaces instead of being clipped.
  const infoWidths = ['19', '31', '19', '31'];
  const s1 = gridTable({
    title: '1. PERSONAL & FAMILY INFORMATION',
    cols: ['', '', '', ''],
    colWidths: infoWidths,
    tableClass: 'compact',
    rows: [
      [
        { t: 'Date of Birth:', bold: true },
        student.dob || 'Not specified',
        { t: 'Email Address:', bold: true },
        student.email || 'N/A',
      ],
      [
        { t: "Father's Name:", bold: true },
        parent?.father_name || 'N/A',
        { t: 'Father Contact & Job:', bold: true },
        `${parent?.father_contact || 'N/A'} (${parent?.father_occupation || 'N/A'})`,
      ],
      [
        { t: "Mother's Name:", bold: true },
        parent?.mother_name || 'N/A',
        { t: 'Mother Contact & Job:', bold: true },
        `${parent?.mother_contact || 'N/A'} (${parent?.mother_occupation || 'N/A'})`,
      ],
      [
        { t: 'Permanent Address:', bold: true },
        { t: student.address || 'KSRCE Campus / Tiruchengode', span: 3 },
      ],
    ],
  });

  const lateralRows: Cell[][] = [];
  if (school?.admission_type === 'LATERAL_ENTRY' && school?.lateral_entry) {
    lateralRows.push([
      { t: 'Lateral Entry College:', bold: true },
      school.lateral_entry.previousCollegeName || school.lateral_entry.previousInstitution || 'N/A',
      { t: 'Previous Course / Diploma:', bold: true },
      school.lateral_entry.previousCourseDiploma || school.lateral_entry.previousCourse || 'N/A',
    ]);
    lateralRows.push([
      { t: 'Previous Institution:', bold: true },
      school.lateral_entry.previousInstitution || 'N/A',
      { t: 'Qualification & Adm Year:', bold: true },
      `${school.lateral_entry.previousQualificationDetails || 'N/A'} (Adm: ${school.lateral_entry.admissionYear || 'N/A'})`,
    ]);
  }

  // Counselling-derived admissions are deliberately omitted from the printed
  // record. The stored admissionType JSON is untouched; only this PDF presentation
  // leaves the field out, so no counselling reference leaks through section 2.
  const admissionMode =
    school?.admission_type === 'LATERAL_ENTRY'
      ? 'LATERAL ENTRY'
      : school?.admission_type === 'MANAGEMENT'
        ? 'MANAGEMENT'
        : '';
  const cutoffRow: Cell[] = [
    { t: 'TNEA Cut-off Mark:', bold: true },
    admissionMode
      ? school?.cutoff_mark ? `${school.cutoff_mark} / 200` : 'N/A'
      : { t: school?.cutoff_mark ? `${school.cutoff_mark} / 200` : 'N/A', span: 3 },
  ];
  if (admissionMode) cutoffRow.push({ t: 'Admission Mode:', bold: true }, admissionMode);

  const s2 = gridTable({
    title: '2. SCHOOLING & ADMISSION PARTICULARS',
    cols: ['', '', '', ''],
    colWidths: infoWidths,
    tableClass: 'compact',
    rows: [
      [
        { t: '10th Mark:', bold: true },
        school?.tenth_mark ? `${school.tenth_mark}/500` : 'N/A',
        { t: '12th Mark:', bold: true },
        school?.twelfth_mark ? `${school.twelfth_mark}/600` : 'N/A',
      ],
      [
        { t: '10th School:', bold: true },
        school?.tenth_school || 'N/A',
        { t: '12th School:', bold: true },
        school?.twelfth_school || 'N/A',
      ],
      cutoffRow,
      ...lateralRows,
      [
        { t: 'Scholarship Details:', bold: true },
        { t: school?.scholarship_details || 'Nil', span: 3 },
      ],
    ],
  });

  return `${s1}${s2}`;
}

function semesterRowsHtml(data: RecordBookData): string {
  const { semesters, arrearStats } = data;
  const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((num): Cell[] => {
    const s = semesters.find((x: any) => x.semester_number === num);
    const arrearsCountDisplay = s && s.arrears_count !== undefined ? String(s.arrears_count) : '0';
    const subjectsDisplay = s ? (s.arrears_subjects || '—') : '—';
    const hasStanding = s ? Boolean(s.has_active_arrear || s.arrears_count > 0) : false;
    const statusDisplay = hasStanding ? 'Active Arrear' : 'Clear';
    return [
      { t: `Semester 0${num}`, bold: true },
      { t: s && s.cgpa > 0 ? s.cgpa.toFixed(2) : '-', center: true },
      { t: s && s.sgpa > 0 ? s.sgpa.toFixed(2) : '-', center: true },
      { t: arrearsCountDisplay, center: true },
      subjectsDisplay,
      statusDisplay,
    ];
  });
  return gridTable({
    title: `3. SEMESTER ACADEMIC PERFORMANCE (SEMESTERS 1 TO 8) — Active: ${arrearStats.activeArrearsCount} | Total History: ${arrearStats.historicalArrearsCount} | Cleared: ${arrearStats.clearedCount}`,
    cols: ['Semester', 'CGPA', 'SGPA', 'Arrears', 'Arrear Subjects', 'Status / Remarks'],
    colWidths: ['16', '10', '10', '12', '24', '28'],
    rows,
    titleClass: 'shrow',
  });
}

function arrearHistoryHtml(data: RecordBookData, sectionNo: number): string {
  const { arrearStats } = data;
  const rows: Cell[][] = arrearStats.arrearHistory.map((h: any) => [
    { t: h.subjectCode, bold: true },
    `Semester 0${h.originalSemester}`,
    `Attempt ${h.attempt || 1}`,
    h.status === 'CLEARED' ? (h.clearedInSemester ? `Semester 0${h.clearedInSemester}` : 'Cleared') : '—',
    h.clearedDate || '—',
    h.status === 'CLEARED' ? 'CLEARED' : 'ACTIVE ARREAR',
    h.remarks || '—',
  ]);
  return gridTable({
    title: `${sectionNo}. ARREAR HISTORY (Preserved Records) — Current Active: ${arrearStats.activeArrearsCount} | Total History: ${arrearStats.historicalArrearsCount} | Cleared: ${arrearStats.clearedCount}`,
    cols: ['Subject Code', 'Semester', 'Attempt', 'Cleared In', 'Cleared Date', 'Status', 'Remarks'],
    colWidths: ['18', '13', '10', '13', '15', '16', '15'],
    rows,
    titleClass: 'sheadrow',
  });
}

function internalAssessmentHtml(data: RecordBookData, label: string): string {
  const rows: Cell[][] = [];
  if (data.internalMarks.length === 0) {
    rows.push([
      { t: '—', center: true },
      { t: 'No internal assessment marks have been recorded for this student yet.', span: 5, empty: true },
    ]);
  } else {
    let lastSem = -1;
    for (const m of data.internalMarks as any[]) {
      if (m.semesterNumber !== lastSem) {
        lastSem = m.semesterNumber;
        rows.push([{ t: `Semester ${m.semesterNumber}`, span: 6, bold: true, sub: true }]);
      }
      const entered = [m.ia1, m.ia2, m.endSem].filter((v: any) => v != null) as number[];
      const total = entered.length > 0 ? entered.reduce((a, b) => a + b, 0) : null;
      rows.push([
        { t: m.subjectCode, bold: true },
        m.subjectName || '—',
        m.ia1 != null ? String(m.ia1) : '—',
        m.ia2 != null ? String(m.ia2) : '—',
        m.endSem != null ? String(m.endSem) : '—',
        total != null ? String(total) : '—',
      ]);
    }
  }
  const note =
    data.internalMarks.length > 0
      ? `<p class="note">"—" indicates the mark has not been recorded for that component. Total is the sum of the recorded components only.</p>`
      : '';
  const table = gridTable({
    title: label,
    cols: ['Subject Code', 'Subject Name', 'IA1 / 50', 'IA2 / 50', 'End Sem / 100', 'Total'],
    colWidths: ['17', '33', '12', '12', '14', '12'],
    rows,
    titleClass: 'shrow',
  });
  return `${table}${note}`;
}

function mentorLineageHtml(data: RecordBookData, sectionNo: number): string {
  const { mentorHistory, currentMentor } = data;
  // Designation sits under the mentor name as a sub-line: four columns instead
  // of five give long reassignment reasons the width they need without tall rows.
  const mentorCell = (name: string, designation: string): Cell => ({
    t: `${esc(name)}<div class="meta-line">${esc(designation || 'Faculty Mentor')}</div>`,
    html: true,
    bold: true,
  });
  const rows: Cell[][] =
    mentorHistory.length > 0
      ? mentorHistory.map((h: any, idx: number) => [
          { t: `#${idx + 1}`, center: true },
          mentorCell(h.mentor_name || 'Faculty Mentor', h.designation || 'Faculty Mentor'),
          { t: h.status || 'ACTIVE', center: true },
          h.change_reason || 'Initial Assignment',
        ])
      : [[
          { t: '1', center: true },
          mentorCell(currentMentor?.mentor_name || 'Assigned Mentor', currentMentor?.designation || 'Faculty Mentor'),
          { t: 'ACTIVE', center: true },
          'Initial Allocation',
        ]];
  return gridTable({
    title: `${sectionNo}. MENTOR ASSIGNMENT HISTORY`,
    cols: ['#', 'Mentor / Designation', 'Status', 'Reason / Allocation'],
    colWidths: ['6', '30', '14', '50'],
    rows,
    titleClass: 'shrow',
  });
}

function studentMentorInfoHtml(data: RecordBookData): string {
  const { student, currentMentor } = data;
  const acadExtra = [student.batch_name, student.year, student.section ? `Sec ${student.section}` : '']
    .filter(Boolean)
    .join(' • ');
  return gridTable({
    title: '1. STUDENT & MENTOR INFORMATION',
    cols: ['', '', '', ''],
    colWidths: ['19', '31', '19', '31'],
    tableClass: 'compact',
    rows: [
      [
        { t: 'Student Name:', bold: true },
        student.full_name,
        { t: 'Register Number:', bold: true },
        student.register_number,
      ],
      [
        { t: 'Department:', bold: true },
        `B.E. ${student.department_name} (${student.department_code})`,
        { t: 'Academic Batch:', bold: true },
        acadExtra || 'Not recorded',
      ],
      [
        { t: 'Active Mentor:', bold: true },
        currentMentor ? currentMentor.mentor_name : 'Pending Allocation',
        { t: 'Designation & Employee ID:', bold: true },
        currentMentor
          ? `${currentMentor.designation || 'Faculty Mentor'} (${currentMentor.employee_id || 'N/A'})`
          : 'N/A',
      ],
      [
        { t: 'Mentor Contact:', bold: true },
        currentMentor?.phone_number || 'N/A',
        { t: 'Mentor Assigned From:', bold: true },
        formatDocDate(currentMentor?.assigned_from) || 'N/A',
      ],
    ],
  });
}

/**
 * Saturday mentoring log only. Formal counselling records and their empty state
 * are deliberately NOT part of any generated PDF; the records stay untouched in
 * JSON storage and remain fully usable through their own APIs and forms.
 * Mentoring evidence is independent and is printed in its own neutral section.
 */
function saturdayMentoringHtml(data: RecordBookData, sectionNo: number): string {
  const meetingRows: Cell[][] =
    data.meetings.length > 0
      ? data.meetings.map((m: any) => [
          { t: formatDocDate(m.meeting_date), bold: true },
          { t: `${esc(m.meeting_time || '')}<div class="meta-line">${esc(m.location || '')}</div>`, html: true },
          { t: m.attendance_status || '', center: true },
          m.challenges_discussed || 'None reported',
          m.corrective_action || 'Regular mentoring guidance',
          m.mentor_remarks || 'Satisfactory',
        ])
      : [[{ t: 'No meetings logged yet.', span: 6, empty: true }]];

  return gridTable({
    title: `${sectionNo}. SATURDAY MENTORING LOG`,
    cols: ['Date', 'Time & Location', 'Attendance', 'Challenges Discussed', 'Corrective Action', 'Mentor Remarks'],
    // Attendance gets 14% (≈64pt of usable width) so its header no longer splits
    // into "Attendanc/e"; the two narrative columns keep enough room for prose.
    colWidths: ['12', '17', '14', '20', '20', '17'],
    rows: meetingRows,
    titleClass: 'shrow',
  });
}

/**
 * The complete, neutral Mentoring Evidence section: an audit table of every
 * record followed by the actual photographs. No counselling heading, column,
 * empty-state message or caption is emitted here.
 */
async function mentoringEvidenceHtml(data: RecordBookData, sectionNo: number): Promise<string> {
  const photos = await resolveEvidencePhotos(data);
  if (photos.length === 0) return '';

  const label = `${sectionNo}. MENTORING EVIDENCE`;
  const mentorName = data.currentMentor?.mentor_name || '';
  const metaRows: Cell[][] = photos.map(({ view }, index) => {
    const size = view.fileSize != null
      ? `${(Number(view.fileSize) / 1024).toFixed(1)} KB`
      : 'Size not recorded';
    return [
      { t: String(index + 1), center: true },
      { t: evidenceDate(view), bold: true },
      { t: String(view.discussionWith || '-') },
      {
        t: `${esc(view.fileName || '-')}<div class="meta-line">${esc(size)}</div>`,
        html: true,
      },
      {
        t: formatEvidenceTimestamp(view.captureTime || view.locationCapturedAt),
      },
      {
        t: `${esc(evidenceLocation(view))}<div class="meta-line">GPS ${esc(evidenceAccuracy(view))}</div>`,
        html: true,
      },
      { t: evidenceCapturedBy(view, mentorName) },
      { t: evidenceSourceLabel(view) },
    ];
  });

  const metaTable = gridTable({
    title: `${label} — ${photos.length} RECORD(S) ON FILE`,
    cols: ['#', 'Evidence Date', 'Discussion With', 'File Name / Size', 'Capture Time', 'Location / GPS Accuracy', 'Captured By / Mentor', 'Source'],
    colWidths: ['4', '11', '14', '21', '15', '16', '12', '7'],
    rows: metaRows,
    titleClass: 'shrow',
    tableClass: 'evidence-meta',
  });

  const cells: string[] = [];
  for (let i = 0; i < photos.length; i++) {
    const { caption, view, dataUrl } = photos[i];
    const frame = dataUrl
      ? `<img src="${dataUrl}" alt="${esc(view.fileName || 'mentoring evidence photo')}">`
      : `<span class="unavail">Photo file unavailable</span>`;
    const sizeLabel = view.fileSize != null ? ` — ${(Number(view.fileSize) / 1024).toFixed(1)} KB` : '';
    const details = [
      `<div class="photocap"><span class="n">${i + 1}.</span> ${esc(caption)}</div>`,
      `<div class="photocap">${esc(`${view.fileName || 'photo'}${sizeLabel}`)}</div>`,
    ];
    const capturedBy = evidenceCapturedBy(view, mentorName);
    if (capturedBy !== '-') {
      details.push(`<div class="photocap">Captured by: ${esc(capturedBy)}</div>`);
    }
    const location = evidenceLocation(view);
    if (location !== '-') {
      details.push(`<div class="photocap">Location: ${esc(location)}</div>`);
    }
    const accuracy = evidenceAccuracy(view);
    if (accuracy !== '-') {
      details.push(`<div class="photocap">GPS accuracy: ${esc(accuracy)}</div>`);
    }
    const uploadTime = formatEvidenceTimestamp(view.uploadedAt || view.serverUploadedAt);
    if (uploadTime !== '-') {
      details.push(`<div class="photocap">Uploaded: ${esc(uploadTime)}</div>`);
    }
    cells.push(`<td><div class="photoframe">${frame}</div>${details.join('')}</td>`);
  }

  // Rows of two. When the count is odd the final row deliberately emits only
  // one cell: no empty bordered card is drawn for a photo that does not exist.
  const bodyRows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    bodyRows.push(`<tr>${cells[i]}${cells[i + 1] || ''}</tr>`);
  }

  const recordedCount = new Set(
    (data.mentoringEvidence as any[]).map((v: any) => String(v?.evidenceId || '')).filter(Boolean)
  ).size;
  const note = photos.length < recordedCount
    ? `<p class="note">Only up to ${EMBED_LIMITS.photos} evidence photos can be carried in one record book; the first ${EMBED_LIMITS.photos} are shown. All ${recordedCount} record(s) remain stored and available in the mentoring portal.</p>`
    : '';

  // <thead> repeats the montage label if the photos span pages.
  const photoTable =
    `<table class="photos"><colgroup><col style="width:50%;"><col style="width:50%;"></colgroup>` +
    `<thead><tr class="shrow"><td colspan="2">MENTORING EVIDENCE PHOTOS — ${photos.length} PHOTO(S) ON RECORD</td></tr></thead>` +
    `<tbody>${bodyRows.join('')}</tbody></table>`;
  return `${metaTable}${photoTable}${note}`;
}

function monthlyProgressHtml(data: RecordBookData, sectionNo: number): string {
  if (data.mode !== 'full' || data.monthlyProgress.length === 0) return '';
  const rows: Cell[][] = data.monthlyProgress.map((p: any) => [
    { t: p.month_name || p.academic_year || '-', bold: true },
    { t: `Acad: ${esc(p.academic_rating)}/5<div class="small">${esc(p.academic_notes || '')}</div>`, html: true },
    { t: `Placement: ${esc(p.placement_rating)}/5<div class="small">${esc(p.placement_notes || '')}</div>`, html: true },
    { t: `E&amp;C: ${esc(p.ec_rating)}/5<div class="small">${esc(p.ec_notes || '')}</div>`, html: true },
    { t: `Innov: ${esc(p.innovation_rating)}/5<div class="small">${esc(p.innovation_notes || '')}</div>`, html: true },
    { t: `Skill: ${esc(p.skill_rating)}/5<div class="small">${esc(p.skill_notes || '')}</div>`, html: true },
  ]);
  return gridTable({
    title: `${sectionNo}. MONTHLY PROGRESS EVALUATION LEDGER`,
    cols: ['Period', 'Academic', 'Placement', 'Extra-Curricular', 'Innovation', 'Skill Development'],
    colWidths: ['14', '18', '18', '18', '16', '16'],
    rows,
    titleClass: 'shrow',
  });
}

function documentsSectionHtml(data: RecordBookData, sectionNo: number): string {
  const title = `${sectionNo}. STUDENT DOCUMENTS & CERTIFICATES – OFFICIAL ARCHIVE`;
  const uploadedCount = data.studentDocuments.filter((d: any) => !d.is_system_form).length;

  // Honest compact state: with no documents at all there is no annexure to
  // promise and nothing to verify, so print one short status row and stop.
  if (data.studentDocuments.length === 0) {
    return gridTable({
      title,
      cols: ['Archive Status'],
      colWidths: ['100'],
      tableClass: 'compact',
      rows: [[{ t: 'No documents on record.', empty: true }]],
      titleClass: 'shrow',
    });
  }

  const table = gridTable({
    title,
    cols: ['#', 'Document Name', 'Type / Category', 'Event / Details', 'Upload Date', 'Status'],
    // Wide name/event tracks wrap at spaces (or inside a long filename only when
    // necessary) instead of truncating the official archive entry.
    colWidths: ['5', '28', '16', '29', '12', '10'],
    rows: data.studentDocuments.map((d: any, i: number) => [
      { t: String(i + 1), center: true },
      { t: d.title, bold: true },
      { t: `${esc(d.document_type)}<div class="meta-line">${esc(d.category)}</div>`, html: true },
      d.event_details,
      { t: d.uploaded_on, center: true },
      { t: d.verification_status, center: true },
    ]),
    titleClass: 'shrow',
  });
  // Only mention annexures when at least one student-uploaded file exists.
  // A system form alone still has no annexure to reproduce.
  const note = uploadedCount > 0
    ? `<p class="note">${uploadedCount} student-uploaded document(s) on record. Certificate scans are reproduced in full as annexures following the signed record. Verification is carried out by the assigned mentor / administrator.</p>`
    : '';
  return `${table}${note}`;
}

async function documentAnnexurePagesHtml(data: RecordBookData): Promise<string> {
  const resolved = await resolveDocumentFiles(data);
  const pages: string[] = [];
  for (const img of resolved.images) {
    const d = img.d;
    // A label/value table (26/74) replaces the old single run-on metadata line:
    // long document names and event details wrap inside their own value cell.
    const meta = gridTable({
      colWidths: ['26', '74'],
      tableClass: 'annexure-meta',
      rows: [
        [{ t: 'Student', bold: true }, data.student.full_name],
        [{ t: 'Register Number', bold: true }, data.student.register_number],
        [{ t: 'Document Name', bold: true }, d.title],
        [{ t: 'Stored File', bold: true }, d.file_name],
        [{ t: 'Type / Category', bold: true }, `${d.document_type} / ${d.category}`],
        [{ t: 'Event / Details', bold: true }, d.event_details],
        [{ t: 'Uploaded', bold: true }, d.uploaded_on],
        [{ t: 'Verification Status', bold: true }, d.verification_status],
        [{ t: 'File Type / Size', bold: true }, `${d.file_type} / ${Number(d.file_size || 0)} bytes`],
      ],
    });
    pages.push(`<section class="annexure">
  <div class="annexhead">ANNEXURE IMAGE – ${esc(d.title)}</div>
  ${meta}
  <div class="anneximg"><img src="${img.dataUrl}" alt="${esc(d.file_name)}"></div>
</section>`);
  }
  if (resolved.notEmbedded.length > 0) {
    const notice = gridTable({
      cols: ['Document', 'Reason the annexure could not be produced'],
      colWidths: ['24', '76'],
      rows: resolved.notEmbedded.map((n) => [
        { t: n.name, bold: true },
        n.reason,
      ]),
      titleClass: 'shrow',
    });
    pages.push(`<section class="annexure">
  <div class="annexhead">ANNEXURE EMBEDDING NOTICE</div>
  <p class="note">Every certificate above is reproduced in full as an annexure. The entries below are the only exceptions: they are registered in the documents section but their file could not be read at generation time. The file name and the exact reason are stated for each one.</p>
  ${notice}
</section>`);
  }
  return pages.join('');
}

/**
 * Invisible, geometry-identical spacer for the signature block.
 *
 * The VISIBLE signatures are drawn onto the final page by `stampPageFurniture`
 * (pdf-lib) so they rest near the bottom of the page. This HTML copy keeps the
 * exact same box, hidden with `.sig-reserve`, so the paginator still reserves
 * the block's height: the visible content on the last page therefore always
 * ends above the drawn signature band (never overlapped) and the document's
 * page count is unchanged.
 */
function signatureBlockHtml(): string {
  return `<div class="signatures sig-reserve" aria-hidden="true">
  <div class="sigrow">
    <div class="sigcol"><div class="sigline"></div><div class="sigcap">Signature of Mentee</div></div>
    <div class="sigcol"><div class="sigline"></div><div class="sigcap">Signature of Mentor</div></div>
    <div class="sigcol"><div class="sigline"></div><div class="sigcap">Head of Department</div></div>
    <div class="sigcol"><div class="sigline"></div><div class="sigcap">Principal / Dean</div></div>
  </div>
</div>`;
}

// ---------------------------------------------------------------------------
// Full document assembly
// ---------------------------------------------------------------------------
export interface RecordBookHtmlOptions {
  /** Render the K S R C E watermark as the CSS background layer. Default true. */
  watermark?: boolean;
}

/**
 * The document title printed in the repeating page header.
 *
 * The full Record Book deliberately has NO printed title (the heading
 * "OFFICIAL DIGITAL MENTOR–MENTEE RECORD BOOK" was removed by request), so this
 * returns an empty string for `full`; `stampPageFurniture` then skips that line
 * and the header band stays compact. The other two document types keep their
 * own titles.
 */
export function docTitleFor(mode: StudentPdfMode): string {
  return mode === 'internal'
    ? 'OFFICIAL INTERNAL ASSESSMENT REPORT'
    : mode === 'mentor-documents'
      ? 'MENTORING RECORDS & DOCUMENT ARCHIVE'
      : '';
}

/**
 * Height (mm) of the reserved institutional header band — i.e. the `@page` top
 * margin and the y of the header divider. Delegates to the shared header spec
 * (institutional-header.ts) so the Chrome-rendered record book, the annexure
 * cover sheets and the legacy jsPDF fallback all reserve the identical band:
 * the two reports that still print a document-title line need 35mm, while the
 * full Record Book has no title line, so its band shrinks to 31.5mm.
 */
export function headerBandMm(mode: StudentPdfMode): number {
  return sharedHeaderBandMm(!!docTitleFor(mode));
}

/** y (mm, from the page top) of the header divider for a mode's header band. */
export function headerRuleMm(mode: StudentPdfMode): number {
  return sharedHeaderRuleMm(!!docTitleFor(mode));
}

export async function buildRecordBookHtml(data: RecordBookData, opts: RecordBookHtmlOptions = {}): Promise<string> {
  const watermark = opts.watermark !== false;
  const { mode } = data;
  const parts: string[] = [];

  // Optional sections are numbered only when they are actually printed. With
  // counselling removed, the printed sequence is always contiguous: no empty
  // placeholder section is emitted merely to preserve an old number.
  const hasArrearHistory = mode === 'full' && (data.arrearStats.arrearHistory?.length || 0) > 0;
  const hasMonthlyProgress = mode === 'full' && data.monthlyProgress.length > 0;

  parts.push(bannerHtml(data));

  // Sections 1–3 are fixed. From section 4 onward the counter advances only for
  // sections that are emitted, so the printed sequence is always contiguous.
  let nextNo = 4;
  if (mode === 'full') {
    parts.push(section1And2Html(data));
    parts.push(semesterRowsHtml(data));
    if (hasArrearHistory) parts.push(arrearHistoryHtml(data, nextNo++));
    parts.push(internalAssessmentHtml(data, `${nextNo++}. INTERNAL ASSESSMENT MARKS`));
    parts.push(mentorLineageHtml(data, nextNo++));
  } else if (mode === 'mentor-documents') {
    parts.push(studentMentorInfoHtml(data));
  } else {
    // internal
    parts.push(internalAssessmentHtml(data, '1. INTERNAL ASSESSMENT MARKS (IA1 / 50 • IA2 / 50 • END SEMESTER / 100)'));
  }

  if (mode !== 'internal') {
    // In full mode `nextNo` is the number after the mentor table (normally 7);
    // the focused mentor-documents sequence starts its Saturday log at 2.
    const meetingNo = mode === 'full' ? nextNo : 2;
    parts.push(saturdayMentoringHtml(data, meetingNo));
    nextNo = meetingNo + 1;

    // Mentoring evidence is neutral and independent: every record linked to the
    // student is pictured here, whatever workflow uploaded it. No counselling
    // section or caption is restored, and no number is emitted when no evidence
    // exists.
    const evidence = await mentoringEvidenceHtml(data, nextNo);
    if (evidence) {
      parts.push(evidence);
      nextNo++;
    }
    if (hasMonthlyProgress) parts.push(monthlyProgressHtml(data, nextNo++));
    parts.push(documentsSectionHtml(data, nextNo));
    parts.push(await documentAnnexurePagesHtml(data));
  }

  parts.push(signatureBlockHtml());
  return wrapHtml(parts.join('\n'), watermark, headerBandMm(mode));
}

// ---------------------------------------------------------------------------
// PDF annexure append (pdf-lib) — mirrors the legacy jsPDF annexure sheets
// ---------------------------------------------------------------------------
async function appendPdfAnnexures(
  baseBytes: Uint8Array,
  data: RecordBookData,
  annexurePdfs: AnnexPdf[]
): Promise<{ bytes: Uint8Array; basePageCount: number }> {
  const reportDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const merged = await PDFDocument.load(baseBytes);
  const basePageCount = merged.getPageCount();

  if (annexurePdfs.length === 0) {
    return { bytes: baseBytes, basePageCount };
  }

  // Every generated cover sheet is one page; the uploaded certificate pages that
  // follow are copied verbatim. Knowing the final total up front lets each cover
  // sheet print the same "Page X of Y" footer as the Chrome-rendered pages.
  let totalPages = basePageCount;
  for (const item of annexurePdfs) totalPages += 1 + item.pages;
  let nextCoverPage = basePageCount + 1;

  for (const [idx, item] of annexurePdfs.entries()) {
    const sheet = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const sw = sheet.internal.pageSize.getWidth();
    const sh = sheet.internal.pageSize.getHeight();
    const sm = 12;

    // Institutional header from the shared spec, with the annexure label as the
    // header's title line (the annexure label sits below the college name).
    drawInstitutionalHeaderJsPdf(sheet, { logoBase64 }, { sideMm: sm, hasTitle: true, title: `Annexure ${idx + 1}` });

    let y = 38;
    sheet.setFont('helvetica', 'bold');
    sheet.setFontSize(11);
    sheet.setTextColor(HEADER_COLORS.navy.r, HEADER_COLORS.navy.g, HEADER_COLORS.navy.b);
    sheet.text(`ANNEXURE ${idx + 1} OF ${annexurePdfs.length} - ${item.meta.title}`, sm, y, { maxWidth: sw - sm * 2 });
    y += 9;

    const detailRows: string[][] = [
      ['Student', data.student.full_name],
      ['Register Number', data.student.register_number],
      ['Document Name', item.meta.title],
      ['Stored File', item.meta.file_name],
      ['Type / Category', `${item.meta.document_type} / ${item.meta.category}`],
      ['Event / Details', item.meta.event_details],
      ['Upload Date', item.meta.uploaded_on],
      ['Verification Status', item.meta.verification_status],
      ['File Type / Size', `${item.meta.file_type} / ${item.meta.file_size} bytes`],
      ['Pages Reproduced', String(item.pages)],
    ];

    autoTable(sheet, {
      startY: y,
      margin: { left: sm, right: sm },
      theme: 'grid',
      body: detailRows.map(([k, v]) => [
        { content: k, styles: { fontStyle: 'bold', fillColor: [248, 249, 250] } },
        String(v || 'N/A'),
      ]),
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      columnStyles: { 0: { cellWidth: 46 } },
    });

    y = (sheet as any).lastAutoTable.finalY + 8;
    sheet.setFont('helvetica', 'italic');
    sheet.setFontSize(7.5);
    sheet.setTextColor(100, 100, 100);
    // Name the real upload channel: certificates uploaded through My Progress &
    // Achievements live in a different store from Student Documents uploads, and
    // the cover sheet must not claim the wrong origin.
    const uploadChannel =
      item.meta.source === 'PROGRESS' ? 'My Progress & Achievements' : 'Student Documents';
    sheet.text(
      `The following ${item.pages} page(s) are a verbatim reproduction of the document uploaded by the student through ${uploadChannel} on ${item.meta.uploaded_on}.`,
      sm,
      y,
      { maxWidth: sw - sm * 2 }
    );

    sheet.setDrawColor(210, 210, 210);
    sheet.setLineWidth(0.4);
    sheet.line(sm, sh - 12, sw - sm, sh - 12);
    sheet.setFontSize(7.5);
    sheet.setTextColor(120, 120, 120);
    sheet.text(
      `KSRCE Digital Mentor-Mentee System | Reg No: ${data.student.register_number} | Generated on: ${reportDate}`,
      sm,
      sh - 8
    );
    const pageLabel = `Page ${nextCoverPage} of ${totalPages}`;
    sheet.setFont('helvetica', 'normal');
    sheet.text(pageLabel, sw - sm, sh - 8, { align: 'right' });

    const sheetDoc = await PDFDocument.load(sheet.output('arraybuffer'));
    const sheetPages = await merged.copyPages(sheetDoc, sheetDoc.getPageIndices());
    sheetPages.forEach((p) => merged.addPage(p));

    const srcDoc = item.doc;
    const srcPages = await merged.copyPages(srcDoc, srcDoc.getPageIndices());
    srcPages.forEach((p) => merged.addPage(p));
    nextCoverPage += 1 + item.pages;
  }

  return { bytes: new Uint8Array(await merged.save()), basePageCount };
}

// ---------------------------------------------------------------------------
// Per-page "furniture": the repeating institutional HEADER (page 1 AND every
// later page, including pages produced by long tables / image montages) plus
// the FOOTER ("… | Reg No: … | Generated on: …" + "Page X of Y").
//
// Chrome's print engine supports neither @page margin boxes nor a fixed header
// that reserves its own space, so a real top margin (headerBandMm) is reserved
// and the header is drawn into that band
// with pdf-lib on every rendered page. Stamped onto the Chrome-rendered
// document pages only — appended verbatim PDF annexure pages and their jsPDF
// sheets keep their own native layout (limit = basePageCount).
// ---------------------------------------------------------------------------
interface PageFurnitureInput {
  registerNumber: string;
  docTitle: string;
  mode: StudentPdfMode;
  /** Stamp only the first `upToIndex` pages (the Chrome-rendered document). */
  upToIndex: number;
}

async function stampPageFurniture(pdfBytes: Uint8Array, input: PageFurnitureInput): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes);
  const pageCount = doc.getPageCount();
  const limit = Math.min(input.upToIndex, pageCount);
  if (limit <= 0) return pdfBytes;

  const helv = await doc.embedFont(StandardFonts.Helvetica);
  const helvBold = await doc.embedFont(StandardFonts.HelveticaBold);
  let logo: Awaited<ReturnType<typeof doc.embedPng>> | null = null;
  if (logoPngBytes) {
    try {
      logo = await doc.embedPng(logoPngBytes);
    } catch {
      logo = null; // logo is optional; the header still renders without it
    }
  }

  const mm = 2.83465; // 1 mm in PDF points
  const side = 12 * mm;
  const reportDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  for (let i = 0; i < limit; i++) {
    const page = doc.getPage(i);
    const { width } = page.getSize();

    // ---- Repeating institutional header (from the ONE shared spec) ----
    // The full Record Book prints no document-title line, so hasTitle is false
    // and the band stays compact; the other modes pass their own title.
    drawInstitutionalHeaderPdfLib(
      page,
      { helv, helvBold, logo },
      { sideMm: 12, hasTitle: input.docTitle.length > 0, title: input.docTitle }
    );

    // ---- Footer (legacy position/format) ----
    const rule = rgb(HEADER_COLORS.rule.r / 255, HEADER_COLORS.rule.g / 255, HEADER_COLORS.rule.b / 255);
    const grayText = rgb(HEADER_COLORS.gray.r / 255, HEADER_COLORS.gray.g / 255, HEADER_COLORS.gray.b / 255);
    const yLine = 12 * mm; // 12 mm from the BOTTOM (pdf-lib y is bottom-anchored)
    const yText = 8 * mm; // 8 mm from the bottom
    page.drawLine({ start: { x: 14 * mm, y: yLine }, end: { x: width - 14 * mm, y: yLine }, thickness: 0.4, color: rule });
    page.drawText(`KSRCE Digital Mentor-Mentee System | Reg No: ${input.registerNumber} | Generated on: ${reportDate}`, {
      x: 14 * mm,
      y: yText,
      size: 7.5,
      font: helv,
      color: grayText,
    });
    const suffix = `Page ${i + 1} of ${pageCount}`;
    const suffixWidth = helv.widthOfTextAtSize(suffix, 7.5);
    page.drawText(suffix, { x: width - 14 * mm - suffixWidth, y: yText, size: 7.5, font: helv, color: grayText });
  }

  // ---- Institutional signature block (bottom of the FINAL rendered page) ----
  // The "INSTITUTIONAL VERIFICATION & DIGITAL ENDORSEMENT" heading was removed
  // by request; only the signing lines + captions remain. signatureBlockHtml()
  // emits an invisible, geometry-identical placeholder so the paginator reserves
  // exactly this band; the visible block is drawn here, anchored near the page
  // bottom, so a short last page reads as a complete signed document instead of
  // "content crammed at the top with a void under the signatures". Because the
  // placeholder reserved the room, the visible content on the final page always
  // ends above the band drawn below.
  {
    const last = doc.getPage(limit - 1);
    const { width } = last.getSize();
    const contentW = width - side * 2;
    const sigLineColor = rgb(124 / 255, 135 / 255, 154 / 255);
    const sigCapColor = rgb(68 / 255, 76 / 255, 86 / 255);
    const lineY = 30 * mm;
    const captionY = 24 * mm;
    const captions = ['Signature of Mentee', 'Signature of Mentor', 'Head of Department', 'Principal / Dean'];
    const colW = contentW * 0.23;
    const gap = (contentW - colW * 4) / 3;
    for (let i = 0; i < captions.length; i++) {
      const x = side + i * (colW + gap);
      last.drawLine({ start: { x, y: lineY }, end: { x: x + colW, y: lineY }, thickness: 0.6, color: sigLineColor });
      last.drawText(captions[i], { x, y: captionY, size: 8.3, font: helv, color: sigCapColor });
    }
  }
  return new Uint8Array(await doc.save());
}

// ---------------------------------------------------------------------------
// Public entry: HTML/CSS → PDF
// ---------------------------------------------------------------------------
export async function renderRecordBookHtmlToPdf(
  data: RecordBookData,
  opts: RecordBookHtmlOptions = {}
): Promise<Uint8Array | null> {
  if (!isHtmlPdfRendererAvailable()) return null;
  try {
    const html = await buildRecordBookHtml(data, opts);
    const base = await renderHtmlToPdfBuffer(html);
    if (!base) return null;

    // PDF annexures (uploaded certificate PDFs) are appended exactly like the
    // legacy renderer does; images were inlined by the HTML itself.
    //
    // `internal` is a marks-only report: `buildRecordBookHtml` renders no
    // documents section for it, so its annexures must not be appended either —
    // the appended pages are the continuation of that section. The legacy jsPDF
    // renderer already guards both together; this keeps the two renderers
    // consistent (and stops the unified certificate archive from leaking into
    // the internal marks report).
    const pdfAnnexures =
      data.mode === 'internal' ? [] : (await resolveDocumentFiles(data)).pdfs;
    const appended = await appendPdfAnnexures(base, data, pdfAnnexures);
    const finalBytes = await stampPageFurniture(appended.bytes, {
      registerNumber: data.student.register_number,
      docTitle: docTitleFor(data.mode),
      mode: data.mode,
      upToIndex: appended.basePageCount,
    });
    return finalBytes;
  } catch (err) {
    console.error('[record-book-html] generation failed, falling back to jsPDF:', (err as Error)?.message);
    return null;
  }
}

/** Re-exported so the tests can generate record books directly. */
export { collectRecordBookData, formatDocDate };
export type { RecordBookData, StudentPdfMode };