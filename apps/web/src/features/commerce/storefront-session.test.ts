import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@handmade/shared-types';
import { getMemberSession, memberFetch, safeReturnPath, saveMemberSession } from './storefront-session';

const session: AuthSession = { accessToken: 'old-access', refreshToken: 'old-refresh', expiresInSeconds: 3600,
  user: { id: 'u1', fullName: 'Minh Anh', email: 'minh@example.invalid', role: 'customer', status: 'active' } };

describe('member session refresh', () => {
  beforeEach(() => { window.sessionStorage.clear(); vi.restoreAllMocks(); });

  it('rotates on 401 and retries the protected request once with the new access token', async () => {
    saveMemberSession(session);
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...session, accessToken: 'new-access', refreshToken: 'new-refresh' }), { status: 201 }))
      .mockResolvedValueOnce(new Response('{"items":[]}', { status: 200 }));
    const response = await memberFetch('https://api.example.invalid/orders');
    expect(response.status).toBe(200);
    expect(getMemberSession()?.refreshToken).toBe('new-refresh');
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('Authorization')).toBe('Bearer new-access');
  });
});

describe('login return path', () => {
  it('accepts a product path and rejects external or malformed destinations', () => {
    expect(safeReturnPath('/products/len-cotton')).toBe('/products/len-cotton');
    expect(safeReturnPath('//example.com')).toBeNull();
    expect(safeReturnPath('/\\example.com')).toBeNull();
    expect(safeReturnPath('https://example.com')).toBeNull();
  });
});
