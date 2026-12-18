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
  const [challengeId, setChallengeId] = useState<string | null>(null);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`${api}/auth/login${challengeId ? '/mfa' : ''}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(challengeId ? { challengeId, code: form.get('code') } :
          { email: form.get('email'), password: form.get('password') }),
      });
      if (!response.ok) throw new Error('Đăng nhập thất bại.');
      const result = (await response.json()) as AuthSession | { mfaRequired: true; challengeId: string };
      if ('mfaRequired' in result) { setChallengeId(result.challengeId); return; }
      const session = result;
      if (!['admin', 'owner', 'order_staff', 'stock_staff'].includes(session.user.role) && !(allowArtisan && session.user.role === 'artisan') &&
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
    <div className="staff-login-layout">
      <div className="staff-login-intro">
        <span className="staff-login-kicker">MÂY &amp; LEN / VẬN HÀNH</span>
        <h1>Mọi công đoạn,<br />trong một nơi.</h1>
        <p>Theo dõi sản phẩm, đơn hàng và giao hàng của cửa tiệm trong một không gian làm việc rõ ràng.</p>
        <div className="staff-login-steps" aria-hidden="true"><span>01&nbsp; Sản phẩm</span><span>02&nbsp; Đơn hàng</span><span>03&nbsp; Giao hàng</span></div>
      </div>
      <form className="admin-card staff-login-card" onSubmit={login}>
        <span className="eyebrow">Dành cho nhân sự cửa tiệm</span>
        <h2>Đăng nhập {allowDelivery ? 'giao hàng' : allowArtisan ? 'xưởng' : 'quản trị'}</h2>
        <p className="muted">Sử dụng tài khoản đã được cấp quyền để bắt đầu ca làm việc.</p>
        {error && <p className="staff-login-error" role="alert">{error}</p>}
        {challengeId ? <label className="field">Mã xác thực gửi qua email
          <input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" required /></label> : <>
          <label className="field">Email<input name="email" type="email" autoComplete="username" placeholder="ten@mayvalen.vn" required /></label>
          <label className="field">Mật khẩu<input name="password" type="password" autoComplete="current-password" placeholder="Nhập mật khẩu" required /></label>
        </>}
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Đang đăng nhập...' : challengeId ? 'Xác thực' : 'Đăng nhập'}</button>
      </form>
    </div>
  );
}
