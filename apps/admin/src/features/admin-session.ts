import type { AuthSession } from '@handmade/shared-types';

const ADMIN_SESSION_KEY = 'may-len.admin-session';

export function getAdminSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!saved) return null;
    const { session, expiresAt } = JSON.parse(saved) as {
      session: AuthSession;
      expiresAt: number;
    };
    return expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
}

export function saveAdminSession(session: AuthSession): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.setItem(
    ADMIN_SESSION_KEY,
    JSON.stringify({
      session,
      expiresAt: Date.now() + session.expiresInSeconds * 1000,
    }),
  );
}

export function clearAdminSession(): void {
  if (typeof window === 'undefined') return;
  window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
}
