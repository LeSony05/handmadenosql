import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { saveMemberSession } from '../commerce/storefront-session';
import { AccountLink } from './account-link';

afterEach(() => window.sessionStorage.clear());

it('opens the account dropdown for a signed-in customer', () => {
  saveMemberSession({
    accessToken: 'access-test', refreshToken: 'refresh-test', expiresInSeconds: 900,
    user: { id: 'customer-1', fullName: 'Lê Sony', email: 'sony@example.com', role: 'customer', status: 'active' },
  });

  render(<AccountLink />);

  const trigger = screen.getByRole('button', { name: 'Tài khoản của Lê Sony' });
  expect(screen.getByText('Lê Sony')).toBeInTheDocument();
  fireEvent.click(trigger);

  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('link', { name: 'Tài khoản của tôi' })).toHaveAttribute('href', '/account');
  expect(screen.getByRole('link', { name: 'Đơn mua' })).toHaveAttribute('href', '/account?tab=orders');
  expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('navigation', { name: 'Menu tài khoản' })).not.toBeInTheDocument();
});

it('offers login when there is no customer session', () => {
  render(<AccountLink />);

  expect(screen.getByRole('link', { name: 'Đăng nhập hoặc đăng ký' })).toHaveAttribute('href', '/login?next=%2Faccount');
  expect(screen.getByText('Tài khoản')).toBeInTheDocument();
});
