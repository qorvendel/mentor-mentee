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
  BookOpen,
  HeartHandshake,
  TrendingUp,
  Trophy,
  Check,
} from 'lucide-react';
import './LoginPage.css';

type LoginDesign = 'primary' | 'secondary';

/* Primary Login (original design) feature highlights */
const PRIMARY_FEATURES: Array<{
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

/* Secondary Login (Campus Luxury design) 6 feature cards */
const SECONDARY_FEATURES: Array<{
  label: string;
  tone: 'purple' | 'gold';
  icon: React.ComponentType<{ size?: number | string }>;
}> = [
  { label: 'Mentoring & Guidance', tone: 'purple', icon: Users },
  { label: 'Academic Tracking', tone: 'gold', icon: BookOpen },
  { label: 'Counselling & Support', tone: 'purple', icon: HeartHandshake },
  { label: 'Career Development', tone: 'gold', icon: TrendingUp },
  { label: 'Certificates & Achievements', tone: 'purple', icon: Award },
  { label: 'Extra Curricular', tone: 'gold', icon: Trophy },
];

const MentorMenteeIllustrationSvg: React.FC = () => (
  <div className="clx-illus-card" aria-label="Mentor and Mentee academic guidance illustration">
    <div className="clx-illus-circle">
      <svg viewBox="0 0 260 220" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <radialGradient id="clxHaloBg" cx="50%" cy="46%" r="52%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="70%" stopColor="#f5f3ff" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#ede9fe" stopOpacity="0.72" />
          </radialGradient>
          <linearGradient id="clxPurpleWing" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7c3aed" />
            <stop offset="100%" stopColor="#4c1d95" />
          </linearGradient>
          <linearGradient id="clxGoldWing" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#d97706" />
          </linearGradient>
        </defs>

        <circle cx="130" cy="106" r="90" fill="url(#clxHaloBg)" stroke="#ffffff" strokeWidth="3.5" />
        <circle cx="130" cy="106" r="94" stroke="#d8b4fe" strokeOpacity="0.55" strokeWidth="1.5" />

        <path d="M130 34L98 48L130 62L162 48L130 34Z" fill="#5b21b6" />
        <path d="M111 55V68C111 72 119 76 130 76C141 76 149 72 149 68V55L130 63L111 55Z" fill="#4c1d95" />
        <path d="M156 50V66" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="156" cy="68" r="2.6" fill="#f59e0b" />

        <rect x="110" y="83" width="40" height="24" rx="12" fill="#ffffff" stroke="#c4b5fd" strokeWidth="1.5" />
        <path d="M126 107L122 114L133 107" fill="#ffffff" stroke="#c4b5fd" strokeWidth="1.2" strokeLinejoin="round" />
        <circle cx="122" cy="95" r="2.3" fill="#6d28d9" />
        <circle cx="130" cy="95" r="2.3" fill="#6d28d9" />
        <circle cx="138" cy="95" r="2.3" fill="#6d28d9" />

        <circle cx="82" cy="110" r="12.5" fill="#3b0764" />
        <path d="M56 154C56 136 68 126 84 126C98 126 108 135 110 150L112 158H56V154Z" fill="#4c1d95" />
        <circle cx="178" cy="112" r="12" fill="#3b0764" />
        <path d="M204 154C204 137 192 127 176 127C162 127 152 136 150 150L148 158H204V154Z" fill="#4c1d95" />

        <path d="M114 140H144L148 152H112L114 140Z" fill="#7c3aed" />
        <rect x="94" y="152" width="72" height="5" rx="2.5" fill="#5b21b6" />
        <path d="M104 157V176M156 157V176" stroke="#5b21b6" strokeWidth="3.5" strokeLinecap="round" />

        <path d="M40 148C56 178 90 194 126 200C106 182 82 164 40 148Z" fill="url(#clxPurpleWing)" />
        <path d="M220 148C204 178 170 194 134 200C154 182 178 164 220 148Z" fill="url(#clxGoldWing)" />
      </svg>
    </div>

    <div className="clx-illus-pills">
      <span className="clx-illus-pill">
        <UserRound size={14} aria-hidden="true" />
        <span>Mentor</span>
      </span>
      <span className="clx-illus-pill">
        <UserRound size={14} aria-hidden="true" />
        <span>Mentee</span>
      </span>
    </div>
  </div>
);

const CampusIllustrationSvg: React.FC = () => (
  <svg viewBox="0 0 380 86" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 78H372" stroke="#7c3aed" strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" />
    <rect x="86" y="34" width="208" height="44" fill="#ede9fe" stroke="#6d28d9" strokeWidth="1.4" />
    <path d="M78 34L190 10L302 34H78Z" fill="#ddd6fe" stroke="#5b21b6" strokeWidth="1.5" strokeLinejoin="round" />
    <circle cx="190" cy="24" r="5" fill="#ffffff" stroke="#6d28d9" strokeWidth="1.4" />
    <rect x="176" y="50" width="28" height="28" rx="2" fill="#c4b5fd" stroke="#5b21b6" strokeWidth="1.3" />
    <path d="M190 50V78" stroke="#5b21b6" strokeWidth="1.2" />
    {[100, 120, 140, 158, 212, 230, 250, 270].map((x) => (
      <rect key={x} x={x} y="44" width="11" height="14" rx="1.5" fill="#ffffff" stroke="#7c3aed" strokeWidth="1.1" />
    ))}
    {[100, 120, 140, 158, 212, 230, 250, 270].map((x) => (
      <rect key={`b-${x}`} x={x} y="63" width="11" height="10" rx="1.5" fill="#f5f3ff" stroke="#7c3aed" strokeWidth="1.0" />
    ))}
    <g stroke="#6d28d9" strokeWidth="1.2">
      <line x1="42" y1="54" x2="42" y2="78" />
      <circle cx="42" cy="46" r="12" fill="#c4b5fd" fillOpacity="0.65" />
      <circle cx="56" cy="54" r="9" fill="#ddd6fe" fillOpacity="0.8" />
      <line x1="338" y1="54" x2="338" y2="78" />
      <circle cx="338" cy="46" r="12" fill="#c4b5fd" fillOpacity="0.65" />
      <circle cx="324" cy="54" r="9" fill="#ddd6fe" fillOpacity="0.8" />
    </g>
    <path d="M128 78C148 70 232 70 252 78" stroke="#7c3aed" strokeOpacity="0.35" strokeWidth="1.2" />
  </svg>
);

const RememberMeCheckbox: React.FC<{
  checked: boolean;
  disabled: boolean;
  onChange: (nextChecked: boolean) => void;
}> = ({ checked, disabled, onChange }) => (
  <label className="login-remember-label" htmlFor="login-remember-me">
    <input
      id="login-remember-me"
      type="checkbox"
      className="login-remember-checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      disabled={disabled}
    />
    <span className="login-remember-box" aria-hidden="true">
      <Check size={11} strokeWidth={3} />
    </span>
    <span className="login-remember-text">Remember Me</span>
  </label>
);

export const LoginPage: React.FC = () => {
  const { login, loginAsGuest } = useAuth();
  const navigate = useNavigate();
  const { isInstalled, promptInstall } = usePwa();

  // Always starts on the original Primary Login design on every fresh visit.
  // Intentionally NOT persisted to localStorage/sessionStorage.
  const [design, setDesign] = useState<LoginDesign>('primary');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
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

  const toggleLoginDesign = () => {
    setDesign((prev) => (prev === 'primary' ? 'secondary' : 'primary'));
  };

  const handleUsernameChange = (value: string) => {
    setUsername(value);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setError(null);
    setLoading(true);

    try {
      const loggedInUser = await login({ username, password, rememberMe });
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
    <>
      {design === 'primary' ? (
        <div className="lg-page platform-app detail-route-shell lg-primary-enter">
          {/* Left (65% desktop): Original Institutional campus landing panel */}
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
                  {PRIMARY_FEATURES.map(({ icon: Icon, title, description }) => (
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

          {/* Right (35% desktop): Original navy panel hosting premium white sign-in card */}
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
                <button
                  type="button"
                  className="lg-card-logo-badge lg-logo-switch-btn"
                  onClick={toggleLoginDesign}
                  aria-label="K.S.R. College of Engineering logo — switch to alternate login design"
                  title="Switch to alternate login design"
                >
                  <img
                    src="/ksrce-logo.png"
                    alt=""
                    className="lg-card-logo"
                  />
                </button>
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
                      onChange={(e) => handleUsernameChange(e.target.value)}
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

                <div className="lg-meta-row">
                  <RememberMeCheckbox
                    checked={rememberMe}
                    disabled={isBusy}
                    onChange={setRememberMe}
                  />
                  <button
                    type="button"
                    className="lg-forgot-link"
                    onClick={openForgotPassword}
                    disabled={isBusy}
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
        </div>
      ) : (
        <div className="clx-root" aria-label="Campus Luxury secondary login design">
          <div className="clx-bg-layer" aria-hidden="true">
            <img
              className="clx-bg-campus"
              src="/assets/ksrce-campus-luxury-bg-v2.png"
              alt=""
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackTried) {
                  img.dataset.fallbackTried = '1';
                  img.src = '/assets/ksrce-campus-luxury-bg.png';
                } else {
                  img.style.display = 'none';
                }
              }}
            />
            <div className="clx-bg-scrim" />
            <svg
              className="clx-bottom-wave"
              viewBox="0 0 1440 160"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="clxWaveMist" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#ede9fe" stopOpacity="0" />
                  <stop offset="100%" stopColor="#ddd6fe" stopOpacity="0.32" />
                </linearGradient>
                <linearGradient id="clxWaveBack" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#c4b5fd" stopOpacity="0.52" />
                  <stop offset="48%" stopColor="#a78bfa" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.44" />
                </linearGradient>
                <linearGradient id="clxWaveMid" x1="0%" y1="0%" x2="100%" y2="10%">
                  <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.86" />
                  <stop offset="50%" stopColor="#6d28d9" stopOpacity="0.8" />
                  <stop offset="100%" stopColor="#5b21b6" stopOpacity="0.88" />
                </linearGradient>
                <linearGradient id="clxWaveDeep" x1="0%" y1="0%" x2="100%" y2="15%">
                  <stop offset="0%" stopColor="#5b21b6" />
                  <stop offset="50%" stopColor="#4c1d95" />
                  <stop offset="100%" stopColor="#3b0764" />
                </linearGradient>
                <linearGradient id="clxWaveGoldStroke" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#fde68a" stopOpacity="0.92" />
                  <stop offset="28%" stopColor="#f59e0b" stopOpacity="0.88" />
                  <stop offset="54%" stopColor="#fbbf24" stopOpacity="0.72" />
                  <stop offset="78%" stopColor="#d97706" stopOpacity="0.85" />
                  <stop offset="100%" stopColor="#fde68a" stopOpacity="0.9" />
                </linearGradient>
              </defs>
              <rect x="0" y="24" width="1440" height="64" fill="url(#clxWaveMist)" />
              <path
                d="M 0 28 C 200 18, 355 76, 520 108 C 675 134, 830 130, 995 94 C 1150 58, 1295 24, 1440 34 L 1440 160 L 0 160 Z"
                fill="url(#clxWaveBack)"
              />
              <path
                d="M 0 46 C 195 36, 365 92, 540 118 C 695 140, 845 134, 1015 102 C 1165 72, 1305 40, 1440 50 L 1440 160 L 0 160 Z"
                fill="url(#clxWaveMid)"
              />
              <path
                d="M 0 46 C 195 36, 365 92, 540 118 C 695 140, 845 134, 1015 102 C 1165 72, 1305 40, 1440 50"
                fill="none"
                stroke="#fde68a"
                strokeOpacity="0.34"
                strokeWidth="1.2"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 0 60 C 190 50, 360 108, 555 132 C 710 150, 860 144, 1025 112 C 1175 82, 1310 52, 1440 62 L 1440 160 L 0 160 Z"
                fill="url(#clxWaveDeep)"
              />
              <path
                d="M 0 60 C 190 50, 360 108, 555 132 C 710 150, 860 144, 1025 112 C 1175 82, 1310 52, 1440 62"
                fill="none"
                stroke="url(#clxWaveGoldStroke)"
                strokeWidth="2.1"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </div>

          <main className="clx-main" aria-label="Digital Mentor–Mentee Management System sign-in">
            <section className="clx-left">
              <header className="clx-header">
                <span className="clx-logo-badge">
                  <img src="/ksrce-logo.png" alt="K.S.R. College of Engineering official logo" />
                </span>
                <div className="clx-brand-copy">
                  <span className="clx-brand-name">K.S.R. College of Engineering</span>
                  <span className="clx-brand-auto">(Autonomous)</span>
                  <span className="clx-brand-affil">Affiliated to Anna University, Chennai</span>
                </div>
              </header>

              <div className="clx-hero">
                <span className="clx-badge">
                  <GraduationCap size={16} aria-hidden="true" />
                  <span>Institutional Mentoring Platform</span>
                </span>

                <h1 className="clx-title">
                  Digital
                  <br />
                  <span className="clx-title-accent">Mentor–Mentee</span>
                  <br />
                  <span className="clx-title-line3">Management System</span>
                </h1>

                <span className="clx-gold-rule" aria-hidden="true" />

                <p className="clx-desc">
                  A secure and centralized platform to manage mentoring, academic progress,
                  counselling, placements, and student development across all departments.
                </p>
              </div>

              <div className="clx-mobile-campus-preview" aria-hidden="true">
                <img
                  src="/assets/ksrce-campus-luxury-bg-v2.png"
                  alt=""
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              </div>

              <div className="clx-showcase-row">
                <div className="clx-features-grid" aria-label="Key platform features">
                  {SECONDARY_FEATURES.map(({ label, tone, icon: Icon }) => (
                    <article key={label} className="clx-feature-card">
                      <span className={`clx-feature-icon clx-feature-icon--${tone}`} aria-hidden="true">
                        <Icon size={24} />
                      </span>
                      <h2 className="clx-feature-title">{label}</h2>
                    </article>
                  ))}
                </div>

                <div className="clx-illus-wrap">
                  <MentorMenteeIllustrationSvg />
                </div>
              </div>

              <footer className="clx-left-foot" aria-hidden="true">
                <span className="clx-left-foot-rule" />
                <span className="clx-left-foot-text">EMPOWERING FUTURE ENGINEERS</span>
              </footer>
            </section>

            <div className="clx-center-stage" aria-hidden="true" />

            <section className="clx-right" aria-label="Portal sign-in form">
              <div className="clx-card">
                <svg className="clx-card-ribbon" viewBox="0 0 132 112" fill="none" aria-hidden="true">
                  <path d="M52 0C76 22 104 42 132 52V0H52Z" fill="#7c3aed" fillOpacity="0.16" />
                  <path d="M72 0C92 26 112 48 132 64V36C114 26 98 14 86 0H72Z" fill="#6d28d9" fillOpacity="0.82" />
                  <path d="M98 0C110 14 121 26 132 34V0H98Z" fill="#4f46e5" fillOpacity="0.72" />
                </svg>

                <div className="clx-card-head">
                  <div className="dml-logo-switch-wrap">
                    <button
                      type="button"
                      className="dml-secondary-logo-btn"
                      onClick={toggleLoginDesign}
                      aria-label="K.S.R. College of Engineering logo — switch back to primary login design"
                      aria-describedby="dml-secondary-logo-tooltip"
                    >
                      <img src="/ksrce-logo.png" alt="" />
                    </button>
                    <span
                      id="dml-secondary-logo-tooltip"
                      className="dml-logo-tooltip"
                      role="tooltip"
                    >
                      Switch back to primary login design
                    </span>
                  </div>
                  <span className="clx-card-college">K.S.R. COLLEGE OF ENGINEERING</span>
                  <span className="clx-card-autonomous">(AUTONOMOUS)</span>
                  <span className="clx-card-address">Tiruchengode – 637 215, Namakkal (Dt.)</span>
                  <span className="clx-card-divider" aria-hidden="true" />
                  <h2 className="clx-card-title">
                    Welcome <span className="clx-card-title-accent">Back</span>
                  </h2>
                  <p className="clx-card-sub">Sign in to access your mentor–mentee portal</p>
                </div>

                {error && (
                  <div className="clx-alert" role="alert">
                    <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                <form className="clx-form" onSubmit={handleSubmit} noValidate>
                  <div className="clx-input-group">
                    <label className="sr-only" htmlFor="login-username">
                      Register Number or Email
                    </label>
                    <span className="clx-input-icon" aria-hidden="true">
                      <UserRound size={18} />
                    </span>
                    <input
                      id="login-username"
                      type="text"
                      className="clx-input"
                      value={username}
                      onChange={(e) => handleUsernameChange(e.target.value)}
                      placeholder="Register Number / Email"
                      required
                      autoComplete="username"
                      aria-label="Register Number or Email"
                      disabled={isBusy}
                    />
                  </div>

                  <div className="clx-input-group">
                    <label className="sr-only" htmlFor="login-password">
                      Password
                    </label>
                    <span className="clx-input-icon" aria-hidden="true">
                      <Lock size={18} />
                    </span>
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      className="clx-input clx-input--pw"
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
                      className="clx-pw-toggle"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                      disabled={isBusy}
                    >
                      {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                    </button>
                  </div>

                  <div className="clx-forgot-row">
                    <RememberMeCheckbox
                      checked={rememberMe}
                      disabled={isBusy}
                      onChange={setRememberMe}
                    />
                    <button
                      type="button"
                      className="clx-forgot-btn"
                      onClick={openForgotPassword}
                      disabled={isBusy}
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    className="clx-submit-btn"
                    disabled={isBusy}
                    aria-busy={loading}
                  >
                    {loading ? (
                      <LoaderCircle size={17} className="dml-spin" aria-hidden="true" />
                    ) : (
                      <LogIn size={17} aria-hidden="true" />
                    )}
                    <span>{loading ? 'Authenticating…' : 'Sign In to Portal'}</span>
                    {!loading && <ArrowRight size={17} aria-hidden="true" />}
                  </button>
                </form>

                <div className="clx-or" aria-hidden="true">
                  <span>OR</span>
                </div>

                <button
                  type="button"
                  className="clx-guest-btn"
                  onClick={handleGuestLogin}
                  disabled={isBusy}
                  aria-busy={guestLoading}
                >
                  {guestLoading ? (
                    <LoaderCircle size={16} className="dml-spin" aria-hidden="true" />
                  ) : (
                    <Users size={16} aria-hidden="true" />
                  )}
                  <span>{guestLoading ? 'Signing in as Guest…' : 'Continue as Guest'}</span>
                </button>

                {!isInstalled && (
                  <button
                    type="button"
                    className="clx-pwa-btn"
                    onClick={promptInstall}
                    disabled={isBusy}
                  >
                    <Download size={15} aria-hidden="true" />
                    <span>Install as PWA</span>
                    <Info size={14} aria-hidden="true" />
                  </button>
                )}

                <div className="clx-card-campus-illus">
                  <CampusIllustrationSvg />
                </div>

                <div className="clx-card-foot">
                  Permanent Academic Records System
                  <br />
                  Secured Institutional Access • K.S.R. College of Engineering
                </div>
              </div>
            </section>
          </main>
        </div>
      )}

      {/* Single shared Forgot Password Modal for both designs */}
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
    </>
  );
};
