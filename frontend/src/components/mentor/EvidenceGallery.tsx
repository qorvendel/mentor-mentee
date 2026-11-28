import React, { useEffect, useState } from 'react';
import { Download, Loader2, X, Users, MapPin, Clock, Upload, Pencil, Check } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { describeLocationStatus, describePlaceNameStatus } from '../../utils/evidence';
import type { StoredEvidenceView } from './EvidenceUploader';

/**
 * Read-only gallery of the photos already saved on a mentoring record.
 *
 * Photos are private, so the bytes are fetched with the bearer token and shown
 * from a temporary object URL — a plain `<img src>` cannot work because
 * `/uploads` is not a public static mount. The URL is revoked when the viewer
 * closes so the blob is not held in memory.
 */
interface EvidenceGalleryProps {
  evidence: StoredEvidenceView[];
  /** Shown when a record has no photos, so the mentor is not left guessing. */
  emptyHint?: string;
  /**
   * Mentors/HOD/admin may correct the saved place name. Students can view the
   * gallery but must not be offered an edit control (the server enforces this
   * too).
   */
  canEditPlaceName?: boolean;
}

export const EvidenceGallery: React.FC<EvidenceGalleryProps> = ({
  evidence = [],
  emptyHint,
  canEditPlaceName = false,
}) => {
  const toast = useToast();
  const [viewing, setViewing] = useState<{ item: StoredEvidenceView; url: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editingPlace, setEditingPlace] = useState(false);
  const [placeDraft, setPlaceDraft] = useState('');
  const [savingPlace, setSavingPlace] = useState(false);
  const [placeError, setPlaceError] = useState('');
  // Local copy of names saved in this session, so closing and reopening the same
  // photo shows the corrected name even before the parent list is re-fetched.
  const [placeUpdates, setPlaceUpdates] = useState<
    Record<string, { placeName: string | null; placeNameStatus?: string }>
  >({});

  const withPlaceUpdate = (item: StoredEvidenceView): StoredEvidenceView =>
    placeUpdates[item.evidenceId] ? { ...item, ...placeUpdates[item.evidenceId] } : item;

  const getFormattedDateTime = (rawDate: any) => {
    if (!rawDate) return { dateStr: '-', timeStr: '-' };
    const d = new Date(rawDate);
    if (isNaN(d.getTime())) return { dateStr: '-', timeStr: '-' };
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const yr = d.getFullYear();
    const dateStr = `${day}-${month}-${yr}`;
    const timeStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    return { dateStr, timeStr };
  };

  const open = async (source: StoredEvidenceView) => {
    const item = withPlaceUpdate(source);
    setError('');
    setPlaceError('');
    setEditingPlace(false);
    setPlaceDraft(String(item.placeName || ''));
    setLoading(true);
    try {
      const blob = await api.counselling.fetchEvidenceBlob(item.evidenceId);
      setViewing({ item, url: URL.createObjectURL(blob) });
    } catch (err: any) {
      setError(err?.message || 'This photo could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  const close = () => {
    if (viewing) URL.revokeObjectURL(viewing.url);
    setViewing(null);
    setEditingPlace(false);
    setPlaceError('');
  };

  const savePlaceName = async () => {
    if (!viewing) return;
    setSavingPlace(true);
    setPlaceError('');
    try {
      const text = placeDraft.trim();
      const res: any = await api.counselling.updateEvidencePlaceName(viewing.item.evidenceId, text || null);
      const updated = res?.data ?? res;
      const nextPlaceName = typeof updated?.placeName === 'string' ? updated.placeName : text || null;
      const nextStatus = updated?.placeNameStatus || (text ? 'MANUAL' : 'NOT_ATTEMPTED');
      setPlaceUpdates((current) => ({
        ...current,
        [viewing.item.evidenceId]: { placeName: nextPlaceName, placeNameStatus: nextStatus },
      }));
      setViewing((current) =>
        current
          ? {
              ...current,
              item: {
                ...current.item,
                placeName: nextPlaceName,
                placeNameStatus: nextStatus,
              },
            }
          : current
      );
      setEditingPlace(false);
    } catch (err: any) {
      setPlaceError(err?.message || 'The place name could not be saved.');
    } finally {
      setSavingPlace(false);
    }
  };

  // Release the object URL if the gallery unmounts while a photo is open.
  useEffect(() => {
    return () => {
      if (viewing) URL.revokeObjectURL(viewing.url);
    };
  }, [viewing]);

  if (evidence.length === 0) {
    if (!emptyHint) return null;
    return (
      <div style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>{emptyHint}</div>
    );
  }

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
        {evidence.map((source) => {
          const item = withPlaceUpdate(source);
          const { dateStr, timeStr } = getFormattedDateTime(item.serverUploadedAt || item.uploadedAt);
          return (
          <button
            key={item.evidenceId}
            type="button"
            onClick={() => open(item)}
            style={{
              position: 'relative',
              width: '148px',
              padding: 0,
              borderRadius: '8px',
              overflow: 'hidden',
              border: '1px solid var(--border-color)',
              backgroundColor: 'var(--surface-subtle)',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
            }}
            title={item.fileName || 'Evidence photo'}
          >
            <div
              style={{
                height: '72px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--surface-tint)',
                color: 'var(--text-tertiary)',
                fontSize: '0.68rem',
                fontWeight: 700,
                letterSpacing: '0.5px',
              }}
            >
              📸 PHOTO
            </div>
            <div style={{ padding: '0.4rem 0.45rem', textAlign: 'left', backgroundColor: 'var(--surface)' }}>
              <div style={{ fontSize: '0.62rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
                Uploaded Date: {dateStr}
              </div>
              <div style={{ fontSize: '0.62rem', color: 'var(--text-secondary)', lineHeight: 1.3, marginTop: 2 }}>
                Uploaded Time: {timeStr}
              </div>
              <div style={{ fontSize: '0.58rem', color: 'var(--text-tertiary)', marginTop: 2 }}>
                {item.fileSize ? `${Math.round(item.fileSize / 1024)} KB` : ''}
              </div>
            </div>
            {item.context === 'SATURDAY_MEETING' && (
              <span
                title="Saturday common meeting evidence, shared across participants"
                style={{
                  position: 'absolute',
                  top: '4px',
                  left: '4px',
                  background: 'rgba(180,83,9,0.9)',
                  color: '#ffffff',
                  borderRadius: '4px',
                  padding: '1px 4px',
                  fontSize: '0.58rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                }}
              >
                <Users size={9} />
              </span>
            )}
          </button>
          );
        })}
      </div>

      {error && (
        <div style={{ marginTop: '0.5rem', fontSize: '0.76rem', color: 'var(--tone-danger-fg)', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {viewing && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={close}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15,23,42,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1.25rem',
            zIndex: 'var(--z-modal)' as any,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: 'var(--surface)',
              borderRadius: '12px',
              maxWidth: '620px',
              width: '100%',
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: '1rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '0.75rem',
                gap: '0.75rem',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                {viewing.item.fileName || 'Evidence photo'}
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close"
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-tertiary)',
                  display: 'flex',
                  padding: '0.2rem',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <img
              src={viewing.url}
              alt="Mentoring evidence"
              style={{
                width: '100%',
                borderRadius: '8px',
                border: '1px solid var(--border-color)',
                display: 'block',
              }}
            />

            <div
              style={{
                marginTop: '0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.35rem',
              }}
            >
              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Upload size={12} /> Uploaded Date
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                  Uploaded Date: {getFormattedDateTime(viewing.item.serverUploadedAt || viewing.item.uploadedAt).dateStr}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} /> Uploaded Time
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                  Uploaded Time: {getFormattedDateTime(viewing.item.serverUploadedAt || viewing.item.uploadedAt).timeStr}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600 }}>Uploaded by</span>
                <span style={{ color: 'var(--text-secondary)' }}>{viewing.item.capturedBy || 'Unknown'}</span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} /> Photo capture time
                </span>
                <span style={{ color: viewing.item.captureTime ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
                  {viewing.item.captureTime
                    ? `${new Date(viewing.item.captureTime).toLocaleString()} (EXIF metadata)`
                    : 'Capture time unavailable'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  <MapPin size={12} /> Location
                </span>
                <span style={{ color: viewing.item.locationStatus === 'CAPTURED' ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
                  {describeLocationStatus(viewing.item.locationStatus)}
                  {viewing.item.locationStatus === 'CAPTURED' && viewing.item.accuracyMeters != null
                    ? ` · accuracy ±${Math.round(viewing.item.accuracyMeters)} m`
                    : ''}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem', alignItems: 'flex-start' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600 }}>Place name</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {editingPlace ? (
                    <div>
                      <input
                        type="text"
                        className="form-control"
                        value={placeDraft}
                        onChange={(e) => setPlaceDraft(e.target.value)}
                        maxLength={160}
                        disabled={savingPlace}
                        placeholder="e.g. K.S.R. College of Engineering, Tiruchengode"
                        style={{ fontSize: '0.78rem', minHeight: '34px' }}
                      />
                      <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.35rem' }}>
                        <button
                          type="button"
                          onClick={savePlaceName}
                          disabled={savingPlace}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            background: '#1D4ED8',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            padding: '0.25rem 0.55rem',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            cursor: savingPlace ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {savingPlace ? <Loader2 size={11} className="spin" /> : <Check size={11} />}
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlace(false);
                            setPlaceDraft(String(viewing.item.placeName || ''));
                            setPlaceError('');
                          }}
                          disabled={savingPlace}
                          style={{
                            background: 'transparent',
                            border: '1px solid var(--border-color)',
                            borderRadius: '6px',
                            padding: '0.25rem 0.55rem',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            color: 'var(--text-secondary)',
                            cursor: savingPlace ? 'not-allowed' : 'pointer',
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                      <div style={{ fontSize: '0.66rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
                        Enter the building/college, area, city and district. Coordinates are not accepted as a place name.
                      </div>
                      {placeError ? (
                        <div style={{ fontSize: '0.7rem', color: 'var(--tone-danger-fg)', fontWeight: 600, marginTop: '0.25rem' }}>
                          {placeError}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <span style={{ color: viewing.item.placeName ? 'var(--text-secondary)' : 'var(--text-tertiary)' }}>
                      {viewing.item.placeName
                        ? viewing.item.placeName
                        : viewing.item.locationStatus === 'CAPTURED'
                          ? describePlaceNameStatus(viewing.item.placeNameStatus)
                          : 'No place name recorded'}
                    </span>
                  )}
                </div>
                {canEditPlaceName && !editingPlace ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaceDraft(String(viewing.item.placeName || ''));
                      setPlaceError('');
                      setEditingPlace(true);
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      background: 'transparent',
                      border: '1px solid var(--border-color)',
                      borderRadius: '6px',
                      padding: '0.2rem 0.45rem',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Pencil size={11} />
                    Edit
                  </button>
                ) : null}
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600 }}>Location captured</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {viewing.item.locationCapturedAt
                    ? new Date(viewing.item.locationCapturedAt).toLocaleString()
                    : '—'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', fontSize: '0.75rem' }}>
                <span style={{ minWidth: '118px', color: 'var(--text-tertiary)', fontWeight: 600 }}>File</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {viewing.item.fileSize ? `${Math.round(viewing.item.fileSize / 1024)} KB` : '—'}
                  {viewing.item.context === 'SATURDAY_MEETING' ? ' · Saturday common meeting' : ''}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                api.counselling
                  .downloadEvidence(viewing.item.evidenceId, viewing.item.fileName)
                  .catch((err) => toast.error(`Could not download this photo: ${err?.message || 'Unknown error.'}`))
              }
              style={{
                marginTop: '0.85rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                background: '#1D4ED8',
                color: '#ffffff',
                border: 'none',
                borderRadius: '7px',
                padding: '0.5rem 0.85rem',
                fontSize: '0.82rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Download size={14} />
              Download photo
            </button>
          </div>
        </div>
      )}

      {loading && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15,23,42,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 'var(--z-modal)' as any,
          }}
        >
          <div
            style={{
              background: 'var(--surface)',
              borderRadius: '10px',
              padding: '1rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.55rem',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
            }}
          >
            <Loader2 size={16} className="spin" />
            Loading photo...
          </div>
        </div>
      )}
    </div>
  );
};