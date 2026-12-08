import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { AuthSession } from '@handmade/shared-types';
import { saveAdminSession } from './admin-session';
import { AdminShell } from './admin-shell';

describe('AdminShell navigation', () => {
  it('collapses the desktop menu and opens and closes the mobile drawer', () => {
    render(<AdminShell webUrl="http://localhost:3000"><h1>Nội dung</h1></AdminShell>);

    expect(screen.getByRole('heading', { name: 'Nội dung' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn menu' }));
    expect(screen.getByRole('button', { name: 'Mở rộng menu' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mở menu quản trị' }));
    expect(screen.getByRole('button', { name: 'Đóng menu quản trị' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng menu quản trị' }));
    expect(screen.queryByRole('button', { name: 'Đóng menu quản trị' })).not.toBeInTheDocument();
  });

  it('updates the profile immediately after login', () => {
    window.sessionStorage.clear();
    render(<AdminShell webUrl="http://localhost:3000"><h1>Nội dung</h1></AdminShell>);
    const session: AuthSession = { accessToken: 'access', refreshToken: 'refresh', expiresInSeconds: 3600,
      user: { id: 'admin-1', fullName: 'Lan Admin', email: 'admin@example.invalid', role: 'admin', status: 'active' } };
    act(() => saveAdminSession(session));
    expect(screen.getByText('Lan Admin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
  });
});
