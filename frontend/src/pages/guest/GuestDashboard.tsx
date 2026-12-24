import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Eye,
  FileText,
  Headset,
  Home,
  Info,
  Layers,
  Network,
  RefreshCw,
  ShieldAlert,
  Users,
  Zap,
} from 'lucide-react';
import { api } from '../../api/client';
import { useGuestData } from '../../components/guest/useGuestData';

type SummaryCardItem = {
  key: 'mentoring' | 'analytics' | 'counselling' | 'achievements';
  title: string;
  description: string;
  route: string;
};

type QuickAccessCardItem = {
  key: 'about' | 'mentoring-process' | 'features' | 'documents';
  title: string;
  description: string;
  route: string;
};

interface GuestDashboardPayload {
  welcomeBanner: {
    badge: string;
    headlinePrefix: string;
    headlineAccent: string;
    headlineSuffix: string;
    description: string;
  };
  summaryCards: SummaryCardItem[];
  quickAccessCards: QuickAccessCardItem[];
  accessInfo: {
    badge: string;
    message: string;
    allowed: string[];
    restricted: string[];
  };
}

const SUMMARY_ICONS: Record<SummaryCardItem['key'], React.ComponentType<{ size?: number | string }>> = {
  mentoring: Users,
  analytics: BarChart3,
  counselling: Headset,
  achievements: Award,
};

const QUICK_TILE_META: Record<
  QuickAccessCardItem['key'],
  { icon: React.ComponentType<{ size?: number | string }>; toneClass: string }
> = {
  about: { icon: BookOpen, toneClass: 'gp-quick-tile--purple' },
  'mentoring-process': { icon: Network, toneClass: 'gp-quick-tile--emerald' },
  features: { icon: Layers, toneClass: 'gp-quick-tile--blue' },
  documents: { icon: FileText, toneClass: 'gp-quick-tile--slate' },
};

export const GuestDashboard: React.FC = () => {
  const navigate = useNavigate();
  const fetchDashboard = useCallback(() => api.guest.dashboard(), []);
  const { data, loading, error, reload } = useGuestData<GuestDashboardPayload>(fetchDashboard);

  if (loading) {
    return (
      <div className="gp-section-card" role="status" aria-live="polite">
        Loading Guest Dashboard overview…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="gp-section-card" role="alert">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Guest Dashboard is temporarily unavailable.'}</span>
        </div>
        <button type="button" className="gp-btn-secondary" style={{ marginTop: '0.85rem' }} onClick={reload}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  return (
    <>
      {/* 6. Dashboard Heading */}
      <div className="gp-heading-row">
        <span className="gp-heading-icon" aria-hidden="true">
          <Home size={22} />
        </span>
        <div>
          <h1 className="gp-heading-title">Guest Dashboard</h1>
          <p className="gp-heading-sub">Explore the Digital Mentor–Mentee Management System</p>
        </div>
      </div>

      {/* 7. Premium Welcome Hero Banner */}
      <section className="gp-hero" aria-label="Welcome to the KSRCE Mentoring Platform">
        <div className="gp-hero-content">
          <span className="gp-welcome-pill">{data.welcomeBanner.badge}</span>
          <h2 className="gp-hero-title">
            {data.welcomeBanner.headlinePrefix}{' '}
            <span>{data.welcomeBanner.headlineAccent}</span>{' '}
            {data.welcomeBanner.headlineSuffix}
          </h2>
          <p className="gp-hero-desc">{data.welcomeBanner.description}</p>
          <button
            type="button"
            className="gp-hero-btn"
            onClick={() => navigate('/guest/about')}
          >
            <span>Learn More</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="gp-hero-media" aria-hidden="true">
          <div className="gp-hero-photo-wrap">
            <picture>
              <source srcSet="/assets/ksrce-campus-twilight.webp" type="image/webp" />
              <img
                src="/assets/ksrce-campus-twilight.png"
                alt="K.S.R. College of Engineering illuminated campus entrance"
                loading="eager"
              />
            </picture>
            <span className="gp-hero-photo-scrim" />
          </div>
        </div>
      </section>

      {/* 8. Four Horizontal Feature Summary Cards */}
      <section className="gp-summary-grid" aria-label="Platform highlights">
        {data.summaryCards.map((card) => {
          const Icon = SUMMARY_ICONS[card.key] || Users;
          return (
            <button
              key={card.key}
              type="button"
              className="gp-summary-card"
              onClick={() => navigate(card.route)}
            >
              <span className="gp-summary-icon" aria-hidden="true">
                <Icon size={21} />
              </span>
              <span>
                <span className="gp-summary-title" style={{ display: 'block' }}>{card.title}</span>
                <span className="gp-summary-desc" style={{ display: 'block' }}>{card.description}</span>
              </span>
            </button>
          );
        })}
      </section>

      {/* 9 & 10. Quick Access Panel + Guest Access Information Card */}
      <div className="gp-bottom-grid">
        <section className="gp-panel-card" aria-label="Quick Access">
          <div className="gp-panel-head">
            <div className="gp-panel-head-left">
              <span className="gp-panel-icon" aria-hidden="true">
                <Zap size={18} />
              </span>
              <div>
                <h2 className="gp-panel-title">Quick Access</h2>
                <p className="gp-panel-sub">Explore key information available for guest users</p>
              </div>
            </div>
          </div>

          <div className="gp-quick-grid">
            {data.quickAccessCards.map((tile) => {
              const meta = QUICK_TILE_META[tile.key] || QUICK_TILE_META.about;
              const Icon = meta.icon;
              return (
                <button
                  key={tile.key}
                  type="button"
                  className={`gp-quick-tile ${meta.toneClass}`}
                  onClick={() => navigate(tile.route)}
                >
                  <span className="gp-quick-tile-ic" aria-hidden="true">
                    <Icon size={24} />
                  </span>
                  <div>
                    <div className="gp-quick-tile-title">{tile.title}</div>
                    <div className="gp-quick-tile-desc">{tile.description}</div>
                  </div>
                  <ArrowRight size={15} className="gp-quick-tile-arrow" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>

        <section
          id="guest-permissions-panel"
          className="gp-panel-card gp-panel-card--gold"
          aria-label="Guest Access Information"
        >
          <div className="gp-panel-head">
            <div className="gp-panel-head-left">
              <span className="gp-panel-icon" aria-hidden="true">
                <Eye size={18} />
              </span>
              <div>
                <h2 className="gp-panel-title">Guest Access</h2>
              </div>
            </div>
            <span className="gp-readonly-badge">{data.accessInfo.badge}</span>
          </div>

          <div className="gp-info-alert" role="status">
            <Info size={18} aria-hidden="true" />
            <span>{data.accessInfo.message}</span>
          </div>

          <div className="gp-perm-cols">
            <div className="gp-perm-box gp-perm-box--allow">
              <h4>
                <CheckCircle2 size={14} aria-hidden="true" /> Allowed
              </h4>
              <ul>
                {data.accessInfo.allowed.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="gp-perm-box gp-perm-box--restrict">
              <h4>
                <ShieldAlert size={14} aria-hidden="true" /> Restricted
              </h4>
              <ul>
                {data.accessInfo.restricted.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>
    </>
  );
};
