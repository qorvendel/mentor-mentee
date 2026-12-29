/**
 * KSRCE Institutional Centralized API Error Handler
 *
 * Maps HTTP status codes & network conditions to user-friendly messages
 * without exposing sensitive stack traces, DB credentials, or server paths.
 */

export type ApiErrorType =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'STUDENT_NOT_FOUND'
  | 'MENTOR_NOT_FOUND'
  | 'CONFLICT'
  | 'RECORD_LOCKED'
  | 'VALIDATION_ERROR'
  | 'TOO_MANY_REQUESTS'
  | 'SERVER_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'OFFLINE'
  | 'UNKNOWN';

export interface FormattedError {
  type: ApiErrorType;
  title: string;
  message: string;
  statusCode: number;
  retryAfterSeconds?: number;
}

/** Parse a Retry-After HTTP header (delta-seconds or HTTP-date) into positive whole seconds. */
export function parseRetryAfter(headerValue?: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = String(headerValue).trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs > 0 ? Math.ceil(secs) : undefined;
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const diffSecs = Math.ceil((dateMs - Date.now()) / 1000);
    return diffSecs > 0 ? diffSecs : undefined;
  }
  return undefined;
}

/** Format a retry delay in seconds into concise human-readable copy. */
export function formatRetryAfter(seconds: number): string {
  const safe = Math.max(1, Math.ceil(seconds));
  if (safe < 60) return `${safe} second${safe === 1 ? '' : 's'}`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (rem === 0) return `${mins} minute${mins === 1 ? '' : 's'}`;
  return `${mins} minute${mins === 1 ? '' : 's'} ${rem} second${rem === 1 ? '' : 's'}`;
}

/** Avoid surfacing internal stack traces or filesystem paths from raw server messages. */
function isSafeUserMessage(raw?: string): raw is string {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return false;
  return !/(?:\bat\s+\w+\s*\(|[a-z]:\\|\/(?:app|src|usr|home)\/|stack|errno|econn)/i.test(trimmed);
}

/**
 * Format any HTTP status code or error into friendly institutional copy
 */
export function formatApiError(
  status: number,
  rawMessage?: string,
  endpoint?: string,
  retryAfterSeconds?: number
): FormattedError {
  const msgLower = (rawMessage || '').toLowerCase();
  const endLower = (endpoint || '').toLowerCase();

  // 0 / Request Timeout (must run before generic NETWORK_ERROR so a slow server
  // response is never misreported as an offline / disconnected client).
  if (status === 408 || (status === 0 && (msgLower.includes('timed out') || msgLower.includes('timeout')))) {
    return {
      type: 'TIMEOUT',
      statusCode: status,
      title: 'Request Timed Out',
      message: rawMessage || 'The server took too long to respond. Please try again.',
    };
  }

  // 0 / Network Failure / Offline
  if (status === 0 || !navigator.onLine || msgLower.includes('failed to fetch') || msgLower.includes('networkerror')) {
    return {
      type: 'NETWORK_ERROR',
      statusCode: 0,
      title: 'Unable to Connect',
      message: "We couldn't connect to the server. Please check your internet connection and try again.",
    };
  }

  // 400 Bad Request
  if (status === 400) {
    return {
      type: 'VALIDATION_ERROR',
      statusCode: 400,
      title: 'Invalid Request',
      message: rawMessage || 'Please verify the submitted institutional information and try again.',
    };
  }

  // 401 Unauthorized
  if (status === 401) {
    return {
      type: 'UNAUTHORIZED',
      statusCode: 401,
      title: 'Authentication Failed',
      message: rawMessage || (endpoint?.includes('/auth/login') ? 'Invalid username or password.' : 'Please login to continue.'),
    };
  }

  // 403 Forbidden / Access Denied
  if (status === 403) {
    return {
      type: 'FORBIDDEN',
      statusCode: 403,
      title: 'Access Denied',
      message: "You don't have permission to access this page.",
    };
  }

  // 404 Not Found
  if (status === 404) {
    if (msgLower.includes('student') || endLower.includes('student')) {
      return {
        type: 'STUDENT_NOT_FOUND',
        statusCode: 404,
        title: 'Student Not Found',
        message: 'The requested student profile could not be found.',
      };
    }
    if (msgLower.includes('mentor') || msgLower.includes('faculty') || endLower.includes('mentor') || endLower.includes('faculty')) {
      return {
        type: 'MENTOR_NOT_FOUND',
        statusCode: 404,
        title: 'Mentor Not Found',
        message: 'The requested mentor profile could not be found.',
      };
    }
    return {
      type: 'NOT_FOUND',
      statusCode: 404,
      title: 'Page Not Found',
      message: "The page you're looking for doesn't exist or may have been moved.",
    };
  }

  // 409 Conflict.
  // The backend uses 409 for two distinct situations: a genuine duplicate, and a
  // refused state-machine transition (a read-only or mentor-confirmed record).
  // The server's own message is authoritative in both cases, so it is surfaced
  // verbatim rather than relabelled as "Duplicate Entry", which was actively
  // misleading for a locked record.
  if (status === 409) {
    const isLockConflict =
      msgLower.includes('permanently locked') ||
      msgLower.includes('read-only') ||
      msgLower.includes('cannot move to') ||
      msgLower.includes('cannot be submitted') ||
      msgLower.includes('cannot be deleted') ||
      msgLower.includes('cannot be edited');

    return {
      type: isLockConflict ? 'RECORD_LOCKED' : 'CONFLICT',
      statusCode: 409,
      title: isLockConflict ? 'Record Locked' : 'Duplicate Entry',
      message:
        rawMessage ||
        (isLockConflict
          ? 'This record is read-only in its current state.'
          : 'A record with this information already exists in the institutional database.'),
    };
  }

  // 422 Unprocessable Entity
  if (status === 422) {
    return {
      type: 'VALIDATION_ERROR',
      statusCode: 422,
      title: 'Validation Error',
      message: rawMessage || 'Required institutional fields are missing or invalid.',
    };
  }

  // 429 Too Many Requests
  if (status === 429) {
    const baseMessage = isSafeUserMessage(rawMessage)
      ? rawMessage.trim()
      : 'Too many requests sent. Please wait a moment before trying again.';
    const safeRetry =
      typeof retryAfterSeconds === 'number' && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.ceil(retryAfterSeconds)
        : undefined;
    const message = safeRetry
      ? `${baseMessage.replace(/\.?$/, '.')} Retry in ${formatRetryAfter(safeRetry)}.`
      : baseMessage;
    return {
      type: 'TOO_MANY_REQUESTS',
      statusCode: 429,
      title: 'Too Many Requests',
      message,
      ...(safeRetry ? { retryAfterSeconds: safeRetry } : {}),
    };
  }

  // 500 Internal Server Error
  if (status === 500) {
    return {
      type: 'SERVER_ERROR',
      statusCode: 500,
      title: 'Something Went Wrong',
      message: 'Something went wrong on our side. Please try again later.',
    };
  }

  // 502 / 503 / 504 Service / Database Unavailable
  if (status === 502 || status === 503 || status === 504) {
    return {
      type: 'SERVICE_UNAVAILABLE',
      statusCode: status,
      title: 'Service Temporarily Unavailable',
      message: "We're having trouble loading your data. Please try again shortly.",
    };
  }

  // Default fallback
  return {
    type: 'UNKNOWN',
    statusCode: status,
    title: 'Unexpected Error',
    message: rawMessage || 'An unexpected institutional error occurred.',
  };
}

/**
 * Custom institutional API error class
 */
export class ApiError extends Error {
  public type: ApiErrorType;
  public statusCode: number;
  public userTitle: string;
  public userMessage: string;
  public rawMessage?: string;
  public details?: any;
  /**
   * Step 11: structured payloads returned ALONGSIDE an honest failure status
   * (e.g. the AI Mentor Copilot still returns its server-derived verified
   * facts when the provider is down). Purely additive — no existing caller
   * reads it; `details` keeps its original meaning (`errors`).
   */
  public data?: any;
  public retryAfterSeconds?: number;

  constructor(
    statusCode: number,
    rawMessage?: string,
    endpoint?: string,
    details?: any,
    data?: any,
    retryAfterSeconds?: number
  ) {
    const formatted = formatApiError(statusCode, rawMessage, endpoint, retryAfterSeconds);
    super(formatted.message);
    this.name = 'ApiError';
    this.type = formatted.type;
    this.statusCode = statusCode;
    this.userTitle = formatted.title;
    this.userMessage = formatted.message;
    this.rawMessage = rawMessage;
    this.details = details;
    this.data = data;
    this.retryAfterSeconds = formatted.retryAfterSeconds;
  }
}
