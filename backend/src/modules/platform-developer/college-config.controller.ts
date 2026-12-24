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

/**
 * Update college configuration (Platform Developer only).
 * Supports partial updates. Only PLATFORM_DEVELOPER may modify branding.
 */
export async function updateCollegeConfig(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.PLATFORM_DEVELOPER) {
    return sendError(res, 'Platform Developer access required.', 403);
  }

  const updates = req.body || {};

  try {
    let config = await CollegeConfig.findOne({ isActive: true });

    if (!config) {
      config = await CollegeConfig.create({
        ...KSRCE_DEFAULT_CONFIG,
        ...updates,
        isActive: true,
        updatedBy: req.user.id,
      });
    } else {
      // Whitelist updatable fields to prevent unauthorized field changes.
      const allowedFields = [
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
        'isActive',
      ];

      for (const field of allowedFields) {
        if (updates[field] !== undefined) {
          (config as any)[field] = updates[field];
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
        updatedFields: Object.keys(updates),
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
