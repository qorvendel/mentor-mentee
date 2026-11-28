import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User, Student, Faculty, Department, Batch } from '../../models/index.js';
import { sendSuccess, sendError } from '../../utils/response.js';
import { toIdString } from '../../utils/access.util.js';
import { JWT_SECRET, AuthRequest } from '../../middleware/auth.middleware.js';
import { logAudit } from '../../middleware/audit.middleware.js';
import { resolveJwtExpiresIn } from '../../config/security.js';
import { calculateProfileCompletion } from '../../utils/profile-completion.util.js';

/**
 * Build the JWT claim set shared by login and a successful password change.
 * `mustChangePassword` is included so the server can enforce the first-login
 * change on every subsequent request without a database read, and so the
 * client can route the user to the change-password screen.
 * `tokenVersion` enables server-side revocation.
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
  };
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

    // Update last login
    user.lastLoginAt = new Date();
    if (typeof user.tokenVersion !== 'number') {
      user.tokenVersion = 0;
    }
    await user.save();

    const tokenPayload = await buildTokenPayload(user);

    const token = jwt.sign(tokenPayload, JWT_SECRET, {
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
  } catch (err: any) {
    console.error('Login error:', err);
    return sendError(res, 'Internal server error during authentication.', 500);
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
    // Invalidate all previously issued tokens
    user.tokenVersion = typeof user.tokenVersion === 'number' ? user.tokenVersion + 1 : 1;
    await user.save();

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

  const userId = req.user.id;
  const updates = req.body || {};

  try {
    const user = await User.findById(userId);
    if (!user) {
      return sendError(res, 'User record not found.', 404);
    }

    // Server-side field permission enforcement
    // 1. Full Name
    if (updates.fullName !== undefined) {
      if (typeof updates.fullName !== 'string' || !updates.fullName.trim()) {
        return sendError(res, 'Full name cannot be empty.', 400);
      }
      user.fullName = updates.fullName.trim();
    }

    // 2. Email (must be valid and unique if changed)
    if (updates.email !== undefined && updates.email.trim().toLowerCase() !== user.email.toLowerCase()) {
      const cleanEmail = updates.email.trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(cleanEmail)) {
        return sendError(res, 'Please provide a valid email address.', 400);
      }
      const existing = await User.findOne({ email: cleanEmail, _id: { $ne: user._id } });
      if (existing) {
        return sendError(res, 'Email is already in use by another account.', 400);
      }
      user.email = cleanEmail;
    }

    // 3. Phone / Mobile Number
    if (updates.phoneNumber !== undefined || updates.mobileNumber !== undefined) {
      const phone = (updates.phoneNumber ?? updates.mobileNumber)?.toString().trim() || '';
      user.phoneNumber = phone;
    }

    // 4. Address
    if (updates.address !== undefined) {
      user.address = updates.address?.toString().trim() || '';
    }

    // Role-specific sync:
    let extraDetails: any = {};
    if (user.role === 'STUDENT') {
      const stu = await Student.findOne({ user: user._id }).populate('department batch');
      if (stu) {
        if (updates.fullName) stu.fullName = user.fullName;
        if (updates.email) stu.email = user.email;
        if (updates.phoneNumber !== undefined || updates.mobileNumber !== undefined) {
          stu.mobileNumber = user.phoneNumber;
        }
        if (updates.address !== undefined) {
          stu.address = user.address;
        }
        if (updates.dob !== undefined) {
          stu.dob = updates.dob.toString().trim();
        }
        if (updates.bloodGroup !== undefined) {
          stu.bloodGroup = updates.bloodGroup.toString().trim();
        }
        if (updates.residentialType !== undefined) {
          if (['DAY_SCHOLAR', 'HOSTELLER'].includes(updates.residentialType)) {
            stu.residentialType = updates.residentialType;
          }
        }
        if (updates.parent && typeof updates.parent === 'object') {
          stu.parent = {
            fatherName: updates.parent.fatherName !== undefined ? updates.parent.fatherName.toString().trim() : (stu.parent?.fatherName || ''),
            fatherContact: updates.parent.fatherContact !== undefined ? updates.parent.fatherContact.toString().trim() : (stu.parent?.fatherContact || ''),
            fatherOccupation: updates.parent.fatherOccupation !== undefined ? updates.parent.fatherOccupation.toString().trim() : (stu.parent?.fatherOccupation || ''),
            motherName: updates.parent.motherName !== undefined ? updates.parent.motherName.toString().trim() : (stu.parent?.motherName || ''),
            motherContact: updates.parent.motherContact !== undefined ? updates.parent.motherContact.toString().trim() : (stu.parent?.motherContact || ''),
            motherOccupation: updates.parent.motherOccupation !== undefined ? updates.parent.motherOccupation.toString().trim() : (stu.parent?.motherOccupation || ''),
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
          fac.cabinLocation = updates.cabinLocation.toString().trim();
        }
        await fac.save();
        extraDetails.faculty = fac;
        extraDetails.facultyId = fac._id.toString();
      }
    }

    await user.save();

    await logAudit({
      userId: user._id.toString(),
      action: 'UPDATE_PROFILE',
      entity: 'USER',
      entityId: user._id.toString(),
      details: { role: user.role, fieldsUpdated: Object.keys(updates) },
      req,
    });

    const populatedUser = await User.findById(user._id).populate('department');
    const deptAny = (populatedUser?.department as any) || null;

    return sendSuccess(
      res,
      {
        id: user._id.toString(),
        username: user.username,
        role: user.role,
        email: user.email,
        fullName: user.fullName,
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
