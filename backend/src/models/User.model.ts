import { defineModel, getModel, Schema, LocalId, type LocalDocument } from '../services/localModel.js';
import { defineHybridModel } from '../services/mongoHybrid.js';
import { MongoUser } from '../mongodb/models/User.model.js';

export type UserRole = 'ADMIN' | 'HOD' | 'FACULTY' | 'STUDENT' | 'PRINCIPAL' | 'DIRECTOR' | 'GUEST' | 'PLATFORM_DEVELOPER';

export interface IUserPreferences {
  theme?: 'light' | 'dark' | 'system' | 'midnight' | 'emerald' | 'purple' | 'neutral';
  density?: 'comfortable' | 'compact';
  fontSize?: 'normal' | 'medium' | 'large';
  reduceAnimations?: boolean;
  notifications?: {
    email?: boolean;
    inApp?: boolean;
    counselling?: boolean;
    announcements?: boolean;
    achievements?: boolean;
  };
}

export interface IUser extends LocalDocument {
  username: string;
  passwordHash: string;
  role: UserRole;
  email: string;
  fullName: string;
  department?: LocalId;
  departmentIds?: LocalId[];
  /**
   * Institutional title shown on leadership account surfaces. Only meaningful
   * for DIRECTOR accounts today (Admin > Director Management); other roles keep
   * their role-specific profile records.
   */
  designation?: string;
  phoneNumber?: string;
  address?: string;
  isActive: boolean;
  lastLoginAt?: Date;
  /**
   * When true the account must set a new password before it can use any
   * protected route. Set on first provisioning (including Admin-created
   * Principal accounts) and on Admin password reset; cleared only by a
   * successful self-service password change. Existing accounts leave it
   * undefined, which every check treats as false.
   */
  mustChangePassword?: boolean;
  /**
   * Token version for server-side revocation. Incremented on logout and
   * password changes to invalidate previously issued JWTs.
   */
  tokenVersion?: number;
  preferences?: IUserPreferences;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    username: {
      type: String,
      required: [true, 'Username is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
    },
    role: {
      type: String,
      enum: ['ADMIN', 'HOD', 'FACULTY', 'STUDENT', 'PRINCIPAL', 'DIRECTOR', 'GUEST', 'PLATFORM_DEVELOPER'],
      required: [true, 'Role is required'],
      index: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
    },
    department: {
      type: 'ObjectId',
      ref: 'Department',
      index: true,
    },
    departmentIds: {
      type: [String],
      default: () => [],
    },
    designation: {
      type: String,
      trim: true,
      default: 'Director',
    },
    phoneNumber: {
      type: String,
      trim: true,
    },
    address: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    lastLoginAt: {
      type: Date,
    },
    /**
     * Defaults to false on insert. A document written before this field existed
     * simply has no value, which is read as false.
     */
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    preferences: {
      type: Object,
      default: () => ({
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
      }),
    },
  },
  {
    timestamps: true,
  }
);



/** Local store stays first writer; MongoUser receives opt-in write-through. */
export const User = defineHybridModel<IUser>('User', defineModel<IUser>('User', UserSchema), MongoUser);
