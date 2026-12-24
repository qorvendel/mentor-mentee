import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  FileText,
  Home,
  Info,
  LayoutGrid,
  Phone,
  Users,
} from 'lucide-react';

interface GuestSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const GUEST_NAV_ITEMS = [
  { label: 'Dashboard', to: '/guest/dashboard', icon: Home },
  { label: 'About the System', to: '/guest/about', icon: Info },
  { label: 'Mentoring Process', to: '/guest/mentoring-process', icon: Users },
  { label: 'Key Features', to: '/guest/features', icon: LayoutGrid },
  { label: 'Documents & Guides', to: '/guest/documents', icon: FileText },
  { label: 'Contact Us', to: '/guest/contact', icon: Phone },
] as const;

export const GuestSidebar: React.FC<GuestSidebarProps> = ({ isOpen, onClose }) => {
  return (
    <>
      <div
        className={`gp-drawer-backdrop ${isOpen ? 'is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className={`gp-sidebar ${isOpen ? 'is-open' : ''}`} aria-label="Guest navigation">
        <div className="gp-sidebar-brand">
          <img src="/ksrce-logo.png" alt="" className="gp-sidebar-logo" aria-hidden="true" />
          <div className="gp-sidebar-brand-text">
            <span className="gp-sidebar-brand-name">K.S.R. College of Engineering</span>
            <span className="gp-sidebar-brand-sub">Guest Exploration Portal</span>
          </div>
        </div>

        <nav className="gp-sidebar-nav" aria-label="Guest portal sections">
          <span className="gp-sidebar-eyebrow">Guest Menu</span>
          {GUEST_NAV_ITEMS.map(({ label, to, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) => `gp-nav-link ${isActive ? 'is-active' : ''}`}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        {/* Gold wave ribbons + institutional K.S.R.C.E architectural portico line art */}
        <div className="gp-sidebar-artwork" aria-hidden="true">
          <svg viewBox="0 0 240 220" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="gpWaveGold" x1="0" y1="0" x2="240" y2="140" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E8AD26" stopOpacity="0.1" />
                <stop offset="50%" stopColor="#E8AD26" stopOpacity="0.72" />
                <stop offset="100%" stopColor="#F8E8B4" stopOpacity="0.18" />
              </linearGradient>
            </defs>

            {/* Sweeping gold wave accents */}
            <path d="M -10 85 C 65 40, 145 100, 250 45" stroke="url(#gpWaveGold)" strokeWidth="2.2" />
            <path d="M -10 98 C 75 56, 155 112, 250 64" stroke="url(#gpWaveGold)" strokeWidth="1.2" opacity="0.7" />
            <path d="M -10 112 C 85 78, 165 118, 250 82" stroke="url(#gpWaveGold)" strokeWidth="0.9" opacity="0.45" />

            {/* Subtle left & right palm trees */}
            <g stroke="#E8AD26" strokeWidth="1.25" opacity="0.62">
              <path d="M 28 214 L 30 156" />
              <path d="M 30 156 C 18 152, 11 158, 8 164" />
              <path d="M 30 156 C 22 146, 15 147, 10 151" />
              <path d="M 30 156 C 35 145, 44 148, 48 156" />
              <path d="M 30 156 C 40 153, 47 160, 50 166" />
              <path d="M 212 214 L 210 158" />
              <path d="M 210 158 C 200 151, 193 156, 190 163" />
              <path d="M 210 158 C 206 146, 199 146, 194 150" />
              <path d="M 210 158 C 218 147, 226 150, 230 157" />
              <path d="M 210 158 C 220 155, 227 161, 232 167" />
            </g>

            {/* Campus building portico silhouette */}
            <g stroke="#E8AD26" strokeWidth="1.35" opacity="0.72">
              <rect x="44" y="164" width="152" height="50" fill="rgba(7,29,56,0.65)" />
              <polygon points="82,164 120,136 158,164" fill="#071D38" />
              <polygon points="89,162 120,140 151,162" strokeWidth="0.9" />
              <text
                x="120"
                y="157"
                textAnchor="middle"
                fill="#F8E8B4"
                stroke="none"
                fontSize="8.2"
                fontWeight="800"
                letterSpacing="1.2"
              >
                K.S.R.C.E
              </text>
              {/* Pillars & facade windows */}
              <line x1="92" y1="164" x2="92" y2="214" />
              <line x1="106" y1="164" x2="106" y2="214" />
              <line x1="134" y1="164" x2="134" y2="214" />
              <line x1="148" y1="164" x2="148" y2="214" />
              <rect x="52" y="174" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="66" y="174" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="165" y="174" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="179" y="174" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="52" y="193" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="66" y="193" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="165" y="193" width="9" height="12" rx="1" strokeWidth="1" />
              <rect x="179" y="193" width="9" height="12" rx="1" strokeWidth="1" />
              <line x1="10" y1="214" x2="230" y2="214" strokeWidth="1.4" />
            </g>
          </svg>
        </div>
      </aside>
    </>
  );
};
