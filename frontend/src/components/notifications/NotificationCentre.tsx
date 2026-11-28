import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type NotificationCentreResponse } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useNotifications } from '../../context/NotificationContext';
import { EmptyState } from '../common/EmptyState';
import { formatNotificationTime } from '../../utils/notificationTime';
import './NotificationCentre.css';
import {
  Bell,
  BellRing,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Info,
  RefreshCw,
} from 'lucide-react';

/**
 * ============================================================================
 * NOTIFICATION CENTRE (Step 16) — one shared, role-aware in-app inbox
 * ============================================================================
 * ONE component serves every role that has a notifications surface. It reads
 * the caller's OWN notifications through `GET /api/notifications`; the server
 * scopes every row to the authenticated user, so a caller can never see or
 * touch another person's feed (that boundary is enforced in the API, not here).
 *
 * It is a pure consumer of the read endpoint: the server computes the summary
 * (`total`/`unread`/per-type counts), the distinct type list and the pagination
 * envelope. The client renders those numbers and never recomputes them.
 *
 * Honest mechanism: this is an IN-APP inbox only — there is no email, SMS or
 * push channel, and the page says so. Automatic reminders are reconciled by the
 * server's own sweeps (meeting + follow-up), de-duplicated per event+recipient,
 * so re-opening this page can never manufacture a second copy of a notice.
 *
 * The layout reuses the audited `ew-*` and `notif-*` design-system classes, so
 * this surface inherits every Step-7 responsive behaviour rather than inventing
 * a parallel one.
 */

const PAGE_SIZE = 20;

/**
 * Only a same-origin relative destination explicitly stored by the server may
 * become a link. This rejects `javascript:`, protocol-relative off-site URLs and
 * malformed values, so the client never invents or unsafe-navigates to a route.
 */
const safeActionHref = (value?: string | null): string | null => {
  if (!value) return null;
  const raw = value.trim();
  if (!raw.startsWith('/') || raw.startsWith('//') || /[\u0000-\u001F\s]/.test(raw)) return null;
  return raw;
};

interface NotificationCentreProps {
  /** Small eyebrow shown above the title; defaults to "In-app". */
  eyebrow?: string;
  /** Heading text; defaults to "Notification Centre". */
  title?: string;
  /** When false the "Mark all read" control is hidden (read-only callers). */
  canManage?: boolean;
}

export const NotificationCentre: React.FC<NotificationCentreProps> = ({
  eyebrow = 'In-app',
  title = 'Notification Centre',
  canManage = true,
}) => {
  const toast = useToast();
  const { fetchNotifications } = useNotifications();

  const [data, setData] = useState<NotificationCentreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const [unreadOnly, setUnreadOnly] = useState(false);
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);

  const fetchId = useRef(0);

  const load = useCallback(async () => {
    const id = ++fetchId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.notificationCentre.list({
        unread: unreadOnly || undefined,
        type: type || undefined,
        page,
        limit: PAGE_SIZE,
      });
      if (id !== fetchId.current) return; // a newer request superseded this one
      setData(res.data);
    } catch (err: any) {
      if (id !== fetchId.current) return;
      setError(
        err instanceof ApiError ? err.message : err?.message || 'Could not load your notifications.'
      );
    } finally {
      if (id === fetchId.current) setLoading(false);
    }
  }, [unreadOnly, type, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = data?.summary;
  const unreadCount = data?.unreadCount ?? 0;
  const hasFilters = unreadOnly || Boolean(type);

  const clearFilters = () => {
    setUnreadOnly(false);
    setType('');
    setPage(1);
  };

  const markOne = async (id: string, wasUnread: boolean) => {
    if (!wasUnread) return;
    try {
      await api.notificationCentre.markRead(id);
      // Optimistic local update, then re-read so the server summary stays the
      // single source of truth for the counts.
      setData((prev) =>
        prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) =>
                n.id === id ? { ...n, is_read: 1 } : n
              ),
              unreadCount: Math.max(0, prev.unreadCount - 1),
            }
          : prev
      );
      void load();
      // Keep the global bell badge in step with the inbox immediately instead
      // of waiting for the context's next 30-second poll.
      void fetchNotifications();
    } catch (err: any) {
      toast.error(
        err instanceof ApiError ? err.message : err?.message || 'Could not mark the notification read.'
      );
    }
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      await api.notificationCentre.markAllRead();
      toast.success('All your notifications are marked as read.');
      void load();
      void fetchNotifications();
    } catch (err: any) {
      toast.error(
        err instanceof ApiError ? err.message : err?.message || 'Could not mark all as read.'
      );
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <section
      className="ew-card notif-centre"
      aria-label={title}
      style={{ marginBottom: '1.5rem' }}
    >
      <div className="ew-card-head">
        <div>
          <div className="ew-eyebrow">{eyebrow}</div>
          <h3 className="ew-card-title">
            <Bell size={16} aria-hidden="true" /> {title}
            {unreadCount > 0 && (
              <span className="ew-chip ew-chip-warn" style={{ marginLeft: '0.5rem' }}>
                {unreadCount} unread
              </span>
            )}
          </h3>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
          {canManage && unreadCount > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void markAll()}
              disabled={markingAll}
            >
              <CheckCheck size={14} aria-hidden="true" />{' '}
              {markingAll ? 'Marking…' : 'Mark all read'}
            </button>
          )}
        </div>
      </div>

      {/* Summary — every count is computed by the server over the FULL scoped
          set, never over just the page being shown. */}
      {summary && (
        <div className="ew-stats">
          <div className="ew-stat">
            <span className="ew-stat-label">In your inbox</span>
            <span className="ew-stat-value">{summary.total}</span>
            <span className="ew-stat-hint">all notifications addressed to you</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Unread</span>
            <span className="ew-stat-value">{summary.unread}</span>
            <span className="ew-stat-hint">not yet opened</span>
          </div>
          <div className="ew-stat">
            <span className="ew-stat-label">Read</span>
            <span className="ew-stat-value">{summary.read}</span>
            <span className="ew-stat-hint">kept for your record</span>
          </div>
        </div>
      )}

      {/* Filter bar. */}
      {data && (
        <div className="ew-filters" role="search">
          <select
            className="ew-select"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by notification type"
          >
            <option value="">All types</option>
            {data.filters.types.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label} ({t.count})
              </option>
            ))}
          </select>

          <label className="ew-check" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => {
                setUnreadOnly(e.target.checked);
                setPage(1);
              }}
            />
            Unread only
          </label>

          {hasFilters && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      )}

      {/* A refresh/filter/page change keeps the previous page visible, so it
          needs its own honest busy indicator rather than looking frozen. */}
      {loading && data && (
        <p className="notif-centre-busy" role="status" aria-live="polite">
          <RefreshCw size={13} aria-hidden="true" className="notif-centre-spin" /> Updating your
          notifications…
        </p>
      )}

      {/* Body. */}
      {loading && !data ? (
        <p className="ew-availability" role="status">
          <Info size={13} aria-hidden="true" /> Loading your notifications…
        </p>
      ) : error ? (
        <p className="ew-availability" role="alert">
          <Info size={13} aria-hidden="true" /> {error}
        </p>
      ) : !data || data.notifications.length === 0 ? (
        <EmptyState
          icon={<Bell size={26} />}
          title={hasFilters ? 'No notifications match these filters' : 'You are all caught up'}
          description={
            hasFilters
              ? 'Try clearing the filters above. Only notifications addressed to you ever appear here.'
              : 'New in-app notices — meeting reminders, follow-up and counselling-action alerts, and department notices — will appear here.'
          }
        />
      ) : (
        <div className="notif-list">
          {data.notifications.map((n) => {
            const actionHref = safeActionHref(n.action_url);
            return (
              <div
                key={n.id}
                className={`notif-item ${n.is_read ? '' : 'unread'} ${actionHref ? 'has-action' : ''}`}
              >
                {/* Native button semantics: the row is an actionable control, not
                    a listitem masquerading as one for assistive technology. */}
                <button
                  type="button"
                  className="notif-item-main"
                  onClick={() => void markOne(n.id, !n.is_read)}
                >
                  <div className="notif-item-title">
                    {n.title}
                    {!n.is_read && <span className="sr-only"> (unread)</span>}
                  </div>
                  <div className="notif-item-msg">{n.message}</div>
                  <div className="notif-item-time">
                    {n.typeLabel ? `${n.typeLabel} · ` : ''}
                    {formatNotificationTime(n.created_at)}
                    {n.department_name ? ` · ${n.department_name}` : ''}
                  </div>
                </button>
                {actionHref && (
                  <a
                    className="notif-action-link"
                    href={actionHref}
                    aria-label={`Open destination for ${n.title}`}
                    onClick={() => {
                      if (!n.is_read) void markOne(n.id, true);
                    }}
                  >
                    Open <ChevronRight size={13} aria-hidden="true" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination. */}
      {data && data.pagination.pages > 1 && (
        <div className="ew-pagination">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={data.pagination.page <= 1 || loading}
          >
            <ChevronLeft size={14} aria-hidden="true" /> Previous
          </button>
          <span className="ew-pageinfo">
            Page {data.pagination.page} of {data.pagination.pages} ·{' '}
            {data.pagination.total} notification{data.pagination.total === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setPage((p) => p + 1)}
            disabled={!data.pagination.hasMore || loading}
          >
            Next <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Honest delivery statement, verbatim in spirit from the server policy. */}
      <p className="ew-availability" role="note">
        <BellRing size={13} aria-hidden="true" />{' '}
        <span>
          These notices are delivered <strong>in-app only</strong> — there is no email, SMS or push
          channel. Automatic reminders are reconciled by the server and never duplicated for the same
          event and recipient.
        </span>
      </p>
    </section>
  );
};

export default NotificationCentre;
