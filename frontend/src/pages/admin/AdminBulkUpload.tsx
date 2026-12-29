import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  formatRetryAfter,
  type BulkPreviewRow,
  type BulkValidationResponse,
  type BulkImportResultRow,
  type BulkImportResponse,
  type DetectedDepartment,
  type FacultyDepartmentMapping,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../../components/common/Modal';
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Search,
  Check,
  Info,
  ShieldCheck,
  Eye,
  PlayCircle,
} from 'lucide-react';

type UploadTarget = 'STUDENTS' | 'FACULTY';
type StepKey = 'UPLOAD' | 'PREVIEW' | 'VALIDATE' | 'IMPORT';
type StatusFilter = 'ALL' | 'VALID' | 'INVALID' | 'DUPLICATE' | 'ALREADY_EXISTS';

const STEPS: Array<{ key: StepKey; label: string }> = [
  { key: 'UPLOAD', label: 'Upload' },
  { key: 'PREVIEW', label: 'Preview' },
  { key: 'VALIDATE', label: 'Validate' },
  { key: 'IMPORT', label: 'Import' },
];

const STATUS_BADGE: Record<string, string> = {
  VALID: 'badge-success',
  INVALID: 'badge-danger',
  DUPLICATE: 'badge-warning',
  ALREADY_EXISTS: 'badge-info',
};

const STATUS_LABEL: Record<string, string> = {
  VALID: 'Valid',
  INVALID: 'Invalid',
  DUPLICATE: 'Duplicate',
  ALREADY_EXISTS: 'Already Exists',
};

const DEPT_STATUS_BADGE: Record<DetectedDepartment['status'], string> = {
  MATCHED: 'badge-success',
  MAPPED: 'badge-info',
  UNMATCHED: 'badge-danger',
};

const DEPT_STATUS_LABEL: Record<DetectedDepartment['status'], string> = {
  MATCHED: 'Matched',
  MAPPED: 'Admin-mapped',
  UNMATCHED: 'Unmatched',
};

const RESULT_BADGE: Record<BulkImportResultRow['status'], string> = {
  Imported: 'badge-success',
  Skipped: 'badge-warning',
  Failed: 'badge-danger',
};

const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const AdminBulkUpload: React.FC = () => {
  const toast = useToast();

  const [activeTarget, setActiveTarget] = useState<UploadTarget>('STUDENTS');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);
  const [retryCountdown, setRetryCountdown] = useState(0);

  // Synchronous in-flight guards prevent accidental double-clicks before React re-renders
  const validatingRef = useRef(false);
  const mappingRef = useRef(false);
  const importingRef = useRef(false);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCountdown]);

  const [previewData, setPreviewData] = useState<BulkValidationResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [importResult, setImportResult] = useState<BulkImportResponse | null>(null);

  const [departmentMappings, setDepartmentMappings] = useState<FacultyDepartmentMapping[]>([]);
  const [mappingTarget, setMappingTarget] = useState<DetectedDepartment | null>(null);
  const [mappingAction, setMappingAction] = useState<'map' | 'create'>('map');
  const [mappingDepartmentId, setMappingDepartmentId] = useState('');
  const [mappingCode, setMappingCode] = useState('');
  const [mappingName, setMappingName] = useState('');
  const [mappingConfirm, setMappingConfirm] = useState(false);
  const [isApplyingMapping, setIsApplyingMapping] = useState(false);

  const resetFlow = () => {
    setSelectedFile(null);
    setPreviewData(null);
    setImportResult(null);
    setSearchQuery('');
    setStatusFilter('ALL');
    setIsDragging(false);
    setDepartmentMappings([]);
    setMappingTarget(null);
    setMappingConfirm(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleTargetSwitch = (target: UploadTarget) => {
    if (target === activeTarget) return;
    setActiveTarget(target);
    resetFlow();
  };

  const handleDownloadTemplate = async (format: 'xlsx' | 'csv') => {
    setIsDownloadingTemplate(true);
    try {
      if (activeTarget === 'STUDENTS') {
        await api.bulkUpload.downloadStudentTemplate(format);
        toast.success(`Student ${format.toUpperCase()} template downloaded.`);
      } else {
        await api.bulkUpload.downloadFacultyTemplate(format);
        toast.success(`Faculty ${format.toUpperCase()} template downloaded.`);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to download template.');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const validateAndSetFile = (file: File) => {
    const isXlsx = file.name.toLowerCase().endsWith('.xlsx');
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    if (!isXlsx && !isCsv) {
      toast.error('Only .xlsx and .csv files are supported.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error('File size exceeds the 10 MB limit.');
      return;
    }
    setSelectedFile(file);
    setPreviewData(null);
    setImportResult(null);
    setDepartmentMappings([]);
    setMappingTarget(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) validateAndSetFile(file);
  };

  const handleDropzoneKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleClearFile = () => {
    resetFlow();
  };

  const handleValidateFile = async () => {
    if (validatingRef.current || retryCountdown > 0) return;
    if (!selectedFile) {
      toast.error('Please select an .xlsx or .csv file first.');
      return;
    }
    validatingRef.current = true;
    setIsValidating(true);
    try {
      const response =
        activeTarget === 'STUDENTS'
          ? await api.bulkUpload.validateStudents(selectedFile)
          : await api.bulkUpload.validateFaculty(selectedFile, departmentMappings);

      if (response.success && response.data) {
        setPreviewData(response.data);
        setImportResult(null);
        setStatusFilter('ALL');
        setSearchQuery('');
        const s = response.data.summary;
        toast.success(
          `Validated ${s.totalRows} row${s.totalRows === 1 ? '' : 's'} — ${s.validRows} ready to import.`
        );
      } else {
        toast.error(response.message || 'Validation failed.');
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.statusCode === 429 && err.retryAfterSeconds) {
        setRetryCountdown(err.retryAfterSeconds);
      }
      toast.error(err.message || 'Validation failed. Please check the Excel file format.');
    } finally {
      validatingRef.current = false;
      setIsValidating(false);
    }
  };

  const openMappingModal = (detected: DetectedDepartment) => {
    const existing = departmentMappings.find(
      (m) => m.source.trim().toLowerCase() === detected.rawName.trim().toLowerCase()
    );
    setMappingTarget(detected);
    setMappingAction(existing?.action ?? 'map');
    setMappingDepartmentId(existing?.action === 'map' ? existing.departmentId : '');
    setMappingCode(existing?.action === 'create' ? existing.code : '');
    setMappingName(existing?.action === 'create' ? existing.name : detected.canonicalName || detected.rawName);
    setMappingConfirm(false); // every create needs a fresh, explicit confirmation
  };

  const applyDepartmentMapping = async () => {
    if (!selectedFile || !mappingTarget) return;
    if (mappingAction === 'map' && !mappingDepartmentId) {
      toast.error('Choose the existing department to map this uploaded value to.');
      return;
    }
    if (mappingAction === 'create') {
      if (!mappingCode.trim() || !mappingName.trim()) {
        toast.error('Department code and name are required.');
        return;
      }
      if (!mappingConfirm) {
        toast.error('Confirm the new department before it can be created.');
        return;
      }
    }

    const mapping: FacultyDepartmentMapping =
      mappingAction === 'map'
        ? { source: mappingTarget.rawName, action: 'map', departmentId: mappingDepartmentId }
        : {
            source: mappingTarget.rawName,
            action: 'create',
            code: mappingCode.trim(),
            name: mappingName.trim(),
            confirm: true,
          };
    const sameKey = (m: FacultyDepartmentMapping) =>
      m.source.trim().toLowerCase() === mapping.source.trim().toLowerCase();
    const nextMappings = [...departmentMappings.filter((m) => !sameKey(m)), mapping];

    if (mappingRef.current || retryCountdown > 0) return;
    mappingRef.current = true;
    setIsApplyingMapping(true);
    try {
      const response = await api.bulkUpload.validateFaculty(selectedFile, nextMappings);
      if (response.success && response.data) {
        setPreviewData(response.data);
        setDepartmentMappings(nextMappings);
        setMappingTarget(null);
        const s = response.data.summary;
        toast.success(
          `Department mapping applied — ${s.validRows} row${s.validRows === 1 ? '' : 's'} ready to import.`
        );
      } else {
        toast.error(response.message || 'Department mapping failed.');
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.statusCode === 429 && err.retryAfterSeconds) {
        setRetryCountdown(err.retryAfterSeconds);
      }
      toast.error(err.message || 'Department mapping failed.');
    } finally {
      mappingRef.current = false;
      setIsApplyingMapping(false);
    }
  };

  const handleConfirmImport = async () => {
    if (importingRef.current || retryCountdown > 0) return;
    if (!previewData || previewData.rows.length === 0) return;
    importingRef.current = true;
    setShowConfirmModal(false);
    setIsImporting(true);
    try {
      const response =
        activeTarget === 'STUDENTS'
          ? await api.bulkUpload.importStudents(previewData.rows)
          : await api.bulkUpload.importFaculty(previewData.rows);

      if (response.success && response.data) {
        setImportResult(response.data);
        toast.success(`Bulk import completed: ${response.data.summary.imported} records imported.`);
      } else {
        toast.error(response.message || 'Import failed.');
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.statusCode === 429 && err.retryAfterSeconds) {
        setRetryCountdown(err.retryAfterSeconds);
      }
      toast.error(err.message || 'Failed to execute import.');
    } finally {
      importingRef.current = false;
      setIsImporting(false);
    }
  };

  const handleDownloadErrorReport = async () => {
    // Only records that failed validation should be included in the report
    let invalidRowsToReport: (BulkPreviewRow | BulkImportResultRow)[] = [];
    if (previewData && previewData.rows) {
      invalidRowsToReport = previewData.rows.filter((r) => r.status === 'INVALID');
    } else if (importResult && importResult.results) {
      invalidRowsToReport = importResult.results.filter((r) => r.status === 'Failed');
    }

    if (invalidRowsToReport.length === 0) {
      toast.info('No invalid records found in this upload.');
      return;
    }

    setIsDownloadingReport(true);
    try {
      await api.bulkUpload.downloadErrorReport(invalidRowsToReport, activeTarget);
      toast.success('Invalid records report downloaded.');
    } catch (err: any) {
      toast.error(err.message || 'Failed to download invalid records report.');
    } finally {
      setIsDownloadingReport(false);
    }
  };

  /* ---- Derived view state ---------------------------------------------- */

  const summary = previewData?.summary;
  const hasResult = importResult !== null;
  const departmentResolution =
    activeTarget === 'FACULTY' && !hasResult ? previewData?.departments : undefined;
  const hasUnmappedDepartments = (departmentResolution?.unmatched ?? 0) > 0;

  const activeStepIndex = hasResult
    ? 3
    : previewData
    ? 2
    : selectedFile
    ? 1
    : 0;

  const counts = useMemo(
    () => ({
      ALL: previewData?.rows.length ?? 0,
      VALID: summary?.validRows ?? 0,
      INVALID: summary?.invalidRows ?? 0,
      DUPLICATE: summary?.duplicateRows ?? 0,
      ALREADY_EXISTS: summary?.existingRecords ?? 0,
    }),
    [previewData, summary]
  );

  const filteredRows = useMemo(() => {
    const rows = previewData?.rows ?? [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (statusFilter !== 'ALL' && row.status !== statusFilter) return false;
      if (!q) return true;
      const raw = row.rawData || {};
      return (
        row.name.toLowerCase().includes(q) ||
        row.identifier.toLowerCase().includes(q) ||
        row.department.toLowerCase().includes(q) ||
        String(raw.academicYear || '').toLowerCase().includes(q) ||
        String(raw.emailAddress || raw.email || '').toLowerCase().includes(q) ||
        String(raw.studentName || raw.fullName || '').toLowerCase().includes(q)
      );
    });
  }, [previewData, searchQuery, statusFilter]);

  const invalidPreviewRows = useMemo(
    () => (previewData?.rows ?? []).filter((r) => r.status === 'INVALID'),
    [previewData]
  );

  const invalidResultRows = useMemo(
    () => (importResult?.results ?? []).filter((r) => r.status === 'Failed'),
    [importResult]
  );

  const invalidCount = hasResult
    ? invalidResultRows.length
    : invalidPreviewRows.length;

  const targetLabel = activeTarget === 'STUDENTS' ? 'Students' : 'Faculty / Mentors';

  /* ---- Render ----------------------------------------------------------- */

  return (
    <div>
      {/* Page header */}
      <header className="bu-page-header">
        <div>
          <h1 className="bu-page-title">
            <span className="bu-page-title-icon" aria-hidden="true">
              <Upload size={22} />
            </span>
            Bulk Import Management
          </h1>
          <p className="bu-page-sub">
            Import {targetLabel} in bulk from Excel (<strong>.xlsx</strong>) or CSV (<strong>.csv</strong>).
            Every row is validated and previewed before anything is written — existing records are
            never overwritten automatically.
          </p>
        </div>
        <span className="bu-admin-chip">
          <ShieldCheck size={14} aria-hidden="true" /> Admin only
        </span>
      </header>

      {/* Target selector cards */}
      <div className="bu-selector-grid" role="radiogroup" aria-label="Choose what to import">
        <button
          type="button"
          role="radio"
          aria-checked={activeTarget === 'STUDENTS'}
          aria-pressed={activeTarget === 'STUDENTS'}
          className="bu-selector-card"
          onClick={() => handleTargetSwitch('STUDENTS')}
        >
          <span className="bu-selector-emoji" aria-hidden="true">
            🎓
          </span>
          <span className="bu-selector-body">
            <span className="bu-selector-title">
              Students
              {activeTarget === 'STUDENTS' && (
                <span className="bu-selector-active-tag">Selected</span>
              )}
            </span>
            <span className="bu-selector-desc">
              26-column student sheet: basic info (including mandatory Academic Year), family details
              and schooling/admission particulars. Creates student profiles, login accounts and
              8-semester record books.
            </span>
          </span>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={activeTarget === 'FACULTY'}
          aria-pressed={activeTarget === 'FACULTY'}
          className="bu-selector-card"
          onClick={() => handleTargetSwitch('FACULTY')}
        >
          <span className="bu-selector-emoji" aria-hidden="true">
            👨‍🏫
          </span>
          <span className="bu-selector-body">
            <span className="bu-selector-title">
              Faculty / Mentors
              {activeTarget === 'FACULTY' && (
                <span className="bu-selector-active-tag">Selected</span>
              )}
            </span>
            <span className="bu-selector-desc">
              Faculty sheet with the fields the Faculty/User models actually store (name, employee
              ID, department, designation, mobile, e-mail, cabin, username). Creates mentor
              profiles and login accounts.
            </span>
          </span>
        </button>
      </div>

      {/* Template download card */}
      <section className="bu-template-card" aria-label="Template download">
        <div className="bu-template-info">
          <span className="bu-template-icon" aria-hidden="true">
            <FileSpreadsheet size={24} />
          </span>
          <div>
            <h2 className="bu-template-title">
              {activeTarget === 'STUDENTS' ? 'Student' : 'Faculty'} Templates
            </h2>
            <p className="bu-template-desc">
              Excel: three sheets — <strong>Instructions</strong>,{' '}
              <strong>{activeTarget === 'STUDENTS' ? 'Students' : 'Faculty'}</strong> and{' '}
              <strong>Reference Values</strong> — with live department/batch lists, drop-downs for
              controlled fields and one clearly marked sample row. CSV: the identical headers and
              live sample values in a flat file. Sample rows can never be imported.
            </p>
            <div className="bu-template-meta">
              <span className="badge badge-primary">.xlsx</span>
              <span className="badge badge-primary">.csv</span>
              <span className="badge badge-neutral">Live department master</span>
              <span className="badge badge-neutral">Max 10 MB</span>
            </div>
          </div>
        </div>
        <div className="bu-template-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleDownloadTemplate('xlsx')}
            disabled={isDownloadingTemplate}
          >
            <Download size={16} aria-hidden="true" />
            Download .xlsx
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleDownloadTemplate('csv')}
            disabled={isDownloadingTemplate}
          >
            <Download size={16} aria-hidden="true" />
            Download .csv
          </button>
        </div>
      </section>

      {/* Workflow stepper */}
      <nav className="bu-steps" aria-label="Bulk import progress">
        {STEPS.map((step, i) => {
          const state = i < activeStepIndex ? 'done' : i === activeStepIndex ? 'active' : '';
          return (
            <React.Fragment key={step.key}>
              {i > 0 && (
                <span
                  className={`bu-step-divider ${i <= activeStepIndex ? 'done' : ''}`}
                  aria-hidden="true"
                />
              )}
              <span
                className={`bu-step ${state}`}
                aria-current={i === activeStepIndex ? 'step' : undefined}
              >
                <span className="bu-step-circle" aria-hidden="true">
                  {state === 'done' ? <Check size={14} /> : i + 1}
                </span>
                <span className="bu-step-label">{step.label}</span>
              </span>
            </React.Fragment>
          );
        })}
      </nav>

      <div className="card">
        {/* ---------- Step 1: Upload ---------- */}
        {!previewData && !hasResult && (
          <div>
            <div className="section-heading">
              <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Upload size={20} aria-hidden="true" /> Upload your Excel file
              </h2>
              <p className="section-description">
                Drag the completed template here, or browse to it from your computer.
              </p>
            </div>

            <div
              className={`bu-dropzone ${isDragging ? 'dragging' : ''} ${selectedFile ? 'has-file' : ''}`}
              role="button"
              tabIndex={0}
              aria-label={
                selectedFile
                  ? `Selected file ${selectedFile.name}. Press Enter to choose a different file.`
                  : 'Upload an Excel or CSV file. Press Enter or Space to browse.'
              }
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={handleDropzoneKeyDown}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) validateAndSetFile(file);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={handleFileChange}
                style={{ display: 'none' }}
                tabIndex={-1}
                aria-hidden="true"
              />

              <span className="bu-dropzone-icon" aria-hidden="true">
                {selectedFile ? <CheckCircle2 size={30} /> : <Upload size={30} />}
              </span>

              {selectedFile ? (
                <>
                  <p className="bu-dropzone-title">{selectedFile.name}</p>
                  <p className="bu-dropzone-hint">
                    Ready to validate. Click to choose a different file.
                  </p>
                  <p className="bu-file-meta">
                    <span className="badge badge-success">
                      <Check size={12} aria-hidden="true" /> Selected
                    </span>
                    <span className="bu-file-size">
                      {(selectedFile.size / 1024).toFixed(1)} KB
                    </span>
                  </p>
                </>
              ) : (
                <>
                  <p className="bu-dropzone-title">
                    Drag &amp; drop your file, or{' '}
                    <span className="bu-dropzone-browse">browse</span>
                  </p>
                  <p className="bu-dropzone-hint">
                    Only <strong>.xlsx</strong> and <strong>.csv</strong> files up to 10 MB are
                    accepted.
                  </p>
                </>
              )}
            </div>

            <div className="bu-action-row">
              {selectedFile && (
                <>
                  <button type="button" className="btn btn-secondary" onClick={handleClearFile}>
                    Clear file
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleValidateFile}
                    disabled={isValidating || retryCountdown > 0}
                  >
                    {isValidating ? (
                      <>
                        <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                        Validating rows…
                      </>
                    ) : retryCountdown > 0 ? (
                      <>
                        <AlertTriangle size={16} aria-hidden="true" />
                        Retry in {formatRetryAfter(retryCountdown)}
                      </>
                    ) : (
                      <>
                        <Eye size={16} aria-hidden="true" />
                        Validate &amp; Preview
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* ---------- Steps 2 & 3: Preview + Validate ---------- */}
        {previewData && !hasResult && (
          <div>
            <div className="section-heading">
              <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Eye size={20} aria-hidden="true" /> Preview &amp; validation results
              </h2>
              <p className="section-description">
                Only rows marked <strong>Valid</strong> will be created. Duplicate and already
                existing rows are skipped automatically — nothing in the system is overwritten.
              </p>
            </div>

            {/* Summary cards */}
            <div className="bu-stat-grid">
              <div className="bu-stat total">
                <p className="bu-stat-label">
                  <FileSpreadsheet size={13} aria-hidden="true" /> Total rows
                </p>
                <p className="bu-stat-value">{previewData.summary.totalRows}</p>
              </div>
              <div className="bu-stat valid">
                <p className="bu-stat-label">
                  <CheckCircle2 size={13} aria-hidden="true" /> Valid
                </p>
                <p className="bu-stat-value">{previewData.summary.validRows}</p>
              </div>
              <div className="bu-stat invalid">
                <p className="bu-stat-label">
                  <XCircle size={13} aria-hidden="true" /> Invalid
                </p>
                <p className="bu-stat-value">{previewData.summary.invalidRows}</p>
              </div>
              <div className="bu-stat duplicate">
                <p className="bu-stat-label">
                  <AlertTriangle size={13} aria-hidden="true" /> Duplicates
                </p>
                <p className="bu-stat-value">{previewData.summary.duplicateRows}</p>
              </div>
              <div className="bu-stat existing">
                <p className="bu-stat-label">
                  <Info size={13} aria-hidden="true" /> Already exists
                </p>
                <p className="bu-stat-value">{previewData.summary.existingRecords}</p>
              </div>
              <div className="bu-stat ready">
                <p className="bu-stat-label">
                  <PlayCircle size={13} aria-hidden="true" /> Ready to import
                </p>
                <p className="bu-stat-value">{previewData.summary.readyForImport}</p>
              </div>
            </div>

            <div className="notice notice-info" role="note" style={{ marginBottom: '1.25rem' }}>
              <Info size={16} aria-hidden="true" />
              <div>
                <strong>Review before importing.</strong> Sample rows from the template, rows with
                invalid values, duplicates inside the file and records that already exist are all
                reported below and are never written to the database.
              </div>
            </div>

            {/* Faculty-only: every distinct uploaded department and its resolution */}
            {activeTarget === 'FACULTY' && departmentResolution && (
              <section className="bu-dept-panel" aria-label="Department resolution">
                <div className="bu-dept-panel-head">
                  <div>
                    <h3 className="bu-dept-title">
                      <ShieldCheck size={16} aria-hidden="true" /> Department resolution
                    </h3>
                    <p className="bu-dept-sub">
                      Every distinct value in the uploaded Department column, resolved against the
                      live Department Master. Case and spacing variants are matched automatically;
                      unmatched values need your decision before import.
                    </p>
                  </div>
                  <div className="bu-dept-counts">
                    <span className="badge badge-success">Matched {departmentResolution.matched}</span>
                    <span className="badge badge-info">Mapped {departmentResolution.mapped}</span>
                    <span className="badge badge-danger">Unmatched {departmentResolution.unmatched}</span>
                  </div>
                </div>

                {departmentResolution.detected.length === 0 ? (
                  <p className="bu-cell-muted">No Department values were found in the upload.</p>
                ) : (
                  <div className="bu-dept-grid">
                    {departmentResolution.detected.map((dept) => (
                      <article key={dept.key} className="bu-dept-card">
                        <div className="bu-dept-card-head">
                          <strong title={dept.rawName}>{dept.rawName}</strong>
                          <span className={`badge ${DEPT_STATUS_BADGE[dept.status]}`}>
                            {DEPT_STATUS_LABEL[dept.status]}
                          </span>
                        </div>
                        <p className="bu-dept-meta">
                          {dept.rowCount} row{dept.rowCount === 1 ? '' : 's'} · source row
                          {dept.rowNumbers.length === 1 ? '' : 's'} {dept.rowNumbers.join(', ')}
                        </p>
                        <p className="bu-dept-final">
                          Final department:{' '}
                          <strong>
                            {dept.canonicalName && dept.canonicalCode
                              ? `${dept.canonicalName} (${dept.canonicalCode})`
                              : '— not resolved —'}
                          </strong>
                        </p>
                        {dept.note && <p className="bu-cell-muted">{dept.note}</p>}
                        {dept.suggestions && dept.suggestions.length > 0 && (
                          <p className="bu-dept-suggestions">
                            Possible matches:{' '}
                            {dept.suggestions
                              .map((s) => `${s.name} (${s.code})`)
                              .join(', ')}
                          </p>
                        )}
                        {dept.status !== 'MATCHED' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openMappingModal(dept)}
                          >
                            {dept.status === 'UNMATCHED' ? 'Map or create' : 'Change mapping'}
                          </button>
                        )}
                      </article>
                    ))}
                  </div>
                )}

                {departmentResolution.duplicateGroups.length > 0 && (
                  <div className="bu-dept-duplicates">
                    <strong>Possible duplicate department values</strong>
                    <ul>
                      {departmentResolution.duplicateGroups.map((group) => (
                        <li key={group.key}>
                          {group.variants.map((v) => `"${v}"`).join(' / ')} — rows{' '}
                          {group.rowNumbers.join(', ')}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {hasUnmappedDepartments && (
                  <div className="notice notice-warning bu-dept-warning">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <strong>Resolve every unmatched department before importing.</strong> Valid
                      faculty rows for those units are held back — they are not silently rejected.
                      Map each value to an existing department or confirm creation of a new one.
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Search + status filter */}
            <div className="bu-filter-bar">
              <div className="bu-chip-row" role="group" aria-label="Filter rows by status">
                {(
                  [
                    ['ALL', 'All'],
                    ['VALID', 'Valid'],
                    ['INVALID', 'Invalid'],
                    ['DUPLICATE', 'Duplicate'],
                    ['ALREADY_EXISTS', 'Already Exists'],
                  ] as Array<[StatusFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`bu-chip ${statusFilter === key ? 'active' : ''}`}
                    aria-pressed={statusFilter === key}
                    onClick={() => setStatusFilter(key)}
                  >
                    {label}
                    <span className="bu-chip-count">{counts[key]}</span>
                  </button>
                ))}
              </div>

              <div className="bu-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by name, ID, department, academic year, e-mail…"
                  aria-label="Search preview rows"
                />
              </div>
            </div>

            {/* Preview table */}
            <div className="bu-table-wrap" tabIndex={0} aria-label="Preview of uploaded rows">
              <table className="bu-table">
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">
                      {activeTarget === 'STUDENTS' ? 'Register No.' : 'Employee ID'}
                    </th>
                    <th scope="col">Name</th>
                    <th scope="col">Department</th>
                    <th scope="col">Details</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="bu-empty">
                        No rows match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((row) => (
                      <tr
                        key={`${row.rowNumber}-${row.identifier}`}
                        className={
                          row.status === 'VALID'
                            ? 'row-valid'
                            : row.status === 'INVALID'
                            ? 'row-invalid'
                            : row.status === 'DUPLICATE'
                            ? 'row-duplicate'
                            : 'row-existing'
                        }
                      >
                        <td>{row.rowNumber}</td>
                        <td className="bu-cell-strong">{row.identifier || '—'}</td>
                        <td>{row.name || '—'}</td>
                        <td>
                          {row.department || '—'}
                          {row.departmentNote && (
                            <div className="bu-cell-muted" title={row.departmentNote}>
                              {row.departmentNote}
                            </div>
                          )}
                        </td>
                        <td>
                          <PreviewDetails row={row} target={activeTarget} />
                        </td>
                        <td>
                          <span className={`badge ${STATUS_BADGE[row.status]}`}>
                            {STATUS_LABEL[row.status]}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`bu-reason ${
                              row.status === 'VALID'
                                ? 'ok'
                                : row.status === 'INVALID'
                                ? 'bad'
                                : row.status === 'DUPLICATE'
                                ? 'warn'
                                : 'info'
                            }`}
                          >
                            {row.reason}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="bu-action-row split">
              <button type="button" className="btn btn-secondary" onClick={handleClearFile}>
                Upload another file
              </button>
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {previewData.summary.invalidRows > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleDownloadErrorReport}
                    disabled={isDownloadingReport}
                    title="Download records that failed validation"
                  >
                    {isDownloadingReport ? (
                      <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Download size={16} aria-hidden="true" />
                    )}
                    Download invalid report ({previewData.summary.invalidRows})
                  </button>
                )}
                {previewData.summary.readyForImport === 0 && (
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--tone-danger-fg)', fontWeight: 600 }}>
                    No valid rows to import yet — fix the uploaded file and try again.
                  </span>
                )}
                {hasUnmappedDepartments && (
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--tone-warning-fg)', fontWeight: 600 }}>
                    Resolve {departmentResolution?.unmatched} unmatched department
                    {departmentResolution?.unmatched === 1 ? '' : 's'} above to enable import.
                  </span>
                )}
                <button
                  type="button"
                  className="btn btn-gold"
                  onClick={() => setShowConfirmModal(true)}
                  disabled={
                    previewData.summary.readyForImport === 0 || hasUnmappedDepartments || isImporting
                  }
                  title={
                    hasUnmappedDepartments
                      ? 'Resolve the unmatched departments above before importing.'
                      : undefined
                  }
                >
                  <Check size={16} aria-hidden="true" />
                  Import {previewData.summary.readyForImport} record
                  {previewData.summary.readyForImport === 1 ? '' : 's'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ---------- Step 4: Import result ---------- */}
        {hasResult && importResult && (
          <div>
            <div
              className={`bu-result-banner ${
                importResult.summary.failed > 0 ? 'partial' : ''
              }`}
              role="status"
            >
              {importResult.summary.failed > 0 ? (
                <AlertTriangle size={26} aria-hidden="true" style={{ color: 'var(--tone-warning-fg)' }} />
              ) : (
                <CheckCircle2 size={26} aria-hidden="true" style={{ color: 'var(--tone-success-fg)' }} />
              )}
              <div>
                <h2 className="bu-result-title">
                  {importResult.summary.failed > 0
                    ? 'Bulk import finished with some failures'
                    : 'Bulk import completed'}
                </h2>
                <p className="bu-result-text">
                  {importResult.summary.imported} of {importResult.summary.totalRows}{' '}
                  {activeTarget === 'STUDENTS' ? 'student' : 'faculty'} records were created.
                  {importResult.summary.skipped > 0 &&
                    ` ${importResult.summary.skipped} skipped (duplicates or existing records).`}
                  {importResult.summary.failed > 0 && ` ${importResult.summary.failed} failed.`}
                </p>
              </div>
            </div>

            <div className="bu-stat-grid">
              <div className="bu-stat total">
                <p className="bu-stat-label">Total processed</p>
                <p className="bu-stat-value">{importResult.summary.totalRows}</p>
              </div>
              <div className="bu-stat valid">
                <p className="bu-stat-label">Imported</p>
                <p className="bu-stat-value">{importResult.summary.imported}</p>
              </div>
              <div className="bu-stat duplicate">
                <p className="bu-stat-label">Skipped</p>
                <p className="bu-stat-value">{importResult.summary.skipped}</p>
              </div>
              <div className="bu-stat invalid">
                <p className="bu-stat-label">Failed</p>
                <p className="bu-stat-value">{importResult.summary.failed}</p>
              </div>
            </div>

            <div className="bu-table-wrap" style={{ maxHeight: '20rem', marginBottom: '1.25rem' }}>
              <table className="bu-table" style={{ minWidth: 720 }}>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">
                      {activeTarget === 'STUDENTS' ? 'Register No.' : 'Employee ID'}
                    </th>
                    <th scope="col">Name</th>
                    <th scope="col">Status</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {importResult.results.map((res) => (
                    <tr key={`${res.rowNumber}-${res.identifier}`}>
                      <td>{res.rowNumber}</td>
                      <td className="bu-cell-strong">{res.identifier}</td>
                      <td>{res.name}</td>
                      <td>
                        <span className={`badge ${RESULT_BADGE[res.status]}`}>{res.status}</span>
                      </td>
                      <td>
                        <span
                          className={`bu-reason ${
                            res.status === 'Imported'
                              ? 'ok'
                              : res.status === 'Skipped'
                              ? 'warn'
                              : 'bad'
                          }`}
                        >
                          {res.reason}
                          {res.temporaryPassword && (
                            <span
                              style={{ display: 'block', marginTop: '0.25rem', fontWeight: 600 }}
                              title="Copy this one-time password before leaving the page."
                            >
                              One-time password: <code>{res.temporaryPassword}</code>
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bu-action-row split">
              <button type="button" className="btn btn-secondary" onClick={handleClearFile}>
                <Upload size={16} aria-hidden="true" />
                Upload another file
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleDownloadErrorReport}
                disabled={isDownloadingReport || invalidCount === 0}
                aria-label="Download error report"
                title={
                  invalidCount === 0
                    ? 'No invalid records found in this upload.'
                    : 'Download records that failed validation'
                }
              >
                {isDownloadingReport ? (
                  <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Download size={16} aria-hidden="true" />
                )}
                Download error report {invalidCount > 0 ? `(${invalidCount} invalid)` : ''}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Faculty department mapping / confirmed creation */}
      <Modal
        isOpen={mappingTarget !== null}
        onClose={() => setMappingTarget(null)}
        title="Resolve uploaded department"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setMappingTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-gold"
              onClick={applyDepartmentMapping}
              disabled={isApplyingMapping}
            >
              {isApplyingMapping ? (
                <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={16} aria-hidden="true" />
              )}
              {mappingAction === 'create' ? 'Confirm & create' : 'Apply mapping'}
            </button>
          </>
        }
      >
        {mappingTarget && (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <div className="notice notice-info">
              <Info size={16} aria-hidden="true" />
              <div>
                Uploaded value <strong>"{mappingTarget.rawName}"</strong> appears in{' '}
                {mappingTarget.rowCount} row{mappingTarget.rowCount === 1 ? '' : 's'} (
                {mappingTarget.rowNumbers.join(', ')}). Nothing is mapped or created until you
                confirm here.
              </div>
            </div>

            <div className="bu-mapping-choice" role="group" aria-label="Resolution action">
              <button
                type="button"
                className={`bu-mapping-option ${mappingAction === 'map' ? 'active' : ''}`}
                onClick={() => setMappingAction('map')}
                aria-pressed={mappingAction === 'map'}
              >
                Map to an existing department
              </button>
              <button
                type="button"
                className={`bu-mapping-option ${mappingAction === 'create' ? 'active' : ''}`}
                onClick={() => setMappingAction('create')}
                aria-pressed={mappingAction === 'create'}
              >
                Create a new department
              </button>
            </div>

            {mappingAction === 'map' ? (
              <label className="bu-field">
                <span>Department from the live master</span>
                <select
                  value={mappingDepartmentId}
                  onChange={(e) => setMappingDepartmentId(e.target.value)}
                >
                  <option value="">Select a department…</option>
                  {(previewData?.departments?.availableDepartments ?? []).map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name} ({dept.code})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <div className="bu-mapping-fields">
                  <label className="bu-field">
                    <span>Department code</span>
                    <input
                      value={mappingCode}
                      onChange={(e) => setMappingCode(e.target.value.toUpperCase())}
                      placeholder="e.g. CHEM"
                      maxLength={30}
                    />
                  </label>
                  <label className="bu-field">
                    <span>Department name</span>
                    <input
                      value={mappingName}
                      onChange={(e) => setMappingName(e.target.value)}
                      placeholder="e.g. Chemistry"
                    />
                  </label>
                </div>
                <label className="bu-mapping-confirm">
                  <input
                    type="checkbox"
                    checked={mappingConfirm}
                    onChange={(e) => setMappingConfirm(e.target.checked)}
                  />
                  <span>
                    I confirm this is a real department and want it created in the Department Master.
                    Existing department IDs are preserved; a misspelled value will not be created.
                  </span>
                </label>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Confirmation modal */}
      <Modal
        isOpen={showConfirmModal}
        onClose={() => setShowConfirmModal(false)}
        title={`Confirm bulk import — ${targetLabel}`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShowConfirmModal(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-gold"
              onClick={handleConfirmImport}
              disabled={isImporting}
            >
              {isImporting ? (
                <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={16} aria-hidden="true" />
              )}
              Confirm import
            </button>
          </>
        }
      >
        {previewData && (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <div className="notice notice-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <div>
                <strong>Only valid, new rows are created.</strong> Existing records are never
                overwritten. New accounts receive a unique one-time password shown in the import
                results; each account must change it on first login.
              </div>
            </div>

            <div className="bu-summary-list">
              <div className="bu-summary-row">
                <span>Total rows in the Excel file</span>
                <strong>{previewData.summary.totalRows}</strong>
              </div>
              <div className="bu-summary-row">
                <span>Records that will be created</span>
                <strong className="ok">{previewData.summary.readyForImport}</strong>
              </div>
              <div className="bu-summary-row">
                <span>Invalid rows (skipped)</span>
                <strong className="warn">{previewData.summary.invalidRows}</strong>
              </div>
              <div className="bu-summary-row">
                <span>Duplicates inside the file (skipped)</span>
                <strong className="warn">{previewData.summary.duplicateRows}</strong>
              </div>
              <div className="bu-summary-row">
                <span>Already existing records (skipped)</span>
                <strong className="warn">{previewData.summary.existingRecords}</strong>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

/* ---- Small helper: per-row secondary details ---------------------------- */

const PreviewDetails: React.FC<{ row: BulkPreviewRow; target: UploadTarget }> = ({
  row,
  target,
}) => {
  const raw = row.rawData || {};

  if (target === 'STUDENTS') {
    const parts = [
      raw.academicYear && `AY ${raw.academicYear}`,
      raw.academicBatch && `Batch ${raw.academicBatch}`,
      raw.year && `Yr ${raw.year}`,
      raw.section && `Sec ${raw.section}`,
      raw.residentialStatus,
      raw.mobile,
      raw.emailAddress,
    ].filter(Boolean) as string[];
    return (
      <span>
        {parts.length > 0 ? parts.join(' · ') : '—'}
        <span className="bu-cell-muted">{raw.bloodGroup || ''}</span>
      </span>
    );
  }

  const parts = [
    raw.designation,
    raw.mobile || raw.phoneNumber,
    raw.emailAddress || raw.email,
    raw.cabinLocation,
  ].filter(Boolean) as string[];
  return <span>{parts.length > 0 ? parts.join(' · ') : '—'}</span>;
};
