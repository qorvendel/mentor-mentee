import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Download,
  Eye,
  FileText,
  Info,
  RefreshCw,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { GuestPageHeader } from '../../components/guest/GuestPageHeader';
import { useGuestData } from '../../components/guest/useGuestData';

interface PublicGuide {
  id: string;
  title: string;
  category: string;
  fileType: string;
  status: string;
  downloadable: boolean;
  description: string;
  sections: Array<{ heading: string; body: string }>;
}

interface DocumentsPayload {
  documents: PublicGuide[];
  notice: string;
}

export const DocumentsGuidesPage: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [activeGuide, setActiveGuide] = useState<PublicGuide | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const fetchDocs = useCallback(() => api.guest.documents(), []);
  const { data, loading, error, reload } = useGuestData<DocumentsPayload>(fetchDocs);

  useEffect(() => {
    if (!activeGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveGuide(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activeGuide]);

  const categories = useMemo(() => {
    const docs = data?.documents || [];
    return ['All', ...Array.from(new Set(docs.map((d) => d.category)))];
  }, [data?.documents]);

  const filtered = useMemo(() => {
    const docs = data?.documents || [];
    const q = search.trim().toLowerCase();
    return docs.filter((doc) => {
      const catMatch = selectedCategory === 'All' || doc.category === selectedCategory;
      const textMatch =
        !q ||
        doc.title.toLowerCase().includes(q) ||
        doc.description.toLowerCase().includes(q);
      return catMatch && textMatch;
    });
  }, [data?.documents, selectedCategory, search]);

  const handleDownload = async (guide: PublicGuide) => {
    setDownloadError(null);
    setDownloadingId(guide.id);
    try {
      await api.guest.downloadDocument(guide.id);
    } catch (err: any) {
      setDownloadError(err?.message || 'Unable to download the requested public guide.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (loading) return <div className="gp-section-card">Loading approved public guides…</div>;
  if (error || !data) {
    return (
      <div className="gp-section-card">
        <div style={{ display: 'flex', gap: '0.5rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Unable to load public documentation.'}</span>
        </div>
        <button type="button" className="gp-btn-secondary" style={{ marginTop: '0.85rem' }} onClick={reload}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  return (
    <>
      <GuestPageHeader
        title="Documents & Guides"
        currentLabel="Documents & Guides"
        intro="Access publicly approved guides explaining portal usage, mentoring workflows, and role-based responsibilities."
      />

      <div className="gp-info-alert" role="status">
        <Info size={18} />
        <span>{data.notice}</span>
      </div>

      {downloadError && (
        <div className="gp-section-card" role="alert" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#991b1b' }}>
          {downloadError}
        </div>
      )}

      <div className="gp-filter-bar">
        <div className="gp-pill-group" role="tablist" aria-label="Document categories">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={selectedCategory === cat}
              className={`gp-filter-pill ${selectedCategory === cat ? 'is-active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        <input
          type="search"
          className="gp-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search guides…"
          aria-label="Search approved documents and guides"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="gp-section-card" role="status">
          <strong>No matching public guide available</strong>
          <p style={{ margin: '0.35rem 0 0.75rem', color: '#64748B' }}>
            Private student certificates and internal institutional archives are not accessible in Guest mode. Reset your filters to browse approved guides.
          </p>
          <button
            type="button"
            className="gp-btn-secondary"
            onClick={() => {
              setSelectedCategory('All');
              setSearch('');
            }}
          >
            Show All Approved Guides
          </button>
        </div>
      ) : (
        <section className="gp-cards-2" aria-label="Approved public documentation cards">
          {filtered.map((doc) => (
            <article key={doc.id} className="gp-section-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.85rem' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.65rem', marginBottom: '0.6rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <span className="gp-summary-icon" style={{ width: 40, height: 40 }} aria-hidden="true">
                      <FileText size={20} />
                    </span>
                    <div>
                      <h2 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#071D38' }}>
                        {doc.title}
                      </h2>
                      <span style={{ fontSize: '0.76rem', color: '#64748B', fontWeight: 600 }}>
                        {doc.category} • {doc.fileType}
                      </span>
                    </div>
                  </div>
                  <span className="gp-readonly-badge">{doc.status}</span>
                </div>

                <p style={{ margin: 0, color: '#475569', fontSize: '0.87rem', lineHeight: 1.58 }}>
                  {doc.description}
                </p>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                <button
                  type="button"
                  className="gp-btn-primary"
                  onClick={() => setActiveGuide(doc)}
                >
                  <Eye size={15} />
                  <span>View Guide</span>
                </button>

                {doc.downloadable && (
                  <button
                    type="button"
                    className="gp-btn-secondary"
                    disabled={downloadingId === doc.id}
                    onClick={() => handleDownload(doc)}
                  >
                    <Download size={15} />
                    <span>{downloadingId === doc.id ? 'Preparing…' : 'Download'}</span>
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      {activeGuide && (
        <div
          className="gp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={activeGuide.title}
          onClick={() => setActiveGuide(null)}
        >
          <div className="gp-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gp-modal-head">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                <BookOpen size={18} color="#C88D12" />
                <h3>{activeGuide.title}</h3>
              </div>
              <button
                type="button"
                className="gp-filter-pill"
                onClick={() => setActiveGuide(null)}
                aria-label="Close document preview"
                autoFocus
              >
                <X size={16} />
              </button>
            </div>
            <div className="gp-modal-body">
              <span className="gp-readonly-badge" style={{ alignSelf: 'flex-start' }}>
                {activeGuide.category} • {activeGuide.status}
              </span>
              <p style={{ margin: 0, fontWeight: 600, color: '#10243E' }}>
                {activeGuide.description}
              </p>
              {activeGuide.sections.map((sec) => (
                <div key={sec.heading} className="gp-perm-box">
                  <strong style={{ display: 'block', color: '#071D38', marginBottom: '0.25rem' }}>
                    {sec.heading}
                  </strong>
                  <span style={{ color: '#475569' }}>{sec.body}</span>
                </div>
              ))}
              {activeGuide.downloadable && (
                <div>
                  <button
                    type="button"
                    className="gp-btn-primary"
                    disabled={downloadingId === activeGuide.id}
                    onClick={() => handleDownload(activeGuide)}
                  >
                    <Download size={15} />
                    <span>
                      {downloadingId === activeGuide.id ? 'Downloading…' : 'Download Copy'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
