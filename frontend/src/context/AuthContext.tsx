import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { api, getAuthToken, setAuthToken, removeAuthToken, AUTH_UNAUTHORIZED_EVENT, setApiUserKey, invalidateApiCache } from '../api/client';

export interface User {
  id: string;
  username: string;
  role: 'ADMIN' | 'HOD' | 'FACULTY' | 'STUDENT' | 'PRINCIPAL' | 'DIRECTOR' | 'GUEST' | 'PLATFORM_DEVELOPER';
  email: string;
  fullName: string;
  departmentId: string | null;
  /** Institutional title for DIRECTOR accounts (e.g. Director, Dean). */
  designation?: string | null;
  phoneNumber?: string;
  address?: string;
  facultyId?: string | null;
  studentId?: string | null;
  dept_name?: string | null;
  dept_code?: string | null;
  faculty?: any;
  student?: any;
  profileCompleted?: boolean;
  /** Same derived contract as GET /api/students/:id, now also on auth payloads. */
  profile_completed?: number | boolean;
  profile_completion_percentage?: number;
  profile_completion_missing?: string[];
  preferences?: {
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
  };
  createdAt?: string;
  lastLoginAt?: string | null;
  /** True until a provisioned account (e.g. Principal) sets its own password. */
  mustChangePassword?: boolean;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (credentials: { username: string; password: string; rememberMe?: boolean }) => Promise<User>;
  loginAsGuest: () => Promise<User>;
  logout: () => void | Promise<void>;
  refreshUser: () => Promise<void>;
  updateProfile: (profileData: any) => Promise<User>;
  updatePreferences: (preferences: any) => Promise<any>;
  changePassword: (passwords: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<User>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function normalizeUser(u: User | null): User | null {
  if (!u) return null;
  // Only the deliberately generic seeded Administrator label is shortened.
  // Never rewrite a real person's name based on a hardcoded personal name.
  if (u.role === 'ADMIN' && (!u.fullName || u.fullName === 'System Administrator')) {
    return { ...u, fullName: 'System admin' };
  }
  return u;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(getAuthToken());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // A 401 on any request means the server no longer accepts this session.
  // Clear the in-memory identity as well as storage so protected UI unmounts.
  useEffect(() => {
    const onUnauthorized = () => {
      setTokenState(null);
      setUser(null);
      setIsLoading(false);
    };
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const refreshUser = async () => {
    try {
      const res = await api.auth.me();
      if (res.success && res.data) {
        const normalized = normalizeUser(res.data);
        setUser(normalized);
        setApiUserKey(normalized?.id || normalized?.username || '');
      } else {
        // Unexpected non-error payload: clear local session without a network
        // logout call (there is no valid session state to revoke here).
        removeAuthToken();
        setTokenState(null);
        setUser(null);
        setApiUserKey('');
        invalidateApiCache();
      }
    } catch (err) {
      const statusCode = (err as { statusCode?: number })?.statusCode ?? 0;
      if (statusCode === 401 || statusCode === 403) {
        // Server explicitly rejected the session — clear local auth state.
        removeAuthToken();
        setTokenState(null);
        setUser(null);
        setApiUserKey('');
        invalidateApiCache();
      }
      // Transient failures (network/5xx) keep the token so a reload or retry can
      // recover without forcing the user to log in again.
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      refreshUser();
    } else {
      setIsLoading(false);
    }
  }, [token]);

  const applyAuthResult = (
    res: { success: boolean; data?: { token: string; user: User }; message?: string },
    fallbackMessage: string,
    persist?: boolean
  ): User => {
    if (res.success && res.data) {
      setAuthToken(res.data.token, persist);
      setTokenState(res.data.token);
      const normalized = normalizeUser(res.data.user)!;
      setUser(normalized);
      setApiUserKey(normalized.id || normalized.username || '');
      invalidateApiCache();
      return normalized;
    }
    throw new Error(res.message || fallbackMessage);
  };

  const login = async (credentials: {
    username: string;
    password: string;
    rememberMe?: boolean;
  }): Promise<User> => {
    // Deliberately does NOT toggle the app-wide `isLoading` gate. That gate swaps
    // the entire tree for the boot screen (App.tsx), which unmounts the login page
    // and discards its local `error` state — so a rejected sign-in showed no
    // message at all. The login button keeps its own local loading state.
    invalidateApiCache();
    setApiUserKey('');
    const res = await api.auth.login({
      username: credentials.username,
      password: credentials.password,
    });
    return applyAuthResult(res, 'Login failed.', Boolean(credentials.rememberMe));
  };

  const loginAsGuest = async (): Promise<User> => {
    invalidateApiCache();
    setApiUserKey('');
    const res = await api.auth.guestLogin();
    // Guest sessions are temporary and never persisted to localStorage.
    return applyAuthResult(res, 'Guest login failed.', false);
  };

  const logout = async () => {
    // Best-effort server-side revocation: increment tokenVersion so a copied
    // bearer token cannot keep using the API after the user signs out. Local
    // state is always cleared in `finally`, even if the network call fails.
    try {
      await api.auth.logout();
    } catch {
      /* revocation is best effort; local logout still proceeds */
    } finally {
      removeAuthToken();
      setTokenState(null);
      setUser(null);
      setApiUserKey('');
      invalidateApiCache();
    }
  };

  /**
   * Change the signed-in user's password and adopt the freshly issued token.
   * The backend returns a token whose `mustChangePassword` claim is cleared, so
   * swapping it in lifts the first-login gate immediately and the old token
   * (still flagged) can no longer reach any protected route.
   */
  const changePassword = async (passwords: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<User> => {
    invalidateApiCache();
    const res = await api.auth.changePassword(passwords);
    return applyAuthResult(res, 'Password change failed.');
  };

  const updateProfile = async (profileData: any): Promise<User> => {
    invalidateApiCache();
    const res = await api.auth.updateProfile(profileData);
    if (res.success && res.data) {
      if ((res.data as any).token) {
        const rotatedToken = String((res.data as any).token);
        setAuthToken(rotatedToken);
        setTokenState(rotatedToken);
      }
      const userData = (res.data as any).user || res.data;
      const normalized = normalizeUser(userData as User)!;
      setUser(normalized);
      setApiUserKey(normalized.id || normalized.username || '');
      invalidateApiCache();
      return normalized;
    }
    throw new Error(res.message || 'Profile update failed.');
  };

  const updatePreferences = async (preferences: any): Promise<any> => {
    invalidateApiCache();
    const res = await api.auth.updatePreferences(preferences);
    if (res.success && res.data) {
      setUser((prev) => (prev ? { ...prev, preferences: res.data } : null));
      invalidateApiCache();
      return res.data;
    }
    throw new Error(res.message || 'Preferences update failed.');
  };

  // The action closures only read state setters and the API module, so keeping
  // one value per identity/loading change stops every consumer re-rendering on
  // unrelated parent renders (e.g. a theme toggle).
  const value = useMemo(
    () => ({
      user,
      token,
      isAuthenticated: !!user,
      isLoading,
      login,
      loginAsGuest,
      logout,
      refreshUser,
      updateProfile,
      updatePreferences,
      changePassword,
    }),
    [user, token, isLoading]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
