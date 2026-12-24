import React, { useEffect, useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { GuestHeader } from './GuestHeader';
import { GuestSidebar } from './GuestSidebar';
import { GuestFooter } from './GuestFooter';
import '../../pages/guest/GuestPortal.css';

const DEFAULT_ALLOWED = [
  'Viewing public application information',
  'Exploring system features',
  'Reading the mentoring workflow',
  'Viewing approved documentation',
  'Accessing public institutional information',
];

const DEFAULT_RESTRICTED = [
  'Viewing private student profiles',
  'Viewing personal student information',
  'Viewing private mentor records',
  'Accessing confidential counselling details',
  'Editing or deleting records',
  'Uploading documents',
  'Managing users',
  'Accessing administrative dashboards',
  'Accessing private analytics and reports',
];

export const GuestLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'account' | 'permissions' | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSidebarOpen(false);
        setModalMode(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="gp-shell" data-role="GUEST">
      <GuestHeader
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((v) => !v)}
        onOpenAccountInfo={() => setModalMode('account')}
        onOpenPermissions={() => setModalMode('permissions')}
        onLogout={handleLogout}
      />

      <div className="gp-body">
        <GuestSidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        <div className="gp-workspace">
          <main className="gp-main" id="main-content" tabIndex={-1}>
            <Outlet />
          </main>
          <GuestFooter />
        </div>
      </div>

      {modalMode && (
        <div
          className="gp-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={modalMode === 'account' ? 'Guest Account Information' : 'Guest Access Permissions'}
          onClick={() => setModalMode(null)}
        >
          <div className="gp-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gp-modal-head">
              <h3>
                {modalMode === 'account' ? 'Guest Account Information' : 'Guest Access Permissions'}
              </h3>
              <button
                type="button"
                className="gp-filter-pill"
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                autoFocus
              >
                <X size={16} />
              </button>
            </div>

            <div className="gp-modal-body">
              {modalMode === 'account' ? (
                <>
                  <div className="gp-info-alert">
                    <Info size={18} />
                    <div>
                      <strong>Authenticated Guest Visitor Session</strong>
                      <div>
                        Signed in as <strong>{user?.fullName || 'Guest User'}</strong> (
                        <code>{user?.username || 'guest'}</code>) with role{' '}
                        <strong>GUEST</strong>.
                      </div>
                    </div>
                  </div>
                  <p style={{ margin: 0, color: '#475569' }}>
                    This exploration session allows inspecting public institutional branding,
                    platform modules, the mentoring workflow, and approved public guides without
                    accessing private student, faculty, or administrative records.
                  </p>
                </>
              ) : (
                <>
                  <div className="gp-info-alert">
                    <Info size={18} />
                    <span>
                      All guest restrictions are enforced independently by backend authorization
                      middleware and read-only session policies.
                    </span>
                  </div>
                  <div className="gp-perm-cols">
                    <div className="gp-perm-box gp-perm-box--allow">
                      <h4>
                        <CheckCircle2 size={14} /> Allowed
                      </h4>
                      <ul>
                        {DEFAULT_ALLOWED.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <div className="gp-perm-box gp-perm-box--restrict">
                      <h4>
                        <ShieldAlert size={14} /> Restricted
                      </h4>
                      <ul>
                        {DEFAULT_RESTRICTED.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


