import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type StudentDynamicTasksResponse,
  type StudentDynamicTaskItem,
  type ReadinessListResponse,
  type PlacementVerificationStatus,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { safeHref } from '../../utils/safeUrl';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import {
  PlacementEvidencePreviewModal,
  type PlacementEvidenceInspectTarget,
  verificationStatusChipClass,
  verificationStatusIcon,
} from './PlacementEvidencePreviewModal';
import {
  ShieldAlert,
  RefreshCw,
  Search,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  ArrowLeft,
  CheckCircle2,
  CircleDot,
  Circle,
  Users,
  GraduationCap,
  Layers,
  Clock,
  CheckSquare,
  Briefcase,
  History,
  Upload,
  Link2,
  Eye,
  FileText,
  ExternalLink,
  AlertTriangle,
  Plus,
  Trash2,
  XCircle,
} from 'lucide-react';

/**
 * ============================================================================
 * PLACEMENT READINESS VIEW — Evidence-Based Dynamic Placement Readiness
 * ============================================================================
 * Shared role-aware surface for evidence-backed placement readiness across
 * First, Second, Third, and Final Year:
 *
 *   - STUDENT -> dynamically assigned tasks for their year & department with
 *     configured evidence requirements (PDF Upload, External URL, PDF OR URL,
 *     or Multiple Evidence Items), submission/resubmission workflows, reviewer
 *     remarks, and verification-driven completion progress.
 *   - FACULTY / HOD / ADMIN / PRINCIPAL -> server-scoped student directory with
 *     read-only drill-in to inspect any student's dynamic tasks and evidence.
 */

const MAX_PDF_CLIENT_BYTES = 5 * 1024 * 1024;

function urlRulePlaceholder(rule: StudentDynamicTaskItem['urlValidationRule']): string {
  if (rule === 'LINKEDIN') return 'https://www.linkedin.com/in/your-profile';
  if (rule === 'GOOGLE_DRIVE') return 'https://drive.google.com/file/d/.../view';
  if (rule === 'GITHUB') return 'https://github.com/username/repository';
  return 'https://drive.google.com/... or https://...';
}

/* ========================================================================== *
 * Student Evidence Submission / Update / Resubmit Modal
 * ========================================================================== */
const EvidenceSubmitModal: React.FC<{
  task: StudentDynamicTaskItem | null;
  studentId: string;
  onClose: () => void;
  onSubmitted: (next: StudentDynamicTasksResponse) => void;
  onError: (m: string) => void;
  onSuccess: (m: string) => void;
}> = ({ task, studentId, onClose, onSubmitted, onError, onSuccess }) => {
  const [mode, setMode] = useState<'PDF' | 'URL'>('PDF');
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [singleUrl, setSingleUrl] = useState('');
  const [singleUrlLabel, setSingleUrlLabel] = useState('');
  const [multiUrls, setMultiUrls] = useState<Array<{ url: string; label: string }>>([]);
  const [keepItemIds, setKeepItemIds] = useState<string[]>([]);
  const [studentRemarks, setStudentRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!task) return;
    setFormError(null);
    setSelectedFiles([]);
    setStudentRemarks(task.studentRemarks || '');

    const existingUrls = task.evidenceItems.filter((it) => it.kind === 'URL');
    const existingPdfs = task.evidenceItems.filter((it) => it.kind === 'PDF');

    if (task.evidenceType === 'EXTERNAL_URL') {
      setMode('URL');
    } else if (task.evidenceType === 'PDF_UPLOAD') {
      setMode('PDF');
    } else if (task.evidenceType === 'PDF_OR_URL') {
      setMode(existingUrls.length > 0 && existingPdfs.length === 0 ? 'URL' : 'PDF');
    }

    setSingleUrl(existingUrls[0]?.url || '');
    setSingleUrlLabel(existingUrls[0]?.label || '');
    setMultiUrls(task.evidenceType === 'MULTIPLE' && existingUrls.length === 0 && existingPdfs.length === 0 ? [{ url: '', label: '' }] : []);
    setKeepItemIds(task.evidenceType === 'MULTIPLE' ? task.evidenceItems.map((it) => it.itemId) : []);
  }, [task]);

  const handleFilePick = (fileList: FileList | null, allowMultiple: boolean) => {
    setFormError(null);
    if (!fileList || fileList.length === 0) return;
    const picked = Array.from(fileList);
    for (const f of picked) {
      if (!f.name.toLowerCase().endsWith('.pdf')) {
        setFormError(`"${f.name}" is not a PDF file. Only .pdf files are accepted.`);
        return;
      }
      if (f.size <= 0) {
        setFormError(`"${f.name}" is empty (0 bytes).`);
        return;
      }
      if (f.size > MAX_PDF_CLIENT_BYTES) {
        setFormError(`"${f.name}" exceeds the 5 MB PDF limit.`);
        return;
      }
    }
    setSelectedFiles(allowMultiple ? (prev) => [...prev, ...picked].slice(0, 5) : [picked[0]]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!task || submitting) return;
    setFormError(null);

    const remarksTrimmed = studentRemarks.trim();

    try {
      if (task.evidenceType === 'PDF_UPLOAD' || (task.evidenceType === 'PDF_OR_URL' && mode === 'PDF')) {
        if (selectedFiles.length !== 1) {
          setFormError('Please select a PDF file to upload.');
          return;
        }
        const fd = new FormData();
        fd.append('files', selectedFiles[0]);
        if (remarksTrimmed) fd.append('studentRemarks', remarksTrimmed);
        setSubmitting(true);
        const res = await api.placementReadiness.submitTaskEvidence(studentId, task.taskId, fd);
        onSubmitted(res.data);
        onSuccess(res.message || 'PDF evidence submitted for verification.');
        onClose();
        return;
      }

      if (task.evidenceType === 'EXTERNAL_URL' || (task.evidenceType === 'PDF_OR_URL' && mode === 'URL')) {
        const cleanUrl = singleUrl.trim();
        if (!cleanUrl) {
          setFormError('Please enter a valid external URL.');
          return;
        }
        setSubmitting(true);
        const res = await api.placementReadiness.submitTaskEvidence(studentId, task.taskId, {
          externalUrl: cleanUrl,
          externalUrlLabel: singleUrlLabel.trim() || undefined,
          studentRemarks: remarksTrimmed || undefined,
        });
        onSubmitted(res.data);
        onSuccess(res.message || 'URL evidence submitted for verification.');
        onClose();
        return;
      }

      // MULTIPLE evidence items
      const cleanUrls = multiUrls
        .map((u) => ({ url: u.url.trim(), label: u.label.trim() }))
        .filter((u) => u.url.length > 0);
      const totalCount = keepItemIds.length + selectedFiles.length + cleanUrls.length;
      if (totalCount === 0) {
        setFormError('Keep an existing item or add at least one PDF file or external URL.');
        return;
      }
      if (totalCount > 8) {
        setFormError('Maximum 8 evidence items allowed per submission.');
        return;
      }

      setSubmitting(true);
      if (selectedFiles.length > 0) {
        const fd = new FormData();
        for (const f of selectedFiles) fd.append('files', f);
        if (cleanUrls.length > 0) fd.append('urls', JSON.stringify(cleanUrls));
        if (keepItemIds.length > 0) fd.append('keepItemIds', JSON.stringify(keepItemIds));
        if (remarksTrimmed) fd.append('studentRemarks', remarksTrimmed);
        const res = await api.placementReadiness.submitTaskEvidence(studentId, task.taskId, fd);
        onSubmitted(res.data);
        onSuccess(res.message || 'Evidence submitted for verification.');
      } else {
        const res = await api.placementReadiness.submitTaskEvidence(studentId, task.taskId, {
          urls: cleanUrls,
          keepItemIds,
          studentRemarks: remarksTrimmed || undefined,
        });
        onSubmitted(res.data);
        onSuccess(res.message || 'Evidence submitted for verification.');
      }
      onClose();
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Unable to submit evidence.';
      setFormError(msg);
      onError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(task)}
      onClose={() => !submitting && onClose()}
      title={
        task
          ? task.verificationStatus === 'REJECTED'
            ? `Resubmit Evidence — ${task.title}`
            : task.submissionCount > 0
              ? `Update Evidence — ${task.title}`
              : `Submit Evidence — ${task.title}`
          : 'Submit Evidence'
      }
      maxWidth="640px"
      onSubmit={handleSubmit}
      footer={
        <div className="prc-modal-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
            <Upload size={14} aria-hidden="true" />
            {submitting
              ? 'Submitting…'
              : task?.verificationStatus === 'REJECTED'
                ? 'Resubmit for Verification'
                : 'Submit for Verification'}
          </button>
        </div>
      }
    >
      {task && (
        <div className="prc-form-grid">
          <div className="prc-form-field prc-form-field--full prc-ev-modal-hint">
            <div className="prc-title-line">
              <span className="pr-chip ew-status-progress">{task.evidenceTypeLabel}</span>
              {task.urlValidationRule !== 'ANY_URL' && task.evidenceType !== 'PDF_UPLOAD' && (
                <span className="pr-chip ew-chip-neutral">{task.urlValidationRuleLabel}</span>
              )}
            </div>
            <p className="prc-task-desc" style={{ marginTop: '0.35rem' }}>
              {task.evidenceInstructions || task.description}
            </p>
          </div>

          {task.verificationStatus === 'REJECTED' && task.reviewerRemarks && (
            <div className="prc-form-field prc-form-field--full prc-ev-note prc-ev-note--rejected">
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                <strong>Previous Rejection Reason:</strong> {task.reviewerRemarks}
              </span>
            </div>
          )}

          {formError && (
            <div className="ew-error prc-form-alert" role="alert">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {task.evidenceType === 'PDF_OR_URL' && (
            <div className="prc-form-field prc-form-field--full">
              <span>Submission Method *</span>
              <div className="prc-status-tabs" role="radiogroup" aria-label="Choose evidence format">
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === 'PDF'}
                  className={`prc-tab-btn${mode === 'PDF' ? ' active' : ''}`}
                  onClick={() => {
                    setMode('PDF');
                    setFormError(null);
                  }}
                >
                  <FileText size={13} aria-hidden="true" /> Upload PDF
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === 'URL'}
                  className={`prc-tab-btn${mode === 'URL' ? ' active' : ''}`}
                  onClick={() => {
                    setMode('URL');
                    setFormError(null);
                  }}
                >
                  <Link2 size={13} aria-hidden="true" /> Submit External URL
                </button>
              </div>
            </div>
          )}

          {(task.evidenceType === 'PDF_UPLOAD' ||
            (task.evidenceType === 'PDF_OR_URL' && mode === 'PDF')) && (
            <label className="prc-form-field prc-form-field--full">
              <span>Upload PDF File (max 5 MB, .pdf only) *</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="form-control"
                onChange={(e) => handleFilePick(e.target.files, false)}
              />
              {selectedFiles[0] && (
                <span className="prc-completion-sub">
                  Selected: <strong>{selectedFiles[0].name}</strong> (
                  {(selectedFiles[0].size / 1024).toFixed(1)} KB)
                </span>
              )}
            </label>
          )}

          {(task.evidenceType === 'EXTERNAL_URL' ||
            (task.evidenceType === 'PDF_OR_URL' && mode === 'URL')) && (
            <>
              <label className="prc-form-field prc-form-field--full">
                <span>External URL *</span>
                <input
                  type="url"
                  className="form-control"
                  value={singleUrl}
                  onChange={(e) => setSingleUrl(e.target.value)}
                  placeholder={urlRulePlaceholder(task.urlValidationRule)}
                />
              </label>
              <label className="prc-form-field prc-form-field--full">
                <span>Link Title / Label (Optional)</span>
                <input
                  type="text"
                  maxLength={80}
                  className="form-control"
                  value={singleUrlLabel}
                  onChange={(e) => setSingleUrlLabel(e.target.value)}
                  placeholder="e.g. Resume on Google Drive / Public LinkedIn Profile"
                />
              </label>
            </>
          )}

          {task.evidenceType === 'MULTIPLE' && (
            <>
              {task.evidenceItems.length > 0 && (
                <div className="prc-form-field prc-form-field--full">
                  <span>Existing Evidence Items (uncheck to remove)</span>
                  <div className="prc-keep-list">
                    {task.evidenceItems.map((it) => {
                      const checked = keepItemIds.includes(it.itemId);
                      return (
                        <label key={it.itemId} className="prc-keep-item">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setKeepItemIds((prev) =>
                                e.target.checked
                                  ? [...prev, it.itemId]
                                  : prev.filter((id) => id !== it.itemId)
                              )
                            }
                          />
                          <span>
                            [{it.kind}] {it.kind === 'PDF' ? it.fileName : it.url}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <label className="prc-form-field prc-form-field--full">
                <span>Attach PDF File(s) (optional if adding URLs, max 5 MB each)</span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  multiple
                  className="form-control"
                  onChange={(e) => handleFilePick(e.target.files, true)}
                />
                {selectedFiles.length > 0 && (
                  <div className="prc-multi-files">
                    {selectedFiles.map((f, idx) => (
                      <span key={`${f.name}-${idx}`} className="pr-chip ew-chip-neutral">
                        {f.name}{' '}
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs"
                          onClick={() =>
                            setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`Remove ${f.name}`}
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </label>

              <div className="prc-form-field prc-form-field--full">
                <div className="prc-multi-url-head">
                  <span>External Links (optional if uploading PDFs)</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() =>
                      setMultiUrls((prev) => [...prev, { url: '', label: '' }].slice(0, 5))
                    }
                  >
                    <Plus size={12} /> Add URL
                  </button>
                </div>
                {multiUrls.map((row, idx) => (
                  <div key={idx} className="prc-multi-url-row">
                    <input
                      type="url"
                      className="form-control"
                      placeholder="https://..."
                      value={row.url}
                      onChange={(e) =>
                        setMultiUrls((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, url: e.target.value } : r))
                        )
                      }
                    />
                    <input
                      type="text"
                      className="form-control"
                      maxLength={80}
                      placeholder="Label (optional)"
                      value={row.label}
                      onChange={(e) =>
                        setMultiUrls((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r))
                        )
                      }
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      onClick={() => setMultiUrls((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove URL row"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          <label className="prc-form-field prc-form-field--full">
            <span>Submission Note (Optional)</span>
            <textarea
              className="form-control"
              rows={2}
              maxLength={500}
              value={studentRemarks}
              onChange={(e) => setStudentRemarks(e.target.value)}
              placeholder="Optional context for Admin, Principal, or HOD reviewer…"
            />
          </label>
        </div>
      )}
    </Modal>
  );
};

/* ========================================================================== *
 * Dynamic Year & Department Placement Readiness Tasks (1st - 4th Year)
 * ========================================================================== */
const DynamicTasksSection: React.FC<{
  dynamicTasks: StudentDynamicTasksResponse;
  onTasksUpdated: (next: StudentDynamicTasksResponse) => void;
  onError: (m: string) => void;
  onSuccess: (m: string) => void;
}> = ({ dynamicTasks, onTasksUpdated, onError, onSuccess }) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | PlacementVerificationStatus>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showHistory, setShowHistory] = useState(false);

  const [submitTarget, setSubmitTarget] = useState<StudentDynamicTaskItem | null>(null);
  const [inspectTarget, setInspectTarget] = useState<PlacementEvidenceInspectTarget | null>(null);

  const categories = React.useMemo(() => {
    const s = new Set<string>();
    for (const t of dynamicTasks.tasks) {
      if (t.category) s.add(t.category);
    }
    return Array.from(s).sort();
  }, [dynamicTasks.tasks]);

  const filteredTasks = React.useMemo(() => {
    return dynamicTasks.tasks.filter((t) => {
      if (statusFilter !== 'ALL' && t.verificationStatus !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      return true;
    });
  }, [dynamicTasks.tasks, statusFilter, categoryFilter]);

  const openInspectTask = (t: StudentDynamicTaskItem) => {
    setInspectTarget({
      studentId: dynamicTasks.student.id,
      taskId: t.taskId,
      studentName: dynamicTasks.student.fullName,
      registerNumber: dynamicTasks.student.registerNumber,
      departmentName: dynamicTasks.student.departmentName,
      yearLabel: dynamicTasks.student.yearLabel,
      taskTitle: t.title,
      evidenceTypeLabel: t.evidenceTypeLabel,
      verificationStatus: t.verificationStatus,
      verificationStatusLabel: t.verificationStatusLabel,
      submissionStatusLabel: t.submissionStatusLabel,
      submittedAt: t.submittedAt,
      verifiedAt: t.verifiedAt,
      verifiedByName: t.verifiedByName,
      verifiedByRole: t.verifiedByRole,
      rejectedAt: t.rejectedAt,
      rejectedByName: t.rejectedByName,
      reviewerRemarks: t.reviewerRemarks,
      studentRemarks: t.studentRemarks,
      evidenceItems: t.evidenceItems,
      submissionHistory: t.submissionHistory,
    });
  };

  const p = dynamicTasks.progress;
  const pct = Math.min(100, Math.max(0, p.progressPercent || 0));

  return (
    <section className="prc-student-tasks" aria-label="Assigned Placement Readiness Tasks">
      <div className="prc-progress-card">
        <div className="prc-progress-head">
          <div>
            <h3 className="pr-section-title" style={{ marginBottom: '0.25rem' }}>
              <CheckSquare size={16} aria-hidden="true" /> Assigned Placement Readiness Tasks
              <span className="pr-chip ew-status-progress">{dynamicTasks.student.yearLabel}</span>
              {dynamicTasks.student.departmentName && (
                <span className="pr-chip ew-chip-neutral">{dynamicTasks.student.departmentName}</span>
              )}
            </h3>
            <p className="prc-progress-sub">
              {dynamicTasks.canSubmitEvidence
                ? 'Submit required proof (PDF or URL) for each task. Progress counts only Verified tasks approved by Admin, Principal, or HOD.'
                : 'View submitted evidence, verification status, and reviewer remarks across assigned placement readiness tasks.'}
            </p>
          </div>
          <div className="prc-progress-metric">
            <span className="prc-progress-pct">{pct}%</span>
            <span className="prc-progress-label">Verified Readiness</span>
          </div>
        </div>

        <div
          className="prc-progress-bar-track"
          role="progressbar"
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Verified placement readiness progress"
        >
          <div className="prc-progress-bar-fill" style={{ width: `${pct}%` }} />
        </div>

        <div className="prc-progress-stats">
          <span>
            <CheckCircle2 size={14} aria-hidden="true" /> <strong>{p.verifiedTasks}</strong>{' '}
            Verified
          </span>
          <span>
            <Clock size={14} aria-hidden="true" /> <strong>{p.pendingVerificationTasks}</strong>{' '}
            Pending Verification
          </span>
          <span>
            <XCircle size={14} aria-hidden="true" /> <strong>{p.rejectedTasks}</strong> Rejected
          </span>
          <span>
            <Circle size={14} aria-hidden="true" /> <strong>{p.notSubmittedTasks}</strong> Not
            Submitted
          </span>
          <span>
            <Layers size={14} aria-hidden="true" /> <strong>{p.totalTasks}</strong> Total Applicable
          </span>
          <span>
            Required Verified: <strong>{p.requiredCompleted}/{p.requiredTotal}</strong>
          </span>
        </div>

        {dynamicTasks.student.isFinalYear && dynamicTasks.finalYearPlacementSummary && (
          <div className="prc-finalyear-banner">
            <Briefcase size={15} aria-hidden="true" />
            <span>
              <strong>Final Year Placement Lifecycle:</strong>{' '}
              {dynamicTasks.finalYearPlacementSummary.overallStatus.replace(/_/g, ' ')}
              {dynamicTasks.finalYearPlacementSummary.placedCompanyName
                ? ` · ${dynamicTasks.finalYearPlacementSummary.placedCompanyName}`
                : ''}
            </span>
          </div>
        )}
      </div>

      <div className="prc-student-toolbar">
        <div
          className="prc-status-tabs"
          role="tablist"
          aria-label="Filter assigned tasks by verification status"
        >
          {(
            [
              ['ALL', 'All Tasks', p.totalTasks],
              ['NOT_SUBMITTED', 'Not Submitted', p.notSubmittedTasks],
              ['PENDING_VERIFICATION', 'Pending Verification', p.pendingVerificationTasks],
              ['REJECTED', 'Rejected', p.rejectedTasks],
              ['VERIFIED', 'Verified', p.verifiedTasks],
            ] as const
          ).map(([tabKey, label, count]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={statusFilter === tabKey}
              className={`prc-tab-btn${statusFilter === tabKey ? ' active' : ''}`}
              onClick={() => setStatusFilter(tabKey)}
            >
              {label} ({count})
            </button>
          ))}
        </div>

        {categories.length > 0 && (
          <select
            className="ew-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter tasks by category"
          >
            <option value="ALL">All Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        )}
      </div>

      {filteredTasks.length === 0 ? (
        <EmptyState
          compact
          icon={<ListChecks size={24} />}
          title="No placement tasks match this filter"
          description={
            dynamicTasks.tasks.length === 0
              ? 'No active tasks are currently configured for your academic year and department.'
              : 'Switch the verification status or category filter above to view remaining tasks.'
          }
        />
      ) : (
        <div className="prc-student-task-list">
          {filteredTasks.map((t) => {
            const isVerified = t.verificationStatus === 'VERIFIED';
            const isRejected = t.verificationStatus === 'REJECTED';
            const hasEvidence = t.evidenceItems.length > 0 || t.submissionHistory.length > 0;

            return (
              <article
                key={t.taskId}
                className={`prc-task-item ${
                  isVerified
                    ? 'prc-task-item--done'
                    : isRejected
                      ? 'prc-task-item--rejected'
                      : 'prc-task-item--pending'
                }`}
              >
                <div className="prc-task-main">
                  <div className="prc-task-top">
                    <span className="prc-order-badge">#{t.displayOrder}</span>
                    <h4 className="prc-task-title">{t.title}</h4>
                    <span className="prc-cat-pill">{t.category}</span>
                    <span className={`pr-chip ${t.isRequired ? 'ew-status-open' : 'ew-chip-neutral'}`}>
                      {t.isRequired ? 'Required' : 'Optional'}
                    </span>
                    <span className="pr-chip ew-chip-neutral">{t.academicYearLabel}</span>
                    {t.departmentScope === 'DEPARTMENT' && (
                      <span className="pr-chip ew-chip-neutral">{t.departmentName}</span>
                    )}
                  </div>

                  {t.description && <p className="prc-task-desc">{t.description}</p>}

                  <div className="prc-task-ev-req">
                    <span className="pr-chip ew-chip-neutral">
                      Evidence: {t.evidenceTypeLabel}
                    </span>
                    {t.urlValidationRule !== 'ANY_URL' && t.evidenceType !== 'PDF_UPLOAD' && (
                      <span className="pr-chip ew-chip-neutral">{t.urlValidationRuleLabel}</span>
                    )}
                    {t.evidenceInstructions && (
                      <span className="prc-completion-sub">{t.evidenceInstructions}</span>
                    )}
                  </div>

                  <div className="prc-task-meta">
                    <span className={`pr-chip ${verificationStatusChipClass(t.verificationStatus)}`}>
                      {verificationStatusIcon(t.verificationStatus)} {t.verificationStatusLabel}
                    </span>
                    <span>
                      Submission: <strong>{t.submissionStatusLabel}</strong>
                    </span>
                    {t.submittedAt && (
                      <span>Submitted on {new Date(t.submittedAt).toLocaleString()}</span>
                    )}
                    {t.verifiedAt && (
                      <span>
                        Verified on {new Date(t.verifiedAt).toLocaleDateString()}
                        {t.verifiedByName ? ` by ${t.verifiedByName}` : ''}
                      </span>
                    )}
                  </div>

                  {t.reviewerRemarks && (
                    <div
                      className={`prc-ev-note ${
                        isRejected ? 'prc-ev-note--rejected' : 'prc-ev-note--verified'
                      }`}
                      style={{ marginTop: '0.5rem' }}
                    >
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>
                        <strong>Reviewer Remarks:</strong> {t.reviewerRemarks}
                      </span>
                    </div>
                  )}

                  {t.evidenceItems.length > 0 && (
                    <div className="prc-task-evidence-chips">
                      {t.evidenceItems.map((it) =>
                        it.kind === 'PDF' ? (
                          <button
                            key={it.itemId}
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => openInspectTask(t)}
                          >
                            <FileText size={12} aria-hidden="true" /> {it.fileName || 'PDF Evidence'}
                          </button>
                        ) : safeHref(it.url) ? (
                          <a
                            key={it.itemId}
                            href={safeHref(it.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-ghost btn-xs"
                          >
                            <ExternalLink size={12} aria-hidden="true" />{' '}
                            {it.label || it.domain || 'Submitted URL'}
                          </a>
                        ) : null
                      )}
                    </div>
                  )}
                </div>

                <div className="prc-task-action">
                  {hasEvidence && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openInspectTask(t)}
                    >
                      <Eye size={14} aria-hidden="true" /> View Submitted Evidence
                    </button>
                  )}

                  {dynamicTasks.canSubmitEvidence && t.canSubmitEvidence && (
                    <button
                      type="button"
                      className={`btn btn-sm ${
                        t.verificationStatus === 'PENDING_VERIFICATION' ? 'btn-ghost' : 'btn-primary'
                      }`}
                      onClick={() => setSubmitTarget(t)}
                    >
                      <Upload size={14} aria-hidden="true" />
                      {t.verificationStatus === 'REJECTED'
                        ? 'Resubmit Evidence'
                        : t.verificationStatus === 'PENDING_VERIFICATION'
                          ? 'Update Evidence'
                          : 'Submit Evidence'}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {dynamicTasks.historicalCompletions.length > 0 && (
        <div className="prc-history-box">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowHistory((v) => !v)}
            aria-expanded={showHistory}
          >
            <History size={14} aria-hidden="true" />
            {showHistory
              ? `Hide Historical Records (${dynamicTasks.historicalCompletions.length})`
              : `View Preserved Historical Records (${dynamicTasks.historicalCompletions.length})`}
          </button>
          {showHistory && (
            <ul className="prc-history-list">
              {dynamicTasks.historicalCompletions.map((h) => (
                <li key={h.taskId}>
                  <strong>{h.title}</strong> ({h.category}) ·{' '}
                  <span>{h.verificationStatusLabel}</span>
                  {h.isArchived ? ' · Archived master task' : ''}
                  {h.verifiedAt
                    ? ` · Verified ${new Date(h.verifiedAt).toLocaleDateString()}`
                    : h.completedAt
                      ? ` · Completed ${new Date(h.completedAt).toLocaleDateString()}`
                      : ''}
                  {h.reviewerRemarks ? ` · Remarks: ${h.reviewerRemarks}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <EvidenceSubmitModal
        task={submitTarget}
        studentId={dynamicTasks.student.id}
        onClose={() => setSubmitTarget(null)}
        onSubmitted={onTasksUpdated}
        onError={onError}
        onSuccess={onSuccess}
      />

      <PlacementEvidencePreviewModal
        target={inspectTarget}
        onClose={() => setInspectTarget(null)}
        canReview={false}
        onError={onError}
        onSuccess={onSuccess}
      />
    </section>
  );
};

/* ========================================================================== *
 * Student identity banner + Dynamic Year & Department Placement Readiness UI
 * ========================================================================== */
const ReadinessDetail: React.FC<{
  dynamicTasks: StudentDynamicTasksResponse;
  onTasksUpdated: (next: StudentDynamicTasksResponse) => void;
  onBack?: () => void;
  onError: (m: string) => void;
  onSuccess: (m: string) => void;
}> = ({ dynamicTasks, onTasksUpdated, onBack, onError, onSuccess }) => {
  const s = dynamicTasks.student;

  return (
    <>
      {/* ── Student information ─────────────────────────────────────────── */}
      <section className="pr-student" aria-label="Student information">
        <div className="pr-student-main">
          <span className="pr-student-avatar" aria-hidden="true">
            <GraduationCap size={22} />
          </span>
          <div className="pr-student-core">
            <div className="pr-student-text">
              <h2 className="pr-student-name">{s.fullName || 'Student readiness'}</h2>
              <p className="pr-student-reg">
                <span className="pr-student-meta-label">Register no.</span>{' '}
                <span className="pr-student-meta-value">{s.registerNumber}</span>
              </p>
            </div>
            <div className="pr-student-details" role="list" aria-label="Student details">
              <div className="pr-student-detail" role="listitem">
                <span className="pr-student-meta-label">Department</span>
                <span className="pr-student-meta-value">
                  {s.departmentName || 'Not recorded'}
                </span>
              </div>
              <div className="pr-student-detail" role="listitem">
                <span className="pr-student-meta-label">Year</span>
                <span className="pr-student-meta-value">
                  {s.yearLabel ||
                    (typeof s.year === 'number' ? `Year ${s.year}` : 'Not recorded')}
                </span>
              </div>
              <div className="pr-student-detail" role="listitem">
                <span className="pr-student-meta-label">Section</span>
                <span className="pr-student-meta-value">
                  {s.section ? `Section ${s.section}` : 'Not recorded'}
                </span>
              </div>
            </div>
          </div>
        </div>
        {onBack && (
          <div className="pr-student-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
              <ArrowLeft size={14} /> Back to overview
            </button>
          </div>
        )}
      </section>

      {/* ── Dynamic Year & Department Assigned Tasks (Years 1–4) ──────── */}
      <DynamicTasksSection
        dynamicTasks={dynamicTasks}
        onTasksUpdated={onTasksUpdated}
        onError={onError}
        onSuccess={onSuccess}
      />
    </>
  );
};

/* ========================================================================== *
 * The shared view: student self mode, or the server-scoped overview + drill-in.
 * ========================================================================== */
export const PlacementReadinessView: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();
  const isStudentView = user?.role === 'STUDENT';

  const [dynamicTasks, setDynamicTasks] = useState<StudentDynamicTasksResponse | null>(null);
  const [list, setList] = useState<ReadinessListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [drillId, setDrillId] = useState('');
  const [drillName, setDrillName] = useState('');

  const fetchId = useRef(0);

  // Debounce the free-text search so typing does not fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const selfId = user?.studentId || user?.username || '';

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      if (isStudentView) {
        if (!selfId) {
          setError('Your student record could not be resolved. Please sign in again.');
          setLoading(false);
          return;
        }
        const tasksRes = await api.placementReadiness.studentTasks(selfId);
        if (id !== fetchId.current) return;
        setDynamicTasks(tasksRes.data);
        setList(null);
      } else if (drillId) {
        const tasksRes = await api.placementReadiness.studentTasks(drillId);
        if (id !== fetchId.current) return;
        setDynamicTasks(tasksRes.data);
        setList(null);
      } else {
        const res = await api.placementReadiness.list({ search, page, limit: 25 });
        if (id !== fetchId.current) return;
        setList(res.data);
        setDynamicTasks(null);
      }
    } catch (err) {
      if (id !== fetchId.current) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Could not load placement readiness. Check your connection and try again.';
      setError(msg);
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [isStudentView, selfId, drillId, search, page]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const scope = list?.scope;

  return (
    <div className="dashboard pr-page">
      <PageHeader
        title="Placement Readiness"
        subtitle={
          isStudentView
            ? 'Submit required proof (PDF or URL) for each placement task assigned to your academic year and department. Verified tasks count toward your progress.'
            : 'Mentee-wise placement readiness overview for your server-enforced scope. Open a student to inspect their submitted evidence and verified progress.'
        }
      />

      {loading && !dynamicTasks && !list && (
        <div className="ew-card pr-loading" aria-busy="true">
          <RefreshCw size={18} className="spin" aria-hidden="true" />{' '}
          {drillName ? `Loading ${drillName}'s readiness tasks…` : 'Loading placement readiness…'}
        </div>
      )}

      {error && (
        <div className="ew-error" role="alert">
          <ShieldAlert size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Retry
          </button>
          {!isStudentView && drillId && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setDrillId('');
                setDrillName('');
                setDynamicTasks(null);
                setError(null);
              }}
            >
              <ArrowLeft size={14} /> Back to overview
            </button>
          )}
        </div>
      )}

      {/* ── Overview list (mentoring & admin roles) ───────────────────────── */}
      {!isStudentView && list && !dynamicTasks && !error && (
        <>
          <div className="pr-scope">
            <Users size={15} aria-hidden="true" />
            <span>
              <strong>{scope?.label}</strong>
              {scope?.description ? ` — ${scope.description}` : ''}
            </span>
          </div>

          <div className="ew-filters" role="search">
            <label className="ew-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                className="ew-input"
                placeholder="Search student name or register number…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search students in your readiness scope"
              />
            </label>
          </div>

          {list.items.length === 0 && (
            <EmptyState
              icon={<ListChecks size={26} />}
              title={search ? 'No students match this search' : 'No students in your scope'}
              description={
                search
                  ? 'Try a different name or register number. Only students inside your server-enforced scope appear here.'
                  : 'Students appear here once they are in your scope (assigned mentees for a mentor, your department for a HOD).'
              }
            />
          )}

          {list.items.length > 0 && (
            <>
              <div className="pr-overview" aria-live="polite">
                {list.items.map((row) => (
                  <div key={row.student.id} className="pr-overview-row">
                    <div className="pr-overview-id">
                      <span className="pr-overview-name">{row.student.fullName}</span>
                      <span className="pr-overview-meta">
                        {row.student.registerNumber}
                        {row.student.departmentName ? ` · ${row.student.departmentName}` : ''}
                        {typeof row.student.year === 'number' ? ` · Year ${row.student.year}` : ''}
                        {row.student.currentMentorName
                          ? ` · Mentor: ${row.student.currentMentorName}`
                          : ''}
                      </span>
                    </div>
                    <div className="pr-overview-counts" aria-label="Historical readiness counts">
                      <span className="pr-chip ew-status-resolved">
                        <CheckCircle2 size={13} aria-hidden="true" /> {row.summary.completed}{' '}
                        completed
                      </span>
                      <span className="pr-chip ew-status-progress">
                        <CircleDot size={13} aria-hidden="true" /> {row.summary.inProgress} in
                        progress
                      </span>
                      <span className="pr-chip ew-chip-neutral">
                        <Circle size={13} aria-hidden="true" /> {row.summary.notRecorded} not
                        recorded
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setDrillId(row.student.id);
                        setDrillName(row.student.fullName);
                      }}
                    >
                      View tasks
                    </button>
                  </div>
                ))}
              </div>

              {list.pagination.pages > 1 && (
                <div className="ew-pagination">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={list.pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <span>
                    Page {list.pagination.page} of {list.pagination.pages} ·{' '}
                    {list.pagination.total} student(s)
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!list.pagination.hasMore}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Next page"
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ── One student's dynamic placement readiness ─────────────────────── */}
      {dynamicTasks && !error && (
        <ReadinessDetail
          dynamicTasks={dynamicTasks}
          onTasksUpdated={setDynamicTasks}
          onBack={
            isStudentView
              ? undefined
              : () => {
                  setDrillId('');
                  setDrillName('');
                  setDynamicTasks(null);
                }
          }
          onError={(m) => toast.error(m)}
          onSuccess={(m) => toast.success(m)}
        />
      )}

      {!loading && !error && !dynamicTasks && !list && !isStudentView && (
        <EmptyState
          icon={<ListChecks size={26} />}
          title="No placement readiness data"
          description="Nothing was returned for your scope."
        />
      )}
    </div>
  );
};

export default PlacementReadinessView;
