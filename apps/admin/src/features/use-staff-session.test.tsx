import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthSession } from '@handmade/shared-types';
import { saveAdminSession } from './admin-session';
import { useStaffSession } from './use-staff-session';

const base: AuthSession = { accessToken: 'access', refreshToken: 'refresh', expiresInSeconds: 3600,
  user: { id: 'staff-1', fullName: 'Nhân viên', email: 'staff@example.invalid', role: 'admin', status: 'active' } };

function Probe({ allowArtisan = false, allowDelivery = false }: { allowArtisan?: boolean; allowDelivery?: boolean }) {
  const [session, , ready] = useStaffSession(allowArtisan, allowDelivery);
  return <p>{!ready ? 'Đang khôi phục phiên quản trị...' : session?.user.fullName ?? 'Cần đăng nhập'}</p>;
}

describe('staff navigation session', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('restores an admin login after a page navigation', async () => {
    saveAdminSession(base);
    render(<Probe />);
    expect(await screen.findByText('Nhân viên')).toBeInTheDocument();
  });

  it('keeps artisan sessions on workshop pages only', async () => {
    saveAdminSession({ ...base, user: { ...base.user, role: 'artisan' } });
    const { rerender } = render(<Probe />);
    expect(screen.getByText('Cần đăng nhập')).toBeInTheDocument();
    rerender(<Probe allowArtisan />);
    expect(await screen.findByText('Nhân viên')).toBeInTheDocument();
  });

  it('opens only the delivery workspace for delivery staff', async () => {
    saveAdminSession({ ...base, user: { ...base.user, role: 'delivery' } });
    const { rerender } = render(<Probe />);
    expect(screen.getByText('Cần đăng nhập')).toBeInTheDocument();
    rerender(<Probe allowDelivery />);
    expect(await screen.findByText('Nhân viên')).toBeInTheDocument();
  });
});
