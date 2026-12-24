import React, { useCallback } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GraduationCap,
  Info,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { GuestPageHeader } from '../../components/guest/GuestPageHeader';
import { useGuestData } from '../../components/guest/useGuestData';

interface AboutPayload {
  institution: {
    name: string;
    affiliation: string;
    address: string;
    websiteLabel: string;
  };
  about: {
    introduction: string;
    institutionalPurpose: string;
    objectives: string[];
    problemsAddressed: Array<{ challenge: string; solution: string }>;
    benefits: {
      students: string[];
      faculty: string[];
    };
    digitalTransformationGoals: string[];
  };
}

export const AboutSystemPage: React.FC = () => {
  const fetchAbout = useCallback(() => api.guest.about(), []);
  const { data, loading, error, reload } = useGuestData<AboutPayload>(fetchAbout);

  if (loading) return <div className="gp-section-card">Loading system overview…</div>;
  if (error || !data) {
    return (
      <div className="gp-section-card">
        <div style={{ display: 'flex', gap: '0.5rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Unable to load system overview.'}</span>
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
        title="About the System"
        currentLabel="About the System"
        intro="Learn how K.S.R. College of Engineering digitizes student mentoring, counselling workflows, academic progress tracking, and achievement verification."
      />

      <div className="gp-cards-2">
        <section className="gp-section-card">
          <h2 className="gp-card-heading">
            <Info size={18} /> Project Introduction
          </h2>
          <p style={{ margin: '0 0 0.75rem', color: '#334155', lineHeight: 1.65 }}>
            {data.about.introduction}
          </p>
          <p style={{ margin: 0, color: '#475569', fontSize: '0.9rem', lineHeight: 1.65 }}>
            {data.about.institutionalPurpose}
          </p>
        </section>

        <section className="gp-section-card">
          <h2 className="gp-card-heading">
            <Target size={18} /> Core System Objectives
          </h2>
          <ul style={{ margin: 0, paddingLeft: '1.15rem', color: '#334155', lineHeight: 1.65 }}>
            {data.about.objectives.map((item) => (
              <li key={item} style={{ marginBottom: '0.45rem' }}>
                {item}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="gp-section-card">
        <h2 className="gp-card-heading">
          <ShieldCheck size={18} /> Institutional Challenges Addressed
        </h2>
        <div className="gp-cards-2">
          {data.about.problemsAddressed.map((pair) => (
            <div key={pair.challenge} className="gp-perm-box">
              <strong style={{ display: 'block', color: '#071D38', marginBottom: '0.3rem' }}>
                {pair.challenge}
              </strong>
              <span style={{ color: '#475569', fontSize: '0.86rem', lineHeight: 1.55 }}>
                {pair.solution}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="gp-cards-2">
        <section className="gp-section-card">
          <h2 className="gp-card-heading">
            <GraduationCap size={18} /> Benefits for Students
          </h2>
          <ul style={{ margin: 0, paddingLeft: '1.15rem', color: '#334155', lineHeight: 1.65 }}>
            {data.about.benefits.students.map((b) => (
              <li key={b} style={{ marginBottom: '0.4rem' }}>{b}</li>
            ))}
          </ul>
        </section>

        <section className="gp-section-card">
          <h2 className="gp-card-heading">
            <Users size={18} /> Benefits for Faculty & Leadership
          </h2>
          <ul style={{ margin: 0, paddingLeft: '1.15rem', color: '#334155', lineHeight: 1.65 }}>
            {data.about.benefits.faculty.map((b) => (
              <li key={b} style={{ marginBottom: '0.4rem' }}>{b}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="gp-section-card gp-panel-card--gold">
        <h2 className="gp-card-heading">
          <Sparkles size={18} /> Digital Transformation Goals
        </h2>
        <div className="gp-cards-3">
          {data.about.digitalTransformationGoals.map((goal) => (
            <div key={goal} className="gp-info-alert" style={{ margin: 0 }}>
              <CheckCircle2 size={17} />
              <span>{goal}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: '0.85rem', fontSize: '0.84rem', color: '#64748B', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Layers size={15} />
          <span>
            {data.institution.name} • {data.institution.affiliation}
          </span>
        </div>
      </section>
    </>
  );
};
