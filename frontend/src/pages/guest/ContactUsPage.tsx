import React, { useCallback, useEffect, useState } from 'react';
import { safeHref } from '../../utils/safeUrl';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  HelpCircle,
  Info,
  Landmark,
  MapPin,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { GuestPageHeader } from '../../components/guest/GuestPageHeader';
import { useGuestData } from '../../components/guest/useGuestData';

interface ContactPayload {
  institution: {
    name: string;
    autonomousLabel: string;
    affiliation: string;
    address: string;
    websiteUrl: string;
    websiteLabel: string;
  };
  supportGuidance: string[];
  emptyDirectoryNote: string;
}

export const ContactUsPage: React.FC = () => {
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const fetchContact = useCallback(() => api.guest.contact(), []);
  const { data, loading, error, reload } = useGuestData<ContactPayload>(fetchContact);

  useEffect(() => {
    if (!supportModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSupportModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [supportModalOpen]);

  if (loading) return <div className="gp-section-card">Loading institutional contact details…</div>;
  if (error || !data) {
    return (
      <div className="gp-section-card">
        <div style={{ display: 'flex', gap: '0.5rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Unable to load institutional contact information.'}</span>
        </div>
        <button type="button" className="gp-btn-secondary" style={{ marginTop: '0.85rem' }} onClick={reload}>
          <RefreshCw size={15} /> Retry
        </button>
      </div>
    );
  }

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${data.institution.name}, ${data.institution.address}`
  )}`;

  return (
    <>
      <GuestPageHeader
        title="Contact Us"
        currentLabel="Contact Us"
        intro="Official institutional details, public website links, and portal assistance guidance for K.S.R. College of Engineering."
      />

      <div className="gp-cards-2">
        <section className="gp-section-card gp-panel-card--gold">
          <h2 className="gp-card-heading">
            <Landmark size={18} /> {data.institution.name}
          </h2>
          <p style={{ margin: '0 0 0.45rem', fontWeight: 700, color: '#8A5A00', fontSize: '0.86rem' }}>
            {data.institution.autonomousLabel}
          </p>
          <p style={{ margin: '0 0 0.85rem', color: '#475569', fontSize: '0.86rem', lineHeight: 1.55 }}>
            {data.institution.affiliation}
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.88rem', color: '#10243E' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem' }}>
              <MapPin size={17} color="#C88D12" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{data.institution.address}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <Globe size={17} color="#1554D1" style={{ flexShrink: 0 }} />
              <a
                href={safeHref(data.institution.websiteUrl)}
                target={safeHref(data.institution.websiteUrl) ? '_blank' : undefined}
                rel={safeHref(data.institution.websiteUrl) ? 'noopener noreferrer' : undefined}
                style={{ color: '#1554D1', fontWeight: 700 }}
              >
                {data.institution.websiteLabel}
              </a>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1.15rem' }}>
            <a
              href={safeHref(data.institution.websiteUrl)}
              target={safeHref(data.institution.websiteUrl) ? '_blank' : undefined}
              rel={safeHref(data.institution.websiteUrl) ? 'noopener noreferrer' : undefined}
              className="gp-btn-primary"
            >
              <ExternalLink size={15} />
              <span>Visit Official Website</span>
            </a>

            <button
              type="button"
              className="gp-btn-secondary"
              onClick={() => setSupportModalOpen(true)}
            >
              <HelpCircle size={15} />
              <span>Contact Support</span>
            </button>

            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="gp-btn-secondary"
            >
              <MapPin size={15} />
              <span>View Location</span>
            </a>
          </div>
        </section>

        <section className="gp-section-card">
          <h2 className="gp-card-heading">
            <ShieldCheck size={18} /> Institutional Support Instructions
          </h2>
          <ul style={{ margin: '0 0 1rem', paddingLeft: '1.15rem', color: '#334155', lineHeight: 1.65 }}>
            {data.supportGuidance.map((line) => (
              <li key={line} style={{ marginBottom: '0.45rem' }}>{line}</li>
            ))}
          </ul>

          <div className="gp-info-alert" role="status">
            <Info size={18} />
            <span>{data.emptyDirectoryNote}</span>
          </div>
        </section>
      </div>

      {supportModalOpen && (
        <div
          className="gp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Portal Support Instructions"
          onClick={() => setSupportModalOpen(false)}
        >
          <div className="gp-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gp-modal-head">
              <h3>Campus Portal Support Guidance</h3>
              <button
                type="button"
                className="gp-filter-pill"
                onClick={() => setSupportModalOpen(false)}
                aria-label="Close support dialog"
                autoFocus
              >
                <X size={16} />
              </button>
            </div>
            <div className="gp-modal-body">
              <div className="gp-info-alert">
                <Info size={18} />
                <span>{data.emptyDirectoryNote}</span>
              </div>
              {data.supportGuidance.map((item, idx) => (
                <div key={item} className="gp-perm-box">
                  <strong style={{ display: 'block', color: '#071D38', marginBottom: '0.2rem' }}>
                    Step {idx + 1}
                  </strong>
                  <span style={{ color: '#475569' }}>{item}</span>
                </div>
              ))}
              <div>
                <a
                  href={safeHref(data.institution.websiteUrl)}
                  target={safeHref(data.institution.websiteUrl) ? '_blank' : undefined}
                  rel={safeHref(data.institution.websiteUrl) ? 'noopener noreferrer' : undefined}
                  className="gp-btn-primary"
                >
                  <ExternalLink size={15} />
                  <span>Open Official KSRCE Website</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
