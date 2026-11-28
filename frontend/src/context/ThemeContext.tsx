import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from './AuthContext';

export type ThemeMode = 'light' | 'dark' | 'system' | 'midnight' | 'emerald' | 'purple' | 'neutral';
export type ResolvedTheme = 'light' | 'dark' | 'midnight' | 'emerald' | 'purple' | 'neutral';
export type DensityMode = 'comfortable' | 'compact';
export type FontSizeMode = 'normal' | 'medium' | 'large';

export interface ThemeContextType {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  resolvedMode: 'light' | 'dark';
  density: DensityMode;
  fontSize: FontSizeMode;
  reduceAnimations: boolean;
  setTheme: (theme: ThemeMode) => void;
  setDensity: (density: DensityMode) => void;
  setFontSize: (fontSize: FontSizeMode) => void;
  setReduceAnimations: (reduce: boolean) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const STORAGE_KEYS = {
  THEME: 'ksrce_theme_mode',
  DENSITY: 'ksrce_density_mode',
  FONT_SIZE: 'ksrce_font_size',
  ANIMATIONS: 'ksrce_reduce_animations',
};

const VALID_THEMES: ThemeMode[] = ['light', 'dark', 'system', 'midnight', 'emerald', 'purple', 'neutral'];

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, updatePreferences } = useAuth();

  // Initialize from localStorage or fallback
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as ThemeMode | null;
    if (saved && VALID_THEMES.includes(saved)) return saved;
    return 'system';
  });

  const [density, setDensityState] = useState<DensityMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.DENSITY) as DensityMode | null;
    if (saved && ['comfortable', 'compact'].includes(saved)) return saved;
    return 'comfortable';
  });

  const [fontSize, setFontSizeState] = useState<FontSizeMode>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.FONT_SIZE) as FontSizeMode | null;
    if (saved && ['normal', 'medium', 'large'].includes(saved)) return saved;
    return 'normal';
  });

  const [reduceAnimations, setReduceAnimationsState] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.ANIMATIONS);
    if (saved !== null) return saved === 'true';
    return false;
  });

  const [systemIsDark, setSystemIsDark] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  // Listen to OS system color-scheme changes in real-time
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemIsDark(e.matches);
    mediaQuery.addEventListener('change', handler);
    return () => mediaQuery.removeEventListener('change', handler);
  }, []);

  // Compute active theme and whether the effective surface is dark or light.
  // Warm Neutral is a deterministic dark ("warm charcoal") palette; `system`
  // resolves through the OS preference. Every other theme keeps its own mode.
  const resolvedTheme: ResolvedTheme = theme === 'system' ? (systemIsDark ? 'dark' : 'light') : theme;
  const resolvedMode: 'light' | 'dark' = resolvedTheme === 'light' ? 'light' : 'dark';

  // Apply attributes to <html> root. The same attributes are set by the
  // pre-paint script in index.html so the first frame already has the right
  // theme (no flash of light content for dark-theme users).
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-theme-mode', resolvedMode);
    root.setAttribute('data-density', density);
    root.setAttribute('data-font-size', fontSize);
    root.setAttribute('data-reduce-animations', String(reduceAnimations));

    // Native controls (scrollbars, date pickers, autofill) follow the theme.
    root.style.colorScheme = resolvedMode;

    // Also toggle the 'dark' CSS class for Tailwind / utility compatibility
    if (resolvedMode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedTheme, resolvedMode, density, fontSize, reduceAnimations]);

  // Sync from user account preferences once loaded
  useEffect(() => {
    if (user?.preferences) {
      if (user.preferences.theme && VALID_THEMES.includes(user.preferences.theme as ThemeMode)) {
        setThemeState(user.preferences.theme as ThemeMode);
        localStorage.setItem(STORAGE_KEYS.THEME, user.preferences.theme);
      }
      if (user.preferences.density && ['comfortable', 'compact'].includes(user.preferences.density)) {
        setDensityState(user.preferences.density);
        localStorage.setItem(STORAGE_KEYS.DENSITY, user.preferences.density);
      }
      if (user.preferences.fontSize && ['normal', 'medium', 'large'].includes(user.preferences.fontSize)) {
        setFontSizeState(user.preferences.fontSize);
        localStorage.setItem(STORAGE_KEYS.FONT_SIZE, user.preferences.fontSize);
      }
      if (typeof user.preferences.reduceAnimations === 'boolean') {
        setReduceAnimationsState(user.preferences.reduceAnimations);
        localStorage.setItem(STORAGE_KEYS.ANIMATIONS, String(user.preferences.reduceAnimations));
      }
    }
  }, [user?.preferences]);

  const setTheme = useCallback(
    (newTheme: ThemeMode) => {
      setThemeState(newTheme);
      localStorage.setItem(STORAGE_KEYS.THEME, newTheme);
      if (user && updatePreferences) {
        updatePreferences({ theme: newTheme }).catch((err) =>
          console.warn('Failed to sync theme preference with backend:', err)
        );
      }
    },
    [user, updatePreferences]
  );

  const setDensity = useCallback(
    (newDensity: DensityMode) => {
      setDensityState(newDensity);
      localStorage.setItem(STORAGE_KEYS.DENSITY, newDensity);
      if (user && updatePreferences) {
        updatePreferences({ density: newDensity }).catch((err) =>
          console.warn('Failed to sync density preference with backend:', err)
        );
      }
    },
    [user, updatePreferences]
  );

  const setFontSize = useCallback(
    (newFontSize: FontSizeMode) => {
      setFontSizeState(newFontSize);
      localStorage.setItem(STORAGE_KEYS.FONT_SIZE, newFontSize);
      if (user && updatePreferences) {
        updatePreferences({ fontSize: newFontSize }).catch((err) =>
          console.warn('Failed to sync font size preference with backend:', err)
        );
      }
    },
    [user, updatePreferences]
  );

  const setReduceAnimations = useCallback(
    (reduce: boolean) => {
      setReduceAnimationsState(reduce);
      localStorage.setItem(STORAGE_KEYS.ANIMATIONS, String(reduce));
      if (user && updatePreferences) {
        updatePreferences({ reduceAnimations: reduce }).catch((err) =>
          console.warn('Failed to sync animation preference with backend:', err)
        );
      }
    },
    [user, updatePreferences]
  );

  const value = useMemo(
    () => ({
      theme,
      resolvedTheme,
      resolvedMode,
      density,
      fontSize,
      reduceAnimations,
      setTheme,
      setDensity,
      setFontSize,
      setReduceAnimations,
    }),
    [theme, resolvedTheme, resolvedMode, density, fontSize, reduceAnimations, setTheme, setDensity, setFontSize, setReduceAnimations]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
