import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AccountPage from './page';

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe('AccountPage', () => {
  it('merges the guest cart before opening a customer session', async () => {
    window.localStorage.setItem('may-len.guest-session', 'guest-test-cart');
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/login')) {
        return Response.json({
          accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
          user: { id: 'customer-1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer' },
        });
      }
      if (url.endsWith('/carts/merge')) {
        expect(JSON.parse(String(init?.body))).toEqual({
          guestSessionId: 'guest-test-cart', userId: 'customer-1',
        });
        expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access-test');
        return Response.json({ items: [] });
      }
      return Response.json({ items: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AccountPage />);
    fireEvent.change(screen.getByPlaceholderText('ban@example.com'), { target: { value: 'minh@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('••••••'), { target: { value: 'correct-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập ngay' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/carts/merge'), expect.objectContaining({ method: 'POST' }),
    ));
    expect(await screen.findByText(/Giỏ hàng của bạn đã được đồng bộ/)).toBeInTheDocument();
    expect(window.sessionStorage.getItem('may-len.member-session')).toContain('customer-1');
  });
});
