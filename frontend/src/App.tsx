import React, { Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { useFeatureFlags } from './context/FeatureFlagsContext';
import { LoginPage } from './pages/auth/LoginPage';
import { ChangePasswordPage } from './pages/auth/ChangePasswordPage';
import { LandingPage } from './pages/public/LandingPage';
import { Navbar } from './components/common/Navbar';
import { Sidebar, getNavLabel, hasNavItem, isFiveDomainNavKey } from './components/common/Sidebar';
import { PwaInstallBanner } from './components/common/PwaInstallBanner';
import { DashboardSkeleton } from './components/common/SkeletonLoader';
import { NotFoundPage } from './pages/error/NotFoundPage';
import { AccessDeniedState } from './pages/error/AccessDeniedState';
import { SessionExpiredState } from './pages/error/SessionExpiredState';
import { ServerErrorState } from './pages/error/ServerErrorState';
import { NetworkErrorState } from './pages/error/NetworkErrorState';
import { MaintenancePage } from './pages/maintenance/MaintenancePage';
import { MAINTENANCE_MODE_EVENT } from './api/client';
import { api } from './api/client';
import { getProfileCompletion } from './utils/profileCompletion';

/**
 * Role portals, the profile wizard and the AI assistant are code-split.
 *
 * Each dashboard is a large, self-contained module (the Admin portal alone is
 * thousands of lines with its own tables and charts) and no session ever needs
 * more than one of them. Statically importing all of them put every portal in
 * the initial bundle (~1 MB) even though a Student only ever loads the Student
 * portal. Lazy-loading shrinks the first paint for every role; the chunk for a
 * portal is fetched in parallel while the shell renders its skeleton.
 */
const AdminDashboard = React.lazy(() =>
  import('./pages/admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard }))
);
const PrincipalDashboard = React.lazy(() =>
  import('./pages/principal/PrincipalDashboard').then((m) => ({ default: m.PrincipalDashboard }))
);
const HodDashboard = React.lazy(() =>
  import('./pages/hod/HodDashboard').then((m) => ({ default: m.HodDashboard }))
);
const FacultyDashboard = React.lazy(() =>
  import('./pages/faculty/FacultyDashboard').then((m) => ({ default: m.FacultyDashboard }))
);
const StudentDashboard = React.lazy(() =>
  import('./pages/student/StudentDashboard').then((m) => ({ default: m.StudentDashboard }))
);
const CompleteProfileWizard = React.lazy(() =>
  import('./pages/student/CompleteProfileWizard').then((m) => ({ default: m.CompleteProfileWizard }))
);
const AiAssistant = React.lazy(() =>
  import('./components/ai/AiAssistant').then((m) => ({ default: m.AiAssistant }))
);
const StudentRouteView = React.lazy(() =>
  import('./pages/common/StudentRouteView').then((m) => ({ default: m.StudentRouteView }))
);
const MentorViewWrapper = React.lazy(() =>
  import('./pages/common/MentorViewWrapper').then((m) => ({ default: m.MentorViewWrapper }))
);
const AboutUsPage = React.lazy(() =>
  import('./pages/common/AboutUsPage').then((m) => ({ default: m.AboutUsPage }))
);
const ProfileSettingsPage = React.lazy(() =>
  import('./pages/settings/ProfileSettingsPage').then((m) => ({ default: m.ProfileSettingsPage }))
);
const GuestLayout = React.lazy(() =>
  import('./components/guest/GuestLayout').then((m) => ({ default: m.GuestLayout }))
);
const GuestDashboard = React.lazy(() =>
  import('./pages/guest/GuestDashboard').then((m) => ({ default: m.GuestDashboard }))
);
const DeveloperDashboard = React.lazy(() =>
  import('./pages/platform-developer/DeveloperDashboard').then((m) => ({ default: m.DeveloperDashboard }))
);
const AboutSystemPage = React.lazy(() =>
  import('./pages/guest/AboutSystemPage').then((m) => ({ default: m.AboutSystemPage }))
);
const MentoringProcessPage = React.lazy(() =>
  import('./pages/guest/MentoringProcessPage').then((m) => ({ default: m.MentoringProcessPage }))
);
const KeyFeaturesPage = React.lazy(() =>
  import('./pages/guest/KeyFeaturesPage').then((m) => ({ default: m.KeyFeaturesPage }))
);
const DocumentsGuidesPage = React.lazy(() =>
  import('./pages/guest/DocumentsGuidesPage').then((m) => ({ default: m.DocumentsGuidesPage }))
);
const ContactUsPage = React.lazy(() =>
  import('./pages/guest/ContactUsPage').then((m) => ({ default: m.ContactUsPage }))
);

/** Shared fallback while a code-split portal chunk is being fetched. */
const PortalFallback: React.FC = () => (
  <div className="page-body" aria-busy="true">
    <DashboardSkeleton />
  </div>
);


interface DirectRouteShellProps {
  pageLabel: string;
  children: React.ReactNode;
}

/** Direct detail/profile routes stay outside the dashboard rail, but they still
 *  need the shared institutional header. Their existing page-level back buttons
 *  remain the navigation path home, so no drawer state is introduced here. */
const DirectRouteShell: React.FC<DirectRouteShellProps> = ({ pageLabel, children }) => (
  <>
    <Navbar pageLabel={pageLabel} />
    {children}
  </>
);

export const App: React.FC = () => {
  const { user, isAuthenticated, isLoading, refreshUser } = useAuth();
  const { fiveDomainMentoringEnabled } = useFeatureFlags();
  const navigate = useNavigate();
  const [currentTab, setCurrentTab] = useState<string>('overview');
  const [justCompletedProfile, setJustCompletedProfile] = useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);
  const [maintenanceConfig, setMaintenanceConfig] = useState<{
    enabled: boolean;
    title: string;
    message: string;
    eta: string | null;
    contact: string | null;
    updatedAt: string | null;
  } | null>(null);

  // Keep the Principal on a valid read-only tab: the app-wide default `overview`
  // is not part of the Principal's surface, so normalise it to the college
  // dashboard. `internal-marks` is a valid Principal tab even though it does not
  // use the `mentoring-` prefix. (PrincipalDashboard also guards this, but doing
  // it here keeps the sidebar highlight and topbar label in sync.)
  useEffect(() => {
    if (
      user?.role === 'PRINCIPAL' &&
      !currentTab.startsWith('mentoring-') &&
      currentTab !== 'internal-marks' &&
      currentTab !== 'placement-readiness-control' &&
      currentTab !== 'snh-overview' &&
      currentTab !== 'notifications'
    ) {
      setCurrentTab('mentoring-dashboard');
    }
  }, [user?.role, currentTab]);

  // The ADMIN portal no longer exposes a mentoring menu (nor Early Warning /
  // AI Mentor Copilot), so an admin must never be left sitting on one of those
  // surfaces â€” e.g. a tab carried over from a previous session in the same
  // browser. Any hidden tab the admin's own navigation does not offer falls
  // back to the Admin Dashboard. This is UI-route consistency only: the
  // backend authorisation for those endpoints is unchanged. (Institution
  // Analytics keeps its `mentoring-analytics` key and is left untouched.)
  useEffect(() => {
    if (user?.role !== 'ADMIN' && user?.role !== 'DIRECTOR') return;
    const role = user.role;
    const hiddenMentoringTab =
      currentTab.startsWith('mentoring-') && !hasNavItem(role, currentTab);
    const hiddenAdminTab =
      (currentTab === 'early-warning' || currentTab === 'ai-copilot' ||
        currentTab === 'director-management') &&
      !hasNavItem(role, currentTab);
    if (hiddenMentoringTab || hiddenAdminTab) {
      setCurrentTab('overview');
    }
  }, [user?.role, currentTab]);

  // Keep PLATFORM_DEVELOPER on one of its 8 valid Developer Console tabs so a
  // stale tab carried over from another role in the same browser cannot strand it.
  useEffect(() => {
    if (user?.role !== 'PLATFORM_DEVELOPER') return;
    if (!hasNavItem('PLATFORM_DEVELOPER', currentTab)) {
      setCurrentTab('overview');
    }
  }, [user?.role, currentTab]);

  // 5-Domain Mentoring is hidden for every role while the admin switch is off.
  // A tab left over from an earlier session (or a direct frontend navigation)
  // is normalised here, in addition to the sidebar filter and per-dashboard
  // guards, so no role can land on the hidden surface.
  useEffect(() => {
    if (!fiveDomainMentoringEnabled && isFiveDomainNavKey(currentTab)) {
      setCurrentTab('overview');
    }
  }, [fiveDomainMentoringEnabled, currentTab]);

  // Maintenance mode listener: any business API returning 503 while
  // maintenance is ON routes the user to the Maintenance Page. The Maintenance
  // Page itself never triggers this event, so there is no redirect loop.
  useEffect(() => {
    let mounted = true;
    const onMaintenanceMode = () => {
      if (mounted && window.location.pathname !== '/maintenance') {
        navigate('/maintenance', { replace: true });
      }
    };
    window.addEventListener(MAINTENANCE_MODE_EVENT, onMaintenanceMode);
    return () => {
      mounted = false;
      window.removeEventListener(MAINTENANCE_MODE_EVENT, onMaintenanceMode);
    };
  }, [navigate]);

  // Proactive maintenance check: once the session is known, every
  // non-administrator user is kept off the dashboard while maintenance is ON.
  // Admin always bypasses and keeps full access. This runs once per auth
  // change and never repeats unnecessarily.
  useEffect(() => {
    let mounted = true;
    const checkMaintenance = async () => {
      if (!mounted || !isAuthenticated || !user) return;
      if (user.role === 'ADMIN') return; // Admin always bypasses maintenance.
      try {
        const res = await api.maintenance.getStatus();
        if (
          mounted &&
          res.success &&
          res.data?.enabled &&
          window.location.pathname !== '/maintenance'
        ) {
          setMaintenanceConfig(res.data);
          navigate('/maintenance', { replace: true });
        }
      } catch {
        // If the status endpoint is unreachable, leave the current view alone;
        // the API client's 503 handler surfaces maintenance on the next call.
      }
    };
    void checkMaintenance();
    return () => {
      mounted = false;
    };
  }, [isAuthenticated, user, navigate]);

  const isGuest = user?.role === 'GUEST';

  // Resolve the active role portal here, above every conditional return, so the
  // hook order is identical on every render. Previously this `useMemo` sat after
  // the loading / unauthenticated / password-change / profile-completion gates,
  // which meant it was skipped on the first render (isLoading === true) and then
  // became an extra hook once loading finished â€” React's "Rendered more hooks
  // than during the previous render" error.
  const renderDashboardByRole = React.useMemo(() => {
    switch (user?.role) {
      case 'ADMIN':
      case 'DIRECTOR':
        return <AdminDashboard currentTab={currentTab} onSelectTab={setCurrentTab} />;
      case 'PRINCIPAL':
        return <PrincipalDashboard currentTab={currentTab} onSelectTab={setCurrentTab} />;
      case 'HOD':
        return <HodDashboard currentTab={currentTab} onSelectTab={setCurrentTab} />;
      case 'FACULTY':
        return <FacultyDashboard currentTab={currentTab} onSelectTab={setCurrentTab} />;
      case 'STUDENT':
        return (
          <StudentDashboard
            currentTab={currentTab}
            onSelectTab={setCurrentTab}
            justCompleted={justCompletedProfile}
          />
        );
      case 'GUEST':
        return <GuestDashboard />;
      case 'PLATFORM_DEVELOPER':
        return <DeveloperDashboard currentTab={currentTab} onSelectTab={setCurrentTab} />;
      default:
        return <AccessDeniedState onGoDashboard={() => navigate('/')} />;
    }
  }, [user?.role, currentTab, justCompletedProfile, navigate]);

  if (isLoading) {
    return (
      <div className="app-boot" role="status" aria-live="polite">
        <img
          src="/ksrce-logo.png"
          alt="KSRCE Logo"
          style={{ width: '68px', height: '68px', objectFit: 'contain' }}
        />
        <div className="app-boot-spinner" aria-hidden="true" />
        <div className="app-boot-title">K.S.R. COLLEGE OF ENGINEERING</div>
        <div className="app-boot-sub">Initializing Digital Mentor–Mentee Management System…</div>
      </div>
    );
  }

  // Unauthenticated routes
  if (!isAuthenticated) {
    return (
      <>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/guest/*" element={<Navigate to="/login" replace />} />
          <Route path="/session-expired" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
          <Route path="/401" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
          <Route path="/403" element={<AccessDeniedState onGoDashboard={() => navigate('/login')} />} />
          <Route path="/500" element={<ServerErrorState onRetry={() => window.location.reload()} />} />
          <Route path="/network-error" element={<NetworkErrorState onRetry={() => window.location.reload()} />} />
          <Route path="/maintenance" element={<MaintenancePage onGoDashboard={() => navigate('/login')} />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <PwaInstallBanner />
      </>
    );
  }

  // Mandatory first-login password change (provisioned accounts such as the
  // Principal). While the flag is set the backend refuses every protected route,
  // so this is a hard gate rather than a cosmetic redirect.
  if (user?.mustChangePassword === true) {
    return (
      <>
        <ChangePasswordPage />
        <PwaInstallBanner />
      </>
    );
  }

  // Student First Login Check. Completion is resolved through the one shared
  // helper so this gate, the dashboard card and the directory can never disagree.
  // Auth payloads now carry the same derived contract as the student detail
  // endpoint (snake_case flag + percentage + missing buckets). Reading only the
  // wizard flag wrongly trapped students whose four required buckets were full.
  const isStudent = user?.role === 'STUDENT';
  const isProfileIncomplete =
    isStudent &&
    !getProfileCompletion({
      profileCompleted: user?.profileCompleted,
      profile_completed:
        user?.profile_completed ?? (user?.student?.profileCompleted === true ? 1 : 0),
      profile_completion_percentage: user?.profile_completion_percentage,
      profile_completion_missing: user?.profile_completion_missing,
    }).complete;

  if (isProfileIncomplete && !justCompletedProfile) {
    return (
      <div
        className="app-container platform-app"
        data-role={user?.role || 'UNKNOWN'}
        style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}
      >
        <Navbar />
        <main className="main-content" style={{ padding: '2rem 1.5rem', backgroundColor: 'var(--bg-page)' }}>
          <Suspense fallback={<DashboardSkeleton />}>
            <Routes>
              <Route
                path="/student/complete-profile"
                element={
                  <CompleteProfileWizard
                    onCompleted={async () => {
                      setJustCompletedProfile(true);
                      await refreshUser();
                    }}
                  />
                }
              />
              <Route
                path="*"
                element={
                  <CompleteProfileWizard
                    onCompleted={async () => {
                      setJustCompletedProfile(true);
                      await refreshUser();
                    }}
                  />
                }
              />
            </Routes>
          </Suspense>
        </main>
        <PwaInstallBanner />
      </div>
    );
  }

  if (isGuest) {
    return (
      <>
        <Suspense fallback={<DashboardSkeleton />}>
          <Routes>
            <Route path="/" element={<Navigate to="/guest/dashboard" replace />} />
            <Route path="/login" element={<Navigate to="/guest/dashboard" replace />} />
            <Route path="/guest" element={<GuestLayout />}>
              <Route index element={<Navigate to="/guest/dashboard" replace />} />
              <Route path="dashboard" element={<GuestDashboard />} />
              <Route path="about" element={<AboutSystemPage />} />
              <Route path="mentoring-process" element={<MentoringProcessPage />} />
              <Route path="features" element={<KeyFeaturesPage />} />
              <Route path="documents" element={<DocumentsGuidesPage />} />
              <Route path="contact" element={<ContactUsPage />} />
              <Route path="*" element={<Navigate to="/guest/dashboard" replace />} />
            </Route>
            <Route path="/dashboard" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/admin/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/principal/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/director/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/hod/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/faculty/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/student/*" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/students/:id" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/mentor/:id" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/profile-settings" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/settings" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/session-expired" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
            <Route path="/401" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
            <Route path="/403" element={<AccessDeniedState onGoDashboard={() => navigate('/guest/dashboard')} />} />
            <Route path="/500" element={<ServerErrorState onRetry={() => window.location.reload()} />} />
            <Route path="/network-error" element={<NetworkErrorState onRetry={() => window.location.reload()} />} />
            <Route path="*" element={<Navigate to="/guest/dashboard" replace />} />
          </Routes>
        </Suspense>
        <PwaInstallBanner />
      </>
    );
  }

  const MainDashboardLayout = (
    <div
      className="app-container platform-app"
      data-role={user?.role || 'UNKNOWN'}
      style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}
    >
      {/* First focusable element: keyboard users can jump straight past the
          header + sidebar navigation to the page content. */}
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <Navbar
        onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        isSidebarOpen={isSidebarOpen}
        pageLabel={getNavLabel(user?.role, currentTab)}
        onOpenNotifications={user?.role === 'PLATFORM_DEVELOPER' ? undefined : () => setCurrentTab('notifications')}
      />
      <div style={{ display: 'flex', flex: 1, position: 'relative' }}>
        <Sidebar
          currentTab={currentTab}
          onSelectTab={setCurrentTab}
          isOpen={isSidebarOpen}
          onClose={() => setIsSidebarOpen(false)}
        />
        <main className="main-content" id="main-content" tabIndex={-1}>
          <div className="page-body">
            <Suspense fallback={<DashboardSkeleton />}>
              {renderDashboardByRole}
            </Suspense>
          </div>
        </main>
      </div>
      <PwaInstallBanner />
    </div>
  );

  return (
    <>
      <Routes>
        <Route path="/" element={MainDashboardLayout} />
        <Route path="/dashboard" element={MainDashboardLayout} />
        <Route path="/login" element={<Navigate to="/" replace />} />

      {/* Direct routes for student & mentor detail views */}
      <Route
        path="/students/:id"
        element={
          isGuest ? <AccessDeniedState onGoDashboard={() => navigate('/')} /> : (
            <DirectRouteShell pageLabel="Student Details">
              <Suspense fallback={<DashboardSkeleton />}>
                <StudentRouteView />
              </Suspense>
            </DirectRouteShell>
          )
        }
      />
      <Route
        path="/mentor/:id"
        element={
          isGuest ? <AccessDeniedState onGoDashboard={() => navigate('/')} /> : (
            <DirectRouteShell pageLabel="Faculty Mentor Details">
              <Suspense fallback={<DashboardSkeleton />}>
                <MentorViewWrapper />
              </Suspense>
            </DirectRouteShell>
          )
        }
      />

      {/* Institutional / platform information page. Direct route (mirrors the
          detail views above) so any authenticated role can reach it, without
          adding an entry to one role's sidebar. */}
      <Route
        path="/about"
        element={
          <DirectRouteShell pageLabel="About KSRCE">
            <Suspense fallback={<DashboardSkeleton />}>
              <AboutUsPage />
            </Suspense>
          </DirectRouteShell>
        }
      />

      {/* Profile Settings - accessible to authenticated non-guest roles */}
      <Route
        path="/profile-settings"
        element={
          isGuest ? <AccessDeniedState onGoDashboard={() => navigate('/')} /> : (
            <DirectRouteShell pageLabel="Profile Settings">
              <Suspense fallback={<DashboardSkeleton />}>
                <ProfileSettingsPage />
              </Suspense>
            </DirectRouteShell>
          )
        }
      />
      <Route
        path="/settings"
        element={
          isGuest ? <AccessDeniedState onGoDashboard={() => navigate('/')} /> : (
            <DirectRouteShell pageLabel="Profile Settings">
              <Suspense fallback={<DashboardSkeleton />}>
                <ProfileSettingsPage />
              </Suspense>
            </DirectRouteShell>
          )
        }
      />

      {/* Role-based guards */}
      <Route
        path="/admin/*"
        element={user?.role === 'ADMIN' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/principal/*"
        element={user?.role === 'PRINCIPAL' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/director/*"
        element={user?.role === 'DIRECTOR' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/hod/*"
        element={user?.role === 'HOD' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/faculty/*"
        element={user?.role === 'FACULTY' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/student/*"
        element={user?.role === 'STUDENT' ? MainDashboardLayout : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />
      <Route
        path="/guest/*"
        element={isGuest ? <GuestDashboard /> : <AccessDeniedState onGoDashboard={() => navigate('/')} />}
      />

      {/* Explicit Error Pages (Section 4) */}
      <Route path="/session-expired" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
      <Route path="/401" element={<SessionExpiredState onLoginAgain={() => navigate('/login')} />} />
      <Route path="/access-denied" element={<AccessDeniedState onGoDashboard={() => navigate('/')} />} />
      <Route path="/403" element={<AccessDeniedState onGoDashboard={() => navigate('/')} />} />
      <Route path="/server-error" element={<ServerErrorState onRetry={() => window.location.reload()} />} />
      <Route path="/500" element={<ServerErrorState onRetry={() => window.location.reload()} />} />
      <Route path="/network-error" element={<NetworkErrorState onRetry={() => window.location.reload()} />} />

      {/* Maintenance Page - reachable by every authenticated role. */}
      <Route
        path="/maintenance"
        element={<MaintenancePage onGoDashboard={() => navigate('/')} />}
      />

      {/* Catch-all 404 Route (Requirement 14) */}
        <Route path="*" element={<NotFoundPage onGoDashboard={() => navigate('/')} onGoBack={() => navigate(-1)} />} />
      </Routes>
      {user?.role !== 'GUEST' && (
        <Suspense fallback={null}>
          <AiAssistant />
        </Suspense>
      )}
    </>
  );
};

export default App;

