import { render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AccountPage from './page';

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

it('shows account details without an embedded login or registration form', async () => {
  const session = {
    accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
    user: { id: 'customer-1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer' },
  };
  window.sessionStorage.setItem('may-len.member-session', JSON.stringify({
    session, expiresAt: Date.now() + 900_000, refreshExpiresAt: Date.now() + 86_400_000,
  }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ items: [] })));

  render(<AccountPage />);

  expect(await screen.findByRole('heading', { name: 'Minh Anh' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Email đăng nhập' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Đăng ký thành viên' })).not.toBeInTheDocument();
});

it('opens the orders tab from the account menu link', async () => {
  window.history.replaceState({}, '', '/account?tab=orders');
  window.sessionStorage.setItem('may-len.member-session', JSON.stringify({
    session: { accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
      user: { id: 'customer-1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer' } },
    expiresAt: Date.now() + 900_000, refreshExpiresAt: Date.now() + 86_400_000,
  }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ items: [] })));

  render(<AccountPage />);

  expect(await screen.findByText(/Bạn chưa có đơn hàng nào/)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Minh Anh' })).not.toBeInTheDocument();
});

it('shows profile without verification or password controls', async () => {
  window.sessionStorage.setItem('may-len.member-session', JSON.stringify({
    session: { accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
      user: { id: 'customer-1', fullName: 'Minh Anh', email: 'minh@example.com',
        role: 'customer', emailVerified: false } },
    expiresAt: Date.now() + 900_000, refreshExpiresAt: Date.now() + 86_400_000,
  }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({ items: [] })));

  render(<AccountPage />);

  expect(await screen.findByText('minh@example.com')).toBeInTheDocument();
  expect(screen.queryByText('Email chưa được xác minh')).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Bảo mật tài khoản' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cập nhật mật khẩu' })).not.toBeInTheDocument();
});

it('shows the phone and delivery address from the latest order', async () => {
  window.sessionStorage.setItem('may-len.member-session', JSON.stringify({
    session: { accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
      user: { id: 'customer-1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer' } },
    expiresAt: Date.now() + 900_000, refreshExpiresAt: Date.now() + 86_400_000,
  }));
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => Response.json({
    items: url.endsWith('/orders') ? [{ shippingAddress: {
      recipientName: 'Minh Anh', phone: '0901234567', street: '12 Trần Phú', ward: 'Phường 3', city: 'Đà Lạt',
    } }] : [],
  })));

  render(<AccountPage />);

  expect(await screen.findByText('0901234567')).toBeInTheDocument();
  expect(screen.getByText('12 Trần Phú, Phường 3, Đà Lạt')).toBeInTheDocument();
});
