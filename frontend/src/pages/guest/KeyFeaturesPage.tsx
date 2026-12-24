import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarCheck2,
  CheckCircle2,
  FileCheck,
  GraduationCap,
  LineChart,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Target,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { GuestPageHeader } from '../../components/guest/GuestPageHeader';
import { useGuestData } from '../../components/guest/useGuestData';

interface FeatureModule {
  key: string;
  title: string;
  summary: string;
  purpose: string;
  benefits: string[];
  capabilities: string[];
}

interface FeaturesPayload {
  features: FeatureModule[];
}

const FEATURE_ICONS: Record<string, React.ComponentType<{ size?: number | string }>> = {
  students: GraduationCap,
  mentorship: Users,
  counselling: BookOpen,
  academic: LineChart,
  placement: Briefcase,
  certificates: FileCheck,
  monitoring: CalendarCheck2,
  reports: BarChart3,
  announcements: Megaphone,
  growth: Target,
};

export const KeyFeaturesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState('');
  const highlightedKey = searchParams.get('highlight') || '';
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const fetchFeatures = useCallback(() => api.guest.features(), []);
  const { data, loading, error, reload } = useGuestData<FeaturesPayload>(fetchFeatures);

  const filtered = useMemo(() => {
    const items = data?.features || [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (f) =>
        f.title.toLowerCase().includes(q) ||
        f.purpose.toLowerCase().includes(q) ||
        f.capabilities.some((c) => c.toLowerCase().includes(q))
    );
  }, [data?.features, query]);

  useEffect(() => {
    if (!loading && highlightedKey && cardRefs.current[highlightedKey]) {
      cardRefs.current[highlightedKey]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [loading, highlightedKey]);

  if (loading) return <div className="gp-section-card">Loading platform modules…</div>;
  if (error || !data) {
    return (
      <div className="gp-section-card">
        <div style={{ display: 'flex', gap: '0.5rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Unable to load feature catalog.'}</span>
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
        title="Key Features"
        currentLabel="Key Features"
        intro="Discover the ten integrated functional modules that power academic mentoring, counselling workflows, readiness verification, and institutional analytics."
      />

      <div className="gp-filter-bar">
        <input
          type="search"
          className="gp-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter modules (e.g., Counselling, Placement, Certificates)…"
          aria-label="Filter application features"
        />

        {highlightedKey && (
          <button
            type="button"
            className="gp-btn-secondary"
            onClick={() => setSearchParams({})}
          >
            <Award size={15} />
            <span>Showing Highlighted Module • Clear</span>
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="gp-section-card" role="status">
          <strong>No matching application module found</strong>
          <p style={{ margin: '0.35rem 0 0.75rem', color: '#64748B' }}>
            Try another keyword or clear the search input to view all ten modules.
          </p>
          <button type="button" className="gp-btn-secondary" onClick={() => setQuery('')}>
            Clear Search Filter
          </button>
        </div>
      ) : (
        <section className="gp-cards-2" aria-label="Application modules">
          {filtered.map((feature) => {
            const Icon = FEATURE_ICONS[feature.key] || ShieldCheck;
            const isHighlighted = feature.key === highlightedKey;
            return (
              <article
                key={feature.key}
                ref={(el) => {
                  cardRefs.current[feature.key] = el;
                }}
                className={`gp-section-card ${isHighlighted ? 'is-highlighted' : ''}`}
                data-feature-key={feature.key}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.65rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
                    <span className="gp-summary-icon" style={{ width: 40, height: 40 }} aria-hidden="true">
                      <Icon size={20} />
                    </span>
                    <h2 style={{ margin: 0, fontSize: '1.04rem', fontWeight: 800, color: '#071D38' }}>
                      {feature.title}
                    </h2>
                  </div>
                  {isHighlighted && <span className="gp-readonly-badge">Highlighted</span>}
                </div>

                <p style={{ margin: '0 0 0.55rem', fontWeight: 600, color: '#10243E', fontSize: '0.9rem' }}>
                  {feature.summary}
                </p>
                <p style={{ margin: '0 0 0.85rem', color: '#475569', fontSize: '0.86rem', lineHeight: 1.58 }}>
                  {feature.purpose}
                </p>

                <div className="gp-perm-cols">
                  <div className="gp-perm-box">
                    <h4 style={{ color: '#071D38' }}>Capabilities</h4>
                    <ul>
                      {feature.capabilities.map((cap) => (
                        <li key={cap}>{cap}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="gp-perm-box gp-perm-box--allow">
                    <h4>
                      <CheckCircle2 size={13} /> Key Benefits
                    </h4>
                    <ul>
                      {feature.benefits.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </>
  );
};
