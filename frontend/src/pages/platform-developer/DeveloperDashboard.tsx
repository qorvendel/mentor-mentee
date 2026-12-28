import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeHref } from '../../utils/safeUrl';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileImage,
  Globe,
  Info,
  KeyRound,
  Layers,
  Loader2,
  Mail,
  Monitor,
  Moon,
  Palette,
  RefreshCcw,
  RotateCcw,
  Save,
  Server,
  ShieldCheck,
  Sun,
  Upload,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { api, setAuthToken } from '../../api/client';
import { PageHeader } from '../../components/common/PageHeader';
import { Modal } from '../../components/common/Modal';
import './DeveloperDashboard.css';

export interface DeveloperDashboardProps {
  currentTab?: string;
  onSelectTab?: (tab: string) => void;
}

interface DeveloperProfile {
  id: string;
  username: string;
  role: string;
  email: string;
  fullName: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  createdAt?: string | null;
  lastLoginAt?: string | null;
  platform?: string;
  contactEmail?: string;
}

interface ThemeColors {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
}

interface CollegeConfigRecord {
  _id?: string;
  collegeName: string;
  collegeShortName: string;
  collegeAddress?: string | null;
  collegeWebsite?: string | null;
  universityAffiliation?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  browserTitle?: string | null;
  faviconUrl?: string | null;
  logoUrl?: string | null;
  theme: ThemeColors;
  isActive?: boolean;
  updatedBy?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface ThemePreset {
  key: string;
  label: string;
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  surface: string;
  text: string;
}

const DEFAULT_THEME: ThemeColors = {
  primaryColor: '#0B2545',
  secondaryColor: '#13315C',
  accentColor: '#C59B27',
  backgroundColor: '#F8FAFC',
  surfaceColor: '#FFFFFF',
  textColor: '#0F172A',
};

const DEFAULT_CONFIG: CollegeConfigRecord = {
  collegeName: 'K.S.R. College of Engineering (Autonomous)',
  collegeShortName: 'KSRCE',
  collegeAddress: 'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu',
  collegeWebsite: 'https://ksrce.ac.in/',
  universityAffiliation: 'Approved by AICTE, New Delhi & Affiliated to Anna University, Chennai',
  contactEmail: 'qorvendel@gmail.com',
  contactPhone: '',
  browserTitle: 'KSRCE Digital Mentor–Mentee Management System',
  faviconUrl: '',
  logoUrl: '/ksrce-logo.png',
  theme: DEFAULT_THEME,
  isActive: true,
};

const FALLBACK_PRESETS: ThemePreset[] = [
  {
    key: 'ksrce-navy-gold',
    label: 'KSRCE Navy & Gold',
    primary: '#0B2545',
    secondary: '#13315C',
    accent: '#C59B27',
    background: '#F8FAFC',
    surface: '#FFFFFF',
    text: '#0F172A',
  },
  {
    key: 'deep-blue-silver',
    label: 'Deep Blue & Silver',
    primary: '#1E3A8A',
    secondary: '#3B82F6',
    accent: '#F59E0B',
    background: '#F1F5F9',
    surface: '#FFFFFF',
    text: '#0F172A',
  },
  {
    key: 'forest-gold',
    label: 'Forest & Gold',
    primary: '#064E3B',
    secondary: '#0F766E',
    accent: '#D97706',
    background: '#F0FDF4',
    surface: '#FFFFFF',
    text: '#064E3B',
  },
  {
    key: 'slate-amber',
    label: 'Slate & Amber',
    primary: '#334155',
    secondary: '#475569',
    accent: '#D97706',
    background: '#F8FAFC',
    surface: '#FFFFFF',
    text: '#0F172A',
  },
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_LOGO_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
]);
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

function isValidHex(value: string): boolean {
  return HEX_COLOR_RE.test(value.trim());
}

function isValidUrlOrPath(value: string, allowRelative: boolean): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return !/\s/.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  if (!isValidHex(hex)) return null;
  const clean = hex.trim().slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const channels = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA: string, hexB: string): number | null {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return null;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const light = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (light + 0.05) / (dark + 0.05);
}

function formatDateTime(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function presetToTheme(preset: ThemePreset): ThemeColors {
  return {
    primaryColor: preset.primary,
    secondaryColor: preset.secondary,
    accentColor: preset.accent,
    backgroundColor: preset.background,
    surfaceColor: preset.surface,
    textColor: preset.text,
  };
}

function themesEqual(a: ThemeColors, b: ThemeColors): boolean {
  return (
    a.primaryColor.toLowerCase() === b.primaryColor.toLowerCase() &&
    a.secondaryColor.toLowerCase() === b.secondaryColor.toLowerCase() &&
    a.accentColor.toLowerCase() === b.accentColor.toLowerCase() &&
    a.backgroundColor.toLowerCase() === b.backgroundColor.toLowerCase() &&
    a.surfaceColor.toLowerCase() === b.surfaceColor.toLowerCase() &&
    a.textColor.toLowerCase() === b.textColor.toLowerCase()
  );
}

function stripLeadingShortName(title: string | null | undefined, shortName: string): string {
  const fallback = 'Digital Mentor–Mentee Management System';
  const raw = (title || '').trim() || fallback;
  if (
    shortName &&
    raw.toLowerCase().startsWith(`${shortName.toLowerCase()} `) &&
    raw.length > shortName.length + 1
  ) {
    return raw.slice(shortName.length + 1);
  }
  return raw;
}

const COLOR_FIELDS: Array<{ key: keyof ThemeColors; label: string; help: string }> = [
  { key: 'primaryColor', label: 'Primary Color', help: 'Header, active navigation accents, and primary buttons.' },
  { key: 'secondaryColor', label: 'Secondary Color', help: 'Supporting dark surfaces and table headers.' },
  { key: 'accentColor', label: 'Accent Color', help: 'Institutional gold highlights, focus accents, and badges.' },
  { key: 'backgroundColor', label: 'Page Background', help: 'Main workspace background surface.' },
  { key: 'surfaceColor', label: 'Card Surface', help: 'Cards, panels, and modal surfaces.' },
  { key: 'textColor', label: 'Primary Text', help: 'Body copy and heading contrast ink.' },
];

const WORKSPACE_MODULES = [
  {
    key: 'identity',
    title: 'Platform Identity',
    description: 'Inspect Qorvendel platform ownership details and rotate the developer password.',
    icon: ShieldCheck,
  },
  {
    key: 'branding',
    title: 'College Branding',
    description: 'Manage KSRCE full name, short code, affiliation, contact details, and browser title.',
    icon: Building2,
  },
  {
    key: 'logo',
    title: 'Logo Management',
    description: 'Preview the official emblem on light and navy headers and validate replacement assets.',
    icon: FileImage,
  },
  {
    key: 'colors',
    title: 'Color & Template',
    description: 'Choose reusable institutional presets and verify custom hex color contrast.',
    icon: Palette,
  },
  {
    key: 'theme',
    title: 'Theme Preview',
    description: 'Compare light and dark surfaces in a scoped preview before applying changes.',
    icon: Layers,
  },
  {
    key: 'college',
    title: 'College Configuration',
    description: 'Review active single-college settings, metadata, and storage isolation state.',
    icon: Monitor,
  },
  {
    key: 'deployment',
    title: 'Future Deployment',
    description: 'View the isolated per-college deployment model and onboarding checklist.',
    icon: RefreshCcw,
  },
];

const ONBOARDING_CHECKLIST = [
  {
    title: 'Institutional Identity',
    detail: 'Confirm college name, short code, affiliation, address, and official contact email.',
  },
  {
    title: 'Logo & Favicon Assets',
    detail: 'Provide transparent or white-backed official crest assets verified on dark and light headers.',
  },
  {
    title: 'Color Palette & Contrast',
    detail: 'Select a preset or custom hex tokens and verify WCAG contrast ratios before activation.',
  },
  {
    title: 'Runtime Port & Environment',
    detail: 'Assign a dedicated port, JWT secret, CORS origin, and SMTP credentials per college instance.',
  },
  {
    title: 'Isolated Data & Uploads',
    detail: 'Provision separate DATA_DIR and UPLOADS_DIR paths so college records never mix.',
  },
  {
    title: 'Reverse Proxy & HTTPS',
    detail: 'Configure dedicated domain routing, TLS certificates, process supervision, and backups.',
  },
];

/**
 * Qorvendel Platform Developer Console.
 *
 * Uses the application's single primary left Sidebar (no duplicate inner header
 * or sidebar). All authorization and persistence remain enforced by the
 * existing backend `/platform-developer/*` endpoints.
 */
export const DeveloperDashboard: React.FC<DeveloperDashboardProps> = ({
  currentTab = 'overview',
  onSelectTab,
}) => {
  const { user, refreshUser } = useAuth();
  const toast = useToast();

  const [developer, setDeveloper] = useState<DeveloperProfile | null>(null);
  const [config, setConfig] = useState<CollegeConfigRecord>(DEFAULT_CONFIG);
  const [presets, setPresets] = useState<ThemePreset[]>(FALLBACK_PRESETS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Branding draft
  const [brandingDraft, setBrandingDraft] = useState({
    collegeName: DEFAULT_CONFIG.collegeName,
    collegeShortName: DEFAULT_CONFIG.collegeShortName,
    universityAffiliation: DEFAULT_CONFIG.universityAffiliation || '',
    collegeAddress: DEFAULT_CONFIG.collegeAddress || '',
    collegeWebsite: DEFAULT_CONFIG.collegeWebsite || '',
    contactEmail: DEFAULT_CONFIG.contactEmail || '',
    contactPhone: DEFAULT_CONFIG.contactPhone || '',
    browserTitle: DEFAULT_CONFIG.browserTitle || '',
  });
  const [brandingErrors, setBrandingErrors] = useState<Record<string, string>>({});

  // Logo draft + local file preview validator
  const [logoDraft, setLogoDraft] = useState({
    logoUrl: DEFAULT_CONFIG.logoUrl || '/ksrce-logo.png',
    faviconUrl: DEFAULT_CONFIG.faviconUrl || '',
  });
  const [logoPathErrors, setLogoPathErrors] = useState<Record<string, string>>({});
  const [localLogoPreview, setLocalLogoPreview] = useState<{
    objectUrl: string;
    name: string;
    sizeKb: number;
    type: string;
    width: number;
    height: number;
  } | null>(null);
  const [localLogoError, setLocalLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Theme draft & preview
  const [themeDraft, setThemeDraft] = useState<ThemeColors>(DEFAULT_THEME);
  const [themeErrors, setThemeErrors] = useState<Record<string, string>>({});
  const [previewMode, setPreviewMode] = useState<'light' | 'dark' | 'split'>('split');
  const [validatingColors, setValidatingColors] = useState(false);

  // Confirmation modal
  const [confirmKind, setConfirmKind] = useState<'branding' | 'logo' | 'theme' | null>(null);
  const [saving, setSaving] = useState(false);

  // Developer password change form
  const [pwForm, setPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPw, setShowPw] = useState({ current: false, next: false, confirm: false });
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const hydrateDrafts = useCallback((cfg: CollegeConfigRecord) => {
    setBrandingDraft({
      collegeName: cfg.collegeName || '',
      collegeShortName: cfg.collegeShortName || '',
      universityAffiliation: cfg.universityAffiliation || '',
      collegeAddress: cfg.collegeAddress || '',
      collegeWebsite: cfg.collegeWebsite || '',
      contactEmail: cfg.contactEmail || '',
      contactPhone: cfg.contactPhone || '',
      browserTitle: cfg.browserTitle || '',
    });
    setLogoDraft({
      logoUrl: cfg.logoUrl || '/ksrce-logo.png',
      faviconUrl: cfg.faviconUrl || '',
    });
    setThemeDraft({
      primaryColor: cfg.theme?.primaryColor || DEFAULT_THEME.primaryColor,
      secondaryColor: cfg.theme?.secondaryColor || DEFAULT_THEME.secondaryColor,
      accentColor: cfg.theme?.accentColor || DEFAULT_THEME.accentColor,
      backgroundColor: cfg.theme?.backgroundColor || DEFAULT_THEME.backgroundColor,
      surfaceColor: cfg.theme?.surfaceColor || DEFAULT_THEME.surfaceColor,
      textColor: cfg.theme?.textColor || DEFAULT_THEME.textColor,
    });
  }, []);

  const loadConsoleData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const errors: string[] = [];

    const [devRes, cfgRes, presetsRes] = await Promise.allSettled([
      api.platformDeveloper.me(),
      api.college.config(),
      api.college.themePresets(),
    ]);

    if (devRes.status === 'fulfilled' && devRes.value.success && devRes.value.data) {
      setDeveloper(devRes.value.data);
    } else {
      errors.push('Could not load developer profile.');
    }

    if (cfgRes.status === 'fulfilled' && cfgRes.value.success && cfgRes.value.data) {
      const nextConfig: CollegeConfigRecord = {
        ...DEFAULT_CONFIG,
        ...cfgRes.value.data,
        theme: { ...DEFAULT_THEME, ...(cfgRes.value.data.theme || {}) },
      };
      setConfig(nextConfig);
      hydrateDrafts(nextConfig);
    } else {
      errors.push('Could not load active college configuration.');
    }

    if (
      presetsRes.status === 'fulfilled' &&
      presetsRes.value.success &&
      Array.isArray(presetsRes.value.data) &&
      presetsRes.value.data.length > 0
    ) {
      setPresets(presetsRes.value.data);
    }

    if (errors.length > 0) {
      setLoadError(errors.join(' '));
    }
    setLoading(false);
  }, [hydrateDrafts]);

  useEffect(() => {
    void loadConsoleData();
  }, [loadConsoleData]);

  // Revoke object URL on unmount or replacement to avoid memory leaks.
  useEffect(() => {
    return () => {
      if (localLogoPreview?.objectUrl) {
        URL.revokeObjectURL(localLogoPreview.objectUrl);
      }
    };
  }, [localLogoPreview]);

  const activeTheme: ThemeColors = useMemo(
    () => ({ ...DEFAULT_THEME, ...(config.theme || {}) }),
    [config.theme]
  );

  const isBrandingDirty = useMemo(() => {
    return (
      brandingDraft.collegeName !== (config.collegeName || '') ||
      brandingDraft.collegeShortName !== (config.collegeShortName || '') ||
      brandingDraft.universityAffiliation !== (config.universityAffiliation || '') ||
      brandingDraft.collegeAddress !== (config.collegeAddress || '') ||
      brandingDraft.collegeWebsite !== (config.collegeWebsite || '') ||
      brandingDraft.contactEmail !== (config.contactEmail || '') ||
      brandingDraft.contactPhone !== (config.contactPhone || '') ||
      brandingDraft.browserTitle !== (config.browserTitle || '')
    );
  }, [brandingDraft, config]);

  const isLogoDirty = useMemo(() => {
    return (
      logoDraft.logoUrl !== (config.logoUrl || '/ksrce-logo.png') ||
      logoDraft.faviconUrl !== (config.faviconUrl || '')
    );
  }, [logoDraft, config]);

  const isThemeDirty = useMemo(
    () => !themesEqual(themeDraft, activeTheme),
    [themeDraft, activeTheme]
  );

  const matchedDraftPresetKey = useMemo(() => {
    const hit = presets.find((p) => themesEqual(themeDraft, presetToTheme(p)));
    return hit?.key || null;
  }, [presets, themeDraft]);

  const matchedActivePresetKey = useMemo(() => {
    const hit = presets.find((p) => themesEqual(activeTheme, presetToTheme(p)));
    return hit?.key || null;
  }, [presets, activeTheme]);

  const effectiveLogoSrc = localLogoPreview?.objectUrl || logoDraft.logoUrl.trim() || '/ksrce-logo.png';
  const shortCollegeName = config.collegeShortName || 'KSRCE';
  const fullCollegeName = config.collegeName || 'K.S.R. College of Engineering (Autonomous)';
  const displaySubtitle = stripLeadingShortName(config.browserTitle, shortCollegeName);

  const navigateTab = (tab: string) => {
    onSelectTab?.(tab);
  };

  // ── Branding Validation & Save ───────────────────────────────────────────
  const validateBranding = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!brandingDraft.collegeName.trim()) {
      nextErrors.collegeName = 'College full name is required.';
    }
    if (!brandingDraft.collegeShortName.trim()) {
      nextErrors.collegeShortName = 'College short name is required.';
    } else if (brandingDraft.collegeShortName.trim().length > 20) {
      nextErrors.collegeShortName = 'Keep short name at 20 characters or fewer.';
    }
    if (brandingDraft.collegeWebsite.trim() && !isValidUrlOrPath(brandingDraft.collegeWebsite, false)) {
      nextErrors.collegeWebsite = 'Enter a valid http:// or https:// website URL.';
    }
    if (brandingDraft.contactEmail.trim() && !EMAIL_RE.test(brandingDraft.contactEmail.trim())) {
      nextErrors.contactEmail = 'Enter a valid email address.';
    }
    setBrandingErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const resetBranding = () => {
    setBrandingDraft({
      collegeName: config.collegeName || '',
      collegeShortName: config.collegeShortName || '',
      universityAffiliation: config.universityAffiliation || '',
      collegeAddress: config.collegeAddress || '',
      collegeWebsite: config.collegeWebsite || '',
      contactEmail: config.contactEmail || '',
      contactPhone: config.contactPhone || '',
      browserTitle: config.browserTitle || '',
    });
    setBrandingErrors({});
  };

  // ── Logo Validation & Local File Preview ─────────────────────────────────
  const validateLogoPaths = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!logoDraft.logoUrl.trim()) {
      nextErrors.logoUrl = 'Active logo path or URL is required.';
    } else if (!isValidUrlOrPath(logoDraft.logoUrl, true)) {
      nextErrors.logoUrl = 'Use a root-relative path (/ksrce-logo.png) or http(s) URL.';
    }
    if (logoDraft.faviconUrl.trim() && !isValidUrlOrPath(logoDraft.faviconUrl, true)) {
      nextErrors.faviconUrl = 'Use a root-relative path or http(s) URL.';
    }
    setLogoPathErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleLocalLogoChange = (file: File | null) => {
    setLocalLogoError(null);
    if (!file) return;

    if (!ALLOWED_LOGO_TYPES.has(file.type)) {
      setLocalLogoError('Unsupported file format. Choose PNG, JPEG, WebP, or SVG.');
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setLocalLogoError('File exceeds 2 MB. Compress or resize the logo image first.');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      setLocalLogoPreview((prev) => {
        if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
        return {
          objectUrl,
          name: file.name,
          sizeKb: Math.max(1, Math.round(file.size / 1024)),
          type: file.type,
          width: probe.naturalWidth,
          height: probe.naturalHeight,
        };
      });
    };
    probe.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setLocalLogoError('The selected file could not be decoded as a valid image.');
    };
    probe.src = objectUrl;
  };

  const clearLocalLogoPreview = () => {
    setLocalLogoPreview((prev) => {
      if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
    setLocalLogoError(null);
    if (logoInputRef.current) logoInputRef.current.value = '';
  };

  // ── Theme Validation & Contrast ──────────────────────────────────────────
  const validateThemeLocal = (): boolean => {
    const nextErrors: Record<string, string> = {};
    for (const field of COLOR_FIELDS) {
      if (!isValidHex(themeDraft[field.key])) {
        nextErrors[field.key] = 'Must be a valid 6-digit hex color (e.g. #0B2545).';
      }
    }
    setThemeErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleServerColorValidation = async () => {
    if (!validateThemeLocal()) return;
    setValidatingColors(true);
    try {
      const res = await api.college.validateColors(themeDraft);
      if (res.success && res.data) {
        if (res.data.valid) {
          setThemeErrors({});
          toast.success('All 6 hex color tokens passed server validation.');
        } else {
          setThemeErrors(res.data.errors || {});
          toast.warning('One or more color tokens failed validation.');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Unable to validate colors with server.');
    } finally {
      setValidatingColors(false);
    }
  };

  const resetThemeDraft = () => {
    setThemeDraft({ ...activeTheme });
    setThemeErrors({});
  };

  // ── Global Config Save (Confirmed via Modal) ─────────────────────────────
  const executeConfirmedSave = async () => {
    if (!confirmKind) return;
    setSaving(true);
    try {
      let payload: Parameters<typeof api.college.updateConfig>[0] = {};
      if (confirmKind === 'branding') {
        payload = {
          collegeName: brandingDraft.collegeName.trim(),
          collegeShortName: brandingDraft.collegeShortName.trim().toUpperCase(),
          universityAffiliation: brandingDraft.universityAffiliation.trim() || null,
          collegeAddress: brandingDraft.collegeAddress.trim() || null,
          collegeWebsite: brandingDraft.collegeWebsite.trim() || null,
          contactEmail: brandingDraft.contactEmail.trim() || null,
          contactPhone: brandingDraft.contactPhone.trim() || null,
          browserTitle: brandingDraft.browserTitle.trim() || null,
        };
      } else if (confirmKind === 'logo') {
        payload = {
          logoUrl: logoDraft.logoUrl.trim(),
          faviconUrl: logoDraft.faviconUrl.trim() || null,
        };
      } else if (confirmKind === 'theme') {
        payload = {
          theme: {
            primaryColor: themeDraft.primaryColor.trim().toUpperCase(),
            secondaryColor: themeDraft.secondaryColor.trim().toUpperCase(),
            accentColor: themeDraft.accentColor.trim().toUpperCase(),
            backgroundColor: themeDraft.backgroundColor.trim().toUpperCase(),
            surfaceColor: themeDraft.surfaceColor.trim().toUpperCase(),
            textColor: themeDraft.textColor.trim().toUpperCase(),
          },
        };
      }

      const res = await api.college.updateConfig(payload);
      if (res.success && res.data) {
        const updated: CollegeConfigRecord = {
          ...DEFAULT_CONFIG,
          ...res.data,
          theme: { ...DEFAULT_THEME, ...(res.data.theme || {}) },
        };
        setConfig(updated);
        hydrateDrafts(updated);
        window.dispatchEvent(new CustomEvent('ksrce:college-config-updated', { detail: updated }));
        const label =
          confirmKind === 'branding'
            ? 'College branding updated.'
            : confirmKind === 'logo'
            ? 'Logo asset paths updated.'
            : 'College theme configuration saved.';
        toast.success(label);
        setConfirmKind(null);
      } else {
        toast.error(res.message || 'Configuration update failed.');
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  };

  // ── Developer Password Change ────────────────────────────────────────────
  const pwRules = useMemo(() => {
    const p = pwForm.newPassword;
    return [
      { label: 'At least 8 characters', pass: p.length >= 8 },
      { label: 'Uppercase letter', pass: /[A-Z]/.test(p) },
      { label: 'Lowercase letter', pass: /[a-z]/.test(p) },
      { label: 'Number (0-9)', pass: /[0-9]/.test(p) },
      { label: 'Special character', pass: /[^A-Za-z0-9]/.test(p) },
      { label: 'Matches confirmation', pass: p.length > 0 && p === pwForm.confirmPassword },
    ];
  }, [pwForm.newPassword, pwForm.confirmPassword]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    if (!pwForm.currentPassword || !pwForm.newPassword || !pwForm.confirmPassword) {
      setPwError('Current password, new password, and confirmation are all required.');
      return;
    }
    if (!pwRules.every((r) => r.pass)) {
      setPwError('Please satisfy all password strength requirements before submitting.');
      return;
    }
    if (pwForm.newPassword === pwForm.currentPassword) {
      setPwError('New password must be different from the current password.');
      return;
    }

    setPwSaving(true);
    try {
      const res = await api.platformDeveloper.changePassword(pwForm);
      if (res.success && res.data?.token) {
        setAuthToken(res.data.token);
        void refreshUser?.();
        await refreshUser();
        setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
        toast.success('Platform Developer password updated successfully.');
      } else {
        setPwError(res.message || 'Password update failed.');
      }
    } catch (err: any) {
      setPwError(err?.message || 'Unable to update password.');
    } finally {
      setPwSaving(false);
    }
  };

  // ── Contrast Metrics ─────────────────────────────────────────────────────
  const contrastChecks = useMemo(() => {
    const pairs = [
      { label: 'Text on Surface', ratio: contrastRatio(themeDraft.textColor, themeDraft.surfaceColor) },
      { label: 'White on Primary', ratio: contrastRatio('#FFFFFF', themeDraft.primaryColor) },
      { label: 'Accent on Primary', ratio: contrastRatio(themeDraft.accentColor, themeDraft.primaryColor) },
    ];
    return pairs.map((item) => {
      const grade =
        item.ratio === null ? 'Invalid' : item.ratio >= 7 ? 'AAA' : item.ratio >= 4.5 ? 'AA' : 'Low';
      const tone =
        item.ratio === null
          ? 'danger'
          : item.ratio >= 4.5
          ? 'success'
          : item.ratio >= 3
          ? 'warning'
          : 'danger';
      return { ...item, grade, tone };
    });
  }, [themeDraft]);

  const renderLoadingState = () => (
    <div className="qdv-shell" aria-busy="true" aria-label="Loading Developer Console">
      <div className="qdv-skeleton qdv-skeleton--card" />
      <div className="qdv-kpi-grid">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="qdv-skeleton qdv-skeleton--card" />
        ))}
      </div>
    </div>
  );

  const renderErrorBanner = () =>
    loadError ? (
      <div className="qdv-banner qdv-banner--danger" role="alert">
        <AlertCircle size={18} aria-hidden="true" />
        <div className="qdv-banner-body">
          <strong>Some console data could not be loaded.</strong> {loadError}
        </div>
        <button
          type="button"
          className="qdv-btn qdv-btn-secondary qdv-btn-sm"
          onClick={() => void loadConsoleData()}
        >
          <RefreshCcw size={14} aria-hidden="true" /> Retry
        </button>
      </div>
    ) : null;

  const renderPreviewFrame = (mode: 'light' | 'dark') => {
    const isDark = mode === 'dark';
    const frameBg = isDark ? '#0F172A' : (isValidHex(themeDraft.backgroundColor) ? themeDraft.backgroundColor : DEFAULT_THEME.backgroundColor);
    const frameSurface = isDark ? '#1E293B' : (isValidHex(themeDraft.surfaceColor) ? themeDraft.surfaceColor : DEFAULT_THEME.surfaceColor);
    const frameText = isDark ? '#F8FAFC' : (isValidHex(themeDraft.textColor) ? themeDraft.textColor : DEFAULT_THEME.textColor);
    const frameMuted = isDark ? '#94A3B8' : '#64748B';
    const framePrimary = isValidHex(themeDraft.primaryColor) ? themeDraft.primaryColor : DEFAULT_THEME.primaryColor;
    const frameSecondary = isValidHex(themeDraft.secondaryColor) ? themeDraft.secondaryColor : DEFAULT_THEME.secondaryColor;
    const frameAccent = isValidHex(themeDraft.accentColor) ? themeDraft.accentColor : DEFAULT_THEME.accentColor;

    return (
      <div className="qdv-preview-frame" aria-label={`${isDark ? 'Dark' : 'Light'} mode preview`}>
        <div
          className="qdv-preview-topbar"
          style={{
            background: `linear-gradient(120deg, ${framePrimary}, ${frameSecondary})`,
            borderBottom: `2px solid ${frameAccent}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: 0 }}>
            <img
              src={effectiveLogoSrc}
              alt=""
              style={{
                width: 28,
                height: 28,
                objectFit: 'contain',
                background: '#FFFFFF',
                borderRadius: 6,
                padding: 2,
                flexShrink: 0,
              }}
              onError={(e) => {
                if (!e.currentTarget.src.endsWith('/ksrce-logo.png')) {
                  e.currentTarget.src = '/ksrce-logo.png';
                }
              }}
            />
            <span style={{ fontWeight: 700, fontSize: '0.82rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {shortCollegeName} · {isDark ? 'Dark Surface' : 'Light Surface'}
            </span>
          </div>
          <span
            style={{
              background: frameAccent,
              color: '#071526',
              borderRadius: 9999,
              padding: '0.16rem 0.55rem',
              fontSize: '0.62rem',
              fontWeight: 800,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              flexShrink: 0,
            }}
          >
            {mode}
          </span>
        </div>

        <div className="qdv-preview-body" style={{ background: frameBg, color: frameText }}>
          <div
            className="qdv-preview-rail"
            style={{
              background: framePrimary,
              borderRight: `1px solid ${isDark ? '#334155' : 'rgba(255,255,255,0.12)'}`,
            }}
          >
            <div
              className="qdv-preview-rail-item"
              style={{
                background: `${frameAccent}2B`,
                borderLeft: `3px solid ${frameAccent}`,
                color: '#FFFFFF',
                fontWeight: 700,
              }}
            >
              Dashboard
            </div>
            <div className="qdv-preview-rail-item">Branding</div>
            <div className="qdv-preview-rail-item">Theme</div>
            <div className="qdv-preview-rail-item">Deployment</div>
          </div>

          <div className="qdv-preview-content">
            <div className="qdv-preview-kpis">
              {[
                { label: 'Platform', value: 'Qorvendel' },
                { label: 'College', value: shortCollegeName },
                { label: 'Status', value: 'Active' },
              ].map((tile) => (
                <div
                  key={tile.label}
                  className="qdv-preview-kpi"
                  style={{ background: frameSurface }}
                >
                  <div style={{ fontSize: '0.64rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: frameMuted, fontWeight: 700 }}>
                    {tile.label}
                  </div>
                  <div style={{ fontSize: '0.88rem', fontWeight: 800, color: frameText, marginTop: 2 }}>
                    {tile.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="qdv-preview-sample-card" style={{ background: frameSurface }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: isDark ? '#F8FAFC' : framePrimary }}>
                  Sample Institutional Card
                </div>
                <span
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    padding: '0.16rem 0.5rem',
                    borderRadius: 9999,
                    background: `${frameAccent}26`,
                    color: isDark ? frameAccent : '#7D5908',
                    border: `1px solid ${frameAccent}66`,
                  }}
                >
                  Accent Badge
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.78rem', color: frameMuted, lineHeight: 1.45 }}>
                {fullCollegeName} — {displaySubtitle}
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0.35rem 0.72rem',
                    borderRadius: 6,
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    background: framePrimary,
                    color: '#FFFFFF',
                  }}
                >
                  Primary Action
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0.35rem 0.72rem',
                    borderRadius: 6,
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    background: frameAccent,
                    color: '#071526',
                  }}
                >
                  Gold Action
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: '0.35rem 0.72rem',
                    borderRadius: 6,
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    border: `1px solid ${isDark ? '#475569' : '#CBD5E1'}`,
                    color: frameText,
                  }}
                >
                  Secondary
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) {
    return renderLoadingState();
  }

  // ── Tab 1: Overview (Developer Dashboard) ────────────────────────────────
  const renderOverview = () => (
    <div className="qdv-shell">
      <section className="qdv-hero" aria-labelledby="qdv-hero-heading">
        <div className="qdv-hero-main">
          <div className="qdv-hero-eyebrow">
            <ShieldCheck size={14} aria-hidden="true" />
            Qorvendel
          </div>
          <h1 id="qdv-hero-heading" className="qdv-hero-title">
            Qorvendel Platform
          </h1>
          <p className="qdv-hero-subtitle">Platform Administration Console</p>
          <div className="qdv-hero-meta">
            <span className="qdv-college-pill">
              <Building2 size={16} aria-hidden="true" />
              <span>
                {shortCollegeName} — {fullCollegeName.replace(/\s*\(Autonomous\)\s*$/i, '')}
              </span>
            </span>
            <span className="qdv-badge qdv-badge--gold">Single-College Instance</span>
          </div>
        </div>
        <div className="qdv-hero-actions">
          <button
            type="button"
            className="qdv-btn qdv-btn-hero-ghost"
            onClick={() => navigateTab('branding')}
          >
            <Building2 size={16} aria-hidden="true" /> College Branding
          </button>
          <button
            type="button"
            className="qdv-btn qdv-btn-gold"
            onClick={() => navigateTab('colors')}
          >
            <Palette size={16} aria-hidden="true" /> Color & Template
          </button>
        </div>
      </section>

      {renderErrorBanner()}

      <section className="qdv-section" aria-labelledby="qdv-overview-cards-heading">
        <div className="qdv-section-head">
          <div>
            <h2 id="qdv-overview-cards-heading" className="qdv-section-title">
              Platform Overview
            </h2>
            <p className="qdv-section-sub">
              Live identity and deployment metadata loaded from backend configuration.
            </p>
          </div>
          <button
            type="button"
            className="qdv-btn qdv-btn-secondary qdv-btn-sm"
            onClick={() => void loadConsoleData()}
          >
            <RefreshCcw size={14} aria-hidden="true" /> Refresh
          </button>
        </div>

        <div className="qdv-kpi-grid">
          <article className="qdv-kpi-card">
            <div className="qdv-kpi-top">
              <span className="qdv-kpi-label">Platform</span>
              <span className="qdv-kpi-icon qdv-kpi-icon--gold" aria-hidden="true">
                <ShieldCheck size={18} />
              </span>
            </div>
            <div className="qdv-kpi-value">{developer?.platform || 'Qorvendel'}</div>
            <div className="qdv-kpi-foot">Platform Administration Console</div>
          </article>

          <article className="qdv-kpi-card">
            <div className="qdv-kpi-top">
              <span className="qdv-kpi-label">Active College</span>
              <span className="qdv-kpi-icon" aria-hidden="true">
                <Building2 size={18} />
              </span>
            </div>
            <div className="qdv-kpi-value">{shortCollegeName}</div>
            <div className="qdv-kpi-foot">{fullCollegeName}</div>
          </article>

          <article className="qdv-kpi-card">
            <div className="qdv-kpi-top">
              <span className="qdv-kpi-label">Developer Account</span>
              <span className="qdv-kpi-icon" aria-hidden="true">
                <UserCheck size={18} />
              </span>
            </div>
            <div className="qdv-kpi-value">{developer?.username || user?.username || 'platform.owner'}</div>
            <div className="qdv-kpi-foot">{developer?.fullName || 'Qorvendel Platform Developer'}</div>
          </article>

          <article className="qdv-kpi-card">
            <div className="qdv-kpi-top">
              <span className="qdv-kpi-label">Contact Email</span>
              <span className="qdv-kpi-icon qdv-kpi-icon--gold" aria-hidden="true">
                <Mail size={18} />
              </span>
            </div>
            <div className="qdv-kpi-value qdv-kpi-value--email">
              {developer?.contactEmail || developer?.email || 'qorvendel@gmail.com'}
            </div>
            <div className="qdv-kpi-foot">Platform Support Contact</div>
          </article>
        </div>
      </section>

      <section className="qdv-section" aria-labelledby="qdv-modules-heading">
        <div className="qdv-section-head">
          <div>
            <h2 id="qdv-modules-heading" className="qdv-section-title">
              Administration Modules
            </h2>
            <p className="qdv-section-sub">
              Jump straight to any section also accessible from the left navigation sidebar.
            </p>
          </div>
        </div>

        <div className="qdv-module-grid">
          {WORKSPACE_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.key}
                type="button"
                className="qdv-module-card"
                onClick={() => navigateTab(mod.key)}
              >
                <div className="qdv-module-card-top">
                  <span className="qdv-module-card-icon" aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <ArrowRight size={16} className="qdv-module-card-arrow" aria-hidden="true" />
                </div>
                <span className="qdv-module-card-title">{mod.title}</span>
                <span className="qdv-module-card-desc">{mod.description}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );

  // ── Tab 2: Platform Identity ─────────────────────────────────────────────
  const renderIdentity = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow="Qorvendel Platform"
        title="Platform Identity"
        subtitle="Platform ownership metadata and developer account security controls."
        actions={
          <span className="qdv-badge qdv-badge--gold">
            <ShieldCheck size={13} aria-hidden="true" /> PLATFORM_DEVELOPER
          </span>
        }
      />

      {renderErrorBanner()}

      <div className="qdv-banner qdv-banner--info" role="note">
        <Info size={18} aria-hidden="true" />
        <div className="qdv-banner-body">
          Platform identity belongs to <strong>Qorvendel</strong> and is intentionally separated from{' '}
          <strong>{shortCollegeName}</strong> college branding. Platform account identifiers are managed
          server-side and cannot be changed from this screen.
        </div>
      </div>

      <section className="qdv-card" aria-labelledby="qdv-identity-details-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-identity-details-title" className="qdv-card-title">
              <ShieldCheck size={18} aria-hidden="true" /> Identity Details
            </h2>
            <p className="qdv-card-desc">
              Read-only account record returned by <code>/api/platform-developer/me</code>.
            </p>
          </div>
          <span className={`qdv-badge ${developer?.isActive === false ? 'qdv-badge--danger' : 'qdv-badge--success'}`}>
            {developer?.isActive === false ? 'Inactive' : 'Active Account'}
          </span>
        </div>

        <dl className="qdv-dl">
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Platform Name</dt>
            <dd className="qdv-dl-value">{developer?.platform || 'Qorvendel'}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Company Contact Email</dt>
            <dd className="qdv-dl-value">{developer?.contactEmail || developer?.email || 'qorvendel@gmail.com'}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Developer Login ID</dt>
            <dd className="qdv-dl-value qdv-mono">{developer?.username || user?.username || 'platform.owner'}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Display Name</dt>
            <dd className="qdv-dl-value">{developer?.fullName || user?.fullName || 'Qorvendel Platform Developer'}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Account Created</dt>
            <dd className="qdv-dl-value">
              {formatDateTime(developer?.createdAt) || <span className="value-missing">Not recorded</span>}
            </dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Last Login</dt>
            <dd className="qdv-dl-value">
              {formatDateTime(developer?.lastLoginAt) || <span className="value-missing">Not recorded</span>}
            </dd>
          </div>
        </dl>
      </section>

      <section className="qdv-card" aria-labelledby="qdv-pw-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-pw-title" className="qdv-card-title">
              <KeyRound size={18} aria-hidden="true" /> Change Developer Password
            </h2>
            <p className="qdv-card-desc">
              Updates credentials via the dedicated Platform Developer endpoint and refreshes your active token.
            </p>
          </div>
        </div>

        <form onSubmit={handlePasswordSubmit} noValidate>
          {pwError && (
            <div className="qdv-banner qdv-banner--danger" role="alert" style={{ marginBottom: '1rem' }}>
              <AlertCircle size={18} aria-hidden="true" />
              <div className="qdv-banner-body">{pwError}</div>
            </div>
          )}

          <div className="qdv-form-grid">
            <div className="qdv-field qdv-field--full">
              <label htmlFor="qdv-pw-current" className="qdv-label">
                Current Password <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <div className="qdv-input-wrap">
                <input
                  id="qdv-pw-current"
                  type={showPw.current ? 'text' : 'password'}
                  className="qdv-input"
                  autoComplete="current-password"
                  value={pwForm.currentPassword}
                  onChange={(e) => setPwForm((prev) => ({ ...prev, currentPassword: e.target.value }))}
                  placeholder="Enter your current password"
                />
                <button
                  type="button"
                  className="qdv-input-action"
                  onClick={() => setShowPw((prev) => ({ ...prev, current: !prev.current }))}
                  aria-label={showPw.current ? 'Hide current password' : 'Show current password'}
                >
                  {showPw.current ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-pw-next" className="qdv-label">
                New Password <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <div className="qdv-input-wrap">
                <input
                  id="qdv-pw-next"
                  type={showPw.next ? 'text' : 'password'}
                  className="qdv-input"
                  autoComplete="new-password"
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm((prev) => ({ ...prev, newPassword: e.target.value }))}
                  placeholder="Enter a strong new password"
                />
                <button
                  type="button"
                  className="qdv-input-action"
                  onClick={() => setShowPw((prev) => ({ ...prev, next: !prev.next }))}
                  aria-label={showPw.next ? 'Hide new password' : 'Show new password'}
                >
                  {showPw.next ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-pw-confirm" className="qdv-label">
                Confirm New Password <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <div className="qdv-input-wrap">
                <input
                  id="qdv-pw-confirm"
                  type={showPw.confirm ? 'text' : 'password'}
                  className="qdv-input"
                  autoComplete="new-password"
                  value={pwForm.confirmPassword}
                  onChange={(e) => setPwForm((prev) => ({ ...prev, confirmPassword: e.target.value }))}
                  placeholder="Re-enter the new password"
                />
                <button
                  type="button"
                  className="qdv-input-action"
                  onClick={() => setShowPw((prev) => ({ ...prev, confirm: !prev.confirm }))}
                  aria-label={showPw.confirm ? 'Hide confirmation password' : 'Show confirmation password'}
                >
                  {showPw.confirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>

          <div className="qdv-rules" aria-label="Password requirements">
            {pwRules.map((rule) => (
              <span key={rule.label} className={`qdv-rule ${rule.pass ? 'qdv-rule--pass' : ''}`}>
                {rule.pass ? <CheckCircle2 size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                {rule.label}
              </span>
            ))}
          </div>

          <div className="qdv-form-footer">
            <span className="qdv-help">Password strength is also verified by the backend API.</span>
            <div className="qdv-form-actions">
              <button
                type="button"
                className="qdv-btn qdv-btn-secondary"
                disabled={pwSaving}
                onClick={() => {
                  setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                  setPwError(null);
                }}
              >
                Clear
              </button>
              <button type="submit" className="qdv-btn qdv-btn-primary" disabled={pwSaving}>
                {pwSaving ? <Loader2 size={15} className="qdv-spin" aria-hidden="true" /> : <KeyRound size={15} aria-hidden="true" />}
                {pwSaving ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );

  // ── Tab 3: College Branding ──────────────────────────────────────────────
  const renderBranding = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow={`Active College · ${shortCollegeName}`}
        title="College Branding"
        subtitle="Configure the institution name, affiliation, contact details, and header title displayed across the portal."
        actions={
          <>
            {isBrandingDirty && <span className="qdv-badge qdv-badge--warning">Unsaved changes</span>}
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary qdv-btn-sm"
              onClick={() => void loadConsoleData()}
            >
              <RefreshCcw size={14} aria-hidden="true" /> Reload
            </button>
          </>
        }
      />

      {renderErrorBanner()}

      <section className="qdv-card" aria-labelledby="qdv-branding-form-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-branding-form-title" className="qdv-card-title">
              <Building2 size={18} aria-hidden="true" /> Institutional Identity Fields
            </h2>
            <p className="qdv-card-desc">
              Changes are saved to the active College Configuration and reflected immediately in the top header.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (validateBranding()) setConfirmKind('branding');
          }}
          noValidate
        >
          <div className="qdv-form-grid">
            <div className="qdv-field">
              <label htmlFor="qdv-college-name" className="qdv-label">
                College Full Name <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <input
                id="qdv-college-name"
                type="text"
                className={`qdv-input ${brandingErrors.collegeName ? 'qdv-input--error' : ''}`}
                value={brandingDraft.collegeName}
                onChange={(e) => {
                  setBrandingDraft((prev) => ({ ...prev, collegeName: e.target.value }));
                  if (brandingErrors.collegeName) {
                    setBrandingErrors((prev) => ({ ...prev, collegeName: '' }));
                  }
                }}
              />
              {brandingErrors.collegeName && <span className="qdv-error-text">{brandingErrors.collegeName}</span>}
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-college-short" className="qdv-label">
                College Short Name <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <input
                id="qdv-college-short"
                type="text"
                maxLength={20}
                className={`qdv-input ${brandingErrors.collegeShortName ? 'qdv-input--error' : ''}`}
                value={brandingDraft.collegeShortName}
                onChange={(e) => {
                  setBrandingDraft((prev) => ({ ...prev, collegeShortName: e.target.value.toUpperCase() }));
                  if (brandingErrors.collegeShortName) {
                    setBrandingErrors((prev) => ({ ...prev, collegeShortName: '' }));
                  }
                }}
              />
              <span className="qdv-help">Stored in uppercase (e.g. KSRCE).</span>
              {brandingErrors.collegeShortName && <span className="qdv-error-text">{brandingErrors.collegeShortName}</span>}
            </div>

            <div className="qdv-field qdv-field--full">
              <label htmlFor="qdv-affiliation" className="qdv-label">
                University Affiliation
              </label>
              <input
                id="qdv-affiliation"
                type="text"
                className="qdv-input"
                value={brandingDraft.universityAffiliation}
                onChange={(e) => setBrandingDraft((prev) => ({ ...prev, universityAffiliation: e.target.value }))}
              />
            </div>

            <div className="qdv-field qdv-field--full">
              <label htmlFor="qdv-address" className="qdv-label">
                College Address
              </label>
              <textarea
                id="qdv-address"
                className="qdv-textarea"
                value={brandingDraft.collegeAddress}
                onChange={(e) => setBrandingDraft((prev) => ({ ...prev, collegeAddress: e.target.value }))}
              />
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-website" className="qdv-label">
                College Website
              </label>
              <input
                id="qdv-website"
                type="url"
                className={`qdv-input ${brandingErrors.collegeWebsite ? 'qdv-input--error' : ''}`}
                placeholder="https://ksrce.ac.in/"
                value={brandingDraft.collegeWebsite}
                onChange={(e) => {
                  setBrandingDraft((prev) => ({ ...prev, collegeWebsite: e.target.value }));
                  if (brandingErrors.collegeWebsite) {
                    setBrandingErrors((prev) => ({ ...prev, collegeWebsite: '' }));
                  }
                }}
              />
              {brandingErrors.collegeWebsite && <span className="qdv-error-text">{brandingErrors.collegeWebsite}</span>}
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-contact-email" className="qdv-label">
                Contact Email
              </label>
              <input
                id="qdv-contact-email"
                type="email"
                className={`qdv-input ${brandingErrors.contactEmail ? 'qdv-input--error' : ''}`}
                value={brandingDraft.contactEmail}
                onChange={(e) => {
                  setBrandingDraft((prev) => ({ ...prev, contactEmail: e.target.value }));
                  if (brandingErrors.contactEmail) {
                    setBrandingErrors((prev) => ({ ...prev, contactEmail: '' }));
                  }
                }}
              />
              {brandingErrors.contactEmail && <span className="qdv-error-text">{brandingErrors.contactEmail}</span>}
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-contact-phone" className="qdv-label">
                Contact Phone
              </label>
              <input
                id="qdv-contact-phone"
                type="tel"
                className="qdv-input"
                placeholder="Optional institutional phone number"
                value={brandingDraft.contactPhone}
                onChange={(e) => setBrandingDraft((prev) => ({ ...prev, contactPhone: e.target.value }))}
              />
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-browser-title" className="qdv-label">
                Browser & Header Title
              </label>
              <input
                id="qdv-browser-title"
                type="text"
                className="qdv-input"
                value={brandingDraft.browserTitle}
                onChange={(e) => setBrandingDraft((prev) => ({ ...prev, browserTitle: e.target.value }))}
              />
              <span className="qdv-help">Shown as the application subtitle in the top navigation bar.</span>
            </div>
          </div>

          <div className="qdv-form-footer">
            <span className="qdv-help">
              Last updated: {formatDateTime(config.updatedAt) || 'Default configuration'}
            </span>
            <div className="qdv-form-actions">
              <button
                type="button"
                className="qdv-btn qdv-btn-secondary"
                disabled={!isBrandingDirty || saving}
                onClick={resetBranding}
              >
                <RotateCcw size={15} aria-hidden="true" /> Cancel
              </button>
              <button
                type="submit"
                className="qdv-btn qdv-btn-primary"
                disabled={!isBrandingDirty || saving}
              >
                <Save size={15} aria-hidden="true" /> Save Branding
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );

  // ── Tab 4: Logo Management ───────────────────────────────────────────────
  const renderLogo = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow={`Brand Assets · ${shortCollegeName}`}
        title="Logo Management"
        subtitle="Inspect how the active institutional emblem renders on light and navy surfaces, update asset paths, or validate a candidate image."
        actions={isLogoDirty ? <span className="qdv-badge qdv-badge--warning">Unsaved path changes</span> : undefined}
      />

      {renderErrorBanner()}

      <section className="qdv-card" aria-labelledby="qdv-logo-preview-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-logo-preview-title" className="qdv-card-title">
              <FileImage size={18} aria-hidden="true" /> Live Emblem Preview
            </h2>
            <p className="qdv-card-desc">
              {localLogoPreview
                ? `Previewing local candidate: ${localLogoPreview.name} (${localLogoPreview.width}×${localLogoPreview.height}px, ${localLogoPreview.sizeKb} KB).`
                : `Showing configured asset path: ${logoDraft.logoUrl || '/ksrce-logo.png'}`}
            </p>
          </div>
          {localLogoPreview && (
            <button type="button" className="qdv-btn qdv-btn-secondary qdv-btn-sm" onClick={clearLocalLogoPreview}>
              <RotateCcw size={14} aria-hidden="true" /> Clear Local Preview
            </button>
          )}
        </div>

        <div className="qdv-logo-grid">
          <div className="qdv-logo-stage qdv-logo-stage--light">
            <span className="qdv-logo-stage-label">Light Card / Document Surface</span>
            <div className="qdv-logo-box">
              <img
                src={effectiveLogoSrc}
                alt={`${shortCollegeName} logo on light background`}
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith('/ksrce-logo.png')) {
                    e.currentTarget.src = '/ksrce-logo.png';
                  }
                }}
              />
              <div>
                <div className="qdv-logo-mock-title" style={{ color: '#0B2545' }}>
                  {fullCollegeName}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#64748B', marginTop: 2 }}>
                  Official Report Header
                </div>
              </div>
            </div>
          </div>

          <div className="qdv-logo-stage qdv-logo-stage--dark">
            <span className="qdv-logo-stage-label">Top Navigation Bar (Navy)</span>
            <div className="qdv-logo-box">
              <img
                src={effectiveLogoSrc}
                alt={`${shortCollegeName} logo on dark navy header`}
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith('/ksrce-logo.png')) {
                    e.currentTarget.src = '/ksrce-logo.png';
                  }
                }}
              />
              <div>
                <div className="qdv-logo-mock-title" style={{ color: '#FFFFFF' }}>
                  {fullCollegeName}
                </div>
                <div className="qdv-logo-mock-sub">{displaySubtitle}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="qdv-card" aria-labelledby="qdv-logo-validate-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-logo-validate-title" className="qdv-card-title">
              <Upload size={18} aria-hidden="true" /> Candidate Image Validator
            </h2>
            <p className="qdv-card-desc">
              Test a replacement image locally (PNG, JPEG, WebP, or SVG up to 2 MB) to inspect dimensions and contrast.
            </p>
          </div>
        </div>

        <div className="qdv-banner qdv-banner--info" role="note" style={{ marginBottom: '1rem' }}>
          <Info size={18} aria-hidden="true" />
          <div className="qdv-banner-body">
            Direct binary logo file upload is not yet exposed by the backend API. Files selected here are
            validated and previewed strictly in your browser; to persist a replacement emblem, place the file
            under public assets or hosted storage and save its path below.
          </div>
        </div>

        <label className="qdv-dropzone" htmlFor="qdv-logo-file">
          <Upload size={26} aria-hidden="true" style={{ color: 'var(--color-gold-600)' }} />
          <span style={{ fontWeight: 700, color: 'var(--heading)' }}>
            Choose a logo image to validate and preview
          </span>
          <span className="qdv-help">Accepted: PNG, JPEG, WebP, SVG · Maximum size: 2 MB</span>
          <input
            ref={logoInputRef}
            id="qdv-logo-file"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            className="sr-only"
            onChange={(e) => handleLocalLogoChange(e.target.files?.[0] || null)}
          />
        </label>

        {localLogoError && (
          <div className="qdv-banner qdv-banner--danger" role="alert" style={{ marginTop: '0.9rem' }}>
            <AlertCircle size={18} aria-hidden="true" />
            <div className="qdv-banner-body">{localLogoError}</div>
          </div>
        )}

        {localLogoPreview && (
          <div className="qdv-banner qdv-banner--success" role="status" style={{ marginTop: '0.9rem' }}>
            <CheckCircle2 size={18} aria-hidden="true" />
            <div className="qdv-banner-body">
              <strong>Valid image for local preview:</strong> {localLogoPreview.name} ·{' '}
              {localLogoPreview.width}×{localLogoPreview.height}px · {localLogoPreview.sizeKb} KB ·{' '}
              {localLogoPreview.type}.
            </div>
          </div>
        )}
      </section>

      <section className="qdv-card" aria-labelledby="qdv-logo-paths-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-logo-paths-title" className="qdv-card-title">
              <Globe size={18} aria-hidden="true" /> Configured Asset Paths
            </h2>
            <p className="qdv-card-desc">
              Save root-relative static paths (e.g. <code>/ksrce-logo.png</code>) or HTTPS URLs via{' '}
              <code>PUT /api/platform-developer/college-config</code>.
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (validateLogoPaths()) setConfirmKind('logo');
          }}
          noValidate
        >
          <div className="qdv-form-grid">
            <div className="qdv-field">
              <label htmlFor="qdv-logo-url" className="qdv-label">
                Logo URL / Path <span className="qdv-required" aria-hidden="true">*</span>
              </label>
              <input
                id="qdv-logo-url"
                type="text"
                className={`qdv-input qdv-mono ${logoPathErrors.logoUrl ? 'qdv-input--error' : ''}`}
                value={logoDraft.logoUrl}
                onChange={(e) => {
                  setLogoDraft((prev) => ({ ...prev, logoUrl: e.target.value }));
                  if (logoPathErrors.logoUrl) setLogoPathErrors((prev) => ({ ...prev, logoUrl: '' }));
                }}
              />
              {logoPathErrors.logoUrl && <span className="qdv-error-text">{logoPathErrors.logoUrl}</span>}
            </div>

            <div className="qdv-field">
              <label htmlFor="qdv-favicon-url" className="qdv-label">
                Favicon URL / Path
              </label>
              <input
                id="qdv-favicon-url"
                type="text"
                className={`qdv-input qdv-mono ${logoPathErrors.faviconUrl ? 'qdv-input--error' : ''}`}
                placeholder="Optional (e.g. /pwa-192x192.png)"
                value={logoDraft.faviconUrl}
                onChange={(e) => {
                  setLogoDraft((prev) => ({ ...prev, faviconUrl: e.target.value }));
                  if (logoPathErrors.faviconUrl) setLogoPathErrors((prev) => ({ ...prev, faviconUrl: '' }));
                }}
              />
              {logoPathErrors.faviconUrl && <span className="qdv-error-text">{logoPathErrors.faviconUrl}</span>}
            </div>
          </div>

          <div className="qdv-form-footer">
            <span className="qdv-help">
              The topbar automatically falls back to <code>/ksrce-logo.png</code> if a custom path fails to load.
            </span>
            <div className="qdv-form-actions">
              <button
                type="button"
                className="qdv-btn qdv-btn-secondary"
                disabled={!isLogoDirty || saving}
                onClick={() => {
                  setLogoDraft({
                    logoUrl: config.logoUrl || '/ksrce-logo.png',
                    faviconUrl: config.faviconUrl || '',
                  });
                  setLogoPathErrors({});
                }}
              >
                <RotateCcw size={15} aria-hidden="true" /> Cancel
              </button>
              <button
                type="submit"
                className="qdv-btn qdv-btn-primary"
                disabled={!isLogoDirty || saving}
              >
                <Save size={15} aria-hidden="true" /> Save Asset Paths
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );

  // ── Tab 5: Color & Template ──────────────────────────────────────────────
  const renderColors = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow="Design Tokens"
        title="Color & Template"
        subtitle="Select an institutional preset or tune individual hex color tokens before previewing or saving."
        actions={
          <>
            {isThemeDirty && <span className="qdv-badge qdv-badge--warning">Unsaved draft</span>}
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary qdv-btn-sm"
              onClick={() => navigateTab('theme')}
            >
              <Layers size={14} aria-hidden="true" /> Open Theme Preview
            </button>
          </>
        }
      />

      {renderErrorBanner()}

      <section className="qdv-card" aria-labelledby="qdv-presets-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-presets-title" className="qdv-card-title">
              <Palette size={18} aria-hidden="true" /> Theme Presets
            </h2>
            <p className="qdv-card-desc">
              Selecting a preset updates your draft only. Nothing changes globally until you confirm Apply.
            </p>
          </div>
        </div>

        <div className="qdv-preset-grid">
          {presets.map((preset) => {
            const isSelected = matchedDraftPresetKey === preset.key;
            const isSaved = matchedActivePresetKey === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                className={`qdv-preset-card ${isSelected ? 'qdv-preset-card--selected' : ''}`}
                aria-pressed={isSelected}
                onClick={() => {
                  setThemeDraft(presetToTheme(preset));
                  setThemeErrors({});
                }}
              >
                <div className="qdv-preset-head">
                  <span className="qdv-preset-name">{preset.label}</span>
                  {isSaved ? (
                    <span className="qdv-badge qdv-badge--success">Active</span>
                  ) : isSelected ? (
                    <span className="qdv-badge qdv-badge--gold">Draft</span>
                  ) : null}
                </div>
                <div className="qdv-swatch-bar" aria-hidden="true">
                  {[
                    preset.primary,
                    preset.secondary,
                    preset.accent,
                    preset.background,
                    preset.surface,
                    preset.text,
                  ].map((hex, idx) => (
                    <span key={`${preset.key}-${idx}`} className="qdv-swatch-chip" style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <span className="qdv-help">
                  {isSelected ? 'Loaded in draft' : 'Select to load into draft'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="qdv-card" aria-labelledby="qdv-tokens-title">
        <div className="qdv-card-header">
          <div>
            <h2 id="qdv-tokens-title" className="qdv-card-title">
              <Palette size={18} aria-hidden="true" /> Custom Hex Tokens
            </h2>
            <p className="qdv-card-desc">
              Fine-tune all six College Branding theme tokens (<code>#RRGGBB</code> format).
            </p>
          </div>
          <button
            type="button"
            className="qdv-btn qdv-btn-secondary qdv-btn-sm"
            onClick={() => void handleServerColorValidation()}
            disabled={validatingColors}
          >
            {validatingColors ? <Loader2 size={14} className="qdv-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
            Validate with Server
          </button>
        </div>

        <div className="qdv-color-grid">
          {COLOR_FIELDS.map((field) => {
            const val = themeDraft[field.key];
            const safePickerVal = isValidHex(val) ? val : '#0B2545';
            return (
              <div key={field.key} className="qdv-field">
                <label htmlFor={`qdv-color-${field.key}`} className="qdv-label">
                  {field.label}
                </label>
                <div className="qdv-color-row">
                  <input
                    type="color"
                    aria-label={`${field.label} color picker`}
                    className="qdv-color-native"
                    value={safePickerVal}
                    onChange={(e) => {
                      const nextHex = e.target.value.toUpperCase();
                      setThemeDraft((prev) => ({ ...prev, [field.key]: nextHex }));
                      if (themeErrors[field.key]) setThemeErrors((prev) => ({ ...prev, [field.key]: '' }));
                    }}
                  />
                  <input
                    id={`qdv-color-${field.key}`}
                    type="text"
                    maxLength={7}
                    className={`qdv-input qdv-mono ${themeErrors[field.key] ? 'qdv-input--error' : ''}`}
                    value={val}
                    onChange={(e) => {
                      setThemeDraft((prev) => ({ ...prev, [field.key]: e.target.value.toUpperCase() }));
                      if (themeErrors[field.key]) setThemeErrors((prev) => ({ ...prev, [field.key]: '' }));
                    }}
                  />
                </div>
                <span className="qdv-help">{field.help}</span>
                {themeErrors[field.key] && <span className="qdv-error-text">{themeErrors[field.key]}</span>}
              </div>
            );
          })}
        </div>

        <div className="qdv-contrast-grid" aria-label="Contrast ratios">
          {contrastChecks.map((item) => (
            <div key={item.label} className="qdv-contrast-item">
              <span>
                <strong>{item.label}</strong>
                <br />
                <span className="qdv-help">
                  {item.ratio === null ? 'Invalid hex' : `${item.ratio.toFixed(2)}:1`}
                </span>
              </span>
              <span className={`qdv-badge qdv-badge--${item.tone}`}>{item.grade}</span>
            </div>
          ))}
        </div>

        <div className="qdv-form-footer">
          <span className="qdv-help">
            {isThemeDirty ? 'Unsaved draft differs from active college theme.' : 'Matches active saved theme.'}
          </span>
          <div className="qdv-form-actions">
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary"
              disabled={!isThemeDirty || saving}
              onClick={resetThemeDraft}
            >
              <RotateCcw size={15} aria-hidden="true" /> Reset
            </button>
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary"
              onClick={() => navigateTab('theme')}
            >
              <Layers size={15} aria-hidden="true" /> Preview
            </button>
            <button
              type="button"
              className="qdv-btn qdv-btn-primary"
              disabled={!isThemeDirty || saving}
              onClick={() => {
                if (validateThemeLocal()) setConfirmKind('theme');
              }}
            >
              <Save size={15} aria-hidden="true" /> Apply Theme
            </button>
          </div>
        </div>
      </section>
    </div>
  );

  // ── Tab 6: Theme Preview ─────────────────────────────────────────────────
  const renderThemePreview = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow="Scoped Sandbox"
        title="Theme Preview"
        subtitle="Preview how the selected draft palette renders across light and dark institutional surfaces before saving globally."
        actions={
          <span className={`qdv-badge ${isThemeDirty ? 'qdv-badge--warning' : 'qdv-badge--success'}`}>
            {isThemeDirty ? 'Draft Preview' : 'Active Saved Theme'}
          </span>
        }
      />

      {renderErrorBanner()}

      {isThemeDirty && (
        <div className="qdv-banner qdv-banner--warning" role="status">
          <Info size={18} aria-hidden="true" />
          <div className="qdv-banner-body">
            Preview mode is active. These draft colors are confined to the preview frames below and have not
            been saved to the live college configuration.
          </div>
        </div>
      )}

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div className="qdv-seg-group" role="group" aria-label="Preview mode">
            <button
              type="button"
              className={`qdv-seg-btn ${previewMode === 'light' ? 'qdv-seg-btn--active' : ''}`}
              aria-pressed={previewMode === 'light'}
              onClick={() => setPreviewMode('light')}
            >
              <Sun size={14} aria-hidden="true" /> Light
            </button>
            <button
              type="button"
              className={`qdv-seg-btn ${previewMode === 'dark' ? 'qdv-seg-btn--active' : ''}`}
              aria-pressed={previewMode === 'dark'}
              onClick={() => setPreviewMode('dark')}
            >
              <Moon size={14} aria-hidden="true" /> Dark
            </button>
            <button
              type="button"
              className={`qdv-seg-btn ${previewMode === 'split' ? 'qdv-seg-btn--active' : ''}`}
              aria-pressed={previewMode === 'split'}
              onClick={() => setPreviewMode('split')}
            >
              <Layers size={14} aria-hidden="true" /> Side-by-Side
            </button>
          </div>

          <div className="qdv-form-actions">
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary qdv-btn-sm"
              onClick={() => navigateTab('colors')}
            >
              <Palette size={14} aria-hidden="true" /> Customize Colors
            </button>
            {isThemeDirty && (
              <>
                <button
                  type="button"
                  className="qdv-btn qdv-btn-secondary qdv-btn-sm"
                  onClick={resetThemeDraft}
                >
                  <RotateCcw size={14} aria-hidden="true" /> Cancel Preview
                </button>
                <button
                  type="button"
                  className="qdv-btn qdv-btn-primary qdv-btn-sm"
                  onClick={() => {
                    if (validateThemeLocal()) setConfirmKind('theme');
                  }}
                >
                  <Save size={14} aria-hidden="true" /> Apply Theme
                </button>
              </>
            )}
          </div>
        </div>

        <div className={`qdv-preview-grid ${previewMode === 'split' ? 'qdv-preview-grid--split' : ''}`}>
          {(previewMode === 'light' || previewMode === 'split') && renderPreviewFrame('light')}
          {(previewMode === 'dark' || previewMode === 'split') && renderPreviewFrame('dark')}
        </div>

        <div className="qdv-form-footer" style={{ marginTop: '1.25rem' }}>
          <span className="qdv-help">Quick switch preset inside preview:</span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {presets.map((preset) => (
              <button
                key={preset.key}
                type="button"
                className={`qdv-btn qdv-btn-sm ${
                  matchedDraftPresetKey === preset.key ? 'qdv-btn-primary' : 'qdv-btn-secondary'
                }`}
                onClick={() => {
                  setThemeDraft(presetToTheme(preset));
                  setThemeErrors({});
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  );

  // ── Tab 7: College Configuration ─────────────────────────────────────────
  const renderCollegeConfig = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow="Active Instance"
        title="College Configuration"
        subtitle="Consolidated read-only snapshot of the currently active college configuration and runtime isolation details."
        actions={
          <button
            type="button"
            className="qdv-btn qdv-btn-secondary qdv-btn-sm"
            onClick={() => void loadConsoleData()}
          >
            <RefreshCcw size={14} aria-hidden="true" /> Refresh
          </button>
        }
      />

      {renderErrorBanner()}

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div>
            <h2 className="qdv-card-title">
              <Monitor size={18} aria-hidden="true" /> Active College Record
            </h2>
            <p className="qdv-card-desc">
              Values loaded from <code>/api/platform-developer/college-config</code>.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className={`qdv-badge ${config.isActive === false ? 'qdv-badge--danger' : 'qdv-badge--success'}`}>
              {config.isActive === false ? 'Inactive' : 'Active'}
            </span>
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary qdv-btn-sm"
              onClick={() => navigateTab('branding')}
            >
              Edit Branding
            </button>
          </div>
        </div>

        <dl className="qdv-dl">
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Configuration ID</dt>
            <dd className="qdv-dl-value qdv-mono">
              {config._id || <span className="value-missing">Not assigned</span>}
            </dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">College Short Name</dt>
            <dd className="qdv-dl-value">{shortCollegeName}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">College Full Name</dt>
            <dd className="qdv-dl-value">{fullCollegeName}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Browser Title</dt>
            <dd className="qdv-dl-value">{config.browserTitle || <span className="value-missing">Not set</span>}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Website</dt>
            <dd className="qdv-dl-value">
              {safeHref(config.collegeWebsite) ? (
                <a href={safeHref(config.collegeWebsite)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--primary)' }}>
                  {config.collegeWebsite}
                </a>
              ) : (
                <span className="value-missing">Not set</span>
              )}
            </dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Contact Email</dt>
            <dd className="qdv-dl-value">{config.contactEmail || <span className="value-missing">Not set</span>}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Logo Asset Path</dt>
            <dd className="qdv-dl-value qdv-mono">{config.logoUrl || '/ksrce-logo.png'}</dd>
          </div>
          <div className="qdv-dl-item">
            <dt className="qdv-dl-label">Last Updated</dt>
            <dd className="qdv-dl-value">
              {formatDateTime(config.updatedAt) || <span className="value-missing">Not recorded</span>}
            </dd>
          </div>
        </dl>
      </section>

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div>
            <h2 className="qdv-card-title">
              <Palette size={18} aria-hidden="true" /> Active Theme Tokens
            </h2>
            <p className="qdv-card-desc">Saved hex colors for {shortCollegeName}.</p>
          </div>
          <button
            type="button"
            className="qdv-btn qdv-btn-secondary qdv-btn-sm"
            onClick={() => navigateTab('colors')}
          >
            Edit Theme
          </button>
        </div>

        <div className="qdv-color-grid">
          {COLOR_FIELDS.map((field) => (
            <div key={field.key} className="qdv-contrast-item">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                <span
                  aria-hidden="true"
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 6,
                    backgroundColor: activeTheme[field.key],
                    border: '1px solid rgba(15,23,42,0.18)',
                    flexShrink: 0,
                  }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.8rem' }}>{field.label}</div>
                  <div className="qdv-mono qdv-help">{activeTheme[field.key]}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );

  // ── Tab 8: Future Deployment ─────────────────────────────────────────────
  const renderDeployment = () => (
    <div className="qdv-shell">
      <PageHeader
        eyebrow="Architecture"
        title="Future Deployment"
        subtitle="Isolated per-college deployment model and onboarding checklist for future institutions."
      />

      {renderErrorBanner()}

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div>
            <h2 className="qdv-card-title">
              <Server size={18} aria-hidden="true" /> Deployment Model
            </h2>
            <p className="qdv-card-desc">
              One physical host running an isolated application instance, storage directory, and environment
              configuration for each onboarded college.
            </p>
          </div>
          <span className="qdv-badge qdv-badge--gold">1 Active Deployment</span>
        </div>

        <div className="qdv-table-wrap">
          <table className="qdv-table">
            <thead>
              <tr>
                <th>College</th>
                <th>Short Name</th>
                <th>Status</th>
                <th>Configuration ID</th>
                <th>Instance Scope</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>{fullCollegeName}</strong>
                </td>
                <td>{shortCollegeName}</td>
                <td>
                  <span className="qdv-badge qdv-badge--success">Active</span>
                </td>
                <td className="qdv-mono">
                  {config._id || <span className="value-missing">Default</span>}
                </td>
                <td>Primary single-college deployment</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div>
            <h2 className="qdv-card-title">
              <Building2 size={18} aria-hidden="true" /> Additional Colleges
            </h2>
            <p className="qdv-card-desc">
              No additional colleges are provisioned in this installation.
            </p>
          </div>
        </div>

        <div className="qdv-empty">
          <Server size={28} aria-hidden="true" />
          <div style={{ fontWeight: 700, color: 'var(--heading)' }}>
            No future college deployments configured yet
          </div>
          <p className="qdv-help" style={{ maxWidth: '58ch', margin: 0 }}>
            {shortCollegeName} is the only active college in this environment. When another college is
            approved, deploy a separate instance using its own environment configuration, port, data path,
            and uploads path rather than sharing this instance&apos;s records.
          </p>
        </div>
      </section>

      <section className="qdv-card">
        <div className="qdv-card-header">
          <div>
            <h2 className="qdv-card-title">
              <CheckCircle2 size={18} aria-hidden="true" /> Per-College Onboarding Checklist
            </h2>
            <p className="qdv-card-desc">
              Configuration requirements before launching any additional college deployment.
            </p>
          </div>
        </div>

        <div className="qdv-checklist">
          {ONBOARDING_CHECKLIST.map((step, index) => (
            <div key={step.title} className="qdv-checklist-item">
              <span className="qdv-checklist-num" aria-hidden="true">
                {index + 1}
              </span>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--heading)' }}>
                  {step.title}
                </div>
                <p className="qdv-help" style={{ margin: '0.2rem 0 0' }}>
                  {step.detail}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );

  const renderActiveView = () => {
    switch (currentTab) {
      case 'identity':
        return renderIdentity();
      case 'branding':
        return renderBranding();
      case 'logo':
        return renderLogo();
      case 'colors':
        return renderColors();
      case 'theme':
        return renderThemePreview();
      case 'college':
        return renderCollegeConfig();
      case 'deployment':
        return renderDeployment();
      case 'overview':
      default:
        return renderOverview();
    }
  };

  const confirmCopy =
    confirmKind === 'branding'
      ? {
          title: 'Confirm College Branding Update',
          body: `Apply these branding changes globally for ${brandingDraft.collegeShortName.trim().toUpperCase() || shortCollegeName}? All active portal headers will reflect the updated institution details immediately.`,
          action: 'Save Branding',
        }
      : confirmKind === 'logo'
      ? {
          title: 'Confirm Logo Path Update',
          body: `Save logo asset path "${logoDraft.logoUrl.trim()}"${logoDraft.faviconUrl.trim() ? ` and favicon "${logoDraft.faviconUrl.trim()}"` : ''} globally for ${shortCollegeName}?`,
          action: 'Save Asset Paths',
        }
      : {
          title: 'Apply Theme Configuration',
          body: `Persist the selected 6-token color palette globally in College Configuration for ${shortCollegeName}?`,
          action: 'Apply Theme',
        };

  return (
    <>
      {renderActiveView()}

      <Modal
        isOpen={confirmKind !== null}
        onClose={() => {
          if (!saving) setConfirmKind(null);
        }}
        title={confirmCopy.title}
        maxWidth="520px"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', width: '100%' }}>
            <button
              type="button"
              className="qdv-btn qdv-btn-secondary"
              onClick={() => setConfirmKind(null)}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="button"
              className="qdv-btn qdv-btn-primary"
              onClick={() => void executeConfirmedSave()}
              disabled={saving}
            >
              {saving ? <Loader2 size={15} className="qdv-spin" aria-hidden="true" /> : <Save size={15} aria-hidden="true" />}
              {saving ? 'Saving...' : confirmCopy.action}
            </button>
          </div>
        }
      >
        <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          {confirmCopy.body}
        </p>
        <p className="qdv-help" style={{ marginTop: '0.75rem', marginBottom: 0 }}>
          This change is written via <code>PUT /api/platform-developer/college-config</code> and recorded in the audit log.
        </p>
      </Modal>
    </>
  );
};

export default DeveloperDashboard;
