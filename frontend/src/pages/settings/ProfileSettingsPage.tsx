import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useToast } from '../../context/ToastContext';
import { getInitials, getAvatarColor } from '../../utils/avatar';
import {
  User,
  Settings,
  ShieldCheck,
  KeyRound,
  BellRing,
  Palette,
  Laptop,
  Check,
  AlertCircle,
  Eye,
  EyeOff,
  Save,
  RotateCcw,
  Lock,
  ChevronRight,
  ChevronLeft,
  Building,
  GraduationCap,
  Calendar,
  Clock,
  Mail,
  Phone,
  MapPin,
  Heart,
  Sun,
  Moon,
  Monitor,
  Compass,
  Leaf,
  Crown,
  CheckCircle2,
  LogOut,
  Smartphone,
} from 'lucide-react';

const BLOOD_GROUPS = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
  'A1+',
  'A1-',
  'A2+',
  'A2-',
  'A1B+',
  'A1B-',
  'A2B+',
  'A2B-',
  'Bombay (Oh)',
  'Other / Rare',
  'Unknown',
  'Not Provided',
];

export const ProfileSettingsPage: React.FC = () => {
  const { user, updateProfile, updatePreferences, changePassword, logout } = useAuth();
  const { theme, setTheme, density, setDensity, reduceAnimations, setReduceAnimations } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Active tab resolved from URL query param ?tab=
  const validTabs = ['profile', 'personal', 'security', 'notifications', 'appearance', 'sessions'];
  const currentTab = searchParams.get('tab') && validTabs.includes(searchParams.get('tab')!)
    ? searchParams.get('tab')!
    : 'profile';

  const setTab = (tab: string) => {
    setSearchParams({ tab });
  };

  // ─────────────────────────────────────────────────────────────
  // TAB B: Personal Information Form State
  // ─────────────────────────────────────────────────────────────
  const [formData, setFormData] = useState({
    fullName: user?.fullName || '',
    email: user?.email || '',
    phoneNumber: user?.phoneNumber || user?.faculty?.phoneNumber || user?.student?.mobileNumber || '',
    address: user?.address || user?.student?.address || '',
    dob: user?.student?.dob || '',
    bloodGroup: user?.student?.bloodGroup || 'B+ve',
    residentialType: user?.student?.residentialType || 'DAY_SCHOLAR',
    cabinLocation: user?.faculty?.cabinLocation || '',
    fatherName: user?.student?.parent?.fatherName || '',
    fatherContact: user?.student?.parent?.fatherContact || '',
    fatherOccupation: user?.student?.parent?.fatherOccupation || '',
    motherName: user?.student?.parent?.motherName || '',
    motherContact: user?.student?.parent?.motherContact || '',
    motherOccupation: user?.student?.parent?.motherOccupation || '',
  });

  useEffect(() => {
    if (user) {
      setFormData({
        fullName: user.fullName || '',
        email: user.email || '',
        phoneNumber: user.phoneNumber || user.faculty?.phoneNumber || user.student?.mobileNumber || '',
        address: user.address || user.student?.address || '',
        dob: user.student?.dob || '',
        bloodGroup: user.student?.bloodGroup || 'B+ve',
        residentialType: user.student?.residentialType || 'DAY_SCHOLAR',
        cabinLocation: user.faculty?.cabinLocation || '',
        fatherName: user.student?.parent?.fatherName || '',
        fatherContact: user.student?.parent?.fatherContact || '',
        fatherOccupation: user.student?.parent?.fatherOccupation || '',
        motherName: user.student?.parent?.motherName || '',
        motherContact: user.student?.parent?.motherContact || '',
        motherOccupation: user.student?.parent?.motherOccupation || '',
      });
    }
  }, [user]);

  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSuccessMsg, setProfileSuccessMsg] = useState('');
  const [profileErrorMsg, setProfileErrorMsg] = useState('');

  const handlePersonalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    setProfileSuccessMsg('');
    setProfileErrorMsg('');

    try {
      const payload: any = {
        email: formData.email,
        phoneNumber: formData.phoneNumber,
        address: formData.address,
      };
      if (user?.role !== 'STUDENT') {
        payload.fullName = formData.fullName;
      }

      if (user?.role === 'STUDENT') {
        payload.dob = formData.dob;
        payload.bloodGroup = formData.bloodGroup;
        payload.residentialType = formData.residentialType;
        payload.parent = {
          fatherName: formData.fatherName,
          fatherContact: formData.fatherContact,
          fatherOccupation: formData.fatherOccupation,
          motherName: formData.motherName,
          motherContact: formData.motherContact,
          motherOccupation: formData.motherOccupation,
        };
      } else if (user?.role === 'FACULTY' || user?.role === 'HOD') {
        payload.cabinLocation = formData.cabinLocation;
      }

      await updateProfile(payload);
      setProfileSuccessMsg('Personal information updated successfully.');
      showToast('Profile updated successfully.', 'success');
    } catch (err: any) {
      const msg = err.message || 'Failed to update personal information.';
      setProfileErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleResetPersonal = () => {
    if (!user) return;
    setFormData({
      fullName: user.fullName || '',
      email: user.email || '',
      phoneNumber: user.phoneNumber || user.faculty?.phoneNumber || user.student?.mobileNumber || '',
      address: user.address || user.student?.address || '',
      dob: user.student?.dob || '',
      bloodGroup: user.student?.bloodGroup || 'B+ve',
      residentialType: user.student?.residentialType || 'DAY_SCHOLAR',
      cabinLocation: user.faculty?.cabinLocation || '',
      fatherName: user.student?.parent?.fatherName || '',
      fatherContact: user.student?.parent?.fatherContact || '',
      fatherOccupation: user.student?.parent?.fatherOccupation || '',
      motherName: user.student?.parent?.motherName || '',
      motherContact: user.student?.parent?.motherContact || '',
      motherOccupation: user.student?.parent?.motherOccupation || '',
    });
    setProfileSuccessMsg('');
    setProfileErrorMsg('');
  };

  // ─────────────────────────────────────────────────────────────
  // TAB C: Account Security / Change Password Form State
  // ─────────────────────────────────────────────────────────────
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordSuccessMsg, setPasswordSuccessMsg] = useState('');
  const [passwordErrorMsg, setPasswordErrorMsg] = useState('');

  // Password rules validation
  const pwdRules = useMemo(() => {
    const pwd = passwordData.newPassword;
    return {
      minLength: pwd.length >= 8,
      hasUpper: /[A-Z]/.test(pwd),
      hasLower: /[a-z]/.test(pwd),
      hasNumber: /[0-9]/.test(pwd),
      hasSpecial: /[^A-Za-z0-9]/.test(pwd),
      matchesConfirm: pwd.length > 0 && pwd === passwordData.confirmPassword,
    };
  }, [passwordData.newPassword, passwordData.confirmPassword]);

  const isPasswordFormValid =
    passwordData.currentPassword.trim() !== '' &&
    pwdRules.minLength &&
    pwdRules.hasUpper &&
    pwdRules.hasLower &&
    pwdRules.hasNumber &&
    pwdRules.hasSpecial &&
    pwdRules.matchesConfirm;

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPasswordFormValid) return;

    setIsUpdatingPassword(true);
    setPasswordSuccessMsg('');
    setPasswordErrorMsg('');

    try {
      await changePassword({
        currentPassword: passwordData.currentPassword,
        newPassword: passwordData.newPassword,
        confirmPassword: passwordData.confirmPassword,
      });

      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPasswordSuccessMsg('Password updated successfully. Your new credentials are now active.');
      showToast('Password updated successfully.', 'success');
    } catch (err: any) {
      const msg = err.message || 'Failed to update password. Please check your current password.';
      setPasswordErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // TAB D: Notification Preferences State
  // ─────────────────────────────────────────────────────────────
  const [notifications, setNotifications] = useState({
    email: user?.preferences?.notifications?.email ?? true,
    inApp: user?.preferences?.notifications?.inApp ?? true,
    counselling: user?.preferences?.notifications?.counselling ?? true,
    announcements: user?.preferences?.notifications?.announcements ?? true,
    achievements: user?.preferences?.notifications?.achievements ?? true,
  });
  const [isSavingNotifs, setIsSavingNotifs] = useState(false);
  const [notifSuccessMsg, setNotifSuccessMsg] = useState('');

  useEffect(() => {
    if (user?.preferences?.notifications) {
      setNotifications({
        email: user.preferences.notifications.email ?? true,
        inApp: user.preferences.notifications.inApp ?? true,
        counselling: user.preferences.notifications.counselling ?? true,
        announcements: user.preferences.notifications.announcements ?? true,
        achievements: user.preferences.notifications.achievements ?? true,
      });
    }
  }, [user?.preferences?.notifications]);

  const handleToggleNotif = async (key: keyof typeof notifications) => {
    const updated = { ...notifications, [key]: !notifications[key] };
    setNotifications(updated);
    setIsSavingNotifs(true);
    setNotifSuccessMsg('');

    try {
      await updatePreferences({ notifications: updated });
      setNotifSuccessMsg('Notification preferences updated.');
      showToast('Notification preference saved.', 'success');
    } catch (err) {
      showToast('Failed to update preference.', 'error');
    } finally {
      setIsSavingNotifs(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // User Initials & Role Labels
  // ─────────────────────────────────────────────────────────────
  const displayName = user?.fullName || 'User';
  const initials = getInitials(displayName);
  const avatarStyle = getAvatarColor(user?.role, displayName);

  const getRoleLabel = (role?: string) => {
    switch (role) {
      case 'ADMIN': return 'System Administrator';
      case 'PRINCIPAL': return 'Principal';
      case 'DIRECTOR': return 'Director';
      case 'HOD': return 'Head of Department';
      case 'FACULTY': return 'Faculty Mentor';
      case 'STUDENT': return 'Student';
      default: return role || 'User';
    }
  };

  const institutionalId =
    user?.role === 'STUDENT'
      ? user.student?.registerNumber || user.username
      : user?.role === 'FACULTY' || user?.role === 'HOD'
      ? user.faculty?.employeeId || user.username
      : user?.username;

  // Browser / device info for active sessions
  const clientDevice = useMemo(() => {
    if (typeof window === 'undefined') return { os: 'Windows', browser: 'Browser', type: 'Desktop' };
    const ua = navigator.userAgent;
    let browser = 'Chrome';
    if (ua.includes('Firefox')) browser = 'Firefox';
    else if (ua.includes('Edg')) browser = 'Microsoft Edge';
    else if (ua.includes('Safari') && !ua.includes('Chrome')) browser = 'Safari';

    let os = 'Windows 11 / 10';
    if (ua.includes('Macintosh')) os = 'macOS';
    else if (ua.includes('Linux')) os = 'Linux';
    else if (ua.includes('Android')) os = 'Android';
    else if (ua.includes('iPhone') || ua.includes('iPad')) os = 'iOS';

    const isMobile = /Android|iPhone|iPad|Mobile/i.test(ua);

    return { os, browser, type: isMobile ? 'Mobile' : 'Desktop' };
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', backgroundColor: 'var(--bg-page)' }}>
      <main className="profile-settings-container platform-app detail-route-shell" id="main-content">
        {/* Breadcrumb & Navigation Back */}
        <div className="profile-settings-breadcrumb">
          <button
            type="button"
            onClick={() => navigate('/')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: 'var(--heading)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              fontSize: '0.85rem',
              fontWeight: 600,
            }}
          >
            <ChevronLeft size={16} /> Dashboard
          </button>
          <span>/</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>Profile Settings</span>
        </div>

        {/* Page Header */}
        <div className="profile-settings-header">
          <h1 className="profile-settings-title">Profile Settings</h1>
          <p className="profile-settings-subtitle">
            Manage your personal information, security preferences, and account appearance.
          </p>
        </div>

        {/* Two-Column Responsive Layout */}
        <div className="profile-settings-layout">
          {/* Left Column: Navigation Tabs & Status */}
          <div className="profile-nav-card">
            <nav className="profile-nav-list" aria-label="Profile Settings Navigation">
              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'profile' ? 'active' : ''}`}
                onClick={() => setTab('profile')}
              >
                <span className="profile-nav-item-icon">
                  <User size={18} />
                </span>
                <span>My Profile</span>
              </button>

              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'personal' ? 'active' : ''}`}
                onClick={() => setTab('personal')}
              >
                <span className="profile-nav-item-icon">
                  <Settings size={18} />
                </span>
                <span>Personal Information</span>
              </button>

              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'security' ? 'active' : ''}`}
                onClick={() => setTab('security')}
              >
                <span className="profile-nav-item-icon">
                  <KeyRound size={18} />
                </span>
                <span>Account Security</span>
              </button>

              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'notifications' ? 'active' : ''}`}
                onClick={() => setTab('notifications')}
              >
                <span className="profile-nav-item-icon">
                  <BellRing size={18} />
                </span>
                <span>Notification Preferences</span>
              </button>

              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'appearance' ? 'active' : ''}`}
                onClick={() => setTab('appearance')}
              >
                <span className="profile-nav-item-icon">
                  <Palette size={18} />
                </span>
                <span>Appearance</span>
              </button>

              <button
                type="button"
                className={`profile-nav-item ${currentTab === 'sessions' ? 'active' : ''}`}
                onClick={() => setTab('sessions')}
              >
                <span className="profile-nav-item-icon">
                  <Laptop size={18} />
                </span>
                <span>Active Sessions</span>
              </button>
            </nav>

            {/* Bottom Status Card */}
            <div className="profile-nav-status-badge">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: '#10B981',
                    display: 'inline-block',
                  }}
                  aria-hidden="true"
                />
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--tone-success-fg)' }}>
                  Account Status: Active
                </span>
              </div>
              <div style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)', lineHeight: 1.4 }}>
                {getRoleLabel(user?.role)} account verified by KSRCE Administration.
              </div>
            </div>
          </div>

          {/* Right Column: Tab Content Card */}
          <div className="profile-tab-content">
            {/* ══════════════════════════════════════════════════════
                SECTION A: MY PROFILE
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'profile' && (
              <div className="profile-tab-card">
                {/* Profile Hero Banner */}
                <div
                  style={{
                    backgroundColor: '#071526',
                    backgroundImage: 'linear-gradient(135deg, #071526 0%, #13315C 100%)',
                    borderRadius: 'var(--radius-lg)',
                    padding: 'clamp(1rem, 3vw, 1.75rem)',
                    color: '#ffffff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '1.25rem',
                    flexWrap: 'wrap',
                    position: 'relative',
                    overflow: 'hidden',
                    boxShadow: 'var(--shadow-md)',
                  }}
                >
                  {/* Initials Avatar */}
                  <div
                    style={{
                      width: '76px',
                      height: '76px',
                      borderRadius: '50%',
                      background: avatarStyle.background,
                      color: avatarStyle.color,
                      border: `3px solid ${avatarStyle.border}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '1.8rem',
                      flexShrink: 0,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                    }}
                    aria-hidden="true"
                  >
                    {initials}
                  </div>

                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <h2 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800, color: '#ffffff' }}>
                        {displayName}
                      </h2>
                      <span
                        style={{
                          background: 'rgba(245, 189, 53, 0.25)',
                          color: '#F5BD35',
                          border: '1px solid rgba(245, 189, 53, 0.5)',
                          borderRadius: '9999px',
                          padding: '2px 10px',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {getRoleLabel(user?.role)}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.88rem', color: 'rgba(255, 255, 255, 0.82)', marginTop: '0.35rem' }}>
                      {user?.dept_name || 'K.S.R. College of Engineering'}
                      {user?.dept_code ? ` (${user.dept_code})` : ''}
                    </div>

                    {/* Metadata Pills */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.85rem',
                        flexWrap: 'wrap',
                        marginTop: '0.75rem',
                        fontSize: '0.78rem',
                        color: 'rgba(255, 255, 255, 0.75)',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <Building size={14} style={{ color: '#F5BD35' }} /> ID: {institutionalId}
                      </span>
                      {user?.createdAt && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                          <Calendar size={14} style={{ color: '#F5BD35' }} />
                          Member Since:{' '}
                          {new Date(user.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      )}
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <ShieldCheck size={14} style={{ color: 'var(--tone-success-fg)' }} /> Active Account
                      </span>
                    </div>
                  </div>
                </div>

                {/* Institutional Details Grid */}
                <div style={{ marginTop: '0.5rem' }}>
                  <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.75rem' }}>
                    Institutional Overview
                  </h3>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))',
                      gap: '1rem',
                    }}
                  >
                    <div className="card" style={{ padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                        Full Legal Name
                      </div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                        {displayName}
                      </div>
                    </div>

                    <div className="card" style={{ padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                        Institutional ID
                      </div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                        {institutionalId}
                      </div>
                    </div>

                    <div className="card" style={{ padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                        Institutional Email
                      </div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                        {user?.email || 'Not configured'}
                      </div>
                    </div>

                    <div className="card" style={{ padding: '1rem' }}>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                        Department / Branch
                      </div>
                      <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                        {user?.dept_name || 'Institution Wide'}
                      </div>
                    </div>

                    {user?.role === 'STUDENT' && (
                      <>
                        <div className="card" style={{ padding: '1rem' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                            Academic Batch & Year
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                            {user.student?.batch?.name || 'Batch 2022-2026'} • Year {user.student?.year || 2}
                          </div>
                        </div>

                        <div className="card" style={{ padding: '1rem' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                            Residential Type
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                            {user.student?.residentialType === 'HOSTELLER' ? 'Hosteller' : 'Day Scholar'}
                          </div>
                        </div>
                      </>
                    )}

                    {(user?.role === 'FACULTY' || user?.role === 'HOD') && (
                      <>
                        <div className="card" style={{ padding: '1rem' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                            Designation
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                            {user.faculty?.designation || (user.role === 'HOD' ? 'Professor & HOD' : 'Assistant Professor')}
                          </div>
                        </div>

                        <div className="card" style={{ padding: '1rem' }}>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                            Cabin Location
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginTop: '2px' }}>
                            {user.faculty?.cabinLocation || 'Faculty Block'}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Institutional Compliance Notice */}
                <div
                  style={{
                    backgroundColor: 'var(--color-navy-50)',
                    border: '1px solid var(--color-navy-200)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem 1.15rem',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '0.75rem',
                  }}
                >
                  <Lock size={18} style={{ color: 'var(--heading)', flexShrink: 0, marginTop: '2px' }} />
                  <div style={{ fontSize: '0.82rem', color: 'var(--color-slate-700)', lineHeight: 1.55 }}>
                    <strong>Institutional Record Policy:</strong> Official fields (Role, Department assignment, Academic
                    batch, Register Number / Employee ID) are institution-controlled and cannot be altered via self-service.
                    If you notice a discrepancy in your official academic or employment record, please submit an update
                    request to your Head of Department or the Academic Cell.
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════
                SECTION B: PERSONAL INFORMATION
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'personal' && (
              <div className="profile-tab-card">
                <div className="profile-card-header">
                  <h2 className="profile-card-title">Personal Information</h2>
                  <p className="profile-card-desc">
                    Update your personal and contact details. Institution-controlled fields are locked according to your role permissions.
                  </p>
                </div>

                {profileSuccessMsg && (
                  <div
                    style={{
                      background: 'rgba(16, 185, 129, 0.1)',
                      border: '1px solid var(--tone-success-border)',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.75rem 1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--tone-success-fg)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{profileSuccessMsg}</span>
                  </div>
                )}

                {profileErrorMsg && (
                  <div
                    style={{
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid #EF4444',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.75rem 1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--tone-danger-fg)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={16} />
                    <span>{profileErrorMsg}</span>
                  </div>
                )}

                <form onSubmit={handlePersonalSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  {/* Basic Personal Fields */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '1rem' }}>
                    {/* Full Name */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Full Name <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
                      </label>
                      <input
                        type="text"
                        required={user?.role !== 'STUDENT'}
                        readOnly={user?.role === 'STUDENT'}
                        disabled={user?.role === 'STUDENT'}
                        value={formData.fullName}
                        onChange={(e) => {
                          if (user?.role !== 'STUDENT') {
                            setFormData({ ...formData, fullName: e.target.value });
                          }
                        }}
                        style={{
                          width: '100%',
                          padding: '0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                          ...(user?.role === 'STUDENT'
                            ? { background: 'var(--surface-sunken, rgba(0,0,0,0.04))', cursor: 'not-allowed', opacity: 0.85 }
                            : {}),
                        }}
                      />
                      {user?.role === 'STUDENT' && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                          Institutional identity fields require an Admin-approved Identity Edit Request.
                        </div>
                      )}
                    </div>

                    {/* Email */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Email Address <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
                      </label>
                      <input
                        type="email"
                        required
                        value={formData.email}
                        onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                        }}
                      />
                    </div>

                    {/* Phone / Mobile */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                        Contact / Mobile Number
                      </label>
                      <input
                        type="tel"
                        placeholder="e.g. 9876543210"
                        value={formData.phoneNumber}
                        onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                        style={{
                          width: '100%',
                          padding: '0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                        }}
                      />
                    </div>

                    {/* Institutional Identifier (READ-ONLY) */}
                    <div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                        <Lock size={12} /> Institutional ID (Read-only)
                      </label>
                      <input
                        type="text"
                        disabled
                        value={institutionalId}
                        style={{
                          width: '100%',
                          padding: '0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                          backgroundColor: 'var(--color-slate-100)',
                          color: 'var(--text-muted)',
                          cursor: 'not-allowed',
                        }}
                      />
                    </div>
                  </div>

                  {/* Student Specific Fields */}
                  {user?.role === 'STUDENT' && (
                    <>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '1rem' }}>
                        {/* Date of Birth */}
                        <div>
                          <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Date of Birth
                          </label>
                          <input
                            type="date"
                            value={formData.dob}
                            onChange={(e) => setFormData({ ...formData, dob: e.target.value })}
                            style={{
                              width: '100%',
                              padding: '0.65rem 0.85rem',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border-color)',
                              fontSize: '0.9rem',
                            }}
                          />
                        </div>

                        {/* Blood Group */}
                        <div>
                          <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Blood Group
                          </label>
                          <select
                            value={formData.bloodGroup}
                            onChange={(e) => setFormData({ ...formData, bloodGroup: e.target.value })}
                            style={{
                              width: '100%',
                              padding: '0.65rem 0.85rem',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border-color)',
                              fontSize: '0.9rem',
                            }}
                          >
                            {BLOOD_GROUPS.map((bg) => (
                              <option key={bg} value={bg}>
                                {bg}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Residential Type */}
                        <div>
                          <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                            Residential Type
                          </label>
                          <select
                            value={formData.residentialType}
                            onChange={(e) => setFormData({ ...formData, residentialType: e.target.value as any })}
                            style={{
                              width: '100%',
                              padding: '0.65rem 0.85rem',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border-color)',
                              fontSize: '0.9rem',
                            }}
                          >
                            <option value="DAY_SCHOLAR">Day Scholar</option>
                            <option value="HOSTELLER">Hosteller</option>
                          </select>
                        </div>

                        {/* Department (Read-only) */}
                        <div>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                            <Lock size={12} /> Department (Read-only)
                          </label>
                          <input
                            type="text"
                            disabled
                            value={user.dept_name || 'Assigned Department'}
                            style={{
                              width: '100%',
                              padding: '0.65rem 0.85rem',
                              borderRadius: 'var(--radius-md)',
                              border: '1px solid var(--border-color)',
                              fontSize: '0.9rem',
                              backgroundColor: 'var(--color-slate-100)',
                              color: 'var(--text-muted)',
                              cursor: 'not-allowed',
                            }}
                          />
                        </div>
                      </div>

                      {/* Parent / Guardian Information */}
                      <div style={{ marginTop: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                        <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.75rem' }}>
                          Parent / Guardian Information
                        </h3>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '1rem' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                              Father's Name
                            </label>
                            <input
                              type="text"
                              value={formData.fatherName}
                              onChange={(e) => setFormData({ ...formData, fatherName: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', fontSize: '0.9rem' }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                              Father's Contact
                            </label>
                            <input
                              type="tel"
                              value={formData.fatherContact}
                              onChange={(e) => setFormData({ ...formData, fatherContact: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', fontSize: '0.9rem' }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                              Mother's Name
                            </label>
                            <input
                              type="text"
                              value={formData.motherName}
                              onChange={(e) => setFormData({ ...formData, motherName: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', fontSize: '0.9rem' }}
                            />
                          </div>

                          <div>
                            <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                              Mother's Contact
                            </label>
                            <input
                              type="tel"
                              value={formData.motherContact}
                              onChange={(e) => setFormData({ ...formData, motherContact: e.target.value })}
                              style={{ width: '100%', padding: '0.65rem 0.85rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)', fontSize: '0.9rem' }}
                            />
                          </div>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Faculty Specific Fields */}
                  {(user?.role === 'FACULTY' || user?.role === 'HOD') && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                          Cabin / Office Location
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. IT Block, Room 204"
                          value={formData.cabinLocation}
                          onChange={(e) => setFormData({ ...formData, cabinLocation: e.target.value })}
                          style={{
                            width: '100%',
                            padding: '0.65rem 0.85rem',
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid var(--border-color)',
                            fontSize: '0.9rem',
                          }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                          <Lock size={12} /> Designation (Read-only)
                        </label>
                        <input
                          type="text"
                          disabled
                          value={user.faculty?.designation || (user.role === 'HOD' ? 'Professor & HOD' : 'Assistant Professor')}
                          style={{
                            width: '100%',
                            padding: '0.65rem 0.85rem',
                            borderRadius: 'var(--radius-md)',
                            border: '1px solid var(--border-color)',
                            fontSize: '0.9rem',
                            backgroundColor: 'var(--color-slate-100)',
                            color: 'var(--text-muted)',
                            cursor: 'not-allowed',
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Address */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                      Residential / Permanent Address
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Enter address details..."
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      style={{
                        width: '100%',
                        padding: '0.65rem 0.85rem',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.9rem',
                        resize: 'vertical',
                      }}
                    />
                  </div>

                  {/* Form Actions */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '0.5rem' }}>
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      className="btn btn-primary"
                      style={{
                        background: 'linear-gradient(135deg, #0B2545 0%, #134074 100%)',
                        color: '#ffffff',
                        padding: '0.65rem 1.4rem',
                        borderRadius: 'var(--radius-md)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 700,
                        cursor: isSavingProfile ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Save size={16} />
                      {isSavingProfile ? 'Saving Changes…' : 'Save Changes'}
                    </button>

                    <button
                      type="button"
                      onClick={handleResetPersonal}
                      className="btn btn-secondary"
                      style={{
                        padding: '0.65rem 1.1rem',
                        borderRadius: 'var(--radius-md)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer',
                      }}
                    >
                      <RotateCcw size={16} />
                      Cancel
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════
                SECTION C: ACCOUNT SECURITY
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'security' && (
              <div className="profile-tab-card">
                <div className="profile-card-header">
                  <h2 className="profile-card-title">Account Security</h2>
                  <p className="profile-card-desc">
                    Manage your password and security credentials. Strong passwords help protect institutional student records.
                  </p>
                </div>

                {passwordSuccessMsg && (
                  <div
                    style={{
                      background: 'rgba(16, 185, 129, 0.1)',
                      border: '1px solid var(--tone-success-border)',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.75rem 1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--tone-success-fg)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{passwordSuccessMsg}</span>
                  </div>
                )}

                {passwordErrorMsg && (
                  <div
                    style={{
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid #EF4444',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.75rem 1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--tone-danger-fg)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <AlertCircle size={16} />
                    <span>{passwordErrorMsg}</span>
                  </div>
                )}

                <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '540px' }}>
                  {/* Current Password */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                      Current Password <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showCurrentPassword ? 'text' : 'password'}
                        required
                        value={passwordData.currentPassword}
                        onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                        placeholder="Enter your current password"
                        style={{
                          width: '100%',
                          padding: '0.65rem 2.5rem 0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowCurrentPassword((v) => !v)}
                        style={{
                          position: 'absolute',
                          right: '10px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-tertiary)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                      >
                        {showCurrentPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  {/* New Password */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                      New Password <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        value={passwordData.newPassword}
                        onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                        placeholder="Choose a strong new password"
                        style={{
                          width: '100%',
                          padding: '0.65rem 2.5rem 0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        style={{
                          position: 'absolute',
                          right: '10px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-tertiary)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      >
                        {showNewPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  {/* Confirm New Password */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                      Confirm New Password <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
                    </label>
                    <div style={{ position: 'relative' }}>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        value={passwordData.confirmPassword}
                        onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                        placeholder="Re-enter your new password"
                        style={{
                          width: '100%',
                          padding: '0.65rem 2.5rem 0.65rem 0.85rem',
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-color)',
                          fontSize: '0.9rem',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        style={{
                          position: 'absolute',
                          right: '10px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-tertiary)',
                          cursor: 'pointer',
                          padding: 0,
                        }}
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>
                  </div>

                  {/* Real-time Password Requirements Checklist */}
                  <div
                    style={{
                      background: 'var(--surface-hover)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.9rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.4rem',
                    }}
                  >
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '2px' }}>
                      Password Requirements:
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.minLength ? 'valid' : 'invalid'}`}>
                      {pwdRules.minLength ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>At least 8 characters long</span>
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.hasUpper ? 'valid' : 'invalid'}`}>
                      {pwdRules.hasUpper ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>At least one uppercase letter (A–Z)</span>
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.hasLower ? 'valid' : 'invalid'}`}>
                      {pwdRules.hasLower ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>At least one lowercase letter (a–z)</span>
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.hasNumber ? 'valid' : 'invalid'}`}>
                      {pwdRules.hasNumber ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>At least one numeric digit (0–9)</span>
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.hasSpecial ? 'valid' : 'invalid'}`}>
                      {pwdRules.hasSpecial ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>At least one special symbol (!@#$%^&*...)</span>
                    </div>

                    <div className={`pwd-rule-item ${pwdRules.matchesConfirm ? 'valid' : 'invalid'}`}>
                      {pwdRules.matchesConfirm ? <Check size={14} /> : <span style={{ width: '14px', textAlign: 'center' }}>•</span>}
                      <span>New passwords match</span>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <div>
                    <button
                      type="submit"
                      disabled={isUpdatingPassword || !isPasswordFormValid}
                      className="btn btn-primary"
                      style={{
                        background: isPasswordFormValid
                          ? 'linear-gradient(135deg, #0B2545 0%, #134074 100%)'
                          : 'var(--color-slate-300)',
                        color: '#ffffff',
                        padding: '0.65rem 1.4rem',
                        borderRadius: 'var(--radius-md)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontWeight: 700,
                        cursor: isUpdatingPassword || !isPasswordFormValid ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <KeyRound size={16} />
                      {isUpdatingPassword ? 'Updating Password…' : 'Update Password'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════
                SECTION D: NOTIFICATION PREFERENCES
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'notifications' && (
              <div className="profile-tab-card">
                <div className="profile-card-header">
                  <h2 className="profile-card-title">Notification Preferences</h2>
                  <p className="profile-card-desc">
                    Choose what institutional alerts, reminders, and updates you receive.
                  </p>
                </div>

                {notifSuccessMsg && (
                  <div
                    style={{
                      background: 'rgba(16, 185, 129, 0.1)',
                      border: '1px solid var(--tone-success-border)',
                      borderRadius: 'var(--radius-md)',
                      padding: '0.75rem 1rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      color: 'var(--tone-success-fg)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>{notifSuccessMsg}</span>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {/* Email Notifications */}
                  <div className="pref-toggle-row">
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">Email Notifications</span>
                      <span className="pref-toggle-desc">
                        Receive digest emails, meeting notices, and institutional circulars.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={notifications.email}
                        onChange={() => handleToggleNotif('email')}
                        disabled={isSavingNotifs}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>

                  {/* In-App Notifications */}
                  <div className="pref-toggle-row">
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">In-App Notifications</span>
                      <span className="pref-toggle-desc">
                        Show notification badge count and dropdown popups inside the top header.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={notifications.inApp}
                        onChange={() => handleToggleNotif('inApp')}
                        disabled={isSavingNotifs}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>

                  {/* Counselling & Follow-up Reminders */}
                  <div className="pref-toggle-row">
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">Counselling & Follow-up Reminders</span>
                      <span className="pref-toggle-desc">
                        Get timely alerts for upcoming mentor-mentee meetings, Saturday sessions, and pending follow-ups.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={notifications.counselling}
                        onChange={() => handleToggleNotif('counselling')}
                        disabled={isSavingNotifs}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>

                  {/* Institutional Announcements */}
                  <div className="pref-toggle-row">
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">Institutional Announcements</span>
                      <span className="pref-toggle-desc">
                        Notices from Principal, Head of Department, and administrative office broadcasts.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={notifications.announcements}
                        onChange={() => handleToggleNotif('announcements')}
                        disabled={isSavingNotifs}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>

                  {/* Achievement & Certificate Updates */}
                  <div className="pref-toggle-row">
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">Achievement & Certificate Updates</span>
                      <span className="pref-toggle-desc">
                        Alerts when uploaded certificates, competition results, and points are verified.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={notifications.achievements}
                        onChange={() => handleToggleNotif('achievements')}
                        disabled={isSavingNotifs}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════
                SECTION E: APPEARANCE
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'appearance' && (
              <div className="profile-tab-card">
                <div className="profile-card-header">
                  <h2 className="profile-card-title">Appearance & Theme</h2>
                  <p className="profile-card-desc">
                    Customize the interface theme, information density, and motion effects for comfortable daily use.
                  </p>
                </div>

                {/* 1. Theme Selection */}
                <div>
                  <h3 style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.65rem' }}>
                    Interface Theme
                  </h3>

                  <div className="theme-selector-grid">
                    {([
                      {
                        id: 'light',
                        name: 'Light',
                        desc: 'White and soft blue-gray surfaces with deep navy brand accents',
                        icon: <Sun size={16} style={{ color: '#D97706' }} />,
                        bg: '#F8FAFC',
                        headerBg: '#0B2545',
                        accent: '#C59B27',
                        card1: '#FFFFFF',
                        card2: '#FFFFFF',
                        borderColor: '#E2E8F0',
                      },
                      {
                        id: 'dark',
                        name: 'Dark',
                        desc: 'Deep navy and charcoal backgrounds with light primary text',
                        icon: <Moon size={16} style={{ color: '#93C5FD' }} />,
                        bg: '#0F172A',
                        headerBg: '#0B192E',
                        accent: '#3B82F6',
                        card1: '#1E293B',
                        card2: '#1E293B',
                        borderColor: '#334155',
                      },
                      {
                        id: 'system',
                        name: 'System',
                        desc: 'Follows your operating system daylight / night preference',
                        icon: <Monitor size={16} style={{ color: '#64748B' }} />,
                        bg: 'linear-gradient(to right, #F8FAFC 50%, #0F172A 50%)',
                        headerBg: '#0B2545',
                        accent: '#2563EB',
                        card1: '#FFFFFF',
                        card2: '#1E293B',
                        borderColor: '#CBD5E1',
                      },
                      {
                        id: 'midnight',
                        name: 'Midnight Blue',
                        desc: 'Deep blue-black surfaces with cool electric blue accents',
                        icon: <Compass size={16} style={{ color: '#38BDF8' }} />,
                        bg: '#040914',
                        headerBg: '#06101E',
                        accent: '#38BDF8',
                        card1: '#0A1628',
                        card2: '#0A1628',
                        borderColor: '#192E52',
                      },
                      {
                        id: 'emerald',
                        name: 'Emerald',
                        desc: 'Dark emerald forest surfaces with soft green accents',
                        icon: <Leaf size={16} style={{ color: '#34D399' }} />,
                        bg: '#03140E',
                        headerBg: '#051A13',
                        accent: '#10B981',
                        card1: '#09231A',
                        card2: '#09231A',
                        borderColor: '#184736',
                      },
                      {
                        id: 'purple',
                        name: 'Royal Purple',
                        desc: 'Deep indigo surfaces with vibrant regal purple accents',
                        icon: <Crown size={16} style={{ color: '#A78BFA' }} />,
                        bg: '#0B0817',
                        headerBg: '#100C22',
                        accent: '#8B5CF6',
                        card1: '#15102A',
                        card2: '#15102A',
                        borderColor: '#2E2254',
                      },
                      {
                        id: 'neutral',
                        name: 'Warm Neutral',
                        desc: 'Comfortable warm charcoal and soft bronze-gold tones',
                        icon: <Palette size={16} style={{ color: '#D4AF37' }} />,
                        bg: '#161413',
                        headerBg: '#1B1817',
                        accent: '#D4AF37',
                        card1: '#211E1C',
                        card2: '#211E1C',
                        borderColor: '#3A3530',
                      },
                    ] as const).map((opt) => {
                      const isSelected = theme === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={`theme-card-option ${isSelected ? 'active' : ''}`}
                          onClick={() => setTheme(opt.id as any)}
                          role="button"
                          tabIndex={0}
                          aria-label={`Select ${opt.name} theme`}
                          aria-pressed={isSelected}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setTheme(opt.id as any);
                            }
                          }}
                          style={{ cursor: 'pointer', textAlign: 'left', alignItems: 'stretch' }}
                        >
                          <div className="theme-preview-box" style={{ background: opt.bg, position: 'relative' }}>
                            <div style={{ height: '14px', background: opt.headerBg, width: '100%', borderBottom: `2px solid ${opt.accent}` }} />
                            <div style={{ padding: '6px', display: 'flex', gap: '4px', flex: 1, alignItems: 'center' }}>
                              <div style={{ width: '22px', height: '18px', background: opt.card1, borderRadius: '2px', border: `1px solid ${opt.borderColor}` }} />
                              <div style={{ flex: 1, height: '18px', background: opt.card2, borderRadius: '2px', border: `1px solid ${opt.borderColor}` }} />
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              {opt.icon}
                              <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>{opt.name}</span>
                            </div>
                            {isSelected && (
                              <span
                                style={{
                                  background: 'var(--primary, #2563EB)',
                                  color: '#ffffff',
                                  borderRadius: '50%',
                                  width: '18px',
                                  height: '18px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                <Check size={11} />
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)', lineHeight: 1.35 }}>
                            {opt.desc}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Display Density */}
                <div style={{ marginTop: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
                  <h3 style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.65rem' }}>
                    Display Density
                  </h3>
                  <div style={{ display: 'inline-flex', background: 'var(--color-slate-100)', padding: '3px', borderRadius: 'var(--radius-md)' }}>
                    <button
                      type="button"
                      onClick={() => setDensity('comfortable')}
                      style={{
                        padding: '0.45rem 1rem',
                        borderRadius: 'var(--radius-sm)',
                        border: 'none',
                        background: density === 'comfortable' ? 'var(--surface)' : 'transparent',
                        color: density === 'comfortable' ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        boxShadow: density === 'comfortable' ? 'var(--shadow-xs)' : 'none',
                      }}
                    >
                      Comfortable
                    </button>
                    <button
                      type="button"
                      onClick={() => setDensity('compact')}
                      style={{
                        padding: '0.45rem 1rem',
                        borderRadius: 'var(--radius-sm)',
                        border: 'none',
                        background: density === 'compact' ? 'var(--surface)' : 'transparent',
                        color: density === 'compact' ? 'var(--text-primary)' : 'var(--text-tertiary)',
                        fontWeight: 600,
                        fontSize: '0.85rem',
                        cursor: 'pointer',
                        boxShadow: density === 'compact' ? 'var(--shadow-xs)' : 'none',
                      }}
                    >
                      Compact
                    </button>
                  </div>
                </div>

                {/* 3. Reduced Animations Toggle */}
                <div style={{ marginTop: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
                  <div className="pref-toggle-row" style={{ padding: 0 }}>
                    <div className="pref-toggle-label">
                      <span className="pref-toggle-title">Reduce Interface Animations</span>
                      <span className="pref-toggle-desc">
                        Minimizes transition, zoom, and motion effects for reduced motion accessibility.
                      </span>
                    </div>
                    <label className="ios-switch">
                      <input
                        type="checkbox"
                        checked={reduceAnimations}
                        onChange={(e) => setReduceAnimations(e.target.checked)}
                      />
                      <span className="ios-switch-slider" />
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ══════════════════════════════════════════════════════
                SECTION F: ACTIVE SESSIONS
                ══════════════════════════════════════════════════════ */}
            {currentTab === 'sessions' && (
              <div className="profile-tab-card">
                <div className="profile-card-header">
                  <h2 className="profile-card-title">Active Sessions</h2>
                  <p className="profile-card-desc">
                    View devices currently authorized to access your digital mentoring institutional account.
                  </p>
                </div>

                {/* Current Active Session Card */}
                <div
                  style={{
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '1.25rem',
                    background: 'var(--surface-hover)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--color-navy-100)',
                        color: 'var(--heading)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {clientDevice.type === 'Mobile' ? <Smartphone size={22} /> : <Laptop size={22} />}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>
                          {clientDevice.browser} on {clientDevice.os}
                        </span>
                        <span
                          style={{
                            background: 'rgba(16, 185, 129, 0.15)',
                            color: 'var(--tone-success-fg)',
                            border: '1px solid rgba(16, 185, 129, 0.4)',
                            borderRadius: '9999px',
                            padding: '1px 8px',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                          }}
                        >
                          Current Active Session
                        </span>
                      </div>

                      <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                        Institutional Portal • Active now
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', textAlign: 'right' }}>
                    <div>
                      Last logged in:{' '}
                      {user?.lastLoginAt
                        ? new Date(user.lastLoginAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
                        : 'Current session'}
                    </div>
                  </div>
                </div>

                {/* Session Security Callout */}
                <div
                  style={{
                    backgroundColor: 'var(--color-slate-50)',
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    padding: '1rem',
                    fontSize: '0.83rem',
                    color: 'var(--text-tertiary)',
                    lineHeight: 1.5,
                  }}
                >
                  <strong>Session Security:</strong> Institutional sessions expire automatically after 30 days of inactivity.
                  When you sign out, your security token is invalidated and you will be prompted for your password upon your next visit.
                </div>

                {/* Logout Button */}
                <div style={{ display: 'flex', justifyContent: 'flex-start', marginTop: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={logout}
                    className="btn btn-secondary"
                    style={{
                      color: 'var(--color-danger-600)',
                      borderColor: 'rgba(239, 68, 68, 0.3)',
                      padding: '0.65rem 1.25rem',
                      borderRadius: 'var(--radius-md)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <LogOut size={16} />
                    Sign Out From Portal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};

export default ProfileSettingsPage;
