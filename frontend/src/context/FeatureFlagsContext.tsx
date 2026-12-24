import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, invalidateApiCache } from '../api/client';
import { useAuth } from './AuthContext';

/**
 * Admin-controlled feature visibility shared by the whole authenticated app.
 *
 * The server's SystemSetting row is the only source of truth; nothing is read
 * from localStorage. State starts DISABLED and stays DISABLED on any error so
 * the UI fails closed. The Admin settings screen calls `refreshFeatureFlags`
 * after a toggle so navigation updates in the same session.
 */
interface FeatureFlagsContextValue {
  fiveDomainMentoringEnabled: boolean;
  refreshFeatureFlags: () => Promise<void>;
}

const FeatureFlagsContext = createContext<FeatureFlagsContextValue | undefined>(undefined);

export const FeatureFlagsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const [fiveDomainMentoringEnabled, setFiveDomainMentoringEnabled] = useState(false);

  const refreshFeatureFlags = useCallback(async () => {
    if (!isAuthenticated || user?.role === 'GUEST') {
      setFiveDomainMentoringEnabled(false);
      return;
    }
    try {
      // A settings toggle is a server-side change: drop the cached GET so the
      // new state is visible immediately after the admin saves it.
      invalidateApiCache('/counselling/status');
      const res = await api.counselling.getStatus();
      setFiveDomainMentoringEnabled(Boolean(res?.data?.enabled));
    } catch {
      setFiveDomainMentoringEnabled(false);
    }
  }, [isAuthenticated, user?.role]);

  useEffect(() => {
    void refreshFeatureFlags();
  }, [refreshFeatureFlags, user?.id, user?.role]);

  const value = useMemo(
    () => ({ fiveDomainMentoringEnabled, refreshFeatureFlags }),
    [fiveDomainMentoringEnabled, refreshFeatureFlags]
  );

  return (
    <FeatureFlagsContext.Provider value={value}>
      {children}
    </FeatureFlagsContext.Provider>
  );
};

export function useFeatureFlags(): FeatureFlagsContextValue {
  const ctx = useContext(FeatureFlagsContext);
  if (!ctx) throw new Error('useFeatureFlags must be used inside FeatureFlagsProvider');
  return ctx;
}
