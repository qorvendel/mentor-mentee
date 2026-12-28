import React, { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { formatNotificationTime } from '../../utils/notificationTime';
import { safeHref } from '../../utils/safeUrl';
import { usePwa } from '../../context/PwaContext';
import {
  Bell,
  LogOut,
  CheckCheck,
  Menu,
  X,
  Download,
  CheckCircle2,
  ChevronDown,
  User as UserIcon,
  Settings,
  KeyRound,
  BellRing,
  Palette,
} from 'lucide-react';
import { getInitials, getAvatarColor } from '../../utils/avatar';
import { createClickStreakTracker } from '../../utils/clickStreak';
import { api } from '../../api/client';

export interface NavbarProps {
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  /** Human label of the section currently open, shown as topbar context. */
  pageLabel?: string;
  /** Opens the caller role's full Notification Centre tab. */
  onOpenNotifications?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  onToggleSidebar,
  isSidebarOpen,
  pageLabel,
  onOpenNotifications,
}) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { notifications, unreadCount, markAsRead } = useNotifications();
  const { isInstalled, promptInstall } = usePwa();
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [collegeConfig, setCollegeConfig] = useState<any>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const triggerBtnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Hidden shortcut: four consecutive Profile-icon clicks within two seconds
  // open the existing /about page. One shared Navbar serves every role, so the
  // gesture is deliberately role-agnostic.
  const aboutGestureRef = useRef(createClickStreakTracker());

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setShowNotifications(false);
      if (profileRef.current && !profileRef.current.contains(target)) setShowProfile(false);
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowNotifications(false);
        if (showProfile) {
          setShowProfile(false);
          triggerBtnRef.current?.focus();
        }
      }
    };
    if (showNotifications || showProfile) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [showNotifications, showProfile]);

  // A partial gesture is only valid while the user keeps clicking the Profile
  // icon. Any pointer interaction elsewhere (including a tap on a menu item,
  // which is outside the trigger button) or any keyboard interaction starts
  // the count over. Capture phase + `pointerdown` covers mouse, pen and touch,
  // and stays independent of the menu's own outside-click handling.
  useEffect(() => {
    const resetOnUnrelatedInteraction = (event: PointerEvent | KeyboardEvent) => {
      const target = event.target as Node | null;
      if (target && triggerBtnRef.current?.contains(target)) return;
      aboutGestureRef.current.reset();
    };

    document.addEventListener('pointerdown', resetOnUnrelatedInteraction, true);
    document.addEventListener('keydown', resetOnUnrelatedInteraction, true);
    return () => {
      document.removeEventListener('pointerdown', resetOnUnrelatedInteraction, true);
      document.removeEventListener('keydown', resetOnUnrelatedInteraction, true);
    };
  }, []);

  // Fetch college branding configuration (public endpoint).
  useEffect(() => {
    let mounted = true;
    const fetchCollegeConfig = async () => {
      try {
        const res = await api.college.config();
        if (mounted && res.success && res.data) {
          setCollegeConfig(res.data);
        }
      } catch {
        // College config load is non-fatal; fall back to hardcoded KSRCE branding.
      }
    };
    void fetchCollegeConfig();

    const handleConfigUpdated = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (mounted && detail) {
        setCollegeConfig(detail);
      }
    };
    window.addEventListener('ksrce:college-config-updated', handleConfigUpdated);

    return () => {
      mounted = false;
      window.removeEventListener('ksrce:college-config-updated', handleConfigUpdated);
    };
  }, []);

  // Route changes (including the shortcut itself) must not leave a partial
  // streak behind if the Navbar instance happens to be reused.
  useEffect(() => {
    aboutGestureRef.current.reset();
  }, [location.pathname]);

  // Focus first item when profile menu opens
  useEffect(() => {
    if (showProfile && menuRef.current) {
      const firstItem = menuRef.current.querySelector<HTMLElement>('[role="menuitem"]');
      firstItem?.focus();
    }
  }, [showProfile]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!menuRef.current) return;
    const items = Array.from(menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    if (!items.length) return;

    const currentIndex = items.indexOf(document.activeElement as HTMLElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (currentIndex + 1) % items.length;
      items[nextIndex]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (currentIndex - 1 + items.length) % items.length;
      items[prevIndex]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === 'Tab') {
      setShowProfile(false);
    }
  };

  const getRoleLabel = (role?: string) => {
    switch (role) {
      case 'ADMIN': return 'Administrator';
      case 'PRINCIPAL': return 'Principal';
      case 'DIRECTOR': return 'Director';
      case 'HOD': return 'Head of Department';
      case 'FACULTY': return 'Faculty Mentor';
      case 'STUDENT': return 'Student';
      case 'PLATFORM_DEVELOPER': return 'Platform Developer';
      default: return role || 'User';
    }
  };

  // Display the authenticated account's own identity. Multiple Principal
  // accounts must remain distinguishable in the header and audit trail.
  const displayName =
    user?.role === 'ADMIN' && !user.fullName
      ? 'System admin'
      : user?.fullName || getRoleLabel(user?.role);

  const initials = getInitials(displayName);
  const avatarStyle = getAvatarColor(user?.role, displayName);

  // Resolved college branding: dynamic config with KSRCE fallback.
  const collegeName = collegeConfig?.collegeName || 'K.S.R. College of Engineering (Autonomous)';
  const collegeShortName = collegeConfig?.collegeShortName || 'KSRCE';
  const collegeLogo = collegeConfig?.logoUrl || '/ksrce-logo.png';
  const collegeWebsite = collegeConfig?.collegeWebsite;
  const rawSystemTitle = collegeConfig?.browserTitle || 'Digital Mentor–Mentee Management System';
  // Avoid repeating the short name immediately beneath the full college name.
  const systemTitle =
    rawSystemTitle.toLowerCase().startsWith(`${collegeShortName.toLowerCase()} `) &&
    rawSystemTitle.length > collegeShortName.length + 1
      ? rawSystemTitle.slice(collegeShortName.length + 1)
      : rawSystemTitle;

  const navigateToTab = (tab: string) => {
    setShowProfile(false);
    navigate(`/profile-settings?tab=${tab}`);
  };

  const handleProfileClick = () => {
    // Preserve the ordinary account-menu toggle on every single click.
    setShowProfile((v) => !v);

    // Already there: consume the clicks instead of firing a redundant
    // navigation (also stops a rapid extra gesture from re-triggering).
    if (location.pathname === '/about') {
      aboutGestureRef.current.reset();
      return;
    }

    if (aboutGestureRef.current.click()) {
      setShowProfile(false);
      navigate('/about');
    }
  };

  return (
    <header className="ksrce-header">
      <div className="ksrce-header-leading">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="btn-hamburger"
            aria-label={isSidebarOpen ? 'Close navigation drawer' : 'Open navigation drawer'}
            aria-expanded={isSidebarOpen}
            aria-controls="primary-sidebar"
            style={{
              background: 'rgba(255, 255, 255, 0.12)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              borderRadius: 'var(--radius-md)',
              padding: '0.45rem',
              color: '#ffffff',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              minHeight: 'var(--touch-target)',
              minWidth: 'var(--touch-target)',
            }}
          >
            {isSidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        )}

        <div className="ksrce-brand">
          <a
            href={safeHref(collegeWebsite)}
            target={safeHref(collegeWebsite) ? '_blank' : undefined}
            rel={safeHref(collegeWebsite) ? 'noopener noreferrer' : undefined}
            style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.75rem' }}
          >
            <img
              src={collegeLogo}
              alt={`${collegeShortName} official logo`}
              className="ksrce-logo-img"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith('/ksrce-logo.png')) {
                  e.currentTarget.src = '/ksrce-logo.png';
                }
              }}
            />
            <div className="ksrce-brand-text">
              <h1>{collegeName}</h1>
              <p>{systemTitle}</p>
            </div>
          </a>
        </div>
      </div>

      {pageLabel && (
        <div className="topbar-context">
          <span className="topbar-context-label">{pageLabel}</span>
          <span className="topbar-context-role">{getRoleLabel(user?.role)}</span>
        </div>
      )}

      <div className="ksrce-header-actions">
        {/* PWA Download / Install App */}
        {!isInstalled ? (
          <button
            type="button"
            onClick={promptInstall}
            className="btn-download-app"
            aria-label="Download & Install KSRCE Web App"
            style={{
              background: 'var(--gold-500)',
              /* Gold is a fixed brand surface: its ink must stay deep navy in
                 every palette, including the dark ones. */
              color: 'var(--color-navy-900)',
              border: '1px solid var(--gold-600)',
              borderRadius: 'var(--radius-md)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.4rem',
              fontWeight: 700,
              fontSize: 'var(--text-sm)',
              cursor: 'pointer',
              transition: 'all var(--motion-fast) var(--ease-standard)',
            }}
            title="Download & Install KSRCE Web App"
          >
            <Download size={15} />
            <span className="download-app-text">Download App</span>
          </button>
        ) : (
          <span
            className="badge-app-installed"
            style={{
              backgroundColor: 'var(--tone-success-bg)',
              color: 'var(--tone-success-fg)',
              border: '1px solid var(--tone-success-border)',
              borderRadius: 'var(--radius-md)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: 'var(--text-sm)',
              fontWeight: 700,
            }}
            title="KSRCE Mentoring App is installed"
          >
            <CheckCircle2 size={14} />
            <span className="download-app-text">App Installed</span>
          </span>
        )}

        {/* Notifications */}
        <div ref={notifRef} className="topbar-action-wrap">
          <button
            type="button"
            className="topbar-icon-btn"
            onClick={() => setShowNotifications((v) => !v)}
            aria-label={`Institutional notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ', none unread'}`}
            aria-expanded={showNotifications}
            aria-haspopup="dialog"
            title="Institutional Notifications"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span className="topbar-unread" aria-hidden="true">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {showNotifications && (
            <div
              className="notification-dropdown"
              role="dialog"
              aria-label="Institutional notifications"
              style={{
                backgroundColor: 'var(--surface)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: 'var(--shadow-xl)',
                border: '1px solid var(--slate-200)',
                color: 'var(--slate-800)',
                overflow: 'hidden',
              }}
            >
              <div className="notif-head">
                <span className="notif-title">Notifications ({unreadCount} unread)</span>
                {unreadCount > 0 && (
                  <button type="button" className="notif-mark-all" onClick={() => markAsRead('all')}>
                    <CheckCheck size={14} /> Mark all read
                  </button>
                )}
              </div>

              <div style={{ maxHeight: '320px', overflowY: 'auto' }}>
                {notifications.length === 0 ? (
                  <div className="notif-empty">You are all caught up — no notifications right now.</div>
                ) : (
                  notifications.map((n) => (
                    <button
                      type="button"
                      key={n.id}
                      onClick={() => markAsRead(n.id)}
                      className={`notif-item ${n.is_read ? '' : 'unread'}`}
                    >
                      <div className="notif-item-title">
                        {n.title}
                        {!n.is_read && <span className="sr-only"> (unread)</span>}
                      </div>
                      <div className="notif-item-msg">{n.message}</div>
                      <div className="notif-item-time">
                        {n.type ? `${n.type.split('_').join(' ').toLowerCase()} · ` : ''}
                        {formatNotificationTime(n.created_at)}
                      </div>
                    </button>
                  ))
                )}
              </div>
              {onOpenNotifications && (
                <div className="notif-footer">
                  <button
                    type="button"
                    className="notif-view-all"
                    onClick={() => {
                      setShowNotifications(false);
                      onOpenNotifications();
                    }}
                  >
                    Open Notification Centre
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* User chip + profile menu (accessible across all viewports) */}
        <div ref={profileRef} className="topbar-action-wrap">
          <button
            ref={triggerBtnRef}
            type="button"
            className="topbar-user"
            onClick={handleProfileClick}
            aria-expanded={showProfile}
            aria-haspopup="menu"
            aria-label="Open account menu"
            title="Account menu"
          >
            <span
              className="topbar-user-avatar"
              aria-hidden="true"
              style={{
                background: avatarStyle.background,
                color: avatarStyle.color,
                border: `1px solid ${avatarStyle.border}`,
                fontWeight: 700,
              }}
            >
              {initials}
            </span>
            <span className="topbar-user-name">{displayName}</span>
            <ChevronDown size={15} className="topbar-user-chevron" aria-hidden="true" />
          </button>

          {showProfile && (
            <div
              ref={menuRef}
              className="profile-menu"
              role="menu"
              aria-label="Account menu"
              onKeyDown={handleMenuKeyDown}
            >
              {/* Profile Card Header */}
              <div
                className="profile-menu-head"
                style={{
                  padding: '1rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.85rem',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
                }}
              >
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '50%',
                    background: avatarStyle.background,
                    color: avatarStyle.color,
                    border: `2px solid ${avatarStyle.border}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 800,
                    fontSize: '1.05rem',
                    flexShrink: 0,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                  }}
                  aria-hidden="true"
                >
                  {initials}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    className="profile-menu-name"
                    title={displayName}
                    style={{ fontSize: '0.95rem', fontWeight: 700 }}
                  >
                    {displayName}
                  </div>
                  {user?.email && (
                    <div
                      style={{
                        fontSize: '0.76rem',
                        color: 'rgba(255, 255, 255, 0.75)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        marginTop: '1px',
                      }}
                      title={user.email}
                    >
                      {user.email}
                    </div>
                  )}
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'rgba(245, 189, 53, 0.2)',
                      color: 'var(--color-gold-300)',
                      border: '1px solid rgba(245, 189, 53, 0.35)',
                      borderRadius: '9999px',
                      padding: '1px 8px',
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      marginTop: '4px',
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {getRoleLabel(user?.role)}
                    {user?.role !== 'ADMIN' && user?.dept_code ? ` • ${user.dept_code}` : ''}
                  </div>
                </div>
              </div>

              {/* Navigation Actions */}
              <div style={{ padding: '0.35rem 0' }}>
                <button
                  type="button"
                  className="profile-menu-item"
                  role="menuitem"
                  onClick={() => navigateToTab('profile')}
                >
                  <UserIcon size={16} style={{ color: 'var(--color-navy-500)' }} />
                  <span>My Profile</span>
                </button>

                <button
                  type="button"
                  className="profile-menu-item"
                  role="menuitem"
                  onClick={() => navigateToTab('personal')}
                >
                  <Settings size={16} style={{ color: 'var(--color-navy-500)' }} />
                  <span>Profile Settings</span>
                </button>

                <button
                  type="button"
                  className="profile-menu-item"
                  role="menuitem"
                  onClick={() => navigateToTab('security')}
                >
                  <KeyRound size={16} style={{ color: 'var(--color-gold-600)' }} />
                  <span>Change Password</span>
                </button>

                <button
                  type="button"
                  className="profile-menu-item"
                  role="menuitem"
                  onClick={() => navigateToTab('notifications')}
                >
                  <BellRing size={16} style={{ color: 'var(--color-navy-500)' }} />
                  <span>Notification Preferences</span>
                </button>

                <button
                  type="button"
                  className="profile-menu-item"
                  role="menuitem"
                  onClick={() => navigateToTab('appearance')}
                >
                  <Palette size={16} style={{ color: 'var(--color-navy-500)' }} />
                  <span>Appearance</span>
                </button>
              </div>

              <div style={{ borderTop: '1px solid var(--border-color)', margin: '0.1rem 0' }} />

              <div style={{ padding: '0.2rem 0' }}>
                <button
                  type="button"
                  className="profile-menu-item profile-menu-item--danger"
                  role="menuitem"
                  onClick={async () => {
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                  style={{ color: 'var(--tone-danger-fg)' }}
                >
                  <LogOut size={16} />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

