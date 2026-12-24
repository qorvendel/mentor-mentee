import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useFeatureFlags } from '../../context/FeatureFlagsContext';
import { api } from '../../api/client';
import {
  LayoutDashboard,
  Users,
  GraduationCap,
  CalendarCheck2,
  FileText,
  Settings,
  History,
  ShieldAlert,
  ShieldCheck,
  BarChart3,
  Award,
  BookOpen,
  UserCheck,
  UserCog,
  User,
  FileCheck,
  School,
  Download,
  LogOut,
  X,
  Sparkles,
  Bell,
  ClipboardList,
  Briefcase,
  Trophy,
  Activity,
  Upload,
  ChevronsLeft,
  ChevronsRight,
  Building2,
  Building,
  PieChart,
  ListChecks,
  Target,
  Bot,
  Shuffle,
  SlidersHorizontal,
  KeyRound,
  Palette,
  Layers,
  RefreshCcw,
  Monitor,
  type LucideIcon,
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
}

interface NavSection {
  /** Group label rendered above the items. A section without a label renders ungrouped. */
  label?: string;
  items: NavItem[];
}

/**
 * Role-aware navigation. The item keys, labels and icons are unchanged from the
 * previous implementation - only the group labels were reorganised so each role
 * reads as MAIN / MANAGEMENT / ACADEMIC / MENTORING / PERFORMANCE-style sections.
 * Every key below is a real tab handled by the matching dashboard; nothing new is
 * invented, and nothing existing is removed.
 */
const ADMIN_NAV_SECTIONS: NavSection[] = [
    {
      label: 'MAIN',
      items: [{ key: 'overview', label: 'Admin Dashboard', icon: LayoutDashboard }],
    },
    {
      label: 'MANAGEMENT',
      items: [
        { key: 'hod-management', label: 'HOD Management', icon: UserCog },
        { key: 'director-management', label: 'Director Management', icon: ShieldCheck },
        { key: 'faculty', label: 'Faculty / Mentors', icon: Users },
        { key: 'students', label: 'Students Master', icon: GraduationCap },
        { key: 'identity-requests', label: 'Identity Edit Requests', icon: FileCheck },
        { key: 'password-reset-requests', label: 'Password Reset Requests', icon: KeyRound },
        { key: 'assignment', label: 'Mentor Assignment', icon: UserCheck },
        { key: 'reassignment', label: 'Mentor Reassignment', icon: UserCog },
        { key: 'snh-management', label: 'SNH Cross-Dept Mentoring', icon: Shuffle },
      ],
    },
    {
      label: 'ACADEMIC',
      items: [
        { key: 'internal-marks', label: 'Internal Marks', icon: ClipboardList },
        { key: 'subjects', label: 'Subject Management', icon: BookOpen },
        { key: 'placement-readiness-control', label: 'Placement Readiness Control', icon: SlidersHorizontal },
      ],
    },
    {
      label: 'DATA',
      items: [
        { key: 'bulk-upload', label: 'Bulk Upload', icon: Upload },
        { key: 'departments', label: 'Departments', icon: BookOpen },
        { key: 'schools', label: 'Schools Directory', icon: School },
      ],
    },
    {
      label: 'INSIGHTS & SYSTEM',
      items: [
        { key: 'mentoring-analytics', label: 'Institution Analytics', icon: PieChart },
        { key: 'reports', label: 'Institutional Reports', icon: BarChart3 },
        { key: 'pdf-downloads', label: 'PDF Downloads', icon: Download },
        { key: 'notifications', label: 'System Notifications', icon: Bell },
        { key: 'audit-trail', label: 'Audit Logs', icon: History },
        { key: 'saturday-settings', label: 'System Settings', icon: Settings },
      ],
    },
];

/**
 * Directors share the Admin operational surface. The only exception is Director
 * account management, which remains strictly Admin-only.
 */
const DIRECTOR_NAV_SECTIONS: NavSection[] = ADMIN_NAV_SECTIONS
  .map((section) => ({
    ...section,
    items: section.items
      .filter((item) => item.key !== 'director-management' && item.key !== 'password-reset-requests')
      .map((item) =>
        item.key === 'overview' ? { ...item, label: 'Director Dashboard' } : item
      ),
  }))
  .filter((section) => section.items.length > 0);

const NAV_BY_ROLE: Record<string, NavSection[]> = {
  ADMIN: ADMIN_NAV_SECTIONS,
  DIRECTOR: DIRECTOR_NAV_SECTIONS,
  PRINCIPAL: [
    {
      label: 'MAIN',
      items: [{ key: 'mentoring-dashboard', label: 'College Dashboard', icon: LayoutDashboard }],
    },
    {
      label: 'INSIGHTS',
      items: [
        { key: 'mentoring-hods', label: 'HOD Coverage', icon: UserCog },
        { key: 'mentoring-departments', label: 'Department Overview', icon: Building2 },
        { key: 'mentoring-comparison', label: 'Department Comparison', icon: BarChart3 },
        { key: 'mentoring-analytics', label: 'Institution Analytics', icon: PieChart },
        { key: 'mentoring-leaderboard', label: 'Achievement Leaderboard', icon: Trophy },
        { key: 'mentoring-early-warning', label: 'Slow Learners', icon: ShieldAlert },
        { key: 'mentoring-reports', label: 'Institutional Reports', icon: FileText },
        { key: 'internal-marks', label: 'Internal Assessment', icon: ClipboardList },
        { key: 'placement-readiness-control', label: 'Placement Readiness Control', icon: SlidersHorizontal },
        { key: 'snh-overview', label: 'SNH Cross-Dept Overview', icon: Shuffle },
        { key: 'notifications', label: 'System Notifications', icon: Bell },
      ],
    },
  ],
  HOD: [
    {
      label: 'MAIN',
      items: [{ key: 'overview', label: 'Department Overview', icon: LayoutDashboard }],
    },
    {
      label: 'MANAGEMENT',
      items: [
        { key: 'students', label: 'Department Mentees', icon: GraduationCap },
        { key: 'faculty', label: 'Faculty Mentors', icon: Users },
        { key: 'class-management', label: 'Class Management', icon: Building },
        { key: 'subjects', label: 'Subject Management', icon: BookOpen },
        { key: 'reassignment', label: 'Mentor Reassignment', icon: UserCog },
        { key: 'snh-overview', label: 'SNH Mentoring Overview', icon: Shuffle },
      ],
    },
    {
      label: 'MENTORING',
      items: [
        { key: 'meetings', label: 'Saturday Meetings', icon: CalendarCheck2 },
        { key: 'follow-ups', label: 'Follow-up Centre', icon: ListChecks },
        { key: 'growth-plans', label: 'Growth Plans', icon: Target },
      ],
    },
    {
      label: 'PERFORMANCE',
      items: [
        { key: 'early-warning', label: 'Slow Learners', icon: ShieldAlert },
        { key: 'analytics', label: 'Department Analytics', icon: PieChart },
        { key: 'placement', label: 'Placement Monitoring', icon: Briefcase },
        { key: 'placement-readiness', label: 'Placement Readiness', icon: ListChecks },
        { key: 'placement-readiness-control', label: 'Placement Readiness Control', icon: SlidersHorizontal },
        { key: 'certificates', label: 'Certificates', icon: Award },
        { key: 'leaderboard', label: 'Achievement Leaderboard', icon: Trophy },
      ],
    },
    {
      label: 'INSIGHTS',
      items: [
        { key: 'reports', label: 'Department Reports', icon: BarChart3 },
        { key: 'notifications', label: 'Faculty Notifications', icon: Bell },
      ],
    },
  ],
  FACULTY: [
    {
      label: 'MAIN',
      items: [{ key: 'overview', label: 'Mentor Dashboard', icon: LayoutDashboard }],
    },
    {
      label: 'MENTORING',
      items: [
        { key: 'mentees', label: 'My Mentees', icon: Users },
        { key: 'meetings', label: 'Saturday Meetings', icon: CalendarCheck2 },
        { key: 'counselling', label: '5-Domain Mentoring', icon: BookOpen },
        { key: 'follow-ups', label: 'Follow-up Centre', icon: ListChecks },
        { key: 'growth-plans', label: 'Growth Plans', icon: Target },
        { key: 'placement-readiness', label: 'Placement Readiness', icon: Briefcase },
        { key: 'certificates', label: 'Certificates', icon: Award },
      ],
    },
    {
      label: 'RECORDS',
      items: [
        { key: 'documents', label: 'Student Documents', icon: FileCheck },
        { key: 'progress', label: 'Monthly Improvement', icon: Award },
        { key: 'reports', label: 'Reports & Exports', icon: BarChart3 },
      ],
    },
    {
      label: 'PERFORMANCE',
      items: [
        { key: 'early-warning', label: 'Slow Learners', icon: ShieldAlert },
        { key: 'leaderboard', label: 'Achievement Leaderboard', icon: Trophy },
      ],
    },
    {
      label: 'TOOLS',
      items: [
        { key: 'ai-advisor', label: 'AI Assistant', icon: Sparkles },
        { key: 'ai-copilot', label: 'AI Mentor Copilot', icon: Bot },
        { key: 'notifications', label: 'Notifications', icon: Bell },
      ],
    },
  ],
  STUDENT: [
    {
      label: 'MAIN',
      items: [
        { key: 'overview', label: 'My Dashboard', icon: LayoutDashboard },
        { key: 'profile', label: 'My Profile', icon: User },
        { key: 'password-reset-status', label: 'Password Reset Status', icon: KeyRound },
      ],
    },
    {
      label: 'ACADEMIC',
      items: [
        { key: 'academics', label: 'Academic Ledger (Sem 1-8)', icon: GraduationCap },
        { key: 'internal-marks', label: 'Internal Assessment', icon: ClipboardList },
        { key: 'early-warning', label: 'My Academic Alerts', icon: ShieldAlert },
      ],
    },
    {
      label: 'MENTORING',
      items: [
        { key: 'meetings', label: 'Saturday Meetings', icon: CalendarCheck2 },
        { key: 'mentoring-history', label: 'Mentoring History', icon: History },
        { key: 'my-progress', label: 'My Progress', icon: Award },
        { key: 'timeline', label: 'Growth Timeline', icon: Activity },
        { key: 'growth-plans', label: 'My Growth Plan', icon: Target },
        { key: 'placement-readiness', label: 'Placement Readiness', icon: Briefcase },
        { key: 'certificates', label: 'Certificates', icon: Award },
        { key: 'ai-copilot', label: 'AI Mentor Copilot', icon: Bot },
      ],
    },
    {
      label: 'PERFORMANCE',
      items: [{ key: 'leaderboard', label: 'Achievement Leaderboard', icon: Trophy }],
    },
    {
      label: 'RECORDS',
      items: [
        { key: 'documents', label: 'My Documents', icon: FileCheck },
        { key: 'pdf', label: 'Official Record Book (PDF)', icon: FileText },
        { key: 'exports', label: 'Reports & Exports', icon: Download },
        { key: 'notifications', label: 'My Notifications', icon: Bell },
      ],
    },
  ],
  GUEST: [
    {
      label: 'DEMO',
      items: [
        { key: 'overview', label: 'Guest Dashboard', icon: LayoutDashboard },
      ],
    },
  ],
  PLATFORM_DEVELOPER: [
    {
      label: 'PLATFORM',
      items: [
        { key: 'overview', label: 'Developer Dashboard', icon: LayoutDashboard },
        { key: 'identity', label: 'Platform Identity', icon: ShieldCheck },
        { key: 'branding', label: 'College Branding', icon: Building2 },
        { key: 'logo', label: 'Logo Management', icon: FileText },
        { key: 'colors', label: 'Color & Template', icon: Palette },
        { key: 'theme', label: 'Theme Preview', icon: Layers },
        { key: 'college', label: 'College Configuration', icon: Monitor },
        { key: 'deployment', label: 'Future Deployment', icon: RefreshCcw },
      ],
    },
  ],
};

const COLLAPSE_KEY = 'ksrce_sidebar_collapsed';

/** Resolve the human label of a tab for the current role (used by the topbar context). */
export const getNavLabel = (role: string | undefined, tab: string): string | undefined => {
  const sections = NAV_BY_ROLE[role || ''] || [];
  for (const section of sections) {
    const hit = section.items.find((item) => item.key === tab);
    if (hit) return hit.label;
  }
  return undefined;
};

/**
 * True when the current role's navigation actually offers this tab.
 * Single source of truth for menu visibility: the sidebar and any in-page
 * shortcut strip both consult it, so a shortcut can never advertise a surface
 * the role's navigation does not expose.
 */
export const hasNavItem = (role: string | undefined, tab: string): boolean =>
  getNavLabel(role, tab) !== undefined;

/**
 * Navigation keys that belong to the 5-Domain Mentoring feature. Hidden for
 * EVERY role while the admin switch is disabled; Saturday Meetings uses the
 * separate `meetings` key and is never filtered here.
 */
export const FIVE_DOMAIN_NAV_KEYS = new Set(['counselling', 'mentoring-history']);
export const isFiveDomainNavKey = (tab: string): boolean => FIVE_DOMAIN_NAV_KEYS.has(tab);

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onSelectTab, isOpen = false, onClose }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { fiveDomainMentoringEnabled } = useFeatureFlags();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // Drawer behavior mirrors a modal dialog: Escape closes it, focus starts on
  // the close control and stays inside while open, background scrolling stops,
  // and focus returns to the trigger when the drawer closes.
  const sidebarRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen || !onCloseRef.current) return;

    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;

      const focusable = Array.from(
        sidebarRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) || [],
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (!focusable.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus?.();
    };
  }, [isOpen]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable - the session still works, just without persistence */
      }
      return next;
    });
  };

  const handleSelect = (tab: string) => {
    onSelectTab(tab);
    if (onClose) onClose();
  };

  const [growthPlanEnabled, setGrowthPlanEnabled] = useState<boolean>(false);

  useEffect(() => {
    api.growthPlans.getStatus()
      .then((res: any) => {
        if (res.success && res.data) {
          setGrowthPlanEnabled(Boolean(res.data.enabled));
        }
      })
      .catch(() => setGrowthPlanEnabled(false));
  }, []);

  const role = user?.role || '';
  const rawSections = NAV_BY_ROLE[role] || [];
  const sections = rawSections
    .map((sec) => ({
      ...sec,
      items: sec.items.filter((item) => {
        if (item.key === 'growth-plans' && role !== 'ADMIN' && role !== 'DIRECTOR' && !growthPlanEnabled) {
          return false;
        }
        if (!fiveDomainMentoringEnabled && isFiveDomainNavKey(item.key)) {
          return false;
        }
        return true;
      }),
    }))
    .filter((sec) => sec.items.length > 0);

  const roleLabels: Record<string, string> = {
    ADMIN: 'Administrator',
    PRINCIPAL: 'Principal',
    DIRECTOR: 'Director',
    HOD: 'Head of Department',
    FACULTY: 'Faculty Mentor',
    STUDENT: 'Student',
    GUEST: 'Guest Demo',
    PLATFORM_DEVELOPER: 'Platform Developer',
  };

  // Display the authenticated account's own identity. Multiple Principal
  // accounts must remain distinguishable in the sidebar and audit trail.
  const displayName =
    user?.role === 'ADMIN' && !user.fullName
      ? 'System admin'
      : user?.fullName || roleLabels[role] || 'User';
  const roleBadge = `${roleLabels[role] || role || 'User'}${user?.dept_code ? ` • ${user.dept_code}` : ''}`;

  return (
    <>
      {isOpen && <div className="sidebar-backdrop" onClick={onClose} aria-hidden="true" />}
      <aside
        ref={sidebarRef}
        id="primary-sidebar"
        className={`sidebar ${isOpen ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}
        aria-label="Primary navigation"
        role={isOpen ? 'dialog' : undefined}
        aria-modal={isOpen ? true : undefined}
      >
        <div className="sidebar-portal">
          <button
            type="button"
            className="sidebar-collapse"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
            title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          >
            {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
          </button>
          {onClose && (
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="sidebar-close"
              aria-label="Close navigation drawer"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav" aria-label={`${role || 'User'} portal sections`}>
          {sections.map((section, sIdx) => (
            <React.Fragment key={section.label || `section-${sIdx}`}>
              {section.label && <div className="nav-section-label">{section.label}</div>}
              {section.items.map(({ key, label, icon: Icon }) => {
                const active = currentTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`nav-item ${active ? 'active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelect(key)}
                    title={collapsed ? label : undefined}
                  >
                    <Icon size={20} aria-hidden="true" />
                    <span className="nav-label">{label}</span>
                  </button>
                );
              })}
            </React.Fragment>
          ))}
        </nav>

        {/* Off-canvas drawer footer (mobile + tablet): identity + logout */}
        <div className="sidebar-footer sidebar-drawer-user">
          <div style={{ marginBottom: '0.1rem' }}>
            <div className="sidebar-user-name">{displayName}</div>
            <div className="sidebar-user-role">{roleBadge}</div>
          </div>
          <button
            type="button"
            onClick={async () => {
              if (onClose) onClose();
              await logout();
              navigate('/login', { replace: true });
            }}
            className="btn btn-danger btn-block"
            style={{ fontWeight: 600 }}
          >
            <LogOut size={16} /> Logout
          </button>
        </div>

        {/* Desktop footer (expanded + collapsed rail) */}
        <div className="sidebar-footer sidebar-desktop-user">
          <div className="sidebar-user-name">{displayName}</div>
          <div className="sidebar-user-role" style={{ marginBottom: '0.35rem' }}>
            {roleBadge}
          </div>
          <div style={{ fontSize: '0.68rem', color: 'rgba(203,213,225,0.78)', letterSpacing: '0.03em' }}>
            KSRCE Mentoring v1.0
          </div>
        </div>
      </aside>
    </>
  );
};
