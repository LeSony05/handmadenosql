import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@handmade/shared-types';
import { adminFetch, getAdminSession, saveAdminSession } from './admin-session';

const session: AuthSession = { accessToken: 'old-access', refreshToken: 'old-refresh', expiresInSeconds: 3600,
  user: { id: 'a1', fullName: 'Admin', email: 'admin@example.invalid', role: 'admin', status: 'active' } };

describe('admin session refresh', () => {
  beforeEach(() => { window.sessionStorage.clear(); vi.restoreAllMocks(); });

  it('rotates on 401 and retries with the new access token', async () => {
    saveAdminSession(session);
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...session, accessToken: 'new-access', refreshToken: 'new-refresh' }), { status: 201 }))
      .mockResolvedValueOnce(new Response('{"items":[]}', { status: 200 }));
    const response = await adminFetch('https://api.example.invalid/orders');
    expect(response.status).toBe(200);
    expect(getAdminSession()?.refreshToken).toBe('new-refresh');
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('Authorization')).toBe('Bearer new-access');
  });
});
