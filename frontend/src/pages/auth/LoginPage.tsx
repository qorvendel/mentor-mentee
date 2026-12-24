import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { usePwa } from '../../context/PwaContext';
import { api, type PasswordResetStatusResponse } from '../../api/client';
import { Modal } from '../../components/common/Modal';
import {
  ShieldCheck,
  ArrowRight,
  Lock,
  Eye,
  EyeOff,
  Download,
  Info,
  LogIn,
  UserRound,
  Users,
  GraduationCap,
  BarChart3,
  Award,
  KeyRound,
  LoaderCircle,
  Search,
} from 'lucide-react';

/**
 * Cinematic K.S.R. College of Engineering campus-at-twilight photograph
 * (building + entrance under sunset sky) applied from `styles/index.css`
 * via the public asset URL `/assets/ksrce-campus-twilight.png`.
 */
const FEATURE_HIGHLIGHTS: Array<{
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  title: string;
  description: string;
}> = [
  {
    icon: Users,
    title: 'Mentor & Mentee Management',
    description: 'Assign mentors, manage mentees, and track interactions.',
  },
  {
    icon: GraduationCap,
    title: 'Academic Records & Analytics',
    description: 'Monitor performance, attendance, and overall progress.',
  },
  {
    icon: BarChart3,
    title: 'Counselling & Student Support',
    description: 'Maintain counselling records and follow-ups digitally.',
  },
  {
    icon: Award,
    title: 'Certificates & Achievements',
    description: 'Upload, verify, and manage student achievements.',
  },
];

export const LoginPage: React.FC = () => {
  const { login, loginAsGuest } = useAuth();
  const navigate = useNavigate();
  const { isInstalled, promptInstall } = usePwa();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetIdentity, setResetIdentity] = useState({ registerNumber: '', email: '' });
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetChecking, setResetChecking] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetStatus, setResetStatus] = useState<PasswordResetStatusResponse | null>(null);

  const isBusy = loading || guestLoading;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setError(null);
    setLoading(true);

    try {
      const loggedInUser = await login({ username, password });
      navigate(loggedInUser.role === 'GUEST' ? '/guest/dashboard' : '/', { replace: true });
    } catch (err: any) {
      setError(err.rawMessage || err.userMessage || err.message || 'Invalid username or password.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    if (isBusy) return;
    setError(null);
    setGuestLoading(true);

    try {
      await loginAsGuest();
      navigate('/guest/dashboard', { replace: true });
    } catch (err: any) {
      setError(err.rawMessage || err.userMessage || err.message || 'Unable to sign in as guest right now.');
    } finally {
      setGuestLoading(false);
    }
  };

  const openForgotPassword = () => {
    setResetIdentity({ registerNumber: username.trim(), email: '' });
    setResetMessage(null);
    setResetError(null);
    setResetStatus(null);
    setForgotOpen(true);
  };

  const closeForgotPassword = () => {
    if (resetSubmitting || resetChecking) return;
    setForgotOpen(false);
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetSubmitting || resetChecking) return;
    setResetSubmitting(true);
    setResetError(null);
    setResetMessage(null);
    try {
      const res = await api.passwordReset.request({
        registerNumber: resetIdentity.registerNumber.trim(),
        email: resetIdentity.email.trim(),
      });
      setResetMessage(res.message);
      setResetStatus({
        registerNumber: resetIdentity.registerNumber.trim(),
        requests: res.data.request ? [res.data.request] : [],
        latest: res.data.request,
      });
    } catch (err: any) {
      setResetError(err.rawMessage || err.message || 'Could not submit your password reset request.');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleResetStatus = async () => {
    if (resetSubmitting || resetChecking) return;
    setResetChecking(true);
    setResetError(null);
    try {
      const res = await api.passwordReset.publicStatus({
        registerNumber: resetIdentity.registerNumber.trim(),
        email: resetIdentity.email.trim(),
      });
      setResetStatus(res.data);
      if (!res.data.latest) setResetMessage('No password reset requests found for this account.');
    } catch (err: any) {
      setResetError(err.rawMessage || err.message || 'Could not load your password reset request status.');
    } finally {
      setResetChecking(false);
    }
  };

  return (
    <div className="lg-page platform-app detail-route-shell">
      {/* Left (65% desktop): Institutional campus landing panel */}
      <section
        className="lg-brand"
        aria-label="K.S.R. College of Engineering institutional mentoring overview"
      >
        <span className="lg-brand-veil" aria-hidden="true" />
        <span className="lg-brand-grid" aria-hidden="true" />

        <div className="lg-brand-inner">
          <header className="lg-crest">
            <span className="lg-crest-badge">
              <img src="/ksrce-logo.png" alt="K.S.R. College of Engineering crest" />
            </span>
            <span className="lg-crest-text">
              <span className="lg-crest-name">K.S.R. COLLEGE OF ENGINEERING</span>
              <span className="lg-crest-sub">Autonomous • Tiruchengode</span>
            </span>
          </header>

          <div className="lg-brand-body">
            <div className="lg-platform-badge">
              <Users size={15} aria-hidden="true" />
              <span>INSTITUTIONAL MENTORING PLATFORM</span>
            </div>

            <h1 className="lg-hero-title lg-hero-title-v2">
              <span className="lg-hero-line">WELCOME TO</span>
              <span className="lg-hero-line">DIGITAL</span>
              <span className="lg-hero-line lg-hero-accent">MENTOR–MENTEE</span>
              <span className="lg-hero-line">MANAGEMENT SYSTEM</span>
            </h1>

            <span className="lg-hero-rule" aria-hidden="true" />

            <p className="lg-hero-text">
              A secure and centralized platform to manage mentoring, academic
              progress, counselling, placements, and student development across
              all departments.
            </p>

            <ul className="lg-features">
              {FEATURE_HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
                <li className="lg-feature" key={title}>
                  <span className="lg-feature-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                  <span className="lg-feature-text">
                    <span className="lg-feature-title">{title}</span>
                    <span className="lg-feature-desc">{description}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <footer className="lg-brand-foot">
            <span className="lg-brand-foot-rule" aria-hidden="true" />
            <span className="lg-brand-foot-text">Empowering Future Engineers</span>
          </footer>
        </div>
      </section>

      {/* Right (35% desktop): Navy panel hosting premium white sign-in card */}
      <section className="lg-panel" aria-label="Portal sign-in">
        <svg
          className="lg-panel-waves"
          viewBox="0 0 600 1000"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="lgWaveGoldTop" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E8AD26" stopOpacity="0" />
              <stop offset="55%" stopColor="#E8AD26" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#F7D57E" stopOpacity="0.15" />
            </linearGradient>
            <linearGradient id="lgWaveBlue" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#3B82F6" stopOpacity="0" />
              <stop offset="55%" stopColor="#38BDF8" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.1" />
            </linearGradient>
          </defs>
          <path
            d="M 320 -10 C 420 55, 515 110, 620 145"
            fill="none"
            stroke="url(#lgWaveBlue)"
            strokeWidth="2.4"
          />
          <path
            d="M 425 -10 C 485 75, 545 140, 620 205"
            fill="none"
            stroke="url(#lgWaveGoldTop)"
            strokeWidth="3"
          />
          <path
            d="M 110 1010 C 260 915, 435 885, 620 820"
            fill="none"
            stroke="url(#lgWaveGoldTop)"
            strokeWidth="3.2"
          />
          <path
            d="M 0 945 C 195 890, 415 865, 620 905"
            fill="none"
            stroke="url(#lgWaveBlue)"
            strokeWidth="2.2"
          />
        </svg>

        <div className="lg-card">
          <div className="lg-card-head">
            <span className="lg-card-logo-badge">
              <img
                src="/ksrce-logo.png"
                alt="K.S.R. College of Engineering"
                className="lg-card-logo"
              />
            </span>
            <span className="lg-card-college">K.S.R. COLLEGE OF ENGINEERING</span>
            <span className="lg-card-autonomous">(AUTONOMOUS)</span>
            <span className="lg-card-address">Tiruchengode – 637 215, Namakkal (Dt).</span>
            <span className="lg-card-divider" aria-hidden="true" />
            <h2 className="lg-title">Welcome Back</h2>
            <p className="lg-sub">Sign in to continue to your account</p>
          </div>

          {error && (
            <div className="lg-alert" role="alert">
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label className="sr-only" htmlFor="login-username">
                Username or register number
              </label>
              <div className="lg-field">
                <span className="lg-field-icon" aria-hidden="true">
                  <UserRound size={17} />
                </span>
                <input
                  id="login-username"
                  type="text"
                  className="form-control"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Username or Register Number"
                  required
                  autoComplete="username"
                  aria-label="Username or register number"
                  disabled={isBusy}
                />
              </div>
            </div>

            <div className="form-group">
              <label className="sr-only" htmlFor="login-password">
                Password
              </label>
              <div className="lg-field">
                <span className="lg-field-icon" aria-hidden="true">
                  <Lock size={17} />
                </span>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-control lg-field-has-toggle"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                  autoComplete="current-password"
                  aria-label="Password"
                  disabled={isBusy}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="lg-password-toggle"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  disabled={isBusy}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '-0.25rem 0 0.9rem' }}>
              <button
                type="button"
                onClick={openForgotPassword}
                disabled={isBusy}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: '0.25rem 0',
                  color: 'var(--color-primary, #1d4ed8)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Forgot Password?
              </button>
            </div>

            <button
              type="submit"
              className={`btn btn-primary btn-block lg-submit ${loading ? 'btn-loading' : ''}`}
              disabled={isBusy}
              aria-busy={loading}
            >
              {!loading && <LogIn size={16} className="lg-submit-lead" aria-hidden="true" />}
              <span>{loading ? 'Authenticating…' : 'Sign In to Portal'}</span>
              {!loading && <ArrowRight size={16} className="lg-submit-tail" aria-hidden="true" />}
            </button>
          </form>

          <div className="lg-or-sep" aria-hidden="true">
            <span className="lg-or-line" />
            <span className="lg-or-text">OR</span>
            <span className="lg-or-line" />
          </div>

          <div className="lg-action-stack">
            <button
              type="button"
              onClick={handleGuestLogin}
              className="lg-secondary-btn lg-guest-btn"
              disabled={isBusy}
              aria-busy={guestLoading}
            >
              <Users size={16} aria-hidden="true" />
              <span>{guestLoading ? 'Signing in as Guest…' : 'Login as Guest Account'}</span>
            </button>

            {!isInstalled && (
              <button
                type="button"
                onClick={promptInstall}
                className="lg-secondary-btn lg-pwa-btn"
                disabled={isBusy}
              >
                <Download size={15} aria-hidden="true" />
                <span>Install as PWA</span>
                <Info size={14} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="lg-foot">
            Permanent Academic Records System
            <br />
            Secured Institutional Access • K.S.R. College of Engineering
          </div>
        </div>
      </section>

      <Modal
        isOpen={forgotOpen}
        onClose={closeForgotPassword}
        title="Forgot Password"
        maxWidth="520px"
      >
        <form onSubmit={handleResetRequest}>
          <p style={{ marginTop: 0, color: 'var(--color-slate-600)', fontSize: '0.875rem' }}>
            Enter your register number and registered email address. Your request will be sent to the
            Admin for approval; no password is changed until an Admin completes the reset.
          </p>

          <div className="form-group">
            <label className="form-label" htmlFor="forgot-register-number">
              Register Number *
            </label>
            <input
              id="forgot-register-number"
              className="form-control"
              value={resetIdentity.registerNumber}
              onChange={(e) => setResetIdentity((prev) => ({ ...prev, registerNumber: e.target.value }))}
              placeholder="e.g. 21CSE001"
              required
              autoComplete="off"
              disabled={resetSubmitting || resetChecking}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="forgot-email">
              Registered Email *
            </label>
            <input
              id="forgot-email"
              type="email"
              className="form-control"
              value={resetIdentity.email}
              onChange={(e) => setResetIdentity((prev) => ({ ...prev, email: e.target.value }))}
              placeholder="your.registered@email.com"
              required
              autoComplete="email"
              disabled={resetSubmitting || resetChecking}
            />
          </div>

          {resetError && (
            <div className="lg-alert" role="alert" style={{ marginBottom: '0.9rem' }}>
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{resetError}</span>
            </div>
          )}

          {resetMessage && (
            <div
              role="status"
              style={{
                marginBottom: '0.9rem',
                padding: '0.75rem',
                borderRadius: '8px',
                background: 'var(--color-success-50, #ecfdf5)',
                color: 'var(--color-success-700, #047857)',
                fontSize: '0.875rem',
                lineHeight: 1.5,
              }}
            >
              {resetMessage}
            </div>
          )}

          {resetStatus?.latest && (
            <div
              style={{
                marginBottom: '0.9rem',
                padding: '0.75rem',
                border: '1px solid var(--border-color)',
                borderRadius: '8px',
                fontSize: '0.82rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Latest request</span>
                <strong>{resetStatus.latest.status}</strong>
              </div>
              <div style={{ color: 'var(--color-slate-500)', marginTop: '0.25rem' }}>
                Requested {resetStatus.latest.requestedAt ? new Date(resetStatus.latest.requestedAt).toLocaleString() : '—'}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={closeForgotPassword}
              disabled={resetSubmitting || resetChecking}
            >
              Close
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleResetStatus}
              disabled={resetSubmitting || resetChecking}
            >
              {resetChecking ? (
                <LoaderCircle size={15} style={{ animation: 'spin 1s linear infinite' }} />
              ) : (
                <Search size={15} />
              )}
              Check Status
            </button>
            <button type="submit" className="btn btn-primary" disabled={resetSubmitting || resetChecking}>
              {resetSubmitting ? (
                <LoaderCircle size={15} style={{ animation: 'spin 1s linear infinite' }} />
              ) : (
                <KeyRound size={15} />
              )}
              {resetSubmitting ? 'Sending…' : 'Send Reset Request'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
