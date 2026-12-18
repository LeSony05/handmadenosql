import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import LoginPage from './page';

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
});

it('shows password sign-in immediately and switches to email code sign-in', async () => {
  const fetchMock = vi.fn().mockImplementation(async () => Response.json({
    sent: true, challengeId: '8afd3c3d-4c4a-48bf-a4eb-658ee2d0fa12', expiresInSeconds: 600,
  }));
  vi.stubGlobal('fetch', fetchMock);
  render(<LoginPage />);

  expect(screen.getByLabelText('Email')).toBeInTheDocument();
  expect(screen.getByLabelText('Mật khẩu')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Đăng nhập$/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập bằng email' }));
  expect(screen.getByLabelText('Email')).toBeInTheDocument();
  expect(screen.queryByLabelText('Mật khẩu')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'minh@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi mã đăng nhập' }));

  expect(await screen.findByLabelText('Mã 6 số')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xác nhận mã và đăng nhập' })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/auth/login/email/request'),
    expect.objectContaining({ method: 'POST' }));
});

it('shows a clear error when email delivery is not configured', async () => {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => Response.json({
    message: 'Gửi mã email chưa được cấu hình. Hãy đăng nhập bằng mật khẩu.',
  }, { status: 503 })));
  render(<LoginPage />);
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập bằng email' }));
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'minh@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi mã đăng nhập' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('Gửi mã email chưa được cấu hình');
  expect(screen.getByRole('button', { name: 'Gửi mã đăng nhập' })).toBeInTheDocument();
});

it('returns to the password form from email sign-in', () => {
  render(<LoginPage />);
  expect(screen.getByLabelText('Email')).toBeInTheDocument();
  expect(screen.getByLabelText('Mật khẩu')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập bằng email' }));
  fireEvent.click(screen.getByRole('button', { name: '← Đăng nhập bằng mật khẩu' }));
  expect(screen.getByLabelText('Mật khẩu')).toBeInTheDocument();
  expect(screen.queryByText('Đăng nhập ngay')).not.toBeInTheDocument();
  expect(screen.queryByText(/Google/)).not.toBeInTheDocument();
});
