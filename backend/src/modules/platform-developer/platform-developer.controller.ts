import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { User } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { ROLES } from '../../config/constants.js';
import { resolveJwtExpiresIn } from '../../config/security.js';
import { invalidateAllSessions } from '../../services/session-security.service.js';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../../middleware/auth.middleware.js';

const PLATFORM_DEVELOPER_USERNAME = 'platform.owner';
const PLATFORM_DEVELOPER_EMAIL = 'qorvendel@gmail.com';
const PLATFORM_DEVELOPER_FULL_NAME = 'Qorvendel Platform Developer';

/**
 * Provision the Qorvendel Platform Developer account.
 *
 * Reads the password from PLATFORM_DEVELOPER_INITIAL_PASSWORD env var.
 * Never hardcodes a password, never logs it, never stores plaintext.
 * Creates the account if it does not exist; updates the password if it does.
 * The account is NOT marked for mandatory password change.
 */
export async function provisionDeveloper(req: Request, res: Response) {
  const rawPassword = (process.env.PLATFORM_DEVELOPER_INITIAL_PASSWORD || '').trim();

  if (!rawPassword) {
    return sendError(
      res,
      'Platform Developer provisioning requires PLATFORM_DEVELOPER_INITIAL_PASSWORD environment variable.',
      500
    );
  }

  try {
    const existing = await User.findOne({
      $or: [
        { role: ROLES.PLATFORM_DEVELOPER },
        { username: PLATFORM_DEVELOPER_USERNAME },
        { email: PLATFORM_DEVELOPER_EMAIL },
      ],
    });

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(rawPassword, saltRounds);

    if (existing) {
      if (existing.role !== ROLES.PLATFORM_DEVELOPER) {
        return sendError(
          res,
          'The platform.owner identifier is already in use by a non-developer account.',
          409
        );
      }
      existing.passwordHash = passwordHash;
      existing.mustChangePassword = false;
      await existing.save();
      await invalidateAllSessions(String(existing._id));

      await logAudit({
        userId: existing._id.toString(),
        action: 'UPDATE_DEVELOPER_PASSWORD',
        entity: 'USER',
        entityId: existing._id.toString(),
        details: {
          username: existing.username,
          role: existing.role,
          email: existing.email,
          passwordUpdated: true,
        },
        req,
      });

      return sendSuccess(
        res,
        {
          username: existing.username,
          email: existing.email,
          provisioned: false,
          message: 'Platform Developer account password updated from configuration.',
        },
        'Platform Developer account password updated.'
      );
    }

    const developer = await User.create({
      username: PLATFORM_DEVELOPER_USERNAME,
      email: PLATFORM_DEVELOPER_EMAIL,
      passwordHash,
      role: ROLES.PLATFORM_DEVELOPER,
      fullName: PLATFORM_DEVELOPER_FULL_NAME,
      isActive: true,
      mustChangePassword: false,
    });

    await logAudit({
      userId: developer._id.toString(),
      action: 'PROVISION_DEVELOPER',
      entity: 'USER',
      entityId: developer._id.toString(),
      details: {
        username: developer.username,
        role: developer.role,
        email: developer.email,
        firstLoginPasswordChange: false,
      },
      req,
    });

    return sendSuccess(
      res,
      {
        username: developer.username,
        email: developer.email,
        provisioned: true,
        message: 'Platform Developer account provisioned.',
      },
      'Platform Developer account provisioned successfully.'
    );
  } catch (err: any) {
    console.error('Developer provisioning error:', err?.message);
    return sendError(res, 'Failed to provision Platform Developer account.', 500);
  }
}

/**
 * Return the authenticated Platform Developer's profile (Developer-only).
 * Never returns password hash or any secret.
 */
export async function getDeveloperProfile(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.PLATFORM_DEVELOPER) {
    return sendError(res, 'Platform Developer access required.', 403);
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user || user.role !== ROLES.PLATFORM_DEVELOPER) {
      return sendError(res, 'Platform Developer account not found.', 404);
    }

    return sendSuccess(
      res,
      {
        id: user._id.toString(),
        username: user.username,
        role: user.role,
        email: user.email,
        fullName: user.fullName,
        isActive: user.isActive,
        mustChangePassword: user.mustChangePassword === true,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt || null,
        platform: 'Qorvendel',
        contactEmail: PLATFORM_DEVELOPER_EMAIL,
      },
      'Developer profile retrieved.'
    );
  } catch (err: any) {
    console.error('getDeveloperProfile error:', err);
    return sendError(res, 'Failed to fetch developer profile.', 500);
  }
}

/**
 * Change the Platform Developer's password.
 * Reuses the same strength validation as the general change-password endpoint.
 */
export async function changeDeveloperPassword(req: AuthRequest, res: Response) {
  if (!req.user || req.user.role !== ROLES.PLATFORM_DEVELOPER) {
    return sendError(res, 'Platform Developer access required.', 403);
  }

  const { currentPassword, newPassword, confirmPassword } = req.body || {};

  if (!currentPassword || !newPassword || !confirmPassword) {
    return sendError(res, 'Current password, new password and confirmation are required.', 400);
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return sendError(res, 'New password must be at least 8 characters long.', 400);
  }

  const hasUpper = /[A-Z]/.test(newPassword);
  const hasLower = /[a-z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSpecial = /[^A-Za-z0-9]/.test(newPassword);

  if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
    return sendError(
      res,
      'Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.',
      400
    );
  }

  if (newPassword !== confirmPassword) {
    return sendError(res, 'New password and confirmation do not match.', 400);
  }

  if (newPassword === currentPassword) {
    return sendError(res, 'New password must be different from the current password.', 400);
  }

  try {
    const user = await User.findById(req.user!.id);
    if (!user) {
      return sendError(res, 'User record not found.', 404);
    }

    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isMatch) {
      return sendError(res, 'Current password provided is incorrect.', 400);
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    user.mustChangePassword = false;
    await user.save();

    const nextVersion = await invalidateAllSessions(String(user._id));
    if (nextVersion === null) {
      return sendError(res, 'User record not found.', 404);
    }
    user.tokenVersion = nextVersion;

    const tokenPayload = {
      id: user._id.toString(),
      username: user.username,
      role: user.role,
      email: user.email,
      fullName: user.fullName,
      mustChangePassword: false,
      tokenVersion: nextVersion,
      jti: randomUUID(),
    };

    const token = jwt.sign(tokenPayload, JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: resolveJwtExpiresIn(process.env.JWT_EXPIRES_IN),
    });

    await logAudit({
      userId: user._id.toString(),
      action: 'CHANGE_PASSWORD',
      entity: 'USER',
      entityId: user._id.toString(),
      details: { role: user.role },
      req,
    });

    return sendSuccess(
      res,
      { token, user: tokenPayload },
      'Platform Developer password updated successfully.'
    );
  } catch (err: any) {
    console.error('changeDeveloperPassword error:', err);
    return sendError(res, 'Failed to change developer password.', 500);
  }
}

/**
 * Check whether the Platform Developer account exists and its provisioning state.
 * Public read-only (no secrets). Used by the frontend to render the login hint.
 */
export async function developerStatus(_req: Request, res: Response) {
  try {
    const developer = await User.findOne({
      $or: [{ role: ROLES.PLATFORM_DEVELOPER }, { username: PLATFORM_DEVELOPER_USERNAME }],
    });

    return sendSuccess(
      res,
      {
        provisioned: Boolean(developer),
        username: developer ? developer.username : null,
        role: developer ? developer.role : null,
        firstLoginRequired: developer ? developer.mustChangePassword === true : null,
      },
      'Developer provisioning status.'
    );
  } catch (err: any) {
    console.error('developerStatus error:', err);
    return sendError(res, 'Failed to check developer status.', 500);
  }
}
