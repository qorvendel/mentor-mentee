import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useFeatureFlags } from '../../context/FeatureFlagsContext';
import { useToast } from '../../context/ToastContext';
import {
  ChevronLeft,
  GraduationCap,
  UserCheck,
  BookOpen,
  CalendarCheck2,
  FileCheck,
  Trophy,
  BarChart3,
  Bell,
  School,
  ShieldAlert,
  ShieldCheck,
  Mail,
  Copy,
  Phone,
  Github,
  Linkedin,
  ExternalLink,
} from 'lucide-react';
import './AboutUs.css';

/**
 * About Us — institutional + platform information.
 *
 * Every institutional fact here is taken VERBATIM from the project's own single
 * source of truth for the institutional header
 * (`backend/src/modules/pdf/institutional-header.ts`), and every capability
 * listed is a real screen in this application. Nothing is invented: there are no
 * fabricated dates, accreditations or figures.
 *
 * The developer profile below contains only the verified personal and contact
 * details supplied for this individually developed project. There is no team,
 * no fictional contributor and no placeholder portfolio.
 *
 * It is a standalone route (`/about`) rather than a dashboard tab, mirroring the
 * existing `/students/:id` and `/mentor/:id` direct routes, so it is reachable
 * from anywhere without belonging to one role's navigation.
 */

const INSTITUTION = {
  name: 'K.S.R. COLLEGE OF ENGINEERING',
  affiliation:
    '(An Autonomous Institution, Approved by AICTE, New Delhi & Affiliated to Anna University, Chennai)',
  address: 'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu',
  website: 'www.ksrce.ac.in',
};

const PLATFORM = {
  name: 'Digital Mentor–Mentee Management System',
  product: 'KSRCE Mentoring',
};

/** Verified platform-provider details only. Do not invent company history,
 * registration, certifications, awards, office address or employee count. */
const QORVENDEL = {
  name: 'Qorvendel',
  platform: 'Qorvendel Digital Solutions',
  role: 'Technology Partner / Platform Provider',
  email: 'qorvendel@gmail.com',
  description:
    'Qorvendel is the technology platform provider behind the Digital Mentor–Mentee Management System, ' +
    'delivering configurable digital solutions designed to support institutional mentoring, ' +
    'student development, and academic management.',
} as const;

/** Verified details only. Do not add a portfolio or any unsupplied information. */
const DEVELOPER = {
  name: 'Vishnuvarthan P',
  role: 'Individual Developer',
  department: 'Information Technology',
  degree: 'B.Tech Information Technology',
  institution: 'K.S.R. College of Engineering',
  email: 'vishnuvarthan1377@gmail.com',
  phone: '9629404045',
  github: 'https://github.com/vishnu-techub',
  linkedin: 'https://www.linkedin.com/in/vishnuvarthan-p-25a142328/',
} as const;

const CAPABILITIES: { icon: React.ReactNode; title: string; body: string }[] = [
  {
    icon: <UserCheck size={20} />,
    title: 'Mentor–Mentee Management',
    body: 'Assign and reassign mentees to faculty mentors, with one active mentor per student and full assignment history.',
  },
  {
    icon: <BookOpen size={20} />,
    title: '5-Domain Mentoring Records',
    body: 'Capture academic, skill, career, personal and extra-curricular mentoring sessions with evidence.',
  },
  {
    icon: <CalendarCheck2 size={20} />,
    title: 'Saturday Meetings',
    body: 'Track the institutional mentoring-day meetings, attendance and per-student outcomes.',
  },
  {
    icon: <GraduationCap size={20} />,
    title: 'Academic Records & Arrears',
    body: 'Semester-wise internal marks, CGPA/SGPA tracking and active-arrear monitoring from a single calculation rule.',
  },
  {
    icon: <FileCheck size={20} />,
    title: 'Document Verification',
    body: 'Upload, verify and archive student certificates and institutional documents with watermarked copies.',
  },
  {
    icon: <Trophy size={20} />,
    title: 'Achievement Leaderboard',
    body: 'Recognise verified student achievements and participation through a points-based leaderboard.',
  },
  {
    icon: <BarChart3 size={20} />,
    title: 'Institutional Reports',
    body: 'Department, mentor and college-wide reports, plus an official per-student Record Book (PDF).',
  },
  {
    icon: <Bell size={20} />,
    title: 'Notifications & Audit',
    body: 'Role-based notifications, meeting reminders and a complete compliance audit trail.',
  },
];

/** Clipboard API on secure origins, with a legacy fallback for local/HTTP use. */
async function writeToClipboard(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.top = '0';
  input.style.left = '0';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  input.setSelectionRange(0, text.length);
  const copied = document.execCommand('copy');
  document.body.removeChild(input);
  if (!copied) throw new Error('Clipboard copy was refused');
}

export const AboutUsPage: React.FC = () => {
  const navigate = useNavigate();
  const toast = useToast();
  const { fiveDomainMentoringEnabled } = useFeatureFlags();
  const capabilities = fiveDomainMentoringEnabled
    ? CAPABILITIES
    : CAPABILITIES.filter((cap) => cap.title !== '5-Domain Mentoring Records');

  const copyEmail = async () => {
    try {
      await writeToClipboard(DEVELOPER.email);
      toast.success('Email copied successfully!');
    } catch {
      toast.error('Unable to copy email. Please copy it manually.');
    }
  };

  const copyQorvendelEmail = async () => {
    try {
      await writeToClipboard(QORVENDEL.email);
      toast.success('Qorvendel email copied successfully!');
    } catch {
      toast.error('Unable to copy email. Please copy it manually.');
    }
  };

  return (
    <div
      className="platform-app detail-route-shell ab-page"
      style={{ padding: '2rem 1.5rem', maxWidth: '1080px', margin: '0 auto' }}
    >
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => navigate('/')}
        style={{ marginBottom: '1.25rem', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
      >
        <ChevronLeft size={16} /> Back to Dashboard
      </button>

      {/* Institution hero */}
      <section
        aria-labelledby="about-college-name"
        style={{
          background: 'linear-gradient(135deg, #0d2a4d 0%, #061b36 100%)',
          color: '#fff',
          borderRadius: '16px',
          padding: '2rem 1.75rem',
          display: 'flex',
          alignItems: 'center',
          gap: '1.25rem',
          flexWrap: 'wrap',
          boxShadow: '0 12px 30px rgba(6, 27, 54, 0.28)',
        }}
      >
        <img
          src="/ksrce-logo.png"
          alt="K.S.R. College of Engineering logo"
          style={{
            width: '76px',
            height: '76px',
            objectFit: 'contain',
            background: 'var(--surface)',
            borderRadius: '50%',
            padding: '6px',
            flexShrink: 0,
          }}
        />
        <div style={{ flex: 1, minWidth: '260px' }}>
          <h1
            id="about-college-name"
            style={{
              margin: 0,
              color: '#FFFFFF',
              fontSize: 'clamp(1.15rem, 2.4vw, 1.6rem)',
              fontWeight: 800,
              letterSpacing: '0.5px',
            }}
          >
            {INSTITUTION.name}
          </h1>
          <p style={{ margin: '0.5rem 0 0', fontSize: '0.86rem', color: 'rgba(255,255,255,0.86)', lineHeight: 1.5 }}>
            {INSTITUTION.affiliation}
          </p>
          <p style={{ margin: '0.4rem 0 0', fontSize: '0.86rem', color: 'rgba(255,255,255,0.78)' }}>
            {INSTITUTION.address}
          </p>
        </div>
      </section>

      {/* Platform */}
      <section
        className="card"
        aria-labelledby="about-platform"
        style={{ marginTop: '1.5rem', padding: '1.5rem', borderTop: '3px solid #F5BD35' }}
      >
        <h2 id="about-platform" style={{ margin: 0, fontSize: '1.15rem', color: 'var(--heading)' }}>
          {PLATFORM.name}
        </h2>
        <p style={{ margin: '0.6rem 0 0', color: 'var(--color-slate-600)', lineHeight: 1.65, fontSize: '0.92rem' }}>
          {PLATFORM.product} is the institution's mentoring platform for K.S.R. College of
          Engineering. It brings mentor–mentee assignment, mentoring records, academic tracking,
          document verification and institutional reporting into one role-based system for
          Administrators, Heads of Department, Faculty mentors, Students and the Principal.
          <br />
          <br />
          Platform provider: <strong>{QORVENDEL.name}</strong> ({QORVENDEL.platform}).
        </p>
      </section>

      {/* Platform provider */}
      <section
        className="card ab-provider-section"
        aria-labelledby="about-provider"
        style={{
          marginTop: '1.5rem',
          padding: '1.5rem',
          borderRadius: '16px',
          background: 'linear-gradient(135deg, #0d2a4d 0%, #061b36 100%)',
          color: '#fff',
          border: '1px solid rgba(212, 175, 55, 0.28)',
          boxShadow: '0 12px 30px rgba(6, 27, 54, 0.28)',
        }}
      >
        <div className="ab-provider-header" style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
          <div
            className="ab-provider-logo"
            aria-hidden="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: 'var(--surface)',
              color: '#0b2545',
              fontSize: '1.5rem',
              fontWeight: 800,
              letterSpacing: '-0.02em',
              flexShrink: 0,
            }}
          >
            Q
          </div>
          <div style={{ minWidth: 0 }}>
            <div
              className="ab-provider-eyebrow"
              style={{
                color: 'var(--color-gold-300)',
                fontSize: '0.72rem',
                fontWeight: 800,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                margin: 0,
              }}
            >
              {QORVENDEL.role}
            </div>
            <h2
              id="about-provider"
              style={{
                margin: '0.25rem 0 0.15rem',
                fontSize: 'clamp(1.25rem, 2.4vw, 1.7rem)',
                fontWeight: 800,
                color: '#ffffff',
                letterSpacing: '0.5px',
              }}
            >
              Powered by {QORVENDEL.name}
            </h2>
          </div>
        </div>

        <p
          style={{
            margin: '0 0 1rem',
            fontSize: '0.92rem',
            color: 'rgba(255,255,255,0.9)',
            lineHeight: 1.65,
          }}
        >
          {QORVENDEL.description}
        </p>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.55rem 0.9rem',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Platform
            </span>
            <span style={{ color: '#ffffff', fontSize: '0.9rem', fontWeight: 600 }}>
              {PLATFORM.name}
            </span>
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.55rem 0.9rem',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Institution
            </span>
            <span style={{ color: '#ffffff', fontSize: '0.9rem', fontWeight: 600 }}>
              {INSTITUTION.name.split(',')[0]}
            </span>
          </div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.55rem 0.9rem',
              borderRadius: '10px',
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
            }}
          >
            <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
              Provider
            </span>
            <span style={{ color: '#ffffff', fontSize: '0.9rem', fontWeight: 600 }}>
              {QORVENDEL.name}
            </span>
          </div>
        </div>

        <div style={{ marginTop: '1.25rem', display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <span
            className="ab-provider-email-label"
            style={{
              color: 'rgba(255,255,255,0.7)',
              fontSize: '0.72rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
            }}
          >
            Contact
          </span>
          <a
            href={`mailto:${QORVENDEL.email}`}
            className="ab-provider-email"
            style={{
              color: '#ffffff',
              fontSize: '0.92rem',
              fontWeight: 600,
              textDecoration: 'underline',
              textDecorationColor: 'rgba(212, 175, 55, 0.5)',
              textUnderlineOffset: '3px',
            }}
            aria-label={`Email Qorvendel at ${QORVENDEL.email}`}
          >
            {QORVENDEL.email}
          </a>
          <button
            type="button"
            className="ab-provider-copy-btn"
            onClick={copyQorvendelEmail}
            aria-label={`Copy Qorvendel email address ${QORVENDEL.email} to the clipboard`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.5rem 0.9rem',
              borderRadius: '9px',
              border: '1px solid rgba(255, 255, 255, 0.3)',
              background: 'rgba(255, 255, 255, 0.1)',
              color: '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Copy size={14} aria-hidden="true" /> Copy
          </button>
        </div>
      </section>

      {/* Developer profile and verified contact details */}
      <section className="ab-developer-section" aria-labelledby="about-developer">
        <div className="ab-section-heading">
          <span className="ab-section-eyebrow">
            <ShieldCheck size={14} aria-hidden="true" /> Built by one developer
          </span>
          <h2 id="about-developer">Developer &amp; Contact</h2>
          <p>
            This platform was individually developed by <strong>{DEVELOPER.name}</strong>.
          </p>
        </div>

        <div className="ab-dev-grid">
          <article className="ab-dev-card" aria-label={`Developer profile for ${DEVELOPER.name}`}>
            <div className="ab-dev-card-top">
              <span className="ab-dev-avatar" aria-hidden="true">VP</span>
              <span className="ab-dev-role">{DEVELOPER.role}</span>
            </div>
            <h3 className="ab-dev-name">{DEVELOPER.name}</h3>
            <p className="ab-dev-statement">
              Individually developed by <strong>{DEVELOPER.name}</strong>.
            </p>
            <dl className="ab-dev-meta">
              <div>
                <dt>Department</dt>
                <dd>{DEVELOPER.department}</dd>
              </div>
              <div>
                <dt>Degree</dt>
                <dd>{DEVELOPER.degree}</dd>
              </div>
              <div className="ab-dev-meta-wide">
                <dt>Institution</dt>
                <dd>{DEVELOPER.institution}</dd>
              </div>
            </dl>
          </article>

          <div className="ab-contact-grid" aria-label={`Contact details for ${DEVELOPER.name}`}>
            {/* Email */}
            <article className="ab-contact-card ab-contact-card-wide">
              <div className="ab-contact-card-head">
                <span className="ab-contact-icon" aria-hidden="true">
                  <Mail size={19} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="ab-contact-label">Professional Email</p>
                  <a
                    className="ab-contact-value"
                    href={`mailto:${DEVELOPER.email}`}
                    aria-label={`Email ${DEVELOPER.name} at ${DEVELOPER.email}`}
                  >
                    {DEVELOPER.email}
                  </a>
                </div>
              </div>
              <div className="ab-contact-actions">
                <a
                  className="ab-contact-action ab-contact-action-primary"
                  href={`mailto:${DEVELOPER.email}`}
                  aria-label={`Open your email application to write to ${DEVELOPER.email}`}
                >
                  <Mail size={15} aria-hidden="true" /> Email
                </a>
                <button
                  type="button"
                  className="ab-contact-action"
                  onClick={copyEmail}
                  aria-label={`Copy email address ${DEVELOPER.email} to the clipboard`}
                >
                  <Copy size={15} aria-hidden="true" /> Copy Email
                </button>
              </div>
            </article>

            {/* Phone */}
            <article className="ab-contact-card">
              <div className="ab-contact-card-head">
                <span className="ab-contact-icon" aria-hidden="true">
                  <Phone size={19} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="ab-contact-label">Phone</p>
                  <span className="ab-contact-value">{DEVELOPER.phone}</span>
                </div>
              </div>
              <div className="ab-contact-actions">
                <a
                  className="ab-contact-action ab-contact-action-primary"
                  href={`tel:${DEVELOPER.phone}`}
                  aria-label={`Open the phone dialer to call ${DEVELOPER.name} at ${DEVELOPER.phone}`}
                >
                  <Phone size={15} aria-hidden="true" /> Call
                </a>
              </div>
            </article>

            {/* GitHub */}
            <article className="ab-contact-card">
              <div className="ab-contact-card-head">
                <span className="ab-contact-icon" aria-hidden="true">
                  <Github size={19} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="ab-contact-label">GitHub</p>
                  <span className="ab-contact-value">vishnu-techub</span>
                </div>
              </div>
              <div className="ab-contact-actions">
                <a
                  className="ab-contact-action ab-contact-action-primary"
                  href={DEVELOPER.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open GitHub profile for ${DEVELOPER.name} in a new tab`}
                >
                  <Github size={15} aria-hidden="true" /> View profile{' '}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </article>

            {/* LinkedIn */}
            <article className="ab-contact-card">
              <div className="ab-contact-card-head">
                <span className="ab-contact-icon" aria-hidden="true">
                  <Linkedin size={19} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <p className="ab-contact-label">LinkedIn</p>
                  <span className="ab-contact-value">Vishnuvarthan P</span>
                </div>
              </div>
              <div className="ab-contact-actions">
                <a
                  className="ab-contact-action ab-contact-action-primary"
                  href={DEVELOPER.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open LinkedIn profile for ${DEVELOPER.name} in a new tab`}
                >
                  <Linkedin size={15} aria-hidden="true" /> View profile{' '}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section aria-labelledby="about-capabilities" style={{ marginTop: '1.5rem' }}>
        <h2
          id="about-capabilities"
          style={{ margin: '0 0 0.9rem', fontSize: '1.05rem', color: 'var(--heading)' }}
        >
          What the platform provides
        </h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
            gap: '1rem',
          }}
        >
          {capabilities.map((cap) => (
            <div key={cap.title} className="card" style={{ padding: '1.1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.5rem' }}>
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '36px',
                    height: '36px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--color-navy-50)',
                    color: 'var(--heading)',
                    flexShrink: 0,
                  }}
                >
                  {cap.icon}
                </span>
                <h3 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--heading)' }}>{cap.title}</h3>
              </div>
              <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--color-slate-500)', lineHeight: 1.55 }}>
                {cap.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Institution details */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))',
          gap: '1.5rem',
          marginTop: '1.5rem',
        }}
      >
        <section className="card" aria-labelledby="about-contact" style={{ padding: '1.35rem' }}>
          <h2
            id="about-contact"
            style={{ margin: '0 0 0.75rem', fontSize: '1rem', color: 'var(--heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <School size={18} /> Institution
          </h2>
          <dl style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-slate-600)', lineHeight: 1.7 }}>
            <dt style={{ fontWeight: 700, color: 'var(--color-slate-700)' }}>Address</dt>
            <dd style={{ margin: '0 0 0.6rem' }}>{INSTITUTION.address}</dd>
            <dt style={{ fontWeight: 700, color: 'var(--color-slate-700)' }}>Affiliation</dt>
            <dd style={{ margin: '0 0 0.6rem' }}>{INSTITUTION.affiliation}</dd>
            <dt style={{ fontWeight: 700, color: 'var(--color-slate-700)' }}>Website</dt>
            <dd style={{ margin: 0 }}>
              <a
                href={`https://${INSTITUTION.website}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--heading)' }}
              >
                {INSTITUTION.website}
              </a>
            </dd>
          </dl>
        </section>

        <section className="card" aria-labelledby="about-about" style={{ padding: '1.35rem' }}>
          <h2
            id="about-about"
            style={{ margin: '0 0 0.75rem', fontSize: '1rem', color: 'var(--heading)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
          >
            <ShieldAlert size={18} /> About this system
          </h2>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.88rem', color: 'var(--color-slate-600)', lineHeight: 1.65 }}>
            Records entered in {PLATFORM.product} are institutional mentoring and academic records.
            Access is role-based, sensitive documents are served only through authenticated
            endpoints, and every official record book is generated from the stored data.
          </p>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
            {PLATFORM.product} · {INSTITUTION.name.split(',')[0]}
          </p>
        </section>
      </div>
    </div>
  );
};
