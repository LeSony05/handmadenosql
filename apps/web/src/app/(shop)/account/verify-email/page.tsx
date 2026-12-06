'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

function VerifyEmailContent() {
  const params = useSearchParams();
  const token = params.get('token');
  const [message, setMessage] = useState('Đang xác minh email…');
  useEffect(() => {
    if (!token) { setMessage('Liên kết xác minh không hợp lệ.'); return; }
    void fetch(`${apiBase}/auth/verify-email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then((response) => setMessage(response.ok ? 'Email đã được xác minh. Bạn có thể đăng nhập và đặt hàng.' : 'Liên kết đã hết hạn hoặc đã được sử dụng.'))
      .catch(() => setMessage('Không thể kết nối máy chủ. Vui lòng thử lại.'));
  }, [token]);
  return <section className="section"><div className="container"><h1>Xác minh email</h1><p role="status">{message}</p><a href="/account">Về tài khoản</a></div></section>;
}

export default function VerifyEmailPage() { return <Suspense fallback={<p>Đang tải…</p>}><VerifyEmailContent /></Suspense>; }
