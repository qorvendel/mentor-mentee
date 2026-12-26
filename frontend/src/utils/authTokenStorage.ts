const AUTH_TOKEN_KEY = 'ksrce_token';

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : null;
  } catch {
    return null;
  }
}

export function getAuthToken(): string | null {
  const session = safeSessionStorage();
  const sessionToken = session ? session.getItem(AUTH_TOKEN_KEY) : null;
  if (sessionToken) return sessionToken;

  const local = safeLocalStorage();
  return local ? local.getItem(AUTH_TOKEN_KEY) : null;
}

/**
 * Store the signed session JWT according to the user's Remember Me choice.
 * - `persist = true` writes to `localStorage` (survives browser restarts).
 * - `persist = false` writes to `sessionStorage` (active browser session only).
 * - Omitting `persist` (e.g. token rotation after password change) keeps the
 *   currently active storage tier instead of escalating or downgrading it.
 */
export function setAuthToken(token: string, persist?: boolean) {
  const local = safeLocalStorage();
  const session = safeSessionStorage();
  const hasLocal = !!(local && local.getItem(AUTH_TOKEN_KEY));
  const hasSession = !!(session && session.getItem(AUTH_TOKEN_KEY));

  const shouldPersist =
    typeof persist === 'boolean' ? persist : !hasSession || hasLocal;

  if (shouldPersist) {
    if (session) session.removeItem(AUTH_TOKEN_KEY);
    if (local) local.setItem(AUTH_TOKEN_KEY, token);
  } else {
    if (local) local.removeItem(AUTH_TOKEN_KEY);
    if (session) session.setItem(AUTH_TOKEN_KEY, token);
  }
}

export function removeAuthToken() {
  const local = safeLocalStorage();
  const session = safeSessionStorage();
  if (local) local.removeItem(AUTH_TOKEN_KEY);
  if (session) session.removeItem(AUTH_TOKEN_KEY);
}
