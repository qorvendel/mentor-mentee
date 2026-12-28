import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { User, Student, Faculty, Department, Batch } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { toIdString } from '../../utils/access.util.js';
import { JWT_SECRET, AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { resolveJwtExpiresIn } from '../../config/security.js';
import { calculateProfileCompletion } from '../../utils/profile-completion.util.js';
import { invalidateAllSessions } from '../../services/session-security.service.js';
import { ROLES, isLeadershipRole } from '../../config/constants.js';

/**
 * Build the JWT claim set shared by login and a successful password change.
 * `mustChangePassword` is included so the server can enforce the first-login
 * change on every subsequent request without a database read, and so the
 * client can route the user to the change-password screen.
 * `tokenVersion` enables global server-side revocation; `jti` allows logout to
 * revoke exactly one session without logging out the user's other devices.
 */
async function buildTokenPayload(user: any) {
  let facultyId: string | null = null;
  let studentId: string | null = null;
  let profileCompleted = false;
  // The wizard flag alone is not the whole truth: a record can satisfy every
  // required bucket without ever submitting the wizard. Carry the same derived
  // contract the student detail endpoint uses so the onboarding gate agrees.
  let profileCompletion: ReturnType<typeof calculateProfileCompletion> | null = null;

  if (user.role === 'FACULTY' || user.role === 'HOD') {
    const fac = await Faculty.findOne({ user: user._id });
    if (fac) facultyId = fac._id.toString();
  } else if (user.role === 'STUDENT') {
    const stu = await Student.findOne({ user: user._id });
    if (stu) {
      studentId = stu._id.toString();
      profileCompletion = calculateProfileCompletion(stu);
      profileCompleted = profileCompletion.completed || stu.profileCompleted === true;
    }
  }

  return {
    id: user._id.toString(),
    username: user.username,
    role: user.role,
    email: user.email,
    fullName: user.fullName,
    designation: user.designation || null,
    departmentId: toIdString(user.department),
    departmentIds: Array.isArray(user.departmentIds) && user.departmentIds.length > 0
      ? user.departmentIds.map((d: any) => toIdString(d)).filter(Boolean)
      : user.department ? [toIdString(user.department)] : [],
    facultyId,
    studentId,
    profileCompleted,
    ...(profileCompletion
      ? {
          profile_completed: profileCompletion.completed ? 1 : 0,
          profile_completion_percentage: profileCompletion.percentage,
          profile_completion_missing: profileCompletion.missing,
        }
      : {}),
    mustChangePassword: user.mustChangePassword === true,
    tokenVersion: typeof user.tokenVersion === 'number' ? user.tokenVersion : 0,
    jti: randomUUID(),
  };
}

/** Persist login timestamp, mint JWT session payload, and record LOGIN audit. */
async function issueSessionForUser(user: any, req: Request, res: Response) {
  user.lastLoginAt = new Date();
  if (typeof user.tokenVersion !== 'number') {
    user.tokenVersion = 0;
  }
  await user.save();

  const tokenPayload = await buildTokenPayload(user);

  const token = jwt.sign(tokenPayload, JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: resolveJwtExpiresIn(process.env.JWT_EXPIRES_IN),
  });

  await logAudit({
    userId: user._id.toString(),
    action: 'LOGIN',
    entity: 'USER',
    entityId: user._id.toString(),
    details: { role: user.role, username: user.username },
    req,
  });

  return sendSuccess(
    res,
    {
      token,
      user: tokenPayload,
    },
    'Authentication successful.'
  );
}

export async function login(req: Request, res: Response) {
  const { username, password } = req.body;

  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return sendError(res, 'Username and password are required.', 400);
  }

  try {
    const cleanUsername = username.trim();
    // Passwords are exact, whitespace-sensitive secrets. Trimming here meant a
    // password set with leading/trailing spaces could never authenticate.
    const cleanPassword = password;

    // 1. Direct match by username or email
    let user = await User.findOne({
      $or: [
        { username: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
        { email: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    }).populate('department');

    // 2. If 'admin' or 'administrator', find admin user
    if (!user && (cleanUsername.toLowerCase() === 'admin' || cleanUsername.toLowerCase() === 'administrator')) {
      user = await User.findOne({ role: 'ADMIN' }).populate('department');
    }

    // 3. If student register number was entered
    if (!user) {
      const studentDoc = await Student.findOne({
        registerNumber: { $regex: new RegExp(`^${cleanUsername.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      });
      if (studentDoc && studentDoc.user) {
        user = await User.findById(studentDoc.user).populate('department');
      }
    }

    if (!user) {
      return sendError(res, 'Invalid username or password.', 401);
    }
    if (!user.isActive) {
      return sendError(res, 'Your institutional account has been deactivated. Please contact administrator.', 403);
    }

    // Secure bcrypt verification against stored password hash
    const isMatch = await bcrypt.compare(cleanPassword, user.passwordHash);
    if (!isMatch) {
      return sendError(res, 'Invalid username or password.', 401);
    }

    return await issueSessionForUser(user, req, res);
  } catch (err: any) {
    console.error('Login error:', err);
    return sendError(res, 'Internal server error during authentication.', 500);
  }
}

export async function loginGuest(req: Request, res: Response) {
  try {
    // Strictly resolve the isolated, read-only public GUEST account only.
    const guestUser = await User.findOne({
      role: ROLES.GUEST,
      username: 'guest',
    }).populate('department');

    if (!guestUser || guestUser.role !== ROLES.GUEST) {
      return sendError(res, 'Guest demo access is currently unavailable.', 404);
    }
    if (!guestUser.isActive) {
      return sendError(res, 'Guest demo account is currently disabled.', 403);
    }

    return await issueSessionForUser(guestUser, req, res);
  } catch (err: any) {
    console.error('Guest login error:', err);
    return sendError(res, 'Internal server error during guest authentication.', 500);
  }
}

export async function getMe(req: AuthRequest, res: Response) {
  if (!req.user) {
    return sendError(res, 'Unauthenticated user.', 401);
  }

  try {
    const user = await User.findById(req.user.id).populate('department');

    if (!user) {
      return sendError(res, 'User record not found.', 404);
    }

    let extraDetails: any = {};
    if (user.role === 'FACULTY' || user.role === 'HOD') {
      const fac = await Faculty.findOne({ user: user._id }).populate('department');
      extraDetails.faculty = fac;
      extraDetails.facultyId = fac?._id.toString();
    } else if (user.role === 'STUDENT') {
      const stu = await Student.findOne({ user: user._id }).populate('department batch');
      extraDetails.student = stu;
      extraDetails.studentId = stu?._id.toString();
      extraDetails.profileCompleted = stu?.profileCompleted === true;
      const completion = stu ? calculateProfileCompletion(stu) : null;
      extraDetails.profile_completed = completion?.completed ? 1 : 0;
      extraDetails.profile_completion_percentage = completion?.percentage ?? 0;
      extraDetails.profile_completion_missing = completion?.missing ?? [];
    }

    const deptAny = user.department as any;
    const phoneNumber = user.phoneNumber || extraDetails.faculty?.phoneNumber || extraDetails.student?.mobileNumber || '';
    const address = user.address || extraDetails.student?.address || '';

    return sendSuccess(res, {
      id: user._id.toString(),
      username: user.username,
      role: user.role,
      email: user.email,
      fullName: user.fullName,
      designation: user.designation || null,
      phoneNumber,
      address,
      departmentId: deptAny?._id?.toString() || null,
      dept_name: deptAny?.name || null,
      dept_code: deptAny?.code || null,
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt || null,
      createdAt: user.createdAt,
      mustChangePassword: user.mustChangePassword === true,
      preferences: user.preferences || {
        theme: 'system',
        density: 'comfortable',
        fontSize: 'normal',
        reduceAnimations: false,
        notifications: {
          email: true,
          inApp: true,
          counselling: true,
          announcements: true,
          achievements: true,
        },
      },
      ...extraDetails,
    });
  } catch (err: any) {
    console.error('getMe error:', err);
    return sendError(res, 'Failed to fetch user profile.', 500);
  }
}

export async function changePassword(req: AuthRequest, res: Response) {
  const { currentPassword, newPassword, confirmPassword } = req.body || {};

  if (!currentPassword || !newPassword || !confirmPassword) {
    return sendError(res, 'Current password, new password and confirmation are required.', 400);
  }

  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return sendError(res, 'New password must be at least 8 characters long.', 400);
  }

  // Strong password checks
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
    // The mandatory-change flag is cleared ONLY after the new hash is applied.
    user.mustChangePassword = false;
    await user.save();

    // One atomic increment invalidates every session that was issued with the
    // old credential, even if several requests race here. The fresh token below
    // must carry the version that was just persisted.
    const nextVersion = await invalidateAllSessions(String(user._id));
    if (nextVersion === null) {
      return sendError(res, 'User record not found.', 404);
    }
    user.tokenVersion = nextVersion;

    await logAudit({
      userId: user._id.toString(),
      action: 'CHANGE_PASSWORD',
      entity: 'USER',
      entityId: user._id.toString(),
      req,
    });

    // Issue a fresh token whose claim reflects the cleared flag and new version.
    const tokenPayload = await buildTokenPayload(user);
    const token = jwt.sign(tokenPayload, JWT_SECRET, {
      algorithm: 'HS256',
      expiresIn: resolveJwtExpiresIn(process.env.JWT_EXPIRES_IN),
    });

    return sendSuccess(res, { token, user: tokenPayload }, 'Password updated successfully.');
  } catch (err: any) {
    console.error('changePassword error:', err);
    return sendError(res, 'Failed to change password.', 500);
  }
}

export async function updateProfile(req: AuthRequest, res: Response) {
  if (!req.user) {
    return sendError(res, 'Unauthenticated user.', 401);
  }
  if (req.user.role === ROLES.GUEST) {
    return sendError(res, 'Guest accounts are read-only and cannot modify profile settings.', 403);
  }

  const userId = req.user.id;
  const rawBody = req.body;
  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return sendError(res, 'Invalid profile update payload.', 400);
  }
  const updates = rawBody as Record<string, any>;

  const keys = Object.keys(updates);
  const forbiddenKeys = new Set([
    'role',
    'isActive',
    'tokenVersion',
    'mustChangePassword',
    '_id',
    'id',
    'user',
    'passwordHash',
    'department',
    'departmentId',
    'departmentIds',
    'facultyId',
    'studentId',
    'jti',
    '__proto__',
    'constructor',
    'prototype',
  ]);
  const blockedForbidden = keys.filter((k) => forbiddenKeys.has(k));
  if (blockedForbidden.length > 0) {
    return sendError(
      res,
      `Access denied: protected account attributes (${blockedForbidden.join(', ')}) cannot be modified here.`,
      403
    );
  }

  if (req.user.role === ROLES.STUDENT) {
    const studentRestrictedKeys = new Set([
      'fullName',
      'full_name',
      'registerNumber',
      'register_number',
      'batch',
      'batchId',
      'batch_id',
      'cgpa',
      'sgpa',
      'arrears',
      'arrearCount',
      'profileCompleted',
      'cabinLocation',
    ]);
    const attemptedRestricted = keys.filter((k) => studentRestrictedKeys.has(k));
    if (attemptedRestricted.length > 0) {
      return sendError(
        res,
        `Access denied: students cannot modify institutional identity or academic attributes (${attemptedRestricted.join(', ')}) from this endpoint. Submit an Identity Edit Request for Administrator approval.`,
        403
      );
    }
  }

  const allowedKeys =
    req.user.role === ROLES.STUDENT
      ? new Set([
          'email',
          'phoneNumber',
          'mobileNumber',
          'address',
          'dob',
          'bloodGroup',
          'residentialType',
          'parent',
        ])
      : new Set([
          'fullName',
          'email',
          'phoneNumber',
          'mobileNumber',
          'address',
          ...(req.user.role === ROLES.FACULTY || req.user.role === ROLES.HOD ? ['cabinLocation'] : []),
        ]);

  const unknownKeys = keys.filter((k) => !allowedKeys.has(k));
  if (unknownKeys.length > 0) {
    return sendError(res, `Unexpected field(s) in profile update: ${unknownKeys.join(', ')}.`, 400);
  }

  try {
    const user = await User.findById(userId);
    if (!user) {
      return sendError(res, 'User record not found.', 404);
    }

    // Double-check persisted role (belt-and-suspenders alongside req.user.role)
    if (user.role === ROLES.STUDENT && (updates.fullName !== undefined || updates.full_name !== undefined)) {
      return sendError(
        res,
        'Access denied: students cannot modify fullName directly. Submit an Identity Edit Request for Administrator approval.',
        403
      );
    }

    // 1. Full Name (non-student roles only)
    if (user.role !== ROLES.STUDENT && updates.fullName !== undefined) {
      if (typeof updates.fullName !== 'string' || !updates.fullName.trim() || updates.fullName.trim().length > 120) {
        return sendError(res, 'Full name must be between 1 and 120 characters.', 400);
      }
      user.fullName = updates.fullName.trim();
    }

    // 2. Email (must be valid string and unique if changed)
    let emailChanged = false;
    if (updates.email !== undefined) {
      if (typeof updates.email !== 'string') {
        return sendError(res, 'Please provide a valid email address.', 400);
      }
      const cleanEmail = updates.email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail) || cleanEmail.length > 160) {
        return sendError(res, 'Please provide a valid email address.', 400);
      }
      if (cleanEmail !== String(user.email || '').toLowerCase()) {
        const existing = await User.findOne({ email: cleanEmail, _id: { $ne: user._id } });
        if (existing) {
          return sendError(res, 'Email is already in use by another account.', 400);
        }
        user.email = cleanEmail;
        emailChanged = true;
      }
    }

    // 3. Phone / Mobile Number
    if (updates.phoneNumber !== undefined || updates.mobileNumber !== undefined) {
      const rawPhone = updates.phoneNumber ?? updates.mobileNumber;
      if (rawPhone !== null && typeof rawPhone !== 'string' && typeof rawPhone !== 'number') {
        return sendError(res, 'Invalid phone number format.', 400);
      }
      const phone = String(rawPhone ?? '').trim();
      if (phone.length > 24 || (phone.length > 0 && !/^[0-9+\-\s()]{7,24}$/.test(phone))) {
        return sendError(res, 'Invalid phone number format.', 400);
      }
      user.phoneNumber = phone;
    }

    // 4. Address
    if (updates.address !== undefined) {
      if (updates.address !== null && typeof updates.address !== 'string') {
        return sendError(res, 'Invalid address format.', 400);
      }
      const addr = String(updates.address ?? '').trim();
      if (addr.length > 500) {
        return sendError(res, 'Address cannot exceed 500 characters.', 400);
      }
      user.address = addr;
    }

    // Validate student-specific fields before mutating
    if (user.role === 'STUDENT') {
      if (updates.dob !== undefined && (typeof updates.dob !== 'string' || updates.dob.trim().length > 32)) {
        return sendError(res, 'Invalid date of birth format.', 400);
      }
      if (updates.bloodGroup !== undefined && (typeof updates.bloodGroup !== 'string' || updates.bloodGroup.trim().length > 32)) {
        return sendError(res, 'Invalid blood group value.', 400);
      }
      if (updates.residentialType !== undefined && !['DAY_SCHOLAR', 'HOSTELLER'].includes(updates.residentialType)) {
        return sendError(res, 'Residential type must be DAY_SCHOLAR or HOSTELLER.', 400);
      }
      if (updates.parent !== undefined) {
        if (!updates.parent || typeof updates.parent !== 'object' || Array.isArray(updates.parent)) {
          return sendError(res, 'Invalid parent details format.', 400);
        }
        const allowedParentKeys = new Set([
          'fatherName',
          'fatherContact',
          'fatherOccupation',
          'motherName',
          'motherContact',
          'motherOccupation',
        ]);
        const badParentKeys = Object.keys(updates.parent).filter((k) => !allowedParentKeys.has(k));
        if (badParentKeys.length > 0) {
          return sendError(res, `Unexpected parent field(s): ${badParentKeys.join(', ')}.`, 400);
        }
        for (const k of Object.keys(updates.parent)) {
          const val = updates.parent[k];
          if (val !== undefined && val !== null && (typeof val !== 'string' || val.trim().length > 120)) {
            return sendError(res, `Invalid value for parent.${k}.`, 400);
          }
        }
      }
    } else if ((user.role === 'FACULTY' || user.role === 'HOD') && updates.cabinLocation !== undefined) {
      if (typeof updates.cabinLocation !== 'string' || updates.cabinLocation.trim().length > 120) {
        return sendError(res, 'Cabin location must be at most 120 characters.', 400);
      }
    }

    // Role-specific sync:
    let extraDetails: any = {};
    if (user.role === 'STUDENT') {
      const stu = await Student.findOne({ user: user._id }).populate('department batch');
      if (stu) {
        if (emailChanged) stu.email = user.email;
        if (updates.phoneNumber !== undefined || updates.mobileNumber !== undefined) {
          stu.mobileNumber = user.phoneNumber;
        }
        if (updates.address !== undefined) {
          stu.address = user.address;
        }
        if (updates.dob !== undefined) {
          stu.dob = updates.dob.trim();
        }
        if (updates.bloodGroup !== undefined) {
          stu.bloodGroup = updates.bloodGroup.trim();
        }
        if (updates.residentialType !== undefined) {
          stu.residentialType = updates.residentialType;
        }
        if (updates.parent && typeof updates.parent === 'object') {
          stu.parent = {
            fatherName: updates.parent.fatherName !== undefined ? updates.parent.fatherName.trim() : (stu.parent?.fatherName || ''),
            fatherContact: updates.parent.fatherContact !== undefined ? updates.parent.fatherContact.trim() : (stu.parent?.fatherContact || ''),
            fatherOccupation: updates.parent.fatherOccupation !== undefined ? updates.parent.fatherOccupation.trim() : (stu.parent?.fatherOccupation || ''),
            motherName: updates.parent.motherName !== undefined ? updates.parent.motherName.trim() : (stu.parent?.motherName || ''),
            motherContact: updates.parent.motherContact !== undefined ? updates.parent.motherContact.trim() : (stu.parent?.motherContact || ''),
            motherOccupation: updates.parent.motherOccupation !== undefined ? updates.parent.motherOccupation.trim() : (stu.parent?.motherOccupation || ''),
          };
        }
        await stu.save();
        extraDetails.student = stu;
        extraDetails.studentId = stu._id.toString();
        extraDetails.profileCompleted = stu.profileCompleted === true;
        const completion = calculateProfileCompletion(stu);
        extraDetails.profile_completed = completion.completed ? 1 : 0;
        extraDetails.profile_completion_percentage = completion.percentage;
        extraDetails.profile_completion_missing = completion.missing;
      }
    } else if (user.role === 'FACULTY' || user.role === 'HOD') {
      const fac = await Faculty.findOne({ user: user._id }).populate('department');
      if (fac) {
        if (updates.phoneNumber !== undefined || updates.mobileNumber !== undefined) {
          fac.phoneNumber = user.phoneNumber;
        }
        if (updates.cabinLocation !== undefined) {
          fac.cabinLocation = updates.cabinLocation.trim();
        }
        await fac.save();
        extraDetails.faculty = fac;
        extraDetails.facultyId = fac._id.toString();
      }
    }

    await user.save();

    let rotatedToken: string | undefined;
    if (emailChanged) {
      const nextVersion = await invalidateAllSessions(String(user._id));
      if (nextVersion !== null) {
        user.tokenVersion = nextVersion;
      }
      const tokenPayload = await buildTokenPayload(user);
      rotatedToken = jwt.sign(tokenPayload, JWT_SECRET, {
        algorithm: 'HS256',
        expiresIn: resolveJwtExpiresIn(process.env.JWT_EXPIRES_IN),
      });
    }

    await logAudit({
      userId: user._id.toString(),
      action: 'UPDATE_PROFILE',
      entity: 'USER',
      entityId: user._id.toString(),
      details: { role: user.role, fieldsUpdated: keys },
      req,
    });

    const populatedUser = await User.findById(user._id).populate('department');
    const deptAny = (populatedUser?.department as any) || null;

    return sendSuccess(
      res,
      {
        ...(rotatedToken ? { token: rotatedToken } : {}),
        id: user._id.toString(),
        username: user.username,
        role: user.role,
        email: user.email,
        fullName: user.fullName,
        designation: user.designation || null,
        phoneNumber: user.phoneNumber || '',
        address: user.address || '',
        departmentId: deptAny?._id?.toString() || null,
        dept_name: deptAny?.name || null,
        dept_code: deptAny?.code || null,
        isActive: user.isActive,
        lastLoginAt: user.lastLoginAt || null,
        createdAt: user.createdAt,
        preferences: user.preferences,
        ...extraDetails,
      },
      'Profile updated successfully.'
    );
  } catch (err: any) {
    console.error('updateProfile error:', err);
    return sendError(res, 'Failed to update profile.', 500);
  }
}

export async function updatePreferences(req: AuthRequest, res: Response) {
  if (!req.user) {
    return sendError(res, 'Unauthenticated user.', 401);
  }

  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return sendError(res, 'User record not found.', 404);
    }

    const { theme, density, fontSize, reduceAnimations, notifications } = req.body || {};

    const currentPrefs = user.preferences || {
      theme: 'system',
      density: 'comfortable',
      fontSize: 'normal',
      reduceAnimations: false,
      notifications: {
        email: true,
        inApp: true,
        counselling: true,
        announcements: true,
        achievements: true,
      },
    };

    if (theme && ['light', 'dark', 'system', 'midnight', 'emerald', 'purple', 'neutral'].includes(theme)) {
      currentPrefs.theme = theme;
    }
    if (density && ['comfortable', 'compact'].includes(density)) {
      currentPrefs.density = density;
    }
    if (fontSize && ['normal', 'medium', 'large'].includes(fontSize)) {
      currentPrefs.fontSize = fontSize;
    }
    if (typeof reduceAnimations === 'boolean') {
      currentPrefs.reduceAnimations = reduceAnimations;
    }
    if (notifications && typeof notifications === 'object') {
      currentPrefs.notifications = {
        ...currentPrefs.notifications,
        ...(typeof notifications.email === 'boolean' ? { email: notifications.email } : {}),
        ...(typeof notifications.inApp === 'boolean' ? { inApp: notifications.inApp } : {}),
        ...(typeof notifications.counselling === 'boolean' ? { counselling: notifications.counselling } : {}),
        ...(typeof notifications.announcements === 'boolean' ? { announcements: notifications.announcements } : {}),
        ...(typeof notifications.achievements === 'boolean' ? { achievements: notifications.achievements } : {}),
      };
    }

    user.preferences = currentPrefs;
    await user.save();

    await logAudit({
      userId: user._id.toString(),
      action: 'UPDATE_PREFERENCES',
      entity: 'USER',
      entityId: user._id.toString(),
      details: currentPrefs,
      req,
    });

    return sendSuccess(res, currentPrefs, 'Preferences updated successfully.');
  } catch (err: any) {
    console.error('updatePreferences error:', err);
    return sendError(res, 'Failed to update preferences.', 500);
  }
}

/**
 * LEADERSHIP-ONLY: invalidate every session belonging to one user.
 *
 * Mounted on the admin router with `authorize(ROLES.ADMIN)` as well; Admin,
 * Principal and Director share the same administrative permissions, so the
 * extra defence-in-depth check accepts any leadership role and still refuses
 * HOD / Faculty / Student even if the handler is re-mounted elsewhere.
 * No JWT is accepted, logged or stored by this handler — it advances the user's
 * token version, which invalidates all tokens issued before the call.
 */
export async function invalidateUserSessions(req: AuthRequest, res: Response) {
  if (!req.user || !isLeadershipRole(req.user.role)) {
    return sendError(res, 'Administrator access required.', 403);
  }

  const userId = req.params.userId as string;
  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return sendError(res, 'A valid user id is required.', 400);
  }

  try {
    const user = await User.findById(userId);
    if (!user) return sendError(res, 'User not found.', 404);

    const tokenVersion = await invalidateAllSessions(String(user._id));
    if (tokenVersion === null) return sendError(res, 'User not found.', 404);

    await logAudit({
      userId: req.user.id,
      action: 'INVALIDATE_SESSIONS',
      entity: 'USER',
      entityId: String(user._id),
      details: { username: user.username, role: user.role, tokenVersion },
      req,
    });

    return sendSuccess(
      res,
      { userId: String(user._id), tokenVersion, sessionsInvalidated: true },
      'All sessions for this user have been invalidated.'
    );
  } catch (err: any) {
    console.error('invalidateUserSessions error:', err);
    return sendError(res, 'Failed to invalidate user sessions.', 500);
  }
}
