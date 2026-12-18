'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd } from '@handmade/shared-types';
import { getMemberSession, memberFetch } from '@/features/commerce/storefront-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
const MIN_LEAD_DAYS = 3;
function minDesiredDateIso() {
  const date = new Date(Date.now() + 7 * 3_600_000);
  date.setUTCDate(date.getUTCDate() + MIN_LEAD_DAYS);
  return date.toISOString().slice(0, 10);
}
type Quote = { version: number; scope: string; totalVnd: number; depositVnd: number; balanceVnd: number;
  shippingFeeVnd: number; validUntil: string; estimatedCompletionDate: string; includedRevisions: number;
  cancellationTerms: string };
type Request = { _id: string; details: { productType: string; size: string; colors: string[]; quantity: number };
  status: string; quotes: Quote[]; depositReportedAt?: string; depositReference?: string; verifiedPaidVnd?: number; orderCode?: string; createdAt: string };

async function responseJson(response: Response) {
  const data = await response.json() as { message?: string | string[] };
  if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Không thể xử lý yêu cầu.');
  return data;
}

export default function CustomOrdersPage() {
  const [signedIn, setSignedIn] = useState(false);
  const [items, setItems] = useState<Request[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await memberFetch(`${API}/craft-requests/mine`, { cache: 'no-store' });
    const data = await responseJson(response) as { items: Request[] };
    setItems(data.items);
  }

  useEffect(() => {
    const session = getMemberSession();
    setSignedIn(session?.user.role === 'customer');
    if (session?.user.role === 'customer') void load().catch((error) => setMessage((error as Error).message));
  }, []);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      const form = event.currentTarget;
      const data = new FormData(form);
      const response = await memberFetch(`${API}/craft-requests`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          productType: data.get('productType'), samplePhotoUrl: data.get('samplePhotoUrl') || undefined,
          size: data.get('size'), colors: String(data.get('colors')).split(',').map((value) => value.trim()).filter(Boolean),
          quantity: Number(data.get('quantity')), personalization: data.get('personalization') || undefined,
          desiredDate: data.get('desiredDate') || undefined, note: data.get('note') || undefined,
        }) });
      await responseJson(response);
      form.reset(); setMessage('Đã gửi yêu cầu. Shop sẽ gửi báo giá để bạn xem và xác nhận.'); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function accept(id: string, version: number) {
    setBusy(true); setMessage('');
    try {
      await responseJson(await memberFetch(`${API}/craft-requests/${encodeURIComponent(id)}/accept`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }),
      }));
      setMessage('Đã xác nhận báo giá. Shop sẽ hướng dẫn thanh toán 50% trước khi bắt đầu chế tác.'); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function cancel(id: string) {
    setBusy(true); setMessage('');
    try {
      await responseJson(await memberFetch(`${API}/craft-requests/${encodeURIComponent(id)}/cancel`, { method: 'POST' }));
      setMessage('Đã hủy yêu cầu chưa thanh toán.'); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function reportDeposit(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    setBusy(true); setMessage('');
    try {
      const data = new FormData(event.currentTarget);
      await responseJson(await memberFetch(`${API}/craft-requests/${encodeURIComponent(id)}/report-deposit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: String(data.get('reference') ?? '').trim() || undefined }),
      }));
      setMessage('Đã gửi thông báo chuyển khoản cọc. Shop sẽ kiểm tra và xác nhận đơn cho bạn.');
      await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  return <>
    <div className="page-hero"><div className="container"><div className="breadcrumbs"><a href="/">Trang chủ</a><span>/</span><span>Đặt làm riêng</span></div>
      <h1>Một món đồ, theo ý bạn</h1><p>Gửi ý tưởng và kích thước. Shop sẽ báo giá rõ ràng trước khi bắt đầu làm.</p></div></div>
    <main className="container craft-page">
      {!signedIn ? <section className="surface craft-panel"><h2>Đăng nhập để đặt làm riêng</h2>
        <p>Yêu cầu chế tác và báo giá được lưu trong tài khoản để bạn theo dõi.</p>
        <a className="btn btn-primary" href="/account?next=%2Fcustom-orders">Đăng nhập hoặc tạo tài khoản</a></section> : <>
        {message && <p className="surface craft-notice" role="status">{message}</p>}
        <section className="surface craft-panel"><span className="eyebrow">Yêu cầu mới</span><h2>Kể shop nghe ý tưởng của bạn</h2>
          <form onSubmit={create} className="craft-form">
            <label>Loại sản phẩm<input name="productType" minLength={2} maxLength={100} required placeholder="Ví dụ: túi len đeo vai" /></label>
            <label>Kích thước<input name="size" minLength={2} maxLength={100} required placeholder="Ví dụ: 25 × 20 cm" /></label>
            <label>Màu sắc, ngăn bằng dấu phẩy<input name="colors" required placeholder="Kem, nâu nhạt" /></label>
            <label>Số lượng<input name="quantity" type="number" min={1} max={20} defaultValue={1} required /></label>
            <label>Ảnh mẫu (đường dẫn HTTPS)<input name="samplePhotoUrl" type="url" placeholder="https://..." /></label>
            <label>Ngày mong muốn (tối thiểu sau {MIN_LEAD_DAYS} ngày)<input name="desiredDate" type="date" min={minDesiredDateIso()} /></label>
            <label className="craft-span">Cá nhân hóa<input name="personalization" maxLength={300} placeholder="Tên thêu, họa tiết..." /></label>
            <label className="craft-span">Ghi chú<textarea name="note" rows={3} maxLength={1000} placeholder="Chi tiết giúp shop hiểu ý tưởng của bạn" /></label>
            <button className="btn btn-primary craft-span" disabled={busy}>Gửi yêu cầu</button>
          </form></section>
        <section className="craft-history"><h2>Yêu cầu của bạn</h2>{items.length === 0 && <p>Chưa có yêu cầu nào.</p>}
          {items.map((item) => { const quote = item.quotes.at(-1); const valid = quote && new Date(quote.validUntil).getTime() > Date.now();
            return <article className="surface craft-request" key={item._id}><div><small>{new Date(item.createdAt).toLocaleDateString('vi-VN')}</small>
              <h3>{item.details.productType}</h3><p>{item.details.size} · {item.details.colors.join(', ')} · {item.details.quantity} sản phẩm</p></div>
              <strong className="craft-status">{({ REQUESTED: 'Chờ báo giá', QUOTED: 'Đã có báo giá', EXPIRED: 'Báo giá hết hạn', REJECTED: 'Shop từ chối yêu cầu', DEPOSIT_PENDING: 'Chờ thanh toán cọc', IN_PRODUCTION: 'Đang chế tác', CANCELLED: 'Đã hủy' } as Record<string, string>)[item.status] ?? item.status}</strong>
              {quote && <div className="craft-quote"><p>{quote.scope}</p><p>Tổng {formatVnd(quote.totalVnd)} · gồm giao hàng {formatVnd(quote.shippingFeeVnd)}</p>
                <p>Trả trước 50%: <strong>{formatVnd(quote.depositVnd)}</strong> · còn lại {formatVnd(quote.balanceVnd)}</p>
                <p>Dự kiến hoàn thành {quote.estimatedCompletionDate} · {quote.includedRevisions} lần chỉnh mẫu</p>
                <small>Hiệu lực đến {new Date(quote.validUntil).toLocaleString('vi-VN')}</small><p>{quote.cancellationTerms}</p>
                {item.status === 'QUOTED' && <button type="button" className="btn btn-primary" disabled={busy || !valid} onClick={() => void accept(item._id, quote.version)}>{valid ? 'Chấp nhận báo giá' : 'Báo giá đã hết hạn'}</button>}</div>}
              {item.status === 'DEPOSIT_PENDING' && quote && (
                <div style={{ padding: '14px 16px', borderRadius: '12px', background: '#fef3c7', display: 'grid', gap: '10px' }}>
                  <strong>Thông tin chuyển khoản cọc 50% ({formatVnd(quote.depositVnd)})</strong>
                  <p style={{ margin: 0, fontSize: '.9rem' }}>
                    Ngân hàng: <strong>Vietcombank</strong> · STK: <strong>1028394055</strong> · Chủ TK: <strong>MÂY &amp; LEN ĐÀ LẠT</strong><br />
                    Nội dung chuyển khoản: <strong>COC {item._id.slice(-6).toUpperCase()}</strong>
                  </p>
                  {item.depositReportedAt ? (
                    <p style={{ margin: 0, color: '#1e6b52', fontWeight: 700 }}>
                      Đã báo chuyển khoản cọc lúc {new Date(item.depositReportedAt).toLocaleString('vi-VN')}
                      {item.depositReference ? ` (${item.depositReference})` : ''} — Shop đang kiểm tra xác nhận.
                    </p>
                  ) : (
                    <form onSubmit={(event) => void reportDeposit(event, item._id)} style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input name="reference" maxLength={120} placeholder="Mã giao dịch / ghi chú (không bắt buộc)" style={{ flex: '1 1 220px', minHeight: '42px', padding: '0 12px', borderRadius: '10px', border: '1px solid var(--line)', background: '#fff' }} />
                      <button type="submit" className="btn btn-primary" disabled={busy}>Tôi đã chuyển khoản cọc</button>
                    </form>
                  )}
                </div>
              )}
              {item.orderCode && <p><strong>Đã xác nhận cọc {formatVnd(item.verifiedPaidVnd ?? 0)}</strong> · Mã đơn hàng: <strong>{item.orderCode}</strong> · <a href={`/orders/track?code=${encodeURIComponent(item.orderCode)}`} style={{ textDecoration: 'underline', fontWeight: 700 }}>Theo dõi đơn hàng</a></p>}
              {['REQUESTED', 'QUOTED', 'EXPIRED', 'DEPOSIT_PENDING'].includes(item.status) && <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void cancel(item._id)}>Hủy yêu cầu chưa thanh toán</button>}
            </article>; })}</section>
      </>}
    </main>
  </>;
}
