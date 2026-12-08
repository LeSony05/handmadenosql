import type { AuthSession } from '@handmade/shared-types';

const ADMIN_SESSION_KEY = 'may-len.admin-session';
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
let refreshPromise: Promise<AuthSession | null> | null = null;

function storedAdmin(): { session: AuthSession; expiresAt: number; refreshExpiresAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as { session: AuthSession; expiresAt: number; refreshExpiresAt?: number };
    return { ...stored, refreshExpiresAt: stored.refreshExpiresAt ?? stored.expiresAt + 6 * 24 * 3600_000 };
  } catch { return null; }
}

export function getAdminSession(): AuthSession | null {
  const stored = storedAdmin();
  return stored && stored.refreshExpiresAt > Date.now() ? stored.session : null;
}

export function saveAdminSession(session: AuthSession): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(
    ADMIN_SESSION_KEY,
    JSON.stringify({
      session,
      expiresAt: Date.now() + session.expiresInSeconds * 1000,
      refreshExpiresAt: Date.now() + 7 * 24 * 3600_000,
    }),
  );
  window.dispatchEvent(new Event('admin-session-changed'));
}

export async function refreshAdminSession(): Promise<AuthSession | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const current = storedAdmin();
    if (!current || current.refreshExpiresAt <= Date.now()) return null;
    const response = await fetch(`${apiBase}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: current.session.refreshToken }) });
    if (!response.ok) { clearAdminSession(); return null; }
    const session = await response.json() as AuthSession;
    saveAdminSession(session);
    return session;
  })().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export async function adminFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const current = getAdminSession();
  const headers = new Headers(init.headers);
  if (current) headers.set('Authorization', `Bearer ${current.accessToken}`);
  let response = await fetch(input, { ...init, headers });
  if (response.status === 401 && current) {
    const renewed = await refreshAdminSession();
    if (renewed) {
      headers.set('Authorization', `Bearer ${renewed.accessToken}`);
      response = await fetch(input, { ...init, headers });
    }
  }
  return response;
}

export function clearAdminSession(): void {
  if (typeof window === 'undefined') return;
  const session = getAdminSession();
  if (session) void fetch(`${apiBase}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: session.refreshToken }) }).catch(() => undefined);
  window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
  window.dispatchEvent(new Event('admin-session-changed'));
}
