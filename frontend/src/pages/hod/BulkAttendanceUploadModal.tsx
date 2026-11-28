import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Info, Loader2, Upload, X } from 'lucide-react';
import { api, type AttendanceValidationResponse } from '../../api/client';
import { Modal } from '../../components/common/Modal';
import { useToast } from '../../context/ToastContext';

export interface BulkAttendanceContext {
  academicYear?: string;
  year: number;
  section: string;
}

interface BulkAttendanceUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  context: BulkAttendanceContext | null;
  onImported: () => void;
}

export const BulkAttendanceUploadModal: React.FC<BulkAttendanceUploadModalProps> = ({
  isOpen,
  onClose,
  context,
  onImported,
}) => {
  const toast = useToast();

  const getCurrentMonthDefault = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  };

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthDefault());
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadStage, setUploadStage] = useState<'file' | 'preview'>('file');
  const [validation, setValidation] = useState<AttendanceValidationResponse | null>(null);
  const [allowUpdate, setAllowUpdate] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setUploadFile(null);
      setUploadStage('file');
      setValidation(null);
      setAllowUpdate(false);
      setSelectedMonth(getCurrentMonthDefault());
    }
  }, [isOpen]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setUploadFile(file);
  };

  const handleDownloadTemplate = async () => {
    if (!context) return;
    try {
      await api.hod.attendance.downloadTemplate({
        year: context.year,
        section: context.section,
        academicYear: context.academicYear,
        month: selectedMonth,
      });
      toast.success('Attendance template downloaded.');
    } catch (err: any) {
      toast.error('Failed to download template: ' + (err.message || 'Unknown error'));
    }
  };

  const handleValidateUpload = async () => {
    if (!uploadFile || !context) {
      toast.error('Please select an Excel file and month.');
      return;
    }
    if (!selectedMonth.trim()) {
      toast.error('Please specify the attendance month.');
      return;
    }

    setUploading(true);
    try {
      const res = await api.hod.attendance.validateUpload(uploadFile, {
        year: context.year,
        section: context.section,
        academicYear: context.academicYear,
        month: selectedMonth.trim(),
      });
      setValidation(res);
      setUploadStage('preview');
      setAllowUpdate(false);
    } catch (err: any) {
      console.error('Validation error:', err);
      toast.error(err.message || 'Validation failed. Please check the file format.');
    } finally {
      setUploading(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!uploadFile || !context || !validation) return;

    if (validation.alreadyExists && !allowUpdate) {
      toast.error('Records already exist for this month. Please check the overwrite confirmation to proceed.');
      return;
    }

    setImporting(true);
    try {
      const res = await api.hod.attendance.importUpload(uploadFile, {
        year: context.year,
        section: context.section,
        academicYear: context.academicYear,
        month: selectedMonth.trim(),
        allowUpdate,
      });

      toast.success(
        res.updated
          ? `Successfully updated attendance for ${res.count} student(s) (${res.month}).`
          : `Successfully imported attendance for ${res.count} student(s) (${res.month}).`
      );
      onImported();
      onClose();
    } catch (err: any) {
      console.error('Import error:', err);
      toast.error(err.message || 'Failed to import attendance.');
    } finally {
      setImporting(false);
    }
  };

  if (!isOpen || !context) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Monthly Attendance Upload — Year ${context.year} Section ${context.section}`}
      maxWidth="900px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        {/* Step 1: File Selection & Month */}
        {uploadStage === 'file' ? (
          <div>
            <div className="alert alert-info" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', marginBottom: '1.25rem' }}>
              <Info size={18} style={{ flexShrink: 0, marginTop: '2px', color: 'var(--color-navy-700)' }} />
              <div style={{ fontSize: '0.875rem', lineHeight: '1.4' }}>
                <strong>Excel Bulk Upload Instructions:</strong>
                <ul style={{ margin: '0.4rem 0 0 1.25rem', padding: 0 }}>
                  <li>File must contain columns: <code>Student Register Number</code>, <code>Working Days</code>, <code>Present Days</code>, <code>Absent Days</code>.</li>
                  <li><code>Working Days</code> must be a whole positive number (&gt; 0).</li>
                  <li><code>Present Days + Absent Days</code> must exactly equal <code>Working Days</code>.</li>
                  <li>Attendance % is calculated automatically. Attendance below <strong>80%</strong> will be flagged as <strong>Low Attendance</strong>.</li>
                </ul>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
              <div className="form-group">
                <label className="form-label" style={{ fontWeight: 600 }}>
                  Select Attendance Month <span className="text-danger">*</span>
                </label>
                <input
                  type="month"
                  className="form-control"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  disabled={uploading}
                  required
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.25rem', display: 'block' }}>
                  Format: YYYY-MM (e.g. {getCurrentMonthDefault()})
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleDownloadTemplate}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', height: '42px' }}
                >
                  <Download size={16} /> Download Pre-filled Template
                </button>
              </div>
            </div>

            {/* Drag & Drop File Zone */}
            <div
              style={{
                border: '2px dashed var(--border-color-hover)',
                borderRadius: '10px',
                padding: '2.5rem 1.5rem',
                textAlign: 'center',
                backgroundColor: 'var(--surface-subtle)',
                cursor: 'pointer',
                transition: 'border-color 0.2s',
              }}
              onClick={() => document.getElementById('attendance-excel-input')?.click()}
            >
              <input
                id="attendance-excel-input"
                type="file"
                accept=".xlsx,.xls"
                onChange={handleFileSelect}
                style={{ display: 'none' }}
              />
              <FileSpreadsheet size={40} style={{ color: 'var(--primary)', margin: '0 auto 0.75rem' }} />
              <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                {uploadFile ? uploadFile.name : 'Click to select or drag and drop Excel file (.xlsx)'}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {uploadFile ? `${(uploadFile.size / 1024).toFixed(1)} KB` : 'Maximum file size 10 MB'}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={onClose} disabled={uploading}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleValidateUpload}
                disabled={!uploadFile || !selectedMonth || uploading}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
              >
                {uploading ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
                {uploading ? 'Validating File...' : 'Preview & Validate'}
              </button>
            </div>
          </div>
        ) : (
          /* Step 2: Validation Preview */
          <div>
            {/* Summary Cards */}
            {validation && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 100%), 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                <div className="card" style={{ padding: '0.75rem', textAlign: 'center', background: 'var(--surface-subtle)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Total Rows</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{validation.totalRows}</div>
                </div>
                <div className="card" style={{ padding: '0.75rem', textAlign: 'center', background: 'var(--tone-success-bg)', border: '1px solid var(--tone-success-border)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--tone-success-fg)', fontWeight: 600 }}>Valid Rows</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--tone-success-fg)' }}>{validation.validCount}</div>
                </div>
                <div className="card" style={{ padding: '0.75rem', textAlign: 'center', background: validation.invalidCount > 0 ? 'var(--tone-danger-bg)' : 'var(--surface-subtle)', border: validation.invalidCount > 0 ? '1px solid var(--tone-danger-border)' : '1px solid var(--border-color)' }}>
                  <div style={{ fontSize: '0.75rem', color: validation.invalidCount > 0 ? 'var(--tone-danger-fg)' : 'var(--text-secondary)', fontWeight: 600 }}>Invalid Rows</div>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: validation.invalidCount > 0 ? 'var(--tone-danger-fg)' : 'var(--text-secondary)' }}>{validation.invalidCount}</div>
                </div>
                <div className="card" style={{ padding: '0.75rem', textAlign: 'center', background: 'var(--tone-info-bg)', border: '1px solid var(--tone-info-border)' }}>
                  <div style={{ fontSize: '0.75rem', color: 'var(--tone-info-fg)', fontWeight: 600 }}>Month</div>
                  <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--tone-info-fg)' }}>{validation.month}</div>
                </div>
              </div>
            )}

            {/* Overwrite Warning Banner */}
            {validation?.alreadyExists && (
              <div
                style={{
                  backgroundColor: 'var(--tone-warning-bg)',
                  border: '1px solid var(--tone-warning-border)',
                  borderLeft: '5px solid var(--tone-warning-fg)',
                  borderRadius: '8px',
                  padding: '1rem',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--tone-warning-fg)', fontWeight: 700, marginBottom: '0.35rem' }}>
                  <AlertTriangle size={18} /> Existing Records Detected for Month: {validation.month}
                </div>
                <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                  This class already has <strong>{validation.existingCount}</strong> attendance record(s) on file for {validation.month}.
                  Uploading again will overwrite the existing records for this month. Previous months will remain unaffected.
                </p>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={allowUpdate}
                    onChange={(e) => setAllowUpdate(e.target.checked)}
                    style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                  />
                  I confirm that I want to overwrite the existing attendance records for {validation.month}.
                </label>
              </div>
            )}

            {/* Row Errors Banner */}
            {validation && validation.errors.length > 0 && (
              <div
                style={{
                  backgroundColor: 'var(--tone-danger-bg)',
                  border: '1px solid var(--tone-danger-border)',
                  borderLeft: '5px solid var(--tone-danger-fg)',
                  borderRadius: '8px',
                  padding: '0.85rem 1rem',
                  marginBottom: '1rem',
                  maxHeight: '160px',
                  overflowY: 'auto',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--tone-danger-fg)', fontWeight: 700, fontSize: '0.875rem', marginBottom: '0.4rem' }}>
                  <AlertTriangle size={16} /> Validation Errors Found ({validation.errors.length}):
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.8rem', color: 'var(--tone-danger-fg)' }}>
                  {validation.errors.map((err, i) => (
                    <li key={i} style={{ marginBottom: '0.2rem' }}>
                      <strong>Row {err.rowNumber}:</strong> {err.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Preview Table */}
            <div className="table-responsive" style={{ maxHeight: '280px', overflowY: 'auto', border: '1px solid var(--border-color)', borderRadius: '8px', marginBottom: '1.25rem' }}>
              <table className="table" style={{ margin: 0, fontSize: '0.8rem' }}>
                <thead style={{ position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1 }}>
                  <tr>
                    <th style={{ width: '50px' }}>Row</th>
                    <th>Register No</th>
                    <th>Student Name</th>
                    <th style={{ textAlign: 'right' }}>Working</th>
                    <th style={{ textAlign: 'right' }}>Present</th>
                    <th style={{ textAlign: 'right' }}>Absent</th>
                    <th style={{ textAlign: 'right' }}>Attendance %</th>
                    <th style={{ textAlign: 'center' }}>Low Att.</th>
                    <th style={{ textAlign: 'center' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {validation?.preview.map((row) => (
                    <tr
                      key={row.rowNumber}
                      style={{
                        backgroundColor: row.status === 'INVALID' ? 'var(--tone-danger-bg)' : row.isLowAttendance ? 'var(--tone-warning-bg)' : undefined,
                      }}
                    >
                      <td style={{ fontWeight: 600, color: 'var(--color-slate-500)' }}>{row.rowNumber}</td>
                      <td style={{ fontWeight: 600 }}>{row.registerNumber || '—'}</td>
                      <td>{row.studentName || '—'}</td>
                      <td style={{ textAlign: 'right' }}>{row.workingDays}</td>
                      <td style={{ textAlign: 'right' }}>{row.presentDays}</td>
                      <td style={{ textAlign: 'right' }}>{row.absentDays}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: row.isLowAttendance ? '#DC2626' : '#059669' }}>
                        {row.attendancePercentage.toFixed(1)}%
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {row.isLowAttendance ? (
                          <span className="badge badge-danger" style={{ fontSize: '0.7rem' }}>
                            &lt; 80%
                          </span>
                        ) : (
                          <span className="badge badge-success" style={{ fontSize: '0.7rem' }}>
                            Normal
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {row.status === 'VALID' ? (
                          <span className="badge badge-success" style={{ fontSize: '0.7rem' }}>
                            Valid
                          </span>
                        ) : (
                          <span className="badge badge-danger" style={{ fontSize: '0.7rem' }} title={row.errors.join('; ')}>
                            Invalid
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setUploadStage('file')}
                disabled={importing}
              >
                ← Back to File Selection
              </button>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose} disabled={importing}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleConfirmImport}
                  disabled={
                    !validation?.isValid ||
                    (validation.alreadyExists && !allowUpdate) ||
                    importing
                  }
                  style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  {importing ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                  {importing
                    ? 'Importing...'
                    : validation?.alreadyExists
                    ? 'Confirm & Overwrite Records'
                    : 'Confirm & Import Attendance'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default BulkAttendanceUploadModal;
