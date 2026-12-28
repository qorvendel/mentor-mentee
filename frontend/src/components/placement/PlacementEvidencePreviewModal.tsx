import React, { useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type PlacementEvidenceItem,
  type PlacementSubmissionHistoryEntry,
  type PlacementVerificationStatus,
} from '../../api/client';
import { Modal } from '../common/Modal';
import { isExactPdfMime, safeHref } from '../../utils/safeUrl';
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  ExternalLink,
  Download,
  Eye,
  History,
  MessageSquare,
  AlertTriangle,
} from 'lucide-react';

export interface PlacementEvidenceInspectTarget {
  studentId: string;
  taskId: string;
  studentName: string;
  registerNumber?: string;
  departmentName?: string;
  yearLabel?: string;
  taskTitle: string;
  evidenceTypeLabel: string;
  verificationStatus: PlacementVerificationStatus;
  verificationStatusLabel: string;
  submissionStatusLabel?: string;
  submittedAt: string | null;
  verifiedAt?: string | null;
  verifiedByName?: string | null;
  verifiedByRole?: string | null;
  rejectedAt?: string | null;
  rejectedByName?: string | null;
  reviewerRemarks: string;
  studentRemarks: string;
  evidenceItems: PlacementEvidenceItem[];
  submissionHistory: PlacementSubmissionHistoryEntry[];
}

interface PlacementEvidencePreviewModalProps {
  target: PlacementEvidenceInspectTarget | null;
  onClose: () => void;
  /** When true, displays Approve / Reject controls for `PENDING_VERIFICATION` submissions. */
  canReview?: boolean;
  onReviewed?: () => Promise<void> | void;
  onError?: (msg: string) => void;
  onSuccess?: (msg: string) => void;
}

export function verificationStatusChipClass(status: PlacementVerificationStatus): string {
  if (status === 'VERIFIED') return 'ew-status-resolved';
  if (status === 'PENDING_VERIFICATION') return 'ew-status-progress';
  if (status === 'REJECTED') return 'ew-status-open';
  return 'ew-chip-neutral';
}

export function verificationStatusIcon(status: PlacementVerificationStatus): React.ReactNode {
  if (status === 'VERIFIED') return <CheckCircle2 size={12} aria-hidden="true" />;
  if (status === 'PENDING_VERIFICATION') return <Clock size={12} aria-hidden="true" />;
  if (status === 'REJECTED') return <XCircle size={12} aria-hidden="true" />;
  return <Clock size={12} aria-hidden="true" />;
}

export const PlacementEvidencePreviewModal: React.FC<PlacementEvidencePreviewModalProps> = ({
  target,
  onClose,
  canReview = false,
  onReviewed,
  onError,
  onSuccess,
}) => {
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);
  const [previewTitle, setPreviewTitle] = useState<string>('');
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [remarks, setRemarks] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [submittingDecision, setSubmittingDecision] = useState<'APPROVE' | 'REJECT' | null>(null);

  // Clean up object URLs whenever modal target changes or closes.
  useEffect(() => {
    setRemarks('');
    setReviewError(null);
    setPreviewItemId(null);
    setPreviewTitle('');
    setPreviewError(null);
    setPreviewBlobUrl((prev) => {
      if (prev) window.URL.revokeObjectURL(prev);
      return null;
    });
  }, [target?.studentId, target?.taskId]);

  useEffect(() => {
    return () => {
      if (previewBlobUrl) window.URL.revokeObjectURL(previewBlobUrl);
    };
  }, [previewBlobUrl]);

  const handleOpenPdf = async (item: PlacementEvidenceItem) => {
    if (!target) return;
    setPreviewItemId(item.itemId);
    setPreviewTitle(item.fileName || item.label || 'Submitted Evidence PDF');
    setPreviewError(null);
    setPreviewLoading(true);
    setPreviewBlobUrl((prev) => {
      if (prev) window.URL.revokeObjectURL(prev);
      return null;
    });

    try {
      const { blob } = await api.placementReadiness.fetchEvidenceFileBlob(
        target.studentId,
        target.taskId,
        item.itemId
      );
      if (!isExactPdfMime(blob.type)) {
        setPreviewError('This submitted file is not a valid PDF document and cannot be previewed inline.');
        return;
      }
      const url = window.URL.createObjectURL(blob);
      setPreviewBlobUrl(url);
    } catch (err: any) {
      setPreviewError(
        err instanceof ApiError ? err.message : 'Unable to load the submitted PDF file.'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownloadPdf = async (item: PlacementEvidenceItem) => {
    if (!target) return;
    try {
      await api.placementReadiness.downloadEvidenceFile(
        target.studentId,
        target.taskId,
        item.itemId,
        item.fileName
      );
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Unable to download PDF evidence.';
      setPreviewError(msg);
      onError?.(msg);
    }
  };

  const handleDecision = async (decision: 'APPROVE' | 'REJECT') => {
    if (!target || submittingDecision) return;
    setReviewError(null);
    const cleanRemarks = remarks.trim();
    if (decision === 'REJECT' && cleanRemarks.length < 3) {
      setReviewError('Please enter a clear rejection reason (at least 3 characters).');
      return;
    }

    setSubmittingDecision(decision);
    try {
      const res = await api.placementReadiness.verifySubmission(target.studentId, target.taskId, {
        decision,
        remarks: cleanRemarks || undefined,
      });
      onSuccess?.(
        res.message ||
          (decision === 'APPROVE'
            ? 'Evidence approved and task verified.'
            : 'Evidence rejected.')
      );
      await onReviewed?.();
      onClose();
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Failed to record review decision.';
      setReviewError(msg);
      onError?.(msg);
    } finally {
      setSubmittingDecision(null);
    }
  };

  const renderEvidenceList = (items: PlacementEvidenceItem[]) => (
    <div className="prc-ev-items-list">
      {items.map((item) => (
        <div key={item.itemId} className="prc-ev-item-card">
          <div className="prc-ev-item-info">
            <span className={`prc-ev-kind-pill prc-ev-kind-pill--${item.kind.toLowerCase()}`}>
              {item.kind === 'PDF' ? <FileText size={13} aria-hidden="true" /> : <ExternalLink size={13} aria-hidden="true" />}
              {item.kind}
            </span>
            <div className="prc-ev-item-text">
              <strong>{item.kind === 'PDF' ? item.fileName || item.label : item.label || item.domain || 'External URL'}</strong>
              {item.kind === 'PDF' && typeof item.fileSize === 'number' && (
                <span className="prc-ev-item-meta">
                  {(item.fileSize / 1024).toFixed(1)} KB · Submitted{' '}
                  {item.submittedAt ? new Date(item.submittedAt).toLocaleString() : ''}
                </span>
              )}
              {item.kind === 'URL' && item.url && (
                <span className="prc-ev-item-url">{item.url}</span>
              )}
            </div>
          </div>
          <div className="prc-ev-item-actions">
            {item.kind === 'PDF' ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => void handleOpenPdf(item)}
                >
                  <Eye size={13} aria-hidden="true" /> Preview PDF
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => void handleDownloadPdf(item)}
                >
                  <Download size={13} aria-hidden="true" /> Download
                </button>
              </>
            ) : safeHref(item.url) ? (
              <a
                href={safeHref(item.url)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-xs"
              >
                <ExternalLink size={13} aria-hidden="true" /> Open Link
              </a>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={() => !submittingDecision && onClose()}
      title={target ? `Evidence Review — ${target.taskTitle}` : 'Evidence Review'}
      maxWidth="780px"
      footer={
        <div className="prc-modal-footer">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            disabled={Boolean(submittingDecision)}
          >
            Close
          </button>
        </div>
      }
    >
      {target && (
        <div className="prc-ev-modal-body">
          <div className="prc-ev-summary-bar">
            <div>
              <strong>{target.studentName}</strong>
              <p className="prc-ev-submeta">
                {target.registerNumber ? `${target.registerNumber} · ` : ''}
                {target.departmentName ? `${target.departmentName} · ` : ''}
                {target.yearLabel || ''}
              </p>
            </div>
            <div className="prc-ev-status-group">
              <span className="pr-chip ew-chip-neutral">{target.evidenceTypeLabel}</span>
              <span className={`pr-chip ${verificationStatusChipClass(target.verificationStatus)}`}>
                {verificationStatusIcon(target.verificationStatus)} {target.verificationStatusLabel}
              </span>
            </div>
          </div>

          <div className="prc-ev-timestamps">
            {target.submittedAt && (
              <span>
                Submitted: <strong>{new Date(target.submittedAt).toLocaleString()}</strong>
              </span>
            )}
            {target.verifiedAt && (
              <span>
                Verified: <strong>{new Date(target.verifiedAt).toLocaleString()}</strong>
                {target.verifiedByName ? ` by ${target.verifiedByName} (${target.verifiedByRole || 'Reviewer'})` : ''}
              </span>
            )}
            {target.rejectedAt && !target.verifiedAt && (
              <span>
                Rejected: <strong>{new Date(target.rejectedAt).toLocaleString()}</strong>
                {target.rejectedByName ? ` by ${target.rejectedByName}` : ''}
              </span>
            )}
          </div>

          {target.studentRemarks && (
            <div className="prc-ev-note prc-ev-note--student">
              <MessageSquare size={14} aria-hidden="true" />
              <span>
                <strong>Student Note:</strong> {target.studentRemarks}
              </span>
            </div>
          )}

          {target.reviewerRemarks && (
            <div
              className={`prc-ev-note ${
                target.verificationStatus === 'REJECTED'
                  ? 'prc-ev-note--rejected'
                  : 'prc-ev-note--verified'
              }`}
            >
              <AlertTriangle size={14} aria-hidden="true" />
              <span>
                <strong>Reviewer Remarks:</strong> {target.reviewerRemarks}
              </span>
            </div>
          )}

          <div className="prc-ev-section">
            <h4>Current Submitted Evidence ({target.evidenceItems.length})</h4>
            {target.evidenceItems.length > 0 ? (
              renderEvidenceList(target.evidenceItems)
            ) : (
              <p className="prc-ev-empty">No evidence items currently attached.</p>
            )}
          </div>

          {(previewLoading || previewError || previewBlobUrl) && (
            <div className="prc-ev-pdf-viewer">
              <div className="prc-ev-pdf-header">
                <strong>
                  <FileText size={14} aria-hidden="true" /> {previewTitle}
                </strong>
                {previewBlobUrl && (
                  <a
                    href={previewBlobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-xs"
                  >
                    Open in New Tab
                  </a>
                )}
              </div>
              {previewLoading && <p className="prc-ev-empty">Loading secure PDF preview…</p>}
              {previewError && (
                <div className="ew-error" role="alert">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>{previewError}</span>
                </div>
              )}
              {previewBlobUrl && (
                <iframe
                  key={previewItemId || previewBlobUrl}
                  src={previewBlobUrl}
                  title={previewTitle || 'PDF Evidence Preview'}
                  className="prc-ev-pdf-frame"
                />
              )}
            </div>
          )}

          {canReview && target.verificationStatus === 'PENDING_VERIFICATION' && (
            <div className="prc-ev-review-box">
              <h4>Verification Decision</h4>
              {reviewError && (
                <div className="ew-error" role="alert">
                  <AlertTriangle size={14} aria-hidden="true" />
                  <span>{reviewError}</span>
                </div>
              )}
              <label className="prc-form-field prc-form-field--full">
                <span>Reviewer Remarks / Rejection Reason (required when rejecting)</span>
                <textarea
                  className="form-control"
                  rows={2}
                  maxLength={500}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional remarks for approval, or mandatory specific reason when rejecting…"
                />
              </label>
              <div className="prc-ev-review-actions">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(submittingDecision)}
                  onClick={() => void handleDecision('APPROVE')}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  {submittingDecision === 'APPROVE' ? 'Approving…' : 'Approve & Verify'}
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={Boolean(submittingDecision)}
                  onClick={() => void handleDecision('REJECT')}
                >
                  <XCircle size={14} aria-hidden="true" />
                  {submittingDecision === 'REJECT' ? 'Rejecting…' : 'Reject Evidence'}
                </button>
              </div>
            </div>
          )}

          {target.submissionHistory.length > 0 && (
            <div className="prc-ev-section">
              <h4>
                <History size={14} aria-hidden="true" /> Submission & Verification History (
                {target.submissionHistory.length})
              </h4>
              <ol className="prc-ev-history-list">
                {target.submissionHistory.map((entry) => (
                  <li key={entry.historyId} className="prc-ev-history-item">
                    <div className="prc-ev-history-head">
                      <span className="pr-chip ew-chip-neutral">v{entry.version}</span>
                      <strong>{entry.action}</strong>
                      <span className="prc-ev-item-meta">
                        by {entry.actorName || 'User'} ({entry.actorRole}) ·{' '}
                        {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : ''}
                      </span>
                    </div>
                    {entry.remarks && <p className="prc-ev-history-remark">“{entry.remarks}”</p>}
                    {entry.evidenceSnapshot.length > 0 && (
                      <div className="prc-ev-history-files">
                        {entry.evidenceSnapshot.map((it) => (
                          <span key={it.itemId} className="prc-ev-mini-chip">
                            {it.kind === 'PDF' ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void handleOpenPdf(it)}
                              >
                                <FileText size={11} aria-hidden="true" /> {it.fileName || 'PDF'}
                              </button>
                            ) : safeHref(it.url) ? (
                              <a
                                href={safeHref(it.url)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-ghost btn-xs"
                              >
                                <ExternalLink size={11} aria-hidden="true" /> {it.domain || 'Link'}
                              </a>
                            ) : null}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

export default PlacementEvidencePreviewModal;
