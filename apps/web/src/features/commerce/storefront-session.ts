import type { AuthSession } from '@handmade/shared-types';

const memberKey = 'may-len.member-session';
let temporaryGuestId: string | undefined;
let refreshPromise: Promise<AuthSession | null> | null = null;
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

function storedMember(): { session: AuthSession; expiresAt: number; refreshExpiresAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(memberKey);
    if (!raw) return null;
    const stored = JSON.parse(raw) as { session: AuthSession; expiresAt: number; refreshExpiresAt?: number };
    return { ...stored, refreshExpiresAt: stored.refreshExpiresAt ?? stored.expiresAt + 6 * 24 * 3600_000 };
  } catch { return null; }
}

export function getMemberSession(): AuthSession | null {
  const stored = storedMember();
  return stored && stored.refreshExpiresAt > Date.now() ? stored.session : null;
}

export function safeReturnPath(path: string | null): string | null {
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.includes('\\') || /[\u0000-\u001f]/.test(path)) return null;
  return path;
}

export function requireCustomerSession(returnTo: string): AuthSession | null {
  const session = getMemberSession();
  if (session?.user.role === 'customer') return session;
  const destination = safeReturnPath(returnTo) ?? '/products';
  window.location.assign(`/account?next=${encodeURIComponent(destination)}`);
  return null;
}

export function saveMemberSession(session: AuthSession) {
  window.sessionStorage.setItem(memberKey, JSON.stringify({
    session, expiresAt: Date.now() + session.expiresInSeconds * 1000,
    refreshExpiresAt: Date.now() + 7 * 24 * 3600_000,
  }));
}

export async function refreshMemberSession(): Promise<AuthSession | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const current = storedMember();
    if (!current || current.refreshExpiresAt <= Date.now()) return null;
    const response = await fetch(`${apiBase}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: current.session.refreshToken }) });
    if (!response.ok) { clearMemberSession(); return null; }
    const session = await response.json() as AuthSession;
    saveMemberSession(session);
    return session;
  })().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

export async function memberFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const current = getMemberSession();
  const headers = new Headers(init.headers);
  if (current) headers.set('Authorization', `Bearer ${current.accessToken}`);
  let response = await fetch(input, { ...init, headers });
  if (response.status === 401 && current) {
    const renewed = await refreshMemberSession();
    if (renewed) {
      headers.set('Authorization', `Bearer ${renewed.accessToken}`);
      response = await fetch(input, { ...init, headers });
    }
  }
  return response;
}

export function clearMemberSession() {
  const session = getMemberSession();
  if (session) void fetch(`${apiBase}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: session.refreshToken }) }).catch(() => undefined);
  window.sessionStorage.removeItem(memberKey);
}

export function getGuestSessionId(): string {
  const key = 'may-len.guest-session';
  try {
    const saved = window.localStorage.getItem(key);
    if (saved) return saved;
    temporaryGuestId ??= `guest-${window.crypto.randomUUID()}`;
    window.localStorage.setItem(key, temporaryGuestId);
  } catch {
    temporaryGuestId ??= `guest-${window.crypto.randomUUID()}`;
  }
  return temporaryGuestId;
}

export async function ensureGuestCartSession(): Promise<string> {
  const response = await fetch(`${apiBase}/carts/guest-session`, { method: 'POST', credentials: 'include' });
  if (!response.ok) throw new Error('Không thể tạo phiên giỏ khách');
  const { sessionId } = await response.json() as { sessionId: string };
  if (!/^[a-f0-9]{64}$/.test(sessionId)) throw new Error('Phiên giỏ khách không hợp lệ');
  temporaryGuestId = sessionId;
  try { window.localStorage.setItem('may-len.guest-session', sessionId); } catch { /* Session remains in memory. */ }
  return sessionId;
}
