import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthSession } from '@handmade/shared-types';
import { saveAdminSession } from './admin-session';
import { AdminShell } from './admin-shell';

describe('AdminShell navigation', () => {
  const session: AuthSession = { accessToken: 'access', refreshToken: 'refresh', expiresInSeconds: 3600,
    user: { id: 'admin-1', fullName: 'Lan Admin', email: 'admin@example.invalid', role: 'admin', status: 'active' } };

  beforeEach(() => window.sessionStorage.clear());

  it('shows only the login form without a saved session', () => {
    render(<AdminShell webUrl="http://localhost:3000"><h1>Nội dung quản trị</h1></AdminShell>);
    expect(screen.getByRole('heading', { name: 'Đăng nhập quản trị' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).not.toBeInTheDocument();
    expect(screen.queryByText('Nội dung quản trị')).not.toBeInTheDocument();
    expect(screen.queryByText('Quản trị viên')).not.toBeInTheDocument();
  });

  it('collapses the desktop menu and opens and closes the mobile drawer', () => {
    saveAdminSession(session);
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
    render(<AdminShell webUrl="http://localhost:3000"><h1>Nội dung</h1></AdminShell>);
    act(() => saveAdminSession(session));
    expect(screen.getByText('Lan Admin')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đăng xuất' })).toBeInTheDocument();
  });
});
