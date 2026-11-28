/**
 * Shared, dependency-free notification timestamp formatter.
 *
 * Kept in its own module so the always-mounted Navbar bell can format a row's
 * time without pulling the full NotificationCentre component (and its CSS)
 * into the initial bundle. Both surfaces still display the exact same value.
 */
export const formatNotificationTime = (value?: string | null): string => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};
