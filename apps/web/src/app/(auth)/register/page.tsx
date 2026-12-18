'use client';

import React, { useEffect, useState } from 'react';
import type { AuthSession } from '@handmade/shared-types';
import { getGuestSessionId, getMemberSession, safeReturnPath, saveMemberSession } from '@/features/commerce/storefront-session';
import { AuthShell } from '@/features/commerce/auth-shell';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

function returnPath() {
  return safeReturnPath(new URLSearchParams(window.location.search).get('next')) ?? '/products';
}

export default function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [returnTo, setReturnTo] = useState('/products');

  useEffect(() => {
    const next = returnPath();
    setReturnTo(next);
    if (getMemberSession()?.user.role === 'customer') window.location.replace(next);
  }, []);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (password !== confirmPassword) {
      setError('Mật khẩu nhập lại chưa khớp.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const response = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim(), password }),
      });
      const result = await response.json() as AuthSession & { message?: string | string[] };
      if (!response.ok || !result.accessToken || !result.user) {
        setError(Array.isArray(result.message) ? result.message.join(', ') : result.message ?? 'Chưa tạo được tài khoản. Vui lòng thử lại.');
        return;
      }
      if (result.user.role !== 'customer') {
        setError('Tài khoản này không dành cho khách hàng.');
        return;
      }

      const guestSessionId = getGuestSessionId();
      if (/^[a-f0-9]{64}$/.test(guestSessionId)) {
        await fetch(`${API_BASE}/carts/merge`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${result.accessToken}` },
          body: JSON.stringify({ guestSessionId }),
        }).catch(() => null);
      }
      saveMemberSession(result);
      window.location.assign(returnPath());
    } catch {
      setError('Chưa thể kết nối để đăng ký. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell mode="register">
      <form className="auth-fields" onSubmit={handleSubmit}>
        <label>Họ và tên
          <input type="text" autoComplete="name" required minLength={2} placeholder="Tên của bạn" value={fullName}
            onChange={(event) => setFullName(event.target.value)} />
        </label>
        <label>Email
          <input type="email" autoComplete="email" required placeholder="ban@example.com" value={email}
            onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label>Mật khẩu
          <input type="password" autoComplete="new-password" required minLength={8} placeholder="Ít nhất 8 ký tự" value={password}
            onChange={(event) => setPassword(event.target.value)} />
        </label>
        <label>Nhập lại mật khẩu
          <input type="password" autoComplete="new-password" required minLength={8} placeholder="Nhập lại mật khẩu" value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)} />
        </label>
        {error && <p className="auth-form-error" role="alert">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
        </button>
      </form>
      <p className="auth-form-switch">
        Đã có tài khoản? <a href={`/login?next=${encodeURIComponent(returnTo)}`}>Đăng nhập</a>
      </p>
    </AuthShell>
  );
}
