import type { AuthSession } from '@handmade/shared-types';

const memberKey = 'may-len.member-session';
let temporaryGuestId: string | undefined;

export function getMemberSession(): AuthSession | null {
  try {
    const saved = window.sessionStorage.getItem(memberKey);
    if (!saved) return null;
    const { session, expiresAt } = JSON.parse(saved) as { session: AuthSession; expiresAt: number };
    return expiresAt > Date.now() ? session : null;
  } catch {
    return null;
  }
}

export function saveMemberSession(session: AuthSession) {
  window.sessionStorage.setItem(memberKey, JSON.stringify({
    session, expiresAt: Date.now() + session.expiresInSeconds * 1000,
  }));
}

export function clearMemberSession() {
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
