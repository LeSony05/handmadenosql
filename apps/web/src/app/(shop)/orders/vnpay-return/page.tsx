'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { getMemberSession, memberFetch } from '@/features/commerce/storefront-session';

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

interface ReturnState {
  verified: boolean;
  successful: boolean;
  orderCode: string | null;
  status: string | null;
  paymentStatus: string | null;
}

function VnpayReturnContent() {
  const params = useSearchParams();
  const query = params.toString();
  const [state, setState] = useState<ReturnState | null>(null);
  const [message, setMessage] = useState('Đang kiểm tra thanh toán…');

  useEffect(() => {
    if (!query) { setMessage('Thiếu thông tin trả về từ VNPAY.'); return; }
    let active = true;
    async function refresh() {
      try {
        const response = await fetch(`${apiBase}/orders/vnpay/verify-return?${query}`, { cache: 'no-store' });
        if (!active) return;
        const result = await response.json() as ReturnState;
        setState(result);
        if (!result.verified) setMessage('Thông tin thanh toán không hợp lệ. Vui lòng kiểm tra đơn trong tài khoản.');
        else if (result.paymentStatus === 'PAID') setMessage('VNPAY đã xác nhận thanh toán. Đơn hàng đang được xử lý.');
        else if (result.paymentStatus === 'FAILED' || result.paymentStatus === 'EXPIRED') setMessage('Thanh toán chưa thành công. Bạn có thể tạo lại đơn hàng.');
        else setMessage('Đã nhận kết quả từ cổng thanh toán. Đang chờ VNPAY xác nhận IPN; trang sẽ tự cập nhật.');
      } catch { if (active) setMessage('Chưa thể kiểm tra trạng thái. Vui lòng thử lại trong tài khoản.'); }
    }
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [query]);

  async function retry() {
    if (!state?.orderCode || !getMemberSession()) { setMessage('Vui lòng đăng nhập để thanh toán lại.'); return; }
    const response = await memberFetch(`${apiBase}/orders/${encodeURIComponent(state.orderCode)}/retry-payment`, { method: 'POST' });
    if (!response.ok) { setMessage('Đơn này không thể thanh toán lại. Hãy tạo đơn mới từ giỏ hàng.'); return; }
    const result = await response.json() as { paymentUrl: string };
    window.location.assign(result.paymentUrl);
  }

  return <section className="section"><div className="container" style={{ maxWidth: 760 }}>
    <h1>Kết quả thanh toán VNPAY</h1>
    <p role="status">{message}</p>
    {state?.verified && state.orderCode ? <p>Mã đơn: <strong>{state.orderCode}</strong> · Trạng thái trên máy chủ: <strong>{state.paymentStatus}</strong></p> : null}
    {state?.verified && state.paymentStatus === 'PENDING' ? <button className="btn btn-primary" type="button" onClick={() => { void retry(); }}>Thanh toán lại</button> : null}
    <a className="btn btn-outline" href="/account">Xem đơn trong tài khoản</a>
    <a className="btn btn-outline" href="/cart">Về giỏ hàng</a>
  </div></section>;
}

export default function VnpayReturnPage() { return <Suspense fallback={<p>Đang tải…</p>}><VnpayReturnContent /></Suspense>; }
