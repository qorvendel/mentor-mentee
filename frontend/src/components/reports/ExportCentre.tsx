import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type ReportExportCatalogue, type ReportExportItem } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { EmptyState } from '../common/EmptyState';
import { Download, FileSpreadsheet, FileText, Info, RefreshCw, ShieldCheck } from 'lucide-react';

/**
 * ============================================================================
 * SMART REPORTS & EXPORT CENTRE (Step 17) — one shared, role-aware export surface
 * ============================================================================
 * ONE component serves every role that is allowed to export. It reads the
 * SERVER-computed catalogue (`GET /api/reports/exports`) and renders exactly the
 * reports that role is authorised to generate — the client never decides what
 * may be exported, and never decides the row scope.
 *
 * Every file is built server-side from the SAME services the dashboards read,
 * so an exported figure can never disagree with the screen it was taken from.
 * The centre shows the server's own scope banner and column list, so the caller
 * can see what a download will contain before starting it.
 *
 * The centre downloads bytes (XLSX / CSV) and hands them to the browser. It
 * performs no calculation, invents no row and, on an empty scope, still produces
 * a valid file with its headers (the server returns an honest empty workbook,
 * never a fabricated placeholder row).
 */

interface ExportCentreProps {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  /** Optional: called after a download begins, for parent refresh hooks. */
  onExport?: (reportId: string, format: string, filename: string) => void;
}

const FORMAT_LABEL: Record<string, string> = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV (.csv)',
};

export const ExportCentre: React.FC<ExportCentreProps> = ({
  eyebrow = 'Reports',
  title = 'Export Centre',
  subtitle = 'Download the same figures the dashboards show, scoped to your role.',
  onExport,
}) => {
  const toast = useToast();
  const [data, setData] = useState<ReportExportCatalogue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.exportCentre.catalogue();
      setData(res.data);
    } catch (err: any) {
      setError(err instanceof ApiError ? err.userMessage : err?.message || 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDownload = useCallback(
    async (item: ReportExportItem, format: string) => {
      const key = `${item.id}:${format}`;
      setBusy(key);
      try {
        const filename = await api.exportCentre.download(item.id, format);
        toast.success(`${item.title} downloaded as ${filename}.`, 'Export ready');
        onExport?.(item.id, format, filename);
      } catch (err: any) {
        toast.error(
          err instanceof ApiError ? err.userMessage : err?.message || 'The export failed.',
          'Export failed'
        );
      } finally {
        setBusy(null);
      }
    },
    [toast, onExport]
  );

  return (
    <div className="ew-card" style={{ marginBottom: '1.25rem' }}>
      <div className="ew-card-head">
        <div>
          <div className="ew-eyebrow">{eyebrow}</div>
          <h3 className="ew-card-title">
            <Download size={18} /> {title}
          </h3>
          <p className="ew-panel-more" style={{ marginTop: '0.25rem' }}>
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw size={16} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {loading && !data && (
        <div className="ew-panel-more" style={{ padding: '1rem 0' }}>
          Loading the report catalogue…
        </div>
      )}

      {error && !loading && (
        <div className="ew-panel-more" style={{ padding: '1rem 0', color: '#b91c1c' }}>
          {error}{' '}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="ew-scope" style={{ marginBottom: '0.85rem' }}>
            <ShieldCheck size={16} />
            <div>
              <strong>{data.scope.label}</strong>
              <div>{data.scope.description}</div>
            </div>
          </div>

          {data.items.length === 0 ? (
            <EmptyState
              icon={<FileText size={22} />}
              title="No exports are available for your role"
              description="Exports follow the same role scope as the dashboards. There is nothing you are authorised to download here."
              compact
            />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                gap: '0.85rem',
              }}
            >
              {data.items.map((item) => (
                <div
                  key={item.id}
                  className="ew-panel"
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
                    <FileSpreadsheet size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{item.title}</div>
                      <div className="ew-panel-more">{item.description}</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    <span className="ew-chip">{item.source}</span>
                    <span className="ew-chip">{item.rowUnit} per row</span>
                  </div>

                  {item.columns.length > 0 && (
                    <div className="ew-panel-more" style={{ fontSize: '0.78rem' }}>
                      Columns: {item.columns.join(' · ')}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: 'auto' }}>
                    {item.formats.map((format) => (
                      <button
                        key={format}
                        type="button"
                        className={format === 'xlsx' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                        disabled={busy === `${item.id}:${format}`}
                        onClick={() => void handleDownload(item, format)}
                      >
                        <Download size={14} />{' '}
                        {busy === `${item.id}:${format}` ? 'Preparing…' : FORMAT_LABEL[format] || format}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="ew-panel-more" style={{ marginTop: '0.85rem', display: 'flex', gap: '0.4rem' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{data.policy.narrative}</span>
          </div>
          <div className="ew-panel-more" style={{ marginTop: '0.3rem', display: 'flex', gap: '0.4rem' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{data.policy.emptyData}</span>
          </div>
        </>
      )}
    </div>
  );
};

export default ExportCentre;
