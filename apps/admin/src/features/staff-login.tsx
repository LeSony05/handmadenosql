'use client';

import React, { useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { saveAdminSession } from './admin-session';

const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export function StaffLogin({ allowArtisan = false, allowDelivery = false, onLogin }: {
  allowArtisan?: boolean;
  allowDelivery?: boolean;
  onLogin: (session: AuthSession) => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${api}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      });
      if (!response.ok) throw new Error('Đăng nhập thất bại.');
      const session = (await response.json()) as AuthSession;
      if (session.user.role !== 'admin' && !(allowArtisan && session.user.role === 'artisan') &&
        !(allowDelivery && session.user.role === 'delivery')) {
        throw new Error(allowDelivery ? 'Cần tài khoản quản trị hoặc nhân viên giao hàng.' :
          allowArtisan ? 'Cần tài khoản quản trị hoặc thợ thủ công.' : 'Cần tài khoản quản trị.');
      }
      saveAdminSession(session);
      onLogin(session);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="admin-card" onSubmit={login}>
      <h2>Đăng nhập {allowDelivery ? 'giao hàng' : allowArtisan ? 'xưởng' : 'quản trị'}</h2>
      {error && <p role="alert">{error}</p>}
      <label className="field">Email<input name="email" type="email" autoComplete="username" required /></label>
      <label className="field">Mật khẩu<input name="password" type="password" autoComplete="current-password" required /></label>
      <button className="btn btn-primary" type="submit" disabled={busy}>Đăng nhập</button>
    </form>
  );
}
