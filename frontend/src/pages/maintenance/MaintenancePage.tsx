import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RefreshCcw, Home, ShieldAlert, Clock, WifiOff } from 'lucide-react';
import { api } from '../../api/client';

/**
 * KSRCE-branded Maintenance Page.
 *
 * Shown to non-admin users (and unauthenticated visitors reaching protected
 * surfaces) while maintenance mode is ON. The page never performs business
 * API calls that could 503, so it cannot create a redirect loop. It reads the
 * public maintenance status endpoint (exempt from enforcement) to render the
 * administrator-configured title, message, ETA and contact, falling back to
 * sensible branded defaults if the endpoint is unreachable.
 *
 * All presentation uses CSS classes defined in frontend/src/styles/index.css
 * (KSRCE design system tokens: --color-navy-*, --color-gold-*, --surface,
 * --text-*, --border-color). Light/dark themes are supported through the
 * existing data-theme-mode attribute; no separate theme system is introduced.
 */

interface MaintenancePageProps {
  onGoDashboard?: () => void;
  onGoBack?: () => void;
}

const DEFAULT_TITLE = "We're Under Maintenance";
const DEFAULT_MESSAGE =
  "The KSRCE Digital Mentor–Mentee Management System is temporarily offline for scheduled maintenance. " +
  "It will be available again once maintenance is complete.";
const DEFAULT_ETA: string | null = null;
const DEFAULT_CONTACT: string | null = null;

interface MaintenanceStatus {
  enabled: boolean;
  title: string;
  message: string;
  eta: string | null;
  contact: string | null;
  updatedAt: string | null;
}

export const MaintenancePage: React.FC<MaintenancePageProps> = ({
  onGoDashboard,
  onGoBack,
}) => {
  const navigate = useNavigate();
  const [status, setStatus] = useState<MaintenanceStatus | null>(null);
  const [collegeConfig, setCollegeConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const handleRefresh = useCallback(() => {
    setError(null);
    setLoading(true);
    void api.maintenance
      .getStatus()
      .then((res) => {
        if (res.success && res.data) {
          setStatus(res.data as MaintenanceStatus);
        } else {
          setStatus(defaultStatus());
        }
      })
      .catch(() => {
        setStatus(defaultStatus());
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    void handleRefresh();
  }, [handleRefresh]);

  // Fetch college branding configuration (public endpoint).
  useEffect(() => {
    let mounted = true;
    const fetchCollegeConfig = async () => {
      try {
        const res = await api.college.config();
        if (mounted && res.success && res.data) {
          setCollegeConfig(res.data);
        }
      } catch {
        // College config load is non-fatal; fall back to KSRCE defaults.
      }
    };
    void fetchCollegeConfig();
    return () => {
      mounted = false;
    };
  }, []);

  const handleDashboard = useCallback(() => {
    if (onGoDashboard) {
      onGoDashboard();
    } else {
      navigate('/', { replace: true });
    }
  }, [navigate, onGoDashboard]);

  const handleBack = useCallback(() => {
    if (onGoBack) {
      onGoBack();
    } else if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/', { replace: true });
    }
  }, [navigate, onGoBack]);

  const config = status ?? defaultStatus();
  const title = config.title || DEFAULT_TITLE;
  const message = config.message || DEFAULT_MESSAGE;
  const showEta = Boolean(config.eta && config.eta.trim());
  const showContact = Boolean(config.contact && config.contact.trim());
  const showUpdatedAt = Boolean(config.updatedAt && config.updatedAt.trim());

  return (
    <div className="maintenance-page" role="main" aria-live="polite">
      <div className="maintenance-card">
        {/* Institutional branding header */}
        <div className="maintenance-brand">
          <img
            src={collegeConfig?.logoUrl || '/ksrce-logo.png'}
            alt={collegeConfig?.collegeShortName || 'K.S.R. College of Engineering'}
            className="maintenance-logo"
          />
          <div className="maintenance-college-name">
            {collegeConfig?.collegeName || 'K.S.R. COLLEGE OF ENGINEERING'}
          </div>
          <div className="maintenance-college-sub">
            {collegeConfig?.universityAffiliation || 'AUTONOMOUS • AFFILIATED TO ANNA UNIVERSITY'}
          </div>
        </div>

        <div className="maintenance-divider" />

        {/* Maintenance status icon */}
        <div className="maintenance-icon">
          <ShieldAlert size={28} />
        </div>

        <h1 className="maintenance-title">{title}</h1>

        <p className="maintenance-message">{message}</p>

        {/* Optional estimated completion time */}
        {showEta && (
          <div className="maintenance-eta">
            <Clock size={16} />
            <span>Estimated completion: {config.eta}</span>
          </div>
        )}

        {/* Optional support / contact information */}
        {showContact && (
          <div className="maintenance-contact">
            <WifiOff size={16} />
            <span>Need help? Contact {config.contact}</span>
          </div>
        )}

        {/* Optional last updated */}
        {showUpdatedAt && (
          <div className="maintenance-updated">
            <span>Last updated: {new Date(config.updatedAt).toLocaleString()}</span>
          </div>
        )}

        {/* Recovery guidance */}
        <p className="maintenance-guidance">
          No action is needed on your end. The system will be available again
          once maintenance is complete. Use Refresh to check whether it is back
          online.
        </p>

        {/* Action buttons */}
        <div className="maintenance-actions">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            className="btn btn-primary maintenance-btn-refresh"
          >
            {loading ? (
              <>
                <RefreshCcw size={16} className="maintenance-spin" />
                Checking…
              </>
            ) : (
              <>
                <RefreshCcw size={16} />
                Refresh / Try Again
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDashboard}
            className="btn btn-secondary maintenance-btn-dashboard"
          >
            <Home size={16} />
            Go to Dashboard
          </button>
        </div>
      </div>

      <div className="maintenance-footer">
        {collegeConfig?.collegeName || 'K.S.R. College of Engineering (Autonomous)'} • Digital Mentor–Mentee Management System
      </div>

      {error && (
        <div className="maintenance-error">
          Unable to reach the server at the moment. Please check your connection
          and try again.
        </div>
      )}
    </div>
  );
};

function defaultStatus(): MaintenanceStatus {
  return {
    enabled: true,
    title: DEFAULT_TITLE,
    message: DEFAULT_MESSAGE,
    eta: DEFAULT_ETA,
    contact: DEFAULT_CONTACT,
    updatedAt: null,
  };
}
