import React, { useCallback } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CalendarCheck2,
  ClipboardCheck,
  GraduationCap,
  Info,
  RefreshCw,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { GuestPageHeader } from '../../components/guest/GuestPageHeader';
import { useGuestData } from '../../components/guest/useGuestData';

interface StageItem {
  step: number;
  key: string;
  title: string;
  summary: string;
  details: string;
}

interface MentoringProcessPayload {
  stages: StageItem[];
  confidentialityNotice: string;
}

const STAGE_ICONS: Record<string, React.ComponentType<{ size?: number | string }>> = {
  registration: UserPlus,
  assignment: Users,
  interaction: CalendarCheck2,
  counselling: BookOpen,
  academic: GraduationCap,
  development: Award,
  followup: ClipboardCheck,
};

export const MentoringProcessPage: React.FC = () => {
  const fetchProcess = useCallback(() => api.guest.mentoringProcess(), []);
  const { data, loading, error, reload } = useGuestData<MentoringProcessPayload>(fetchProcess);

  if (loading) return <div className="gp-section-card">Loading mentoring process workflow…</div>;
  if (error || !data) {
    return (
      <div className="gp-section-card">
        <div style={{ display: 'flex', gap: '0.5rem', color: '#b91c1c', fontWeight: 700 }}>
          <AlertTriangle size={18} />
          <span>{error || 'Unable to load mentoring process details.'}</span>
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
        title="Mentoring Process"
        currentLabel="Mentoring Process"
        intro="Explore how the seven-stage mentor–mentee lifecycle operates from initial student onboarding through continuous academic follow-up at K.S.R. College of Engineering."
      />

      <div className="gp-info-alert" role="status">
        <Info size={18} />
        <span>{data.confidentialityNotice}</span>
      </div>

      {/* Visual Process Diagram Summary Strip */}
      <section className="gp-section-card" aria-label="Mentoring workflow progression">
        <h2 className="gp-card-heading">
          <TrendingUp size={18} /> End-to-End Lifecycle Stages
        </h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem' }}>
          {data.stages.map((st) => (
            <span
              key={st.step}
              className="gp-filter-pill is-active"
              style={{ cursor: 'default', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <span>{st.step}.</span>
              <span>{st.title}</span>
            </span>
          ))}
        </div>
      </section>

      {/* Step-by-Step Timeline */}
      <section className="gp-timeline" aria-label="Seven mentoring process stages">
        {data.stages.map((stage) => {
          const Icon = STAGE_ICONS[stage.key] || Users;
          return (
            <article key={stage.step} className="gp-step-card">
              <div className="gp-step-num" aria-label={`Stage ${stage.step}`}>
                {String(stage.step).padStart(2, '0')}
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
                  <span className="gp-panel-icon" style={{ width: 32, height: 32 }} aria-hidden="true">
                    <Icon size={16} />
                  </span>
                  <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: '#071D38' }}>
                    {stage.title}
                  </h3>
                  <span className="gp-readonly-badge">Stage {stage.step}</span>
                </div>

                <p style={{ margin: '0.55rem 0 0.35rem', color: '#10243E', fontWeight: 600, fontSize: '0.92rem' }}>
                  {stage.summary}
                </p>
                <p style={{ margin: 0, color: '#475569', fontSize: '0.86rem', lineHeight: 1.6 }}>
                  {stage.details}
                </p>
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
};
