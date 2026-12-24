import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  Eye,
  LogOut,
  Menu,
  ShieldCheck,
  UserRound,
  Users,
  X,
} from 'lucide-react';

interface GuestHeaderProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenAccountInfo: () => void;
  onOpenPermissions: () => void;
  onLogout: () => Promise<void>;
}

export const GuestHeader: React.FC<GuestHeaderProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  onOpenAccountInfo,
  onOpenPermissions,
  onLogout,
}) => {
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setNotifOpen(false);
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleLogoutClick = async () => {
    setSigningOut(true);
    setMenuOpen(false);
    await onLogout();
    setSigningOut(false);
  };

  return (
    <header className="gp-topbar">
      <div className="gp-topbar-inner">
        <div className="gp-topbar-left">
          <button
            type="button"
            className="gp-menu-btn"
            onClick={onToggleSidebar}
            aria-label={isSidebarOpen ? 'Close guest navigation menu' : 'Open guest navigation menu'}
            aria-expanded={isSidebarOpen}
          >
            {isSidebarOpen ? <X size={19} /> : <Menu size={19} />}
          </button>

          <button
            type="button"
            className="gp-brand"
            onClick={() => navigate('/guest/dashboard')}
            aria-label="Go to Guest Dashboard"
          >
            <img src="/ksrce-logo.png" alt="K.S.R. College of Engineering logo" className="gp-brand-logo" />
            <span className="gp-brand-text">
              <span className="gp-brand-college">K.S.R. COLLEGE OF ENGINEERING</span>
              <span className="gp-brand-sub">AUTONOMOUS • TIRUCHENGODE</span>
            </span>
          </button>

          <span className="gp-header-sep" aria-hidden="true" />

          <span className="gp-app-title">
            <Users size={17} aria-hidden="true" />
            <span>Digital Mentor–Mentee Management System</span>
          </span>
        </div>

        <div className="gp-topbar-right">
          <span
            className="gp-access-pill"
            title="View-only public exploration session"
            aria-label="Guest Access — read-only session"
            role="status"
          >
            <Eye size={15} aria-hidden="true" />
            <span className="gp-access-pill-text">Guest Access</span>
          </span>

          <div ref={notifRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="gp-icon-btn"
              aria-label="Public announcements"
              aria-expanded={notifOpen}
              onClick={() => {
                setNotifOpen((v) => !v);
                setMenuOpen(false);
              }}
            >
              <Bell size={18} />
            </button>

            {notifOpen && (
              <div className="gp-dropdown" role="dialog" aria-label="Public announcements">
                <div className="gp-dropdown-head">
                  <strong>Public Notices</strong>
                  <span>Read-only guest announcements</span>
                </div>
                <div className="gp-notif-empty">
                  No public announcements are published for Guest Access right now. Internal notifications remain private to signed-in campus users.
                </div>
              </div>
            )}
          </div>

          <div ref={profileRef} className="gp-profile-wrap">
            <button
              type="button"
              className="gp-profile-btn"
              aria-label="Guest user account menu"
              aria-expanded={menuOpen}
              onClick={() => {
                setMenuOpen((v) => !v);
                setNotifOpen(false);
              }}
            >
              <span className="gp-profile-avatar" aria-hidden="true">
                <UserRound size={16} />
              </span>
              <span className="gp-profile-name">Guest User</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>

            {menuOpen && (
              <div className="gp-dropdown" role="menu">
                <div className="gp-dropdown-head">
                  <strong>Guest User</strong>
                  <span>Authenticated Public Explorer</span>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="gp-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAccountInfo();
                  }}
                >
                  <UserRound size={16} />
                  <span>Guest Account Information</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="gp-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenPermissions();
                  }}
                >
                  <ShieldCheck size={16} />
                  <span>Access Permissions</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="gp-dropdown-item gp-dropdown-item--danger"
                  onClick={handleLogoutClick}
                  disabled={signingOut}
                >
                  <LogOut size={16} />
                  <span>{signingOut ? 'Logging Out…' : 'Logout'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
