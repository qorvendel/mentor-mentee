import { Request, Response } from 'express';
import { CollegeConfig, User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { isValidId, toLocalId } from '../../services/localId.js';

/**
 * Default KSRCE college configuration, initialized from the actual college
 * details and official logo assets already present in the repository.
 * Qorvendel platform identity is kept separate from KSRCE college details.
 */
const KSRCE_DEFAULT_CONFIG = {
  collegeName: 'K.S.R. College of Engineering (Autonomous)',
  collegeShortName: 'KSRCE',
  collegeAddress:
    'K.S.R. Kalvi Nagar, Tiruchengode – 637 215, Namakkal District, Tamil Nadu',
  collegeWebsite: 'https://ksrce.ac.in/',
  universityAffiliation:
    'Approved by AICTE, New Delhi & Affiliated to Anna University, Chennai',
  contactEmail: 'qorvendel@gmail.com',
  contactPhone: null,
  browserTitle: 'KSRCE Digital Mentor–Mentee Management System',
  faviconUrl: null,
  logoUrl: '/ksrce-logo.png',
  theme: {
    primaryColor: '#0B2545',
    secondaryColor: '#13315C',
    accentColor: '#C59B27',
    backgroundColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
};

/**
 * Get the active college configuration (public read).
 * Returns the KSRCE configuration, initializing it on first read if absent.
 */
export async function getCollegeConfig(_req: Request, res: Response) {
  try {
    let config = await CollegeConfig.findOne({ isActive: true });

    if (!config) {
      // Initialize KSRCE configuration on first read (idempotent).
      config = await CollegeConfig.create({
        ...KSRCE_DEFAULT_CONFIG,
        isActive: true,
        updatedBy: null,
      });
    }

    return sendSuccess(res, config, 'College configuration retrieved.');
  } catch (err: any) {
    console.error('getCollegeConfig error:', err);
    return sendError(res, 'Failed to fetch college configuration.', 500);
  }
}

const ALLOWED_CONFIG_FIELDS = [
  'collegeName',
  'collegeShortName',
  'collegeAddress',
  'collegeWebsite',
  'universityAffiliation',
  'contactEmail',
  'contactPhone',
  'browserTitle',
  'faviconUrl',
  'logoUrl',
  'theme',
] as const;

const THEME_COLOR_FIELDS = [
  'primaryColor',
  'secondaryColor',
  'accentColor',
  'backgroundColor',
  'surfaceColor',
  'textColor',
] as const;

function sanitizeConfigUrl(value: unknown, field: string): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === '') return { ok: true, value: null };
  if (typeof value !== 'string') return { ok: false, error: `${field} must be a valid URL string.` };
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500 || /[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { ok: false, error: `${field} contains invalid characters or exceeds maximum length.` };
  }
  // Allow strict same-origin relative paths (reject protocol-relative `//` and backslash `/\`).
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('\\')) {
      return { ok: false, error: `${field} relative path is invalid.` };
    }
    return { ok: true, value: trimmed };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: `${field} must use http://, https://, or a relative path.` };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: `${field} must be a valid http://, https://, or relative URL.` };
  }
}

function validateAndSanitizeConfigUpdates(updates: any): { ok: true; sanitized: Record<string, any> } | { ok: false; error: string } {
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return { ok: false, error: 'Configuration payload must be a JSON object.' };
  }
  const sanitized: Record<string, any> = {};

  for (const field of ALLOWED_CONFIG_FIELDS) {
    if (updates[field] === undefined) continue;
    const raw = updates[field];

    if (field === 'collegeWebsite' || field === 'faviconUrl' || field === 'logoUrl') {
      const check = sanitizeConfigUrl(raw, field);
      if (!check.ok) return check;
      sanitized[field] = check.value;
      continue;
    }

    if (field === 'theme') {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return { ok: false, error: 'theme must be an object containing valid hex colors.' };
      }
      const nextTheme: Record<string, string> = {};
      for (const colorKey of THEME_COLOR_FIELDS) {
        if (raw[colorKey] === undefined) continue;
        if (!isValidHexColor(raw[colorKey])) {
          return { ok: false, error: `theme.${colorKey} must be a valid hex color (e.g. #0B2545).` };
        }
        nextTheme[colorKey] = raw[colorKey];
      }
      sanitized.theme = nextTheme;
      continue;
    }

    if (raw === null) {
      sanitized[field] = null;
      continue;
    }
    if (typeof raw !== 'string') {
      return { ok: false, error: `${field} must be a string.` };
    }
    const trimmed = raw.trim();
    if (trimmed.length > 500) {
      return { ok: false, error: `${field} must not exceed 500 characters.` };
    }
    sanitized[field] = trimmed;
  }

  return { ok: true, sanitized };
}

/**
 * Update college configuration (Platform Developer only).
 * Supports partial updates. Only PLATFORM_DEVELOPER may modify branding.
 */
export async function updateCollegeConfig(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.PLATFORM_DEVELOPER) {
    return sendError(res, 'Platform Developer access required.', 403);
  }

  const parsed = validateAndSanitizeConfigUpdates(req.body);
  if (!parsed.ok) {
    return sendError(res, parsed.error, 400);
  }
  const sanitized = parsed.sanitized;

  try {
    let config = await CollegeConfig.findOne({ isActive: true });

    if (!config) {
      config = await CollegeConfig.create({
        ...KSRCE_DEFAULT_CONFIG,
        ...sanitized,
        theme: {
          ...KSRCE_DEFAULT_CONFIG.theme,
          ...(sanitized.theme || {}),
        },
        isActive: true,
        updatedBy: req.user.id,
      });
    } else {
      for (const [field, value] of Object.entries(sanitized)) {
        if (field === 'theme') {
          config.theme = {
            ...KSRCE_DEFAULT_CONFIG.theme,
            ...(config.theme || {}),
            ...value,
          };
        } else {
          (config as any)[field] = value;
        }
      }

      config.updatedBy = req.user.id;
      await config.save();
    }

    await logAudit({
      userId: req.user.id,
      action: 'UPDATE_COLLEGE_CONFIG',
      entity: 'COLLEGE_CONFIG',
      entityId: config._id.toString(),
      details: {
        collegeShortName: config.collegeShortName,
        updatedFields: Object.keys(sanitized),
      },
      req,
    });

    return sendSuccess(res, config, 'College configuration updated.');
  } catch (err: any) {
    console.error('updateCollegeConfig error:', err);
    return sendError(res, 'Failed to update college configuration.', 500);
  }
}

/**
 * Get available theme presets (public read).
 * Reusable theme presets for the Color & Template Management module.
 */
export async function getThemePresets(_req: Request, res: Response) {
  const presets = [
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

  return sendSuccess(res, presets, 'Theme presets retrieved.');
}

/**
 * Validate a color value (hex #RRGGBB).
 */
function isValidHexColor(value: any): boolean {
  return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}

/**
 * Validate theme colors (Platform Developer only).
 */
export async function validateThemeColors(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.PLATFORM_DEVELOPER) {
    return sendError(res, 'Platform Developer access required.', 403);
  }

  const { primaryColor, secondaryColor, accentColor, backgroundColor, surfaceColor, textColor } =
    req.body || {};

  const errors: Record<string, string> = {};

  const fields: Record<string, any> = {
    primaryColor,
    secondaryColor,
    accentColor,
    backgroundColor,
    surfaceColor,
    textColor,
  };

  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && value !== null && !isValidHexColor(value)) {
      errors[key] = 'Must be a valid hex color (e.g. #0B2545).';
    }
  }

  return sendSuccess(
    res,
    { valid: Object.keys(errors).length === 0, errors },
    'Theme color validation complete.'
  );
}
