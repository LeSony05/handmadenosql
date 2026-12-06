'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ResetPasswordInputSchema } from '@handmade/shared-types';

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

function ResetPasswordContent() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const input = ResetPasswordInputSchema.safeParse({ token, newPassword: password });
    if (!input.success) { setMessage(input.error.issues[0]?.message ?? 'Dữ liệu không hợp lệ'); return; }
    const response = await fetch(`${apiBase}/auth/reset-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) });
    setMessage(response.ok ? 'Mật khẩu đã đổi. Hãy đăng nhập lại.' : 'Liên kết đã hết hạn hoặc đã được sử dụng.');
  }
  return <section className="section"><div className="container"><h1>Đặt lại mật khẩu</h1><form onSubmit={submit}><label>Mật khẩu mới <input type="password" minLength={8} maxLength={128} required value={password} onChange={(event) => setPassword(event.target.value)} /></label><button className="btn btn-primary" type="submit">Đổi mật khẩu</button></form><p role="status">{message}</p><a href="/account">Về đăng nhập</a></div></section>;
}

export default function ResetPasswordPage() { return <Suspense fallback={<p>Đang tải…</p>}><ResetPasswordContent /></Suspense>; }
