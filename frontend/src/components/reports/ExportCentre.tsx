import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type ReportExportCatalogue, type ReportExportItem } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { EmptyState } from '../common/EmptyState';
import { Download, File, FileSpreadsheet, FileText, Info, RefreshCw, ShieldCheck } from 'lucide-react';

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
 * The centre downloads bytes (XLSX / CSV / PDF) and hands them to the browser. It
 * performs no calculation, invents no row and, on an empty scope, still produces
 * a valid file with its headers (the server returns an honest empty workbook,
 * never a fabricated placeholder row).
 *
 * LAYOUT
 * ------
 * The surface owns a dedicated `ec-*` namespace (see `index.css`) instead of
 * borrowing the shared `ew-*` panel classes, because the Early Warning,
 * Follow-up and Growth surfaces share those and need them left alone. Each card
 * is a flex column — header, description, metadata, column list, actions — with
 * the action row anchored to the bottom, so the Excel / CSV / PDF buttons line up
 * across a row of cards. The grid is a responsive CSS grid, so four columns
 * appear only when the cards genuinely have room for their text.
 */

interface ExportCentreProps {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  /** Optional: called after a download begins, for parent refresh hooks. */
  onExport?: (reportId: string, format: string, filename: string) => void;
}

/** The exact format name, used for the tooltip and the accessible name. */
const FORMAT_LABEL: Record<string, string> = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV (.csv)',
  pdf: 'PDF (.pdf)',
};

/**
 * The compact label shown on the button itself. The full format name stays in
 * the tooltip / accessible name, so nothing is lost — the button only has to fit
 * inside a card that may be a quarter of a laptop screen wide.
 */
const FORMAT_SHORT: Record<string, string> = {
  xlsx: 'Excel',
  csv: 'CSV',
  pdf: 'PDF',
};

const FORMAT_ICON: Record<string, React.ReactNode> = {
  xlsx: <FileSpreadsheet size={14} />,
  csv: <FileText size={14} />,
  pdf: <File size={14} />,
};

/**
 * `Step 12 — Placement Readiness` -> step `Step 12`, name `Placement Readiness`.
 * The report's own `source` string is kept verbatim in the tooltip, so the
 * server field and its meaning are preserved exactly.
 */
function splitSource(source: string): { step: string | null; name: string } {
  const raw = (source || '').trim();
  const cut = raw.search(/\s+[—–-]\s+/);
  if (cut === -1) return { step: null, name: raw };
  return {
    step: raw.slice(0, cut).trim(),
    name: raw.slice(cut).replace(/^[\s—–-]+/, '').trim(),
  };
}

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
    <section className="ec-root" aria-label={title}>
      <header className="ec-head">
        <div className="ec-head-main">
          <div className="ec-eyebrow">{eyebrow}</div>
          <h3 className="ec-title">
            <Download size={18} aria-hidden="true" />
            {title}
          </h3>
          <p className="ec-subtitle">{subtitle}</p>
        </div>
        <div className="ec-head-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={16} aria-hidden="true" /> {loading ? 'Loading…' : 'Refresh'}
          </button>
        </div>
      </header>

      <div className="ec-body">
        {loading && !data && <p className="ec-status">Loading the report catalogue…</p>}

        {error && !loading && (
          <div className="ec-status ec-status-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}

        {data && (
          <>
            <div className="ec-scope">
              <ShieldCheck size={16} aria-hidden="true" />
              <div>
                <strong className="ec-scope-label">{data.scope.label}</strong>
                <div className="ec-scope-text">{data.scope.description}</div>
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
              <div className="ec-grid">
                {data.items.map((item) => {
                  const { step, name } = splitSource(item.source);
                  return (
                    <article className="ec-card" key={item.id}>
                      <div className="ec-card-head">
                        <span className="ec-card-icon" aria-hidden="true">
                          <FileSpreadsheet size={17} />
                        </span>
                        <h4 className="ec-card-title">{item.title}</h4>
                      </div>

                      <p className="ec-card-desc">{item.description}</p>

                      <div className="ec-meta" title={item.source}>
                        {step && <span className="ec-chip-step">{step}</span>}
                        {name && <span className="ec-chip-name">{name}</span>}
                      </div>

                      <p className="ec-rowunit">One {item.rowUnit} per row</p>

                      {item.columns.length > 0 && (
                        <div className="ec-cols">
                          <span className="ec-cols-label">Columns ({item.columns.length})</span>
                          <span className="ec-cols-list">{item.columns.join(' · ')}</span>
                        </div>
                      )}

                      <div className="ec-actions">
                        {item.formats.map((format) => {
                          const fullLabel = FORMAT_LABEL[format] || format;
                          return (
                            <button
                              key={format}
                              type="button"
                              className={`btn btn-sm ${format === 'xlsx' ? 'btn-primary' : 'btn-secondary'}`}
                              title={fullLabel}
                              aria-label={`${item.title} — ${fullLabel}`}
                              disabled={busy === `${item.id}:${format}`}
                              onClick={() => void handleDownload(item, format)}
                            >
                              {FORMAT_ICON[format] || <Download size={14} />}
                              {busy === `${item.id}:${format}` ? 'Working…' : FORMAT_SHORT[format] || format}
                            </button>
                          );
                        })}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="ec-policy">
              <p className="ec-policy-line">
                <Info size={14} aria-hidden="true" />
                <span>{data.policy.narrative}</span>
              </p>
              <p className="ec-policy-line">
                <Info size={14} aria-hidden="true" />
                <span>{data.policy.emptyData}</span>
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default ExportCentre;
