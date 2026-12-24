import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';

export interface NotificationItem {
  id: string;
  user_id?: string;
  title: string;
  message: string;
  type: string;
  related_entity: string | null;
  related_entity_id: string | null;
  /** Server-approved in-app destination, when the notice has one. */
  action_url?: string | null;
  is_read: number;
  created_at: string | null;
}

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  triggerSaturdayReminders: (type: string) => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState<number>(0);

  /** Avoid a provider-wide re-render when a poll returns exactly the same rows. */
  const sameInbox = (a: NotificationItem[], b: NotificationItem[]) =>
    a.length === b.length && a.every((n, i) => n.id === b[i]?.id && n.is_read === b[i]?.is_read && n.title === b[i]?.title);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated || user?.role === 'GUEST' || user?.mustChangePassword === true) return;
    try {
      const res = await api.notifications.list();
      if (res.success && res.data) {
        const rows: NotificationItem[] = res.data.notifications || [];
        const count = res.data.unreadCount || 0;
        setNotifications((prev) => (sameInbox(prev, rows) ? prev : rows));
        setUnreadCount((prev) => (prev === count ? prev : count));
      }
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    }
  }, [isAuthenticated, user?.role, user?.mustChangePassword]);

  useEffect(() => {
    if (!isAuthenticated || user?.role === 'GUEST' || user?.mustChangePassword === true) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    void fetchNotifications();
    // Poll only while the tab is visible; a hidden tab gets an immediate
    // refresh when it becomes visible again instead of stacking idle timers.
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      if (interval) return;
      interval = setInterval(() => void fetchNotifications(), 30000);
    };
    const stop = () => {
      if (interval) clearInterval(interval);
      interval = undefined;
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchNotifications();
        start();
      } else {
        stop();
      }
    };
    if (document.visibilityState === 'visible') start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isAuthenticated, fetchNotifications]);

  const markAsRead = useCallback(
    async (id: string) => {
      // A bell row stays clickable after it has been read. Do not send a needless
      // PATCH, and never decrement the badge twice for the same notice.
      if (id !== 'all') {
        const current = notifications.find((n) => n.id === id);
        if (!current || current.is_read === 1) return;
      }
      try {
        await api.notifications.markRead(id);
        if (id === 'all') {
          setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
          setUnreadCount(0);
        } else {
          setNotifications((prev) =>
            prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n))
          );
          setUnreadCount((prev) => Math.max(0, prev - 1));
        }
        // Re-read so the bell cannot disagree with the server after a concurrent
        // update from the Notification Centre or a role dashboard.
        void fetchNotifications();
      } catch (err) {
        console.error('Failed to mark read:', err);
      }
    },
    [notifications, fetchNotifications]
  );

  const triggerSaturdayReminders = useCallback(
    async (type: string) => {
      try {
        await api.notifications.triggerReminders(type);
        await fetchNotifications();
      } catch (err) {
        console.error('Failed to trigger reminders:', err);
      }
    },
    [fetchNotifications]
  );

  const value = useMemo(
    () => ({ notifications, unreadCount, fetchNotifications, markAsRead, triggerSaturdayReminders }),
    [notifications, unreadCount, fetchNotifications, markAsRead, triggerSaturdayReminders]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
